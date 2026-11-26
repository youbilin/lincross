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
import { extractCodeFromText, formatBytes, formatCodeDisplay } from '../src/lib/format';

describe('crypto & code utilities', () => {
  it('generates ambiguity-free 6-char codes', () => {
    for (let i = 0; i < 40; i++) {
      const code = generateShareCode(6);
      expect(code).toHaveLength(6);
      expect(code).not.toMatch(/[0O1IL]/);
    }
  });

  it('normalizes and strips hyphens consistently', () => {
    expect(normalizeCode('  k7m-9p2 ')).toBe('K7M-9P2');
    expect(stripCodeHyphens('k7m-9p2')).toBe('K7M9P2');
    expect(isValidCustomCode('team-docs_01')).toBe(true);
    expect(isValidCustomCode('ab')).toBe(false);
    expect(isValidCustomCode('bad code!')).toBe(false);
  });

  it('hashes and verifies PBKDF2 passwords safely', async () => {
    const hash = await hashPassword('secret-123');
    expect(hash.startsWith('pbkdf2$')).toBe(true);
    expect(await verifyPassword('secret-123', hash)).toBe(true);
    expect(await verifyPassword('wrong-pwd', hash)).toBe(false);
  });

  it('signs and verifies HMAC tokens with expiration and type checks', async () => {
    const secret = 'unit-test-secret';
    const valid = await signToken(
      { typ: 'site', role: 'admin', ver: 'v1', exp: Date.now() + 60_000 },
      secret
    );
    const verified = await verifyToken(valid, secret, 'site');
    expect(verified?.ver).toBe('v1');
    expect(verified?.role).toBe('admin');
    expect(await verifyToken(valid, secret, 'pickup')).toBeNull();
    expect(await verifyToken(valid, 'wrong-secret', 'site')).toBeNull();

    const expired = await signToken(
      { typ: 'pickup', sid: 's1', exp: Date.now() - 1000 },
      secret
    );
    expect(await verifyToken(expired, secret, 'pickup')).toBeNull();
  });

  it('performs constant-time string comparison', () => {
    expect(timingSafeEqual('abc123', 'abc123')).toBe(true);
    expect(timingSafeEqual('abc123', 'abc124')).toBe(false);
    expect(timingSafeEqual('abc', 'abcd')).toBe(false);
  });
});

describe('serializers & safety helpers', () => {
  it('blocks inline rendering of HTML and SVG to prevent XSS', () => {
    expect(isInlinePreviewable('text/html', 'index.html')).toBe(false);
    expect(isInlinePreviewable('image/svg+xml', 'icon.svg')).toBe(false);
    expect(isInlinePreviewable('image/png', 'photo.png')).toBe(true);
    expect(isInlinePreviewable('application/pdf', 'doc.pdf')).toBe(true);
    expect(isInlinePreviewable('application/octet-stream', 'main.ts')).toBe(true);
  });

  it('sanitizes filenames against path traversal and CRLF injection', () => {
    expect(sanitizeFilename('../../evil\r\n.txt')).toBe('.._.._evil.txt');
    expect(sanitizeFilename('   ')).toBe('unnamed-file');
  });

  it('extracts pickup codes from URLs and formats nicely', () => {
    expect(extractCodeFromText('https://share.example.com/s/K7M9P2')).toBe('K7M9P2');
    expect(extractCodeFromText('  k7m-9p2  ')).toBe('k7m-9p2');
    expect(formatCodeDisplay('k7m9p2')).toBe('K7M-9P2');
    expect(formatBytes(1024 * 1024 * 12.5)).toBe('12.5 MB');
  });
});
