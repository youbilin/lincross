import type {
  AuthStatusResponse,
  CleanupResult,
  CreateShareRequest,
  CreateShareResponse,
  PickupMetaResponse,
  PickupUnlockResponse,
  ShareSummaryDTO,
  StorageUsage,
  TextFormat,
} from '../../shared/types';

export class ApiError extends Error {
  status: number;
  code?: string;
  storage?: StorageUsage;

  constructor(message: string, status: number, code?: string, storage?: StorageUsage) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.storage = storage;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...init,
    headers: {
      ...(init?.body && !(init.body instanceof Blob) ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;

  if (!res.ok) {
    throw new ApiError(
      typeof data.error === 'string' ? data.error : `请求失败 (${res.status})`,
      res.status,
      typeof data.code === 'string' ? data.code : undefined,
      data.storage as StorageUsage | undefined
    );
  }

  return data as T;
}

export const api = {
  getAuthStatus(): Promise<AuthStatusResponse> {
    return requestJson<AuthStatusResponse>('/api/auth/status');
  },

  login(password: string): Promise<AuthStatusResponse> {
    return requestJson<AuthStatusResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    });
  },

  logout(): Promise<{ ok: boolean }> {
    return requestJson<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
  },

  listShares(scope: 'mine' | 'all' = 'mine'): Promise<{ shares: ShareSummaryDTO[]; storage: StorageUsage }> {
    const query = scope === 'all' ? '?scope=all' : '';
    return requestJson<{ shares: ShareSummaryDTO[]; storage: StorageUsage }>(`/api/shares${query}`);
  },

  createShare(payload: CreateShareRequest): Promise<CreateShareResponse> {
    return requestJson<CreateShareResponse>('/api/shares', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  finalizeShare(shareId: string): Promise<{ share: ShareSummaryDTO; storage?: StorageUsage }> {
    return requestJson<{ share: ShareSummaryDTO; storage?: StorageUsage }>(
      `/api/shares/${encodeURIComponent(shareId)}/finalize`,
      { method: 'POST' }
    );
  },

  deleteShare(shareId: string, manageToken?: string): Promise<{ ok: boolean; storage?: StorageUsage }> {
    return requestJson<{ ok: boolean; storage?: StorageUsage }>(
      `/api/shares/${encodeURIComponent(shareId)}`,
      {
        method: 'DELETE',
        headers: manageToken ? { 'X-Manage-Token': manageToken } : undefined,
      }
    );
  },

  cleanupExpired(): Promise<{ result: CleanupResult; storage: StorageUsage }> {
    return requestJson<{ result: CleanupResult; storage: StorageUsage }>(
      '/api/shares/cleanup-expired',
      { method: 'POST' }
    );
  },

  initMultipart(fileId: string): Promise<{ fileId: string; uploadId: string; chunkSize: number }> {
    return requestJson(`/api/uploads/${encodeURIComponent(fileId)}/multipart/init`, {
      method: 'POST',
    });
  },

  completeMultipart(
    fileId: string,
    uploadId: string,
    parts: Array<{ partNumber: number; etag: string }>
  ): Promise<{ ok: boolean; fileId: string; sizeBytes: number }> {
    return requestJson(`/api/uploads/${encodeURIComponent(fileId)}/multipart/complete`, {
      method: 'POST',
      body: JSON.stringify({ uploadId, parts }),
    });
  },

  abortMultipart(fileId: string): Promise<{ ok: boolean }> {
    return requestJson(`/api/uploads/${encodeURIComponent(fileId)}/multipart`, {
      method: 'DELETE',
    });
  },

  getPickupMeta(code: string): Promise<PickupMetaResponse> {
    return requestJson<PickupMetaResponse>(
      `/api/pickup/${encodeURIComponent(code)}/meta`
    );
  },

  unlockPickup(
    code: string,
    options?: { password?: string; existingSessionToken?: string }
  ): Promise<PickupUnlockResponse> {
    return requestJson<PickupUnlockResponse>(
      `/api/pickup/${encodeURIComponent(code)}/unlock`,
      {
        method: 'POST',
        body: JSON.stringify(options ?? {}),
      }
    );
  },

  updateClipboard(
    code: string,
    payload: { sessionToken: string; textContent: string; textFormat?: TextFormat }
  ): Promise<{ ok: boolean; share: ShareSummaryDTO; textContent: string }> {
    return requestJson(`/api/pickup/${encodeURIComponent(code)}/clipboard`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  buildFileUrl(fileId: string, sessionToken: string, inline = false): string {
    const params = new URLSearchParams({ token: sessionToken });
    if (inline) params.set('inline', '1');
    return `/api/files/${encodeURIComponent(fileId)}?${params.toString()}`;
  },
};
