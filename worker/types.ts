import type { PublicConfig } from '../shared/types';
import {
  MULTIPART_CHUNK_SIZE,
  MULTIPART_THRESHOLD_BYTES,
} from '../shared/constants';

export interface Env {
  DB: D1Database;
  BUCKET: R2Bucket;
  ACCESS_PASSWORD?: string;
  GUEST_PASSWORD?: string;
  AUTH_SECRET?: string;
  MAX_TOTAL_STORAGE_MB?: string;
  MAX_FILE_SIZE_MB?: string;
  MAX_BUNDLE_SIZE_MB?: string;
  MAX_FILES_PER_SHARE?: string;
  DEFAULT_EXPIRE_HOURS?: string;
  MAX_EXPIRE_HOURS?: string;
  AUTH_COOKIE_DAYS?: string;
}

export interface RuntimeConfig extends PublicConfig {
  authCookieDays: number;
}

function parsePositiveNumber(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function getRuntimeConfig(env: Env): RuntimeConfig {
  const maxTotalMb = parsePositiveNumber(env.MAX_TOTAL_STORAGE_MB, 2048);
  const maxFileMb = parsePositiveNumber(env.MAX_FILE_SIZE_MB, 100);
  const maxBundleMb = parsePositiveNumber(env.MAX_BUNDLE_SIZE_MB, 200);
  const maxFilesPerShare = Math.floor(parsePositiveNumber(env.MAX_FILES_PER_SHARE, 20));
  const defaultExpireHours = parsePositiveNumber(env.DEFAULT_EXPIRE_HOURS, 12);
  const maxExpireHours = parsePositiveNumber(env.MAX_EXPIRE_HOURS, 72);
  const authCookieDays = parsePositiveNumber(env.AUTH_COOKIE_DAYS, 30);

  return {
    maxTotalStorageBytes: Math.round(maxTotalMb * 1024 * 1024),
    maxFileSizeBytes: Math.round(maxFileMb * 1024 * 1024),
    maxBundleSizeBytes: Math.round(maxBundleMb * 1024 * 1024),
    maxFilesPerShare,
    defaultExpireMinutes: Math.round(defaultExpireHours * 60),
    maxExpireMinutes: Math.round(maxExpireHours * 60),
    multipartThresholdBytes: MULTIPART_THRESHOLD_BYTES,
    multipartChunkSize: MULTIPART_CHUNK_SIZE,
    authCookieDays,
  };
}
