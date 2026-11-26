import { Hono } from 'hono';
import { z } from 'zod';
import type { UserRole } from '../../shared/types';
import {
  buildAuthCookieHeader,
  buildClearCookieHeader,
  getAuthenticatedRole,
  type AppVariables,
} from '../middleware/auth';
import { getStorageUsage } from '../services/cleanup';
import {
  getClientIpHash,
  getPasswordVersion,
  getSigningSecret,
  signToken,
  timingSafeEqual,
} from '../services/crypto';
import { checkRateLimit } from '../services/rateLimit';
import { getRuntimeConfig, type Env } from '../types';

const loginSchema = z.object({
  password: z.string().min(1, '请输入访问密码').max(256),
});

export const authRoutes = new Hono<{ Bindings: Env; Variables: AppVariables }>();

function buildPublicConfig(env: Env) {
  const cfg = getRuntimeConfig(env);
  return {
    maxTotalStorageBytes: cfg.maxTotalStorageBytes,
    maxFileSizeBytes: cfg.maxFileSizeBytes,
    maxBundleSizeBytes: cfg.maxBundleSizeBytes,
    maxFilesPerShare: cfg.maxFilesPerShare,
    defaultExpireMinutes: cfg.defaultExpireMinutes,
    maxExpireMinutes: cfg.maxExpireMinutes,
    multipartThresholdBytes: cfg.multipartThresholdBytes,
    multipartChunkSize: cfg.multipartChunkSize,
  };
}

authRoutes.get('/status', async (c) => {
  const configured = Boolean(c.env.ACCESS_PASSWORD && c.env.ACCESS_PASSWORD.trim().length > 0);
  if (!configured) {
    return c.json({
      authenticated: false,
      configured: false,
    });
  }

  const role = await getAuthenticatedRole(c.req.raw, c.env);
  if (!role) {
    return c.json({
      authenticated: false,
      configured: true,
    });
  }

  const cfg = getRuntimeConfig(c.env);
  const storage = await getStorageUsage(
    c.env.DB,
    cfg.maxTotalStorageBytes,
    role === 'guest' ? 'guest' : undefined
  );

  return c.json({
    authenticated: true,
    configured: true,
    role,
    config: buildPublicConfig(c.env),
    storage,
  });
});

authRoutes.post('/login', async (c) => {
  const adminPassword = c.env.ACCESS_PASSWORD?.trim();
  const guestPassword = c.env.GUEST_PASSWORD?.trim();
  if (!adminPassword) {
    return c.json(
      {
        error: '服务端未配置 ACCESS_PASSWORD 密钥。',
        code: 'AUTH_NOT_CONFIGURED',
      },
      503
    );
  }

  const secret = await getSigningSecret(c.env);
  const ipHash = await getClientIpHash(c.req.raw, secret);
  const rl = await checkRateLimit(c.env.DB, `auth:${ipHash}`, 10, 5 * 60 * 1000);
  if (!rl.allowed) {
    return c.json(
      {
        error: `尝试次数过多，请 ${rl.retryAfterSeconds} 秒后再试。`,
        code: 'RATE_LIMITED',
      },
      429
    );
  }

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: '请求格式错误。' }, 400);
  }

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? '请输入有效密码。' }, 400);
  }

  const inputPwd = parsed.data.password;
  let matchedRole: UserRole | null = null;
  if (timingSafeEqual(inputPwd, adminPassword)) {
    matchedRole = 'admin';
  } else if (guestPassword && timingSafeEqual(inputPwd, guestPassword)) {
    matchedRole = 'guest';
  }

  if (!matchedRole) {
    return c.json({ error: '密码错误，请重试。', code: 'INVALID_PASSWORD' }, 401);
  }

  const cfg = getRuntimeConfig(c.env);
  const maxAgeSeconds = Math.round(cfg.authCookieDays * 24 * 60 * 60);
  const ver = await getPasswordVersion(c.env, matchedRole);
  const token = await signToken(
    {
      typ: 'site',
      role: matchedRole,
      ver,
      exp: Date.now() + maxAgeSeconds * 1000,
    },
    secret
  );

  const storage = await getStorageUsage(
    c.env.DB,
    cfg.maxTotalStorageBytes,
    matchedRole === 'guest' ? 'guest' : undefined
  );

  c.header('Set-Cookie', buildAuthCookieHeader(token, maxAgeSeconds, c.req.url));
  return c.json({
    authenticated: true,
    configured: true,
    role: matchedRole,
    config: buildPublicConfig(c.env),
    storage,
  });
});

authRoutes.post('/logout', (c) => {
  c.header('Set-Cookie', buildClearCookieHeader(c.req.url));
  return c.json({ ok: true });
});
