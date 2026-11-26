import { Hono } from 'hono';
import { z } from 'zod';
import { MULTIPART_CHUNK_SIZE } from '../../shared/constants';
import type { ShareFileRow, ShareRow } from '../services/serializers';
import { getRuntimeConfig, type Env } from '../types';

const completeMultipartSchema = z.object({
  uploadId: z.string().min(1),
  parts: z
    .array(
      z.object({
        partNumber: z.number().int().min(1).max(10000),
        etag: z.string().min(1),
      })
    )
    .min(1),
});

export const uploadsRoutes = new Hono<{ Bindings: Env }>();

async function loadUploadingFile(
  db: D1Database,
  fileId: string
): Promise<{ file: ShareFileRow; share: ShareRow } | null> {
  const file = await db
    .prepare('SELECT * FROM share_files WHERE id = ?')
    .bind(fileId)
    .first<ShareFileRow>();
  if (!file) return null;

  const share = await db
    .prepare('SELECT * FROM shares WHERE id = ?')
    .bind(file.share_id)
    .first<ShareRow>();
  if (!share) return null;

  return { file, share };
}

// Direct streaming upload for files < 8 MiB
uploadsRoutes.put('/:fileId/direct', async (c) => {
  const fileId = c.req.param('fileId');
  const loaded = await loadUploadingFile(c.env.DB, fileId);
  if (!loaded) {
    return c.json({ error: '上传目标不存在。' }, 404);
  }
  const { file, share } = loaded;

  if (share.status !== 'uploading' || file.upload_status !== 'pending') {
    return c.json({ error: '该文件已完成或已取消上传。' }, 409);
  }

  const cfg = getRuntimeConfig(c.env);
  const contentLengthHeader = c.req.header('Content-Length');
  if (contentLengthHeader) {
    const len = Number(contentLengthHeader);
    if (Number.isFinite(len) && len > cfg.maxFileSizeBytes) {
      return c.json({ error: '文件超出单文件大小限制。' }, 413);
    }
  }

  const body = c.req.raw.body;
  const payload = body ?? new Uint8Array(0);

  const r2Obj = await c.env.BUCKET.put(file.r2_key, payload, {
    httpMetadata: {
      contentType: file.content_type || 'application/octet-stream',
    },
    customMetadata: {
      shareId: share.id,
      filename: file.filename,
    },
  });

  if (!r2Obj) {
    return c.json({ error: 'R2 写入失败，请重试。' }, 500);
  }

  const actualSize = r2Obj.size;
  if (actualSize > cfg.maxFileSizeBytes) {
    await c.env.BUCKET.delete(file.r2_key);
    return c.json({ error: '实际上传体积超出单文件限制。' }, 413);
  }

  const now = Date.now();
  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE share_files SET upload_status = 'completed', size_bytes = ? WHERE id = ?`
    ).bind(actualSize, file.id),
    c.env.DB.prepare(
      `UPDATE shares
       SET total_size_bytes = (SELECT COALESCE(SUM(size_bytes), 0) FROM share_files WHERE share_id = ?),
           updated_at = ?
       WHERE id = ?`
    ).bind(share.id, now, share.id),
  ]);

  return c.json({
    ok: true,
    fileId: file.id,
    sizeBytes: actualSize,
    etag: r2Obj.httpEtag,
  });
});

// Initialize R2 Multipart Upload for files >= 8 MiB
uploadsRoutes.post('/:fileId/multipart/init', async (c) => {
  const fileId = c.req.param('fileId');
  const loaded = await loadUploadingFile(c.env.DB, fileId);
  if (!loaded) {
    return c.json({ error: '上传目标不存在。' }, 404);
  }
  const { file, share } = loaded;

  if (share.status !== 'uploading' || file.upload_status !== 'pending') {
    return c.json({ error: '该文件当前不可初始化分片上传。' }, 409);
  }

  // Reuse existing uploadId if resuming
  if (file.r2_upload_id) {
    return c.json({
      fileId: file.id,
      uploadId: file.r2_upload_id,
      chunkSize: MULTIPART_CHUNK_SIZE,
    });
  }

  const multipart = await c.env.BUCKET.createMultipartUpload(file.r2_key, {
    httpMetadata: {
      contentType: file.content_type || 'application/octet-stream',
    },
    customMetadata: {
      shareId: share.id,
      filename: file.filename,
    },
  });

  const now = Date.now();
  await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE share_files SET r2_upload_id = ? WHERE id = ?`).bind(
      multipart.uploadId,
      file.id
    ),
    c.env.DB.prepare(`UPDATE shares SET updated_at = ? WHERE id = ?`).bind(now, share.id),
  ]);

  return c.json({
    fileId: file.id,
    uploadId: multipart.uploadId,
    chunkSize: MULTIPART_CHUNK_SIZE,
  });
});

// Upload a single part (<= 8 MiB, safely under CF Free 100MB request limit)
uploadsRoutes.put('/:fileId/multipart/part/:partNumber', async (c) => {
  const fileId = c.req.param('fileId');
  const partNumber = Number(c.req.param('partNumber'));
  const uploadId = c.req.query('uploadId') || c.req.header('X-Upload-Id');

  if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > 10000) {
    return c.json({ error: '无效的分片编号。' }, 400);
  }
  if (!uploadId) {
    return c.json({ error: '缺少 uploadId 参数。' }, 400);
  }

  const loaded = await loadUploadingFile(c.env.DB, fileId);
  if (!loaded) {
    return c.json({ error: '上传目标不存在。' }, 404);
  }
  const { file, share } = loaded;

  if (share.status !== 'uploading' || file.upload_status !== 'pending') {
    return c.json({ error: '上传会话已结束。' }, 409);
  }
  if (file.r2_upload_id !== uploadId) {
    return c.json({ error: 'uploadId 不匹配。' }, 400);
  }

  const body = c.req.raw.body;
  if (!body) {
    return c.json({ error: '分片内容为空。' }, 400);
  }

  const multipart = c.env.BUCKET.resumeMultipartUpload(file.r2_key, uploadId);
  const uploadedPart = await multipart.uploadPart(partNumber, body);

  await c.env.DB.prepare(`UPDATE shares SET updated_at = ? WHERE id = ?`)
    .bind(Date.now(), share.id)
    .run();

  return c.json({
    partNumber: uploadedPart.partNumber,
    etag: uploadedPart.etag,
  });
});

// Complete multipart upload
uploadsRoutes.post('/:fileId/multipart/complete', async (c) => {
  const fileId = c.req.param('fileId');
  const loaded = await loadUploadingFile(c.env.DB, fileId);
  if (!loaded) {
    return c.json({ error: '上传目标不存在。' }, 404);
  }
  const { file, share } = loaded;

  if (share.status !== 'uploading' || file.upload_status !== 'pending') {
    return c.json({ error: '上传状态已变更。' }, 409);
  }

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: '请求格式错误。' }, 400);
  }

  const parsed = completeMultipartSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: '分片清单无效。' }, 400);
  }

  if (file.r2_upload_id !== parsed.data.uploadId) {
    return c.json({ error: 'uploadId 不匹配。' }, 400);
  }

  const sortedParts = [...parsed.data.parts].sort((a, b) => a.partNumber - b.partNumber);
  const multipart = c.env.BUCKET.resumeMultipartUpload(file.r2_key, parsed.data.uploadId);
  const completedObj = await multipart.complete(sortedParts);

  const now = Date.now();
  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE share_files SET upload_status = 'completed', size_bytes = ? WHERE id = ?`
    ).bind(completedObj.size, file.id),
    c.env.DB.prepare(
      `UPDATE shares
       SET total_size_bytes = (SELECT COALESCE(SUM(size_bytes), 0) FROM share_files WHERE share_id = ?),
           updated_at = ?
       WHERE id = ?`
    ).bind(share.id, now, share.id),
  ]);

  return c.json({
    ok: true,
    fileId: file.id,
    sizeBytes: completedObj.size,
    etag: completedObj.httpEtag,
  });
});

// Abort multipart upload (user cancelled)
uploadsRoutes.delete('/:fileId/multipart', async (c) => {
  const fileId = c.req.param('fileId');
  const loaded = await loadUploadingFile(c.env.DB, fileId);
  if (!loaded) {
    return c.json({ ok: true });
  }
  const { file } = loaded;

  if (file.r2_upload_id && file.upload_status === 'pending') {
    try {
      const multipart = c.env.BUCKET.resumeMultipartUpload(file.r2_key, file.r2_upload_id);
      await multipart.abort();
    } catch {
      // Already aborted or missing
    }
  }

  await c.env.DB.prepare(`UPDATE share_files SET upload_status = 'aborted' WHERE id = ?`)
    .bind(file.id)
    .run();

  return c.json({ ok: true });
});
