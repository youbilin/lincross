import type { Context, Next } from 'hono';
import { AUTH_COOKIE_NAME } from '../../shared/constants';
import type { UserRole } from '../../shared/types';
import {
  getPasswordVersion,
  getSigningSecret,
  verifyToken,
  type SiteSessionPayload,
} from '../services/crypto';
import type { Env } from '../types';

export type AppVariables = {
  userRole: UserRole;
};

export function parseCookie(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export async function getAuthenticatedRole(
  request: Request,
  env: Env
): Promise<UserRole | null> {
  if (!env.ACCESS_PASSWORD || env.ACCESS_PASSWORD.trim().length === 0) {
    return null;
  }
  const token = parseCookie(request.headers.get('Cookie') ?? undefined, AUTH_COOKIE_NAME);
  if (!token) return null;

  try {
    const secret = await getSigningSecret(env);
    const payload = await verifyToken<SiteSessionPayload>(token, secret, 'site');
    if (!payload) return null;

    const role: UserRole = payload.role === 'guest' ? 'guest' : 'admin';
    if (role === 'guest' && (!env.GUEST_PASSWORD || env.GUEST_PASSWORD.trim().length === 0)) {
      return null;
    }

    const currentVer = await getPasswordVersion(env, role);
    return payload.ver === currentVer ? role : null;
  } catch {
    return null;
  }
}

export function buildAuthCookieHeader(
  token: string,
  maxAgeSeconds: number,
  requestUrl: string
): string {
  const isHttps = requestUrl.startsWith('https://');
  const attrs = [
    `${AUTH_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isHttps) {
    attrs.push('Secure');
  }
  return attrs.join('; ');
}

export function buildClearCookieHeader(requestUrl: string): string {
  const isHttps = requestUrl.startsWith('https://');
  const attrs = [
    `${AUTH_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (isHttps) {
    attrs.push('Secure');
  }
  return attrs.join('; ');
}

export async function requireSiteAuth(
  c: Context<{ Bindings: Env; Variables: AppVariables }>,
  next: Next
): Promise<Response | void> {
  if (!c.env.ACCESS_PASSWORD || c.env.ACCESS_PASSWORD.trim().length === 0) {
    return c.json(
      {
        error: '服务端未配置 ACCESS_PASSWORD 密钥。',
        code: 'AUTH_NOT_CONFIGURED',
      },
      503
    );
  }

  const role = await getAuthenticatedRole(c.req.raw, c.env);
  if (!role) {
    return c.json(
      {
        error: '访问受限，请先输入访问密码解锁设备。',
        code: 'UNAUTHORIZED',
      },
      401
    );
  }

  c.set('userRole', role);
  await next();
}

export async function requireAdminAuth(
  c: Context<{ Bindings: Env; Variables: AppVariables }>,
  next: Next
): Promise<Response | void> {
  if (c.get('userRole') !== 'admin') {
    return c.json(
      {
        error: '此功能仅限管理员使用。',
        code: 'FORBIDDEN',
      },
      403
    );
  }
  await next();
}
