export type ShareType = 'files' | 'clipboard';
export type TextFormat = 'plain' | 'markdown' | 'code';
export type ShareStatus = 'uploading' | 'active' | 'expired' | 'deleted';
export type UploadMode = 'direct' | 'multipart';
export type UserRole = 'admin' | 'guest';

export interface PublicConfig {
  maxTotalStorageBytes: number;
  maxFileSizeBytes: number;
  maxBundleSizeBytes: number;
  maxFilesPerShare: number;
  defaultExpireMinutes: number;
  maxExpireMinutes: number;
  multipartThresholdBytes: number;
  multipartChunkSize: number;
}

export interface StorageUsage {
  usedBytes: number;
  maxBytes: number;
  activeShares: number;
  activeFiles: number;
  percent: number;
}

export interface AuthStatusResponse {
  authenticated: boolean;
  configured: boolean;
  role?: UserRole;
  config?: PublicConfig;
  storage?: StorageUsage;
}

export interface ShareFileDTO {
  id: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  sortOrder: number;
  uploadMode: UploadMode;
  uploadStatus: 'pending' | 'completed' | 'aborted';
  previewable: boolean;
}

export interface ShareSummaryDTO {
  id: string;
  code: string;
  ownerRole: UserRole;
  type: ShareType;
  title: string | null;
  textPreview: string | null;
  textFormat: TextFormat;
  editable: boolean;
  hasPassword: boolean;
  maxDownloads: number | null;
  downloadCount: number;
  totalSizeBytes: number;
  fileCount: number;
  expiresAt: number;
  createdAt: number;
  updatedAt: number;
}

export interface CreateFileInput {
  filename: string;
  contentType: string;
  sizeBytes: number;
}

export interface CreateShareRequest {
  type: ShareType;
  title?: string;
  customCode?: string;
  password?: string;
  expireMinutes: number;
  maxDownloads: number | null;
  // Clipboard fields
  textContent?: string;
  textFormat?: TextFormat;
  editable?: boolean;
  // File bundle fields
  files?: CreateFileInput[];
}

export interface CreateShareResponse {
  share: ShareSummaryDTO;
  files: ShareFileDTO[];
  manageToken: string;
  storage?: StorageUsage;
}

export interface PickupMetaResponse {
  code: string;
  type: ShareType;
  title: string | null;
  hasPassword: boolean;
  fileCount: number;
  totalSizeBytes: number;
  maxDownloads: number | null;
  downloadCount: number;
  expiresAt: number;
  createdAt: number;
}

export interface PickupUnlockResponse {
  sessionToken: string;
  sessionExpiresAt: number;
  share: ShareSummaryDTO;
  textContent: string | null;
  files: ShareFileDTO[];
}

export interface CleanupResult {
  expiredMarked: number;
  staleUploadsAborted: number;
  sharesCleaned: number;
  r2ObjectsDeleted: number;
  rateLimitsPruned: number;
}
