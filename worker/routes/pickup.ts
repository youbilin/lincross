import { Hono } from 'hono';
import { z } from 'zod';
import {
  MAX_CLIPBOARD_BYTES,
  MAX_INLINE_TEXT_BYTES,
  PICKUP_SESSION_TTL_MS,
} from '../../shared/constants';
import {
  buildEdgeCacheKey,
  getEdgeCache,
  purgeEdgeCacheKeys,
} from '../services/cleanup';
import {
  getClientIpHash,
  getSigningSecret,
  normalizeCode,
  signToken,
  stripCodeHyphens,
  verifyPassword,
  verifyToken,
  type PickupSessionPayload,
} from '../services/crypto';
import { checkRateLimit } from '../services/rateLimit';
import {
  isInlinePreviewable,
  isTextLikeFile,
  toShareFileDTO,
  toShareSummaryDTO,
  type ShareFileRow,
  type ShareRow,
} from '../services/serializers';
import type { Env } from '../types';

const unlockSchema = z.object({
  password: z.string().max(128).optional(),
  existingSessionToken: z.string().optional(),
});

const updateClipboardSchema = z.object({
  sessionToken: z.string().min(1),
  textContent: z.string().min(1, '粘贴板内容不能为空'),
  textFormat: z.enum(['plain', 'markdown', 'code']).optional(),
});

export const pickupRoutes = new Hono<{ Bindings: Env }>();

async function findShareByCode(db: D1Database, rawCode: string): Promise<ShareRow | null> {
  const exact = normalizeCode(rawCode);
  let row = await db
    .prepare('SELECT * FROM shares WHERE code = ?')
    .bind(exact)
    .first<ShareRow>();

  if (!row) {
    const noHyphens = stripCodeHyphens(rawCode);
    if (noHyphens !== exact) {
      row = await db
        .prepare('SELECT * FROM shares WHERE code = ?')
        .bind(noHyphens)
        .first<ShareRow>();
    }
  }
  return row ?? null;
}

function checkShareAvailability(share: ShareRow | null): { ok: true; share: ShareRow } | { ok: false; status: 404 | 410; error: string; code: string } {
  if (!share) {
    return { ok: false, status: 404, error: '口令不存在，请检查输入是否正确。', code: 'NOT_FOUND' };
  }
  if (share.status === 'deleted') {
    return { ok: false, status: 410, error: '该分享已被销毁。', code: 'DELETED' };
  }
  if (share.status === 'uploading') {
    return { ok: false, status: 404, error: '文件仍在上传中，请稍后再试。', code: 'UPLOADING' };
  }
  if (share.status === 'expired' || share.expires_at <= Date.now()) {
    return { ok: false, status: 410, error: '该分享已过期并失效。', code: 'EXPIRED' };
  }
  if (share.max_downloads !== null && share.download_count >= share.max_downloads) {
    return { ok: false, status: 410, error: '该分享已达到最大提取次数。', code: 'EXHAUSTED' };
  }
  return { ok: true, share };
}

async function readShareText(env: Env, share: ShareRow): Promise<string | null> {
  if (share.text_content !== null) {
    return share.text_content;
  }
  if (share.text_r2_key) {
    const obj = await env.BUCKET.get(share.text_r2_key);
    if (!obj) return null;
    return await obj.text();
  }
  return null;
}

// Probe code metadata without consuming a pickup count
pickupRoutes.get('/:code/meta', async (c) => {
  const rawCode = c.req.param('code');
  const share = await findShareByCode(c.env.DB, rawCode);
  const check = checkShareAvailability(share);
  if (!check.ok) {
    return c.json({ error: check.error, code: check.code }, check.status);
  }

  const s = check.share;
  return c.json({
    code: s.code,
    type: s.type,
    title: s.title,
    hasPassword: Boolean(s.password_hash),
    fileCount: s.file_count,
    totalSizeBytes: s.total_size_bytes,
    maxDownloads: s.max_downloads,
    downloadCount: s.download_count,
    expiresAt: s.expires_at,
    createdAt: s.created_at,
  });
});

// Unlock share, count pickup once per session, issue short-lived HMAC session token
pickupRoutes.post('/:code/unlock', async (c) => {
  const rawCode = c.req.param('code');
  const share = await findShareByCode(c.env.DB, rawCode);
  const secret = await getSigningSecret(c.env);

  let body: unknown = {};
  try {
    const text = await c.req.text();
    if (text.trim().length > 0) {
      body = JSON.parse(text);
    }
  } catch {
    return c.json({ error: '请求格式无效。' }, 400);
  }

  const parsed = unlockSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: '参数无效。' }, 400);
  }

  // Allow reusing an already-valid session token in the same tab without burning another pickup count
  if (share && parsed.data.existingSessionToken) {
    const existing = await verifyToken<PickupSessionPayload>(
      parsed.data.existingSessionToken,
      secret,
      'pickup'
    );
    if (
      existing &&
      existing.sid === share.id &&
      share.status === 'active' &&
      share.expires_at > Date.now()
    ) {
      const filesRes = await c.env.DB.prepare(
        `SELECT * FROM share_files WHERE share_id = ? AND upload_status = 'completed' ORDER BY sort_order ASC`
      )
        .bind(share.id)
        .all<ShareFileRow>();

      const textContent = await readShareText(c.env, share);

      return c.json({
        sessionToken: parsed.data.existingSessionToken,
        sessionExpiresAt: existing.exp,
        share: toShareSummaryDTO(share),
        textContent,
        files: (filesRes.results ?? []).map(toShareFileDTO),
      });
    }
  }

  const check = checkShareAvailability(share);
  if (!check.ok) {
    return c.json({ error: check.error, code: check.code }, check.status);
  }
  const activeShare = check.share;

  // Verify optional secondary password
  if (activeShare.password_hash) {
    const ipHash = await getClientIpHash(c.req.raw, secret);
    const rl = await checkRateLimit(
      c.env.DB,
      `sharepwd:${activeShare.id}:${ipHash}`,
      15,
      5 * 60 * 1000
    );
    if (!rl.allowed) {
      return c.json(
        { error: `提取密码尝试过多，请 ${rl.retryAfterSeconds} 秒后再试。`, code: 'RATE_LIMITED' },
        429
      );
    }

    const pwd = parsed.data.password?.trim() ?? '';
    if (!pwd) {
      return c.json({ error: '此分享需要输入提取密码。', code: 'PASSWORD_REQUIRED' }, 403);
    }
    const valid = await verifyPassword(pwd, activeShare.password_hash);
    if (!valid) {
      return c.json({ error: '提取密码错误，请重试。', code: 'INVALID_SHARE_PASSWORD' }, 403);
    }
  }

  // Atomically increment download_count while verifying limit
  const now = Date.now();
  const updateRes = await c.env.DB.prepare(
    `UPDATE shares
     SET download_count = download_count + 1, updated_at = ?
     WHERE id = ?
       AND status = 'active'
       AND expires_at > ?
       AND (max_downloads IS NULL OR download_count < max_downloads)`
  )
    .bind(now, activeShare.id, now)
    .run();

  if (Number(updateRes.meta?.changes ?? 0) === 0) {
    return c.json({ error: '该分享已失效或提取次数已用尽。', code: 'EXHAUSTED' }, 410);
  }

  const updatedShare: ShareRow = {
    ...activeShare,
    download_count: activeShare.download_count + 1,
    updated_at: now,
  };

  // Issue session valid for up to 1 hour (capped at share expiry, with a short grace for burn-after-read downloads)
  const sessionExpiresAt = Math.min(
    now + PICKUP_SESSION_TTL_MS,
    updatedShare.expires_at
  );
  const sessionToken = await signToken(
    {
      typ: 'pickup',
      sid: updatedShare.id,
      exp: sessionExpiresAt,
    },
    secret
  );

  const filesRes = await c.env.DB.prepare(
    `SELECT * FROM share_files WHERE share_id = ? AND upload_status = 'completed' ORDER BY sort_order ASC`
  )
    .bind(updatedShare.id)
    .all<ShareFileRow>();

  const textContent = await readShareText(c.env, updatedShare);

  return c.json({
    sessionToken,
    sessionExpiresAt,
    share: toShareSummaryDTO(updatedShare),
    textContent,
    files: (filesRes.results ?? []).map(toShareFileDTO),
  });
});

// Update editable clipboard share
pickupRoutes.put('/:code/clipboard', async (c) => {
  const rawCode = c.req.param('code');
  const share = await findShareByCode(c.env.DB, rawCode);
  if (!share || share.type !== 'clipboard' || share.status !== 'active' || share.expires_at <= Date.now()) {
    return c.json({ error: '粘贴板不存在或已过期。' }, 404);
  }
  if (share.editable !== 1) {
    return c.json({ error: '此粘贴板为只读模式，不允许编辑。' }, 403);
  }

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: '请求格式错误。' }, 400);
  }

  const parsed = updateClipboardSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? '内容无效。' }, 400);
  }

  const secret = await getSigningSecret(c.env);
  const payload = await verifyToken<PickupSessionPayload>(
    parsed.data.sessionToken,
    secret,
    'pickup'
  );
  if (!payload || payload.sid !== share.id) {
    return c.json({ error: '会话已失效，请刷新页面后重试。' }, 401);
  }

  const content = parsed.data.textContent;
  const byteLen = new TextEncoder().encode(content).byteLength;
  if (byteLen > MAX_CLIPBOARD_BYTES) {
    return c.json({ error: '文本超出 5 MiB 上限。' }, 413);
  }

  let inlineText: string | null = content;
  let textR2Key: string | null = share.text_r2_key;

  if (byteLen > MAX_INLINE_TEXT_BYTES) {
    textR2Key = share.text_r2_key ?? `clipboard/${share.id}.txt`;
    await c.env.BUCKET.put(textR2Key, content, {
      httpMetadata: { contentType: 'text/plain; charset=utf-8' },
    });
    inlineText = null;
  } else if (share.text_r2_key) {
    await c.env.BUCKET.delete(share.text_r2_key);
    await purgeEdgeCacheKeys([share.text_r2_key]);
    textR2Key = null;
  }

  const now = Date.now();
  const nextFormat = parsed.data.textFormat ?? share.text_format;

  await c.env.DB.prepare(
    `UPDATE shares
     SET text_content = ?, text_r2_key = ?, text_format = ?, total_size_bytes = ?, updated_at = ?
     WHERE id = ?`
  )
    .bind(inlineText, textR2Key, nextFormat, byteLen, now, share.id)
    .run();

  const updated = await c.env.DB.prepare('SELECT * FROM shares WHERE id = ?')
    .bind(share.id)
    .first<ShareRow>();

  return c.json({
    ok: true,
    share: toShareSummaryDTO(updated!),
    textContent: content,
  });
});

// Stream file from R2 with Range support + post-auth Cloudflare Edge Cache acceleration
export const filesRoutes = new Hono<{ Bindings: Env }>();

function encodeContentDisposition(filename: string, inline: boolean): string {
  const mode = inline ? 'inline' : 'attachment';
  const asciiFallback = filename.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_');
  const encoded = encodeURIComponent(filename);
  return `${mode}; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

filesRoutes.get('/:fileId', async (c) => {
  const fileId = c.req.param('fileId');
  const token = c.req.query('token') || c.req.header('X-Pickup-Token');
  if (!token) {
    return c.json({ error: '缺少取件会话令牌。' }, 401);
  }

  const secret = await getSigningSecret(c.env);
  const session = await verifyToken<PickupSessionPayload>(token, secret, 'pickup');
  if (!session) {
    return c.json({ error: '下载会话已过期，请刷新取件页面重新获取。' }, 401);
  }

  const file = await c.env.DB.prepare('SELECT * FROM share_files WHERE id = ?')
    .bind(fileId)
    .first<ShareFileRow>();

  if (!file || file.share_id !== session.sid || file.upload_status !== 'completed') {
    return c.json({ error: '文件不存在或无权访问。' }, 404);
  }

  const share = await c.env.DB.prepare('SELECT id, status, expires_at, max_downloads FROM shares WHERE id = ?')
    .bind(file.share_id)
    .first<{ id: string; status: string; expires_at: number; max_downloads: number | null }>();

  if (!share || share.status !== 'active' || share.expires_at <= Date.now()) {
    return c.json({ error: '分享已失效或被销毁。' }, 410);
  }

  const wantInline = c.req.query('inline') === '1';
  const allowInline = wantInline && isInlinePreviewable(file.content_type, file.filename);
  const responseContentType =
    allowInline && isTextLikeFile(file.content_type, file.filename)
      ? 'text/plain; charset=utf-8'
      : file.content_type || 'application/octet-stream';

  const rangeHeader = c.req.header('Range');
  const shouldUseEdgeCache = !rangeHeader && share.max_downloads !== 1;
  const edgeCache = shouldUseEdgeCache ? getEdgeCache() : null;
  const cacheKey = edgeCache ? buildEdgeCacheKey(file.r2_key) : null;

  // 1. Try Cloudflare Edge Cache (after passing both site cookie auth & pickup session auth)
  if (edgeCache && cacheKey) {
    const cached = await edgeCache.match(cacheKey);
    if (cached) {
      const headers = new Headers(cached.headers);
      headers.set('Content-Type', responseContentType);
      headers.set('Content-Disposition', encodeContentDisposition(file.filename, allowInline));
      headers.set('X-Content-Type-Options', 'nosniff');
      headers.set('Cache-Control', 'private, max-age=3600');
      headers.set('X-Lincross-Cache', 'HIT');
      if (!allowInline) {
        headers.set('Content-Security-Policy', 'sandbox');
      }
      return new Response(cached.body, {
        status: 200,
        headers,
      });
    }
  }

  // 2. Fetch from private R2 bucket (supports Range requests for video seeking / resume)
  const r2Obj = await c.env.BUCKET.get(file.r2_key, {
    range: rangeHeader ? c.req.raw.headers : undefined,
  });

  if (!r2Obj) {
    return c.json({ error: '文件实体已不存在。' }, 404);
  }

  const headers = new Headers();
  r2Obj.writeHttpMetadata(headers);
  headers.set('Content-Type', responseContentType);
  headers.set('Content-Disposition', encodeContentDisposition(file.filename, allowInline));
  headers.set('ETag', r2Obj.httpEtag);
  headers.set('Accept-Ranges', 'bytes');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Cache-Control', 'private, max-age=3600');
  headers.set('X-Lincross-Cache', 'MISS');
  if (!allowInline) {
    headers.set('Content-Security-Policy', 'sandbox');
  }

  // Handle partial Range response
  if (rangeHeader && r2Obj.range && 'offset' in r2Obj.range && typeof r2Obj.range.offset === 'number') {
    const start = r2Obj.range.offset;
    const length = r2Obj.range.length ?? r2Obj.size - start;
    const end = start + length - 1;
    headers.set('Content-Range', `bytes ${start}-${end}/${r2Obj.size}`);
    headers.set('Content-Length', String(length));
    return new Response(r2Obj.body, {
      status: 206,
      headers,
    });
  }

  headers.set('Content-Length', String(r2Obj.size));

  // Populate Cloudflare Edge Cache for non-range immutable files (<= 100 MiB)
  const remainingSeconds = Math.max(
    60,
    Math.min(3600, Math.floor((share.expires_at - Date.now()) / 1000))
  );

  if (edgeCache && cacheKey && r2Obj.body && r2Obj.size <= 100 * 1024 * 1024) {
    const [clientStream, cacheStream] = r2Obj.body.tee();
    const cacheHeaders = new Headers();
    cacheHeaders.set('Content-Type', file.content_type || 'application/octet-stream');
    cacheHeaders.set('Content-Length', String(r2Obj.size));
    cacheHeaders.set('ETag', r2Obj.httpEtag);
    cacheHeaders.set('Accept-Ranges', 'bytes');
    cacheHeaders.set('Cache-Control', `public, max-age=${remainingSeconds}, immutable`);

    const cachePut = edgeCache.put(
      cacheKey,
      new Response(cacheStream, { status: 200, headers: cacheHeaders })
    );
    try {
      c.executionCtx.waitUntil(cachePut);
    } catch {
      // Outside Workers execution context (e.g. unit test), skip background cache fill
    }

    return new Response(clientStream, {
      status: 200,
      headers,
    });
  }

  return new Response(r2Obj.body, {
    status: 200,
    headers,
  });
});

// Raw plaintext endpoint for clipboard shares (protected by site auth cookie)
export const rawRoutes = new Hono<{ Bindings: Env }>();

rawRoutes.get('/:code', async (c) => {
  const rawCode = c.req.param('code');
  const share = await findShareByCode(c.env.DB, rawCode);
  const check = checkShareAvailability(share);
  if (!check.ok) {
    return c.text(check.error, check.status);
  }
  const s = check.share;
  if (s.type !== 'clipboard') {
    return c.text('该口令对应的是文件合集，不支持纯文本直出。', 400);
  }
  if (s.password_hash) {
    return c.text('该粘贴板设置了二级提取密码，请在网页端打开。', 403);
  }

  const text = (await readShareText(c.env, s)) ?? '';
  c.header('Content-Type', 'text/plain; charset=utf-8');
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Cache-Control', 'no-store');
  return c.body(text);
});
