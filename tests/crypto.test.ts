import { describe, expect, it } from 'vitest';
import {
  generateShareCode,
  hashPassword,
  isValidCustomCode,
  normalizeCode,
  signToken,
  stripCodeHyphens,
  timingSafeEqual,
  verifyPassword,
  verifyToken,
} from '../worker/services/crypto';
import { isInlinePreviewable, sanitizeFilename } from '../worker/services/serializers';

describe('crypto & share helpers', () => {
  it('generates ambiguity-free 6-char share codes', () => {
    for (let i = 0; i < 100; i++) {
      const code = generateShareCode(6);
      expect(code).toHaveLength(6);
      expect(code).not.toMatch(/[0O1IL]/);
    }
  });

  it('normalizes and strips hyphens consistently', () => {
    expect(normalizeCode('  k7m-9p2 ')).toBe('K7M-9P2');
    expect(stripCodeHyphens('k7m-9p2')).toBe('K7M9P2');
    expect(isValidCustomCode('design_v2-final')).toBe(true);
    expect(isValidCustomCode('ab')).toBe(false);
    expect(isValidCustomCode('bad code!')).toBe(false);
  });

  it('hashes and verifies secondary passwords with PBKDF2', async () => {
    const hashed = await hashPassword('s3cr3t-pass');
    expect(hashed.startsWith('pbkdf2$')).toBe(true);
    expect(await verifyPassword('s3cr3t-pass', hashed)).toBe(true);
    expect(await verifyPassword('wrong-pass', hashed)).toBe(false);
  });

  it('signs and verifies HMAC tokens and rejects expired or tampered tokens', async () => {
    const secret = 'unit-test-secret';
    const validToken = await signToken(
      { typ: 'site', role: 'guest', ver: 'v1', exp: Date.now() + 60_000 },
      secret
    );
    const verified = await verifyToken(validToken, secret, 'site');
    expect(verified).not.toBeNull();
    expect(verified?.typ).toBe('site');
    expect(verified?.role).toBe('guest');

    // Wrong expected type
    expect(await verifyToken(validToken, secret, 'pickup')).toBeNull();

    // Tampered token
    expect(await verifyToken(`${validToken}x`, secret, 'site')).toBeNull();

    // Expired token
    const expiredToken = await signToken(
      { typ: 'pickup', sid: 'share-1', exp: Date.now() - 1000 },
      secret
    );
    expect(await verifyToken(expiredToken, secret, 'pickup')).toBeNull();
  });

  it('compares strings in constant time', () => {
    expect(timingSafeEqual('abc123', 'abc123')).toBe(true);
    expect(timingSafeEqual('abc123', 'abc124')).toBe(false);
    expect(timingSafeEqual('abc', 'abcd')).toBe(false);
  });

  it('blocks XSS-prone mime types from inline preview and sanitizes filenames', () => {
    expect(isInlinePreviewable('image/png', 'photo.png')).toBe(true);
    expect(isInlinePreviewable('application/pdf', 'doc.pdf')).toBe(true);
    expect(isInlinePreviewable('text/html', 'evil.html')).toBe(false);
    expect(isInlinePreviewable('image/svg+xml', 'evil.svg')).toBe(false);
    expect(sanitizeFilename('../../etc/passwd\r\n')).toBe('.._.._etc_passwd');
  });
});
