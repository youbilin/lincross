import { Hono } from 'hono';
import { z } from 'zod';
import {
  MAX_CLIPBOARD_BYTES,
  MAX_INLINE_TEXT_BYTES,
  MULTIPART_THRESHOLD_BYTES,
} from '../../shared/constants';
import type { AppVariables } from '../middleware/auth';
import {
  getStorageUsage,
  purgeShareResources,
  runScheduledCleanup,
} from '../services/cleanup';
import {
  generateId,
  generateShareCode,
  getSigningSecret,
  hashPassword,
  isValidCustomCode,
  normalizeCode,
  signToken,
  verifyToken,
  type ManageSharePayload,
} from '../services/crypto';
import {
  sanitizeFilename,
  toShareFileDTO,
  toShareSummaryDTO,
  type ShareFileRow,
  type ShareRow,
} from '../services/serializers';
import { getRuntimeConfig, type Env } from '../types';

const createFileSchema = z.object({
  filename: z.string().min(1).max(255),
  contentType: z.string().max(160).default('application/octet-stream'),
  sizeBytes: z.number().int().min(0),
});

const createShareSchema = z.object({
  type: z.enum(['files', 'clipboard']),
  title: z.string().trim().max(120).optional(),
  customCode: z.string().trim().max(32).optional(),
  password: z.string().max(128).optional(),
  expireMinutes: z.number().int().min(5),
  maxDownloads: z.number().int().min(1).max(1000).nullable(),
  textContent: z.string().optional(),
  textFormat: z.enum(['plain', 'markdown', 'code']).optional(),
  editable: z.boolean().optional(),
  files: z.array(createFileSchema).optional(),
});

export const sharesRoutes = new Hono<{ Bindings: Env; Variables: AppVariables }>();

async function allocateShareCode(db: D1Database, customCode?: string): Promise<string | null> {
  if (customCode && customCode.length > 0) {
    if (!isValidCustomCode(customCode)) {
      throw new Error('INVALID_CUSTOM_CODE');
    }
    const normalized = normalizeCode(customCode);
    const conflict = await db
      .prepare('SELECT id, status, expires_at FROM shares WHERE code = ?')
      .bind(normalized)
      .first<{ id: string; status: string; expires_at: number }>();

    if (conflict) {
      const isActive =
        (conflict.status === 'active' || conflict.status === 'uploading') &&
        conflict.expires_at > Date.now();
      if (isActive) {
        return null;
      }
      await db
        .prepare('UPDATE shares SET code = ? WHERE id = ?')
        .bind(`${normalized}__exp_${conflict.id}`, conflict.id)
        .run();
    }
    return normalized;
  }

  for (let attempt = 0; attempt < 8; attempt++) {
    const candidate = generateShareCode(6);
    const exists = await db
      .prepare('SELECT id FROM shares WHERE code = ?')
      .bind(candidate)
      .first();
    if (!exists) {
      return candidate;
    }
  }
  return generateShareCode(8);
}

// List active shares strictly isolated by password space:
// - guest only sees owner_role = 'guest'
// - admin defaults to owner_role = 'admin', or ?scope=all to inspect/manage full 2GiB quota
sharesRoutes.get('/', async (c) => {
  const cfg = getRuntimeConfig(c.env);
  const role = c.get('userRole');
  const scope = role === 'admin' && c.req.query('scope') === 'all' ? 'all' : 'mine';
  const now = Date.now();

  const listRes =
    scope === 'all'
      ? await c.env.DB.prepare(
          `SELECT * FROM shares
           WHERE status = 'active'
             AND expires_at > ?
             AND (max_downloads IS NULL OR download_count < max_downloads)
           ORDER BY created_at DESC
           LIMIT 100`
        )
          .bind(now)
          .all<ShareRow>()
      : await c.env.DB.prepare(
          `SELECT * FROM shares
           WHERE owner_role = ?
             AND status = 'active'
             AND expires_at > ?
             AND (max_downloads IS NULL OR download_count < max_downloads)
           ORDER BY created_at DESC
           LIMIT 100`
        )
          .bind(role, now)
          .all<ShareRow>();

  const storage = await getStorageUsage(
    c.env.DB,
    cfg.maxTotalStorageBytes,
    role === 'guest' ? 'guest' : undefined
  );

  return c.json({
    shares: (listRes.results ?? []).map(toShareSummaryDTO),
    storage,
  });
});

// Create a file bundle or clipboard share tagged with current user's owner_role
sharesRoutes.post('/', async (c) => {
  const cfg = getRuntimeConfig(c.env);
  const role = c.get('userRole');
  const isAdmin = role === 'admin';

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: '请求体 JSON 格式无效。' }, 400);
  }

  const parsed = createShareSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? '参数校验失败。' }, 400);
  }

  const input = parsed.data;
  const expireMinutes = Math.min(Math.max(input.expireMinutes, 5), cfg.maxExpireMinutes);
  const now = Date.now();
  const expiresAt = now + expireMinutes * 60 * 1000;

  let incomingTotalBytes = 0;
  let textBytes = 0;
  const textEncoder = new TextEncoder();

  if (input.type === 'clipboard') {
    const content = input.textContent ?? '';
    if (content.trim().length === 0) {
      return c.json({ error: '粘贴板内容不能为空。' }, 400);
    }
    textBytes = textEncoder.encode(content).byteLength;
    if (textBytes > MAX_CLIPBOARD_BYTES) {
      return c.json({ error: '粘贴板文本过大，单条上限 5 MiB。' }, 413);
    }
    incomingTotalBytes = textBytes;
  } else {
    const files = input.files ?? [];
    if (files.length === 0) {
      return c.json({ error: '请至少添加一个文件。' }, 400);
    }
    if (files.length > cfg.maxFilesPerShare) {
      return c.json({ error: `单次最多上传 ${cfg.maxFilesPerShare} 个文件。` }, 400);
    }
    for (const f of files) {
      if (f.sizeBytes > cfg.maxFileSizeBytes) {
        return c.json(
          {
            error: `文件「${f.filename}」超过单文件上限（${Math.round(cfg.maxFileSizeBytes / (1024 * 1024))} MiB）。`,
          },
          413
        );
      }
      incomingTotalBytes += f.sizeBytes;
    }
    if (incomingTotalBytes > cfg.maxBundleSizeBytes) {
      return c.json(
        {
          error: `本次合集总大小超过上限（${Math.round(cfg.maxBundleSizeBytes / (1024 * 1024))} MiB）。`,
        },
        413
      );
    }
  }

  // Always check total global storage against CF free-tier 2 GiB safety cap
  const totalUsage = await getStorageUsage(c.env.DB, cfg.maxTotalStorageBytes);
  if (totalUsage.usedBytes + incomingTotalBytes > cfg.maxTotalStorageBytes) {
    const visibleUsage = isAdmin
      ? totalUsage
      : await getStorageUsage(c.env.DB, cfg.maxTotalStorageBytes, 'guest');
    return c.json(
      {
        error: '云端存储配额不足（已达 2 GiB 安全上限），请先在「云端记录」清理旧文件或稍后再试。',
        code: 'STORAGE_QUOTA_EXCEEDED',
        storage: visibleUsage,
      },
      507
    );
  }

  let code: string | null;
  try {
    code = await allocateShareCode(c.env.DB, input.customCode);
  } catch (err) {
    if (err instanceof Error && err.message === 'INVALID_CUSTOM_CODE') {
      return c.json({ error: '自定义口令需为 3–32 位字母、数字、连字符或下划线。' }, 400);
    }
    throw err;
  }

  if (!code) {
    return c.json(
      { error: '该自定义口令当前已被占用，请更换其他口令。', code: 'CODE_TAKEN' },
      409
    );
  }

  const shareId = generateId(12);
  const secret = await getSigningSecret(c.env);
  const manageToken = await signToken(
    {
      typ: 'manage',
      sid: shareId,
      exp: expiresAt,
    },
    secret
  );

  const passwordHash =
    input.password && input.password.trim().length > 0
      ? await hashPassword(input.password.trim())
      : null;

  if (input.type === 'clipboard') {
    const content = input.textContent ?? '';
    let inlineText: string | null = content;
    let textR2Key: string | null = null;

    if (textBytes > MAX_INLINE_TEXT_BYTES) {
      textR2Key = `clipboard/${shareId}.txt`;
      await c.env.BUCKET.put(textR2Key, content, {
        httpMetadata: { contentType: 'text/plain; charset=utf-8' },
      });
      inlineText = null;
    }

    await c.env.DB.prepare(
      `INSERT INTO shares (
        id, code, owner_role, type, title, text_content, text_r2_key, text_format, editable,
        password_hash, max_downloads, download_count, total_size_bytes, file_count,
        status, expires_at, created_at, updated_at
      ) VALUES (?, ?, ?, 'clipboard', ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, 'active', ?, ?, ?)`
    )
      .bind(
        shareId,
        code,
        role,
        input.title || null,
        inlineText,
        textR2Key,
        input.textFormat ?? 'plain',
        input.editable ? 1 : 0,
        passwordHash,
        input.maxDownloads,
        incomingTotalBytes,
        expiresAt,
        now,
        now
      )
      .run();

    const created = await c.env.DB.prepare('SELECT * FROM shares WHERE id = ?')
      .bind(shareId)
      .first<ShareRow>();
    const nextStorage = await getStorageUsage(
      c.env.DB,
      cfg.maxTotalStorageBytes,
      isAdmin ? undefined : 'guest'
    );

    return c.json(
      {
        share: toShareSummaryDTO(created!),
        files: [],
        manageToken,
        storage: nextStorage,
      },
      201
    );
  }

  const files = input.files!;
  const noteText = input.textContent?.trim() ? input.textContent.trim().slice(0, 2000) : null;

  await c.env.DB.prepare(
    `INSERT INTO shares (
      id, code, owner_role, type, title, text_content, text_r2_key, text_format, editable,
      password_hash, max_downloads, download_count, total_size_bytes, file_count,
      status, expires_at, created_at, updated_at
    ) VALUES (?, ?, ?, 'files', ?, ?, NULL, 'plain', 0, ?, ?, 0, ?, ?, 'uploading', ?, ?, ?)`
  )
    .bind(
      shareId,
      code,
      role,
      input.title || null,
      noteText,
      passwordHash,
      input.maxDownloads,
      incomingTotalBytes,
      files.length,
      expiresAt,
      now,
      now
    )
    .run();

  const fileRows: ShareFileRow[] = [];
  const statements: D1PreparedStatement[] = [];

  files.forEach((file, index) => {
    const fileId = generateId(12);
    const safeName = sanitizeFilename(file.filename);
    const r2Key = `files/${shareId}/${fileId}/${safeName}`;
    const uploadMode = file.sizeBytes >= MULTIPART_THRESHOLD_BYTES ? 'multipart' : 'direct';
    const contentType = file.contentType || 'application/octet-stream';

    statements.push(
      c.env.DB.prepare(
        `INSERT INTO share_files (
          id, share_id, r2_key, filename, content_type, size_bytes, sort_order,
          upload_mode, upload_status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
      ).bind(
        fileId,
        shareId,
        r2Key,
        safeName,
        contentType,
        file.sizeBytes,
        index,
        uploadMode,
        now
      )
    );

    fileRows.push({
      id: fileId,
      share_id: shareId,
      r2_key: r2Key,
      filename: safeName,
      content_type: contentType,
      size_bytes: file.sizeBytes,
      sort_order: index,
      upload_mode: uploadMode,
      r2_upload_id: null,
      upload_status: 'pending',
      r2_deleted_at: null,
      created_at: now,
    });
  });

  await c.env.DB.batch(statements);

  const created = await c.env.DB.prepare('SELECT * FROM shares WHERE id = ?')
    .bind(shareId)
    .first<ShareRow>();
  const nextStorage = await getStorageUsage(
    c.env.DB,
    cfg.maxTotalStorageBytes,
    isAdmin ? undefined : 'guest'
  );

  return c.json(
    {
      share: toShareSummaryDTO(created!),
      files: fileRows.map(toShareFileDTO),
      manageToken,
      storage: nextStorage,
    },
    201
  );
});

sharesRoutes.post('/:id/finalize', async (c) => {
  const shareId = c.req.param('id');
  const role = c.get('userRole');
  const share = await c.env.DB.prepare('SELECT * FROM shares WHERE id = ?')
    .bind(shareId)
    .first<ShareRow>();

  if (!share) {
    return c.json({ error: '分享记录不存在。' }, 404);
  }
  const cfg = getRuntimeConfig(c.env);
  if (share.status === 'active') {
    const storage = await getStorageUsage(
      c.env.DB,
      cfg.maxTotalStorageBytes,
      role === 'guest' ? 'guest' : undefined
    );
    return c.json({ share: toShareSummaryDTO(share), storage });
  }
  if (share.status !== 'uploading') {
    return c.json({ error: '分享状态异常，无法完成激活。' }, 409);
  }

  const pendingRow = await c.env.DB.prepare(
    `SELECT COUNT(*) AS cnt FROM share_files WHERE share_id = ? AND upload_status != 'completed'`
  )
    .bind(shareId)
    .first<{ cnt: number }>();

  if (Number(pendingRow?.cnt ?? 0) > 0) {
    return c.json({ error: '仍有文件未完成上传，无法激活分享。' }, 409);
  }

  const now = Date.now();
  await c.env.DB.prepare(`UPDATE shares SET status = 'active', updated_at = ? WHERE id = ?`)
    .bind(now, shareId)
    .run();

  const updated = await c.env.DB.prepare('SELECT * FROM shares WHERE id = ?')
    .bind(shareId)
    .first<ShareRow>();
  const storage = await getStorageUsage(
    c.env.DB,
    cfg.maxTotalStorageBytes,
    role === 'guest' ? 'guest' : undefined
  );

  return c.json({
    share: toShareSummaryDTO(updated!),
    storage,
  });
});

// Delete permission:
// - admin can delete any share
// - guest can delete any share belonging to owner_role = 'guest' (or matching X-Manage-Token)
sharesRoutes.delete('/:id', async (c) => {
  const shareId = c.req.param('id');
  const role = c.get('userRole');

  const share = await c.env.DB.prepare('SELECT id, status, owner_role FROM shares WHERE id = ?')
    .bind(shareId)
    .first<{ id: string; status: string; owner_role: string }>();

  if (!share) {
    return c.json({ error: '分享记录不存在。' }, 404);
  }

  if (role !== 'admin' && share.owner_role !== role) {
    const manageToken = c.req.header('X-Manage-Token');
    let allowed = false;
    if (manageToken) {
      const secret = await getSigningSecret(c.env);
      const verified = await verifyToken<ManageSharePayload>(manageToken, secret, 'manage');
      allowed = Boolean(verified && verified.sid === shareId);
    }
    if (!allowed) {
      return c.json({ error: '无权销毁其他空间的文件。', code: 'FORBIDDEN' }, 403);
    }
  }

  const now = Date.now();
  await c.env.DB.prepare(`UPDATE shares SET status = 'deleted', updated_at = ? WHERE id = ?`)
    .bind(now, shareId)
    .run();

  await purgeShareResources(c.env, shareId);

  const cfg = getRuntimeConfig(c.env);
  const storage = await getStorageUsage(
    c.env.DB,
    cfg.maxTotalStorageBytes,
    role === 'guest' ? 'guest' : undefined
  );
  return c.json({ ok: true, storage });
});

// Trigger on-demand expired cleanup (only reclaims already-expired items)
sharesRoutes.post('/cleanup-expired', async (c) => {
  const role = c.get('userRole');
  const result = await runScheduledCleanup(c.env, 100);
  const cfg = getRuntimeConfig(c.env);
  const storage = await getStorageUsage(
    c.env.DB,
    cfg.maxTotalStorageBytes,
    role === 'guest' ? 'guest' : undefined
  );
  return c.json({ result, storage });
});
