export const MULTIPART_THRESHOLD_BYTES = 8 * 1024 * 1024; // 8 MiB
export const MULTIPART_CHUNK_SIZE = 8 * 1024 * 1024; // 8 MiB (R2 min is 5 MiB)
export const MULTIPART_CONCURRENCY = 3;
export const MAX_INLINE_TEXT_BYTES = 512 * 1024; // 512 KiB stored in D1
export const MAX_CLIPBOARD_BYTES = 5 * 1024 * 1024; // 5 MiB max clipboard text

// 32 ambiguity-free characters (omits 0, O, 1, I, L)
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const DEFAULT_CODE_LENGTH = 6;

export const AUTH_COOKIE_NAME = 'lincross_session';
export const PICKUP_SESSION_TTL_MS = 60 * 60 * 1000; // 1 hour max per pickup session
export const STALE_UPLOAD_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours before orphan upload abort

export interface ExpireOption {
  label: string;
  shortLabel: string;
  minutes: number;
}

export const EXPIRE_OPTIONS: ExpireOption[] = [
  { label: '10 分钟', shortLabel: '10分钟', minutes: 10 },
  { label: '1 小时', shortLabel: '1小时', minutes: 60 },
  { label: '6 小时', shortLabel: '6小时', minutes: 360 },
  { label: '12 小时', shortLabel: '12小时', minutes: 720 },
  { label: '24 小时', shortLabel: '24小时', minutes: 1440 },
  { label: '3 天', shortLabel: '3天', minutes: 4320 },
];

export interface DownloadLimitOption {
  label: string;
  value: number | null;
}

export const DOWNLOAD_LIMIT_OPTIONS: DownloadLimitOption[] = [
  { label: '不限次数', value: null },
  { label: '1 次（阅后即焚）', value: 1 },
  { label: '5 次', value: 5 },
  { label: '10 次', value: 10 },
];
