import type { ShareFileDTO, ShareSummaryDTO, ShareType, TextFormat, UploadMode, UserRole } from '../../shared/types';

export interface ShareRow {
  id: string;
  code: string;
  owner_role?: UserRole;
  type: ShareType;
  title: string | null;
  text_content: string | null;
  text_r2_key: string | null;
  text_format: TextFormat;
  editable: number;
  password_hash: string | null;
  max_downloads: number | null;
  download_count: number;
  total_size_bytes: number;
  file_count: number;
  status: string;
  expires_at: number;
  created_at: number;
  updated_at: number;
  cleaned_at: number | null;
}

export interface ShareFileRow {
  id: string;
  share_id: string;
  r2_key: string;
  filename: string;
  content_type: string;
  size_bytes: number;
  sort_order: number;
  upload_mode: UploadMode;
  r2_upload_id: string | null;
  upload_status: 'pending' | 'completed' | 'aborted';
  r2_deleted_at: number | null;
  created_at: number;
}

const SAFE_INLINE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
  'image/avif',
  'image/bmp',
  'application/pdf',
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/json',
  'audio/mpeg',
  'audio/wav',
  'audio/ogg',
  'audio/mp4',
  'audio/webm',
  'video/mp4',
  'video/webm',
  'video/ogg',
]);

const TEXT_EXTENSIONS = new Set([
  'txt', 'md', 'markdown', 'json', 'yaml', 'yml', 'toml', 'ini', 'conf', 'env', 'log', 'csv',
  'ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'py', 'go', 'rs', 'java', 'c', 'cpp', 'h', 'hpp',
  'cs', 'rb', 'php', 'sh', 'bash', 'zsh', 'ps1', 'sql', 'css', 'scss', 'less', 'xml', 'dockerfile',
]);

export function isInlinePreviewable(contentType: string, filename: string): boolean {
  const normalized = contentType.split(';')[0].trim().toLowerCase();
  if (normalized === 'image/svg+xml' || normalized === 'text/html' || normalized === 'application/xhtml+xml') {
    return false;
  }
  if (SAFE_INLINE_TYPES.has(normalized)) {
    return true;
  }
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  return TEXT_EXTENSIONS.has(ext);
}

export function isTextLikeFile(contentType: string, filename: string): boolean {
  const normalized = contentType.split(';')[0].trim().toLowerCase();
  if (
    normalized === 'text/plain' ||
    normalized === 'text/markdown' ||
    normalized === 'text/csv' ||
    normalized === 'application/json'
  ) {
    return true;
  }
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  return TEXT_EXTENSIONS.has(ext);
}

export function sanitizeFilename(raw: string): string {
  const base = raw
    .replace(/[\r\n\0]/g, '')
    .replace(/[\\/]+/g, '_')
    .trim();
  if (!base) return 'unnamed-file';
  return base.slice(0, 200);
}

export function toShareSummaryDTO(row: ShareRow): ShareSummaryDTO {
  const preview =
    row.text_content && row.text_content.length > 0
      ? row.text_content.slice(0, 140)
      : row.text_r2_key
        ? '(长文本内容)'
        : null;

  return {
    id: row.id,
    code: row.code,
    ownerRole: row.owner_role === 'guest' ? 'guest' : 'admin',
    type: row.type,
    title: row.title,
    textPreview: preview,
    textFormat: row.text_format,
    editable: row.editable === 1,
    hasPassword: Boolean(row.password_hash),
    maxDownloads: row.max_downloads,
    downloadCount: row.download_count,
    totalSizeBytes: row.total_size_bytes,
    fileCount: row.file_count,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toShareFileDTO(row: ShareFileRow): ShareFileDTO {
  return {
    id: row.id,
    filename: row.filename,
    contentType: row.content_type,
    sizeBytes: row.size_bytes,
    sortOrder: row.sort_order,
    uploadMode: row.upload_mode,
    uploadStatus: row.upload_status,
    previewable: isInlinePreviewable(row.content_type, row.filename),
  };
}
