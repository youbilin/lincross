import { CODE_ALPHABET, DEFAULT_CODE_LENGTH } from '../../shared/constants';
import type { Env } from '../types';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(input: string): Uint8Array<ArrayBuffer> {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  const binary = atob(padded);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function generateId(byteLength = 12): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

/**
 * Generates an unbiased pickup code using rejection sampling.
 */
export function generateShareCode(length = DEFAULT_CODE_LENGTH): string {
  const alphabetLen = CODE_ALPHABET.length; // 31
  const maxValid = Math.floor(256 / alphabetLen) * alphabetLen;
  let result = '';
  const buf = new Uint8Array(length * 2);

  while (result.length < length) {
    crypto.getRandomValues(buf);
    for (let i = 0; i < buf.length && result.length < length; i++) {
      if (buf[i] < maxValid) {
        result += CODE_ALPHABET[buf[i] % alphabetLen];
      }
    }
  }
  return result;
}

/**
 * Normalizes user-entered codes: trims whitespace, collapses internal spaces,
 * uppercases ASCII letters for case-insensitive matching.
 */
export function normalizeCode(raw: string): string {
  return raw.trim().replace(/\s+/g, '').toUpperCase();
}

export function stripCodeHyphens(raw: string): string {
  return normalizeCode(raw).replace(/-/g, '');
}

export function isValidCustomCode(raw: string): boolean {
  const cleaned = raw.trim();
  if (cleaned.length < 3 || cleaned.length > 32) return false;
  return /^[a-zA-Z0-9_-]+$/.test(cleaned);
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function timingSafeEqual(a: string, b: string): boolean {
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);
  const len = Math.max(aBytes.length, bBytes.length);
  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < len; i++) {
    diff |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0);
  }
  return diff === 0;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations: 100_000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return `pbkdf2$${bytesToBase64Url(salt)}$${bytesToBase64Url(new Uint8Array(derived))}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'pbkdf2') return false;
  const salt = base64UrlToBytes(parts[1]);
  const expected = parts[2];

  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations: 100_000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  const actual = bytesToBase64Url(new Uint8Array(derived));
  return timingSafeEqual(actual, expected);
}

export async function getSigningSecret(env: Env): Promise<string> {
  if (env.AUTH_SECRET && env.AUTH_SECRET.trim().length > 0) {
    return env.AUTH_SECRET.trim();
  }
  if (env.ACCESS_PASSWORD && env.ACCESS_PASSWORD.trim().length > 0) {
    return await sha256Hex(`lincross-derived-secret:${env.ACCESS_PASSWORD}`);
  }
  throw new Error('AUTH_SECRET or ACCESS_PASSWORD must be configured');
}

export async function getPasswordVersion(env: Env, role: 'admin' | 'guest'): Promise<string> {
  const pwd = role === 'admin' ? (env.ACCESS_PASSWORD ?? '') : (env.GUEST_PASSWORD ?? '');
  const hash = await sha256Hex(`lincross-pwd-ver:${role}:${pwd}`);
  return hash.slice(0, 16);
}

async function hmacSign(data: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(data));
  return bytesToBase64Url(new Uint8Array(sig));
}

export interface SiteSessionPayload {
  typ: 'site';
  role: 'admin' | 'guest';
  ver: string;
  exp: number;
}

export interface PickupSessionPayload {
  typ: 'pickup';
  sid: string;
  exp: number;
}

export interface ManageSharePayload {
  typ: 'manage';
  sid: string;
  exp: number;
}

export type TokenPayload = SiteSessionPayload | PickupSessionPayload | ManageSharePayload;

export async function signToken(payload: TokenPayload, secret: string): Promise<string> {
  const body = bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
  const sig = await hmacSign(body, secret);
  return `${body}.${sig}`;
}

export async function verifyToken<T extends TokenPayload>(
  token: string,
  secret: string,
  expectedType: T['typ']
): Promise<T | null> {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expectedSig = await hmacSign(body, secret);
  if (!timingSafeEqual(sig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(decoder.decode(base64UrlToBytes(body))) as T;
    if (parsed.typ !== expectedType) return null;
    if (typeof parsed.exp !== 'number' || parsed.exp <= Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function getClientIpHash(request: Request, secret: string): Promise<string> {
  const ip =
    request.headers.get('CF-Connecting-IP') ??
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ??
    'local';
  const digest = await sha256Hex(`${secret}:ip:${ip}`);
  return digest.slice(0, 24);
}
