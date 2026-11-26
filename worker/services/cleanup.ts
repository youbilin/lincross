import { STALE_UPLOAD_TTL_MS } from '../../shared/constants';
import type { CleanupResult, StorageUsage } from '../../shared/types';
import type { Env } from '../types';

export function buildEdgeCacheKey(r2Key: string): Request {
  return new Request(`https://cache.lincross.internal/r2/${encodeURIComponent(r2Key)}`, {
    method: 'GET',
  });
}

export function getEdgeCache(): Cache | null {
  try {
    if (typeof caches !== 'undefined' && 'default' in caches) {
      return (caches as unknown as { default: Cache }).default;
    }
  } catch {
    // Ignore when running outside Workers runtime (e.g., Node tests)
  }
  return null;
}

export async function purgeEdgeCacheKeys(r2Keys: string[]): Promise<void> {
  const cache = getEdgeCache();
  if (!cache || r2Keys.length === 0) return;
  await Promise.allSettled(r2Keys.map((key) => cache.delete(buildEdgeCacheKey(key))));
}

export async function getStorageUsage(
  db: D1Database,
  maxBytes: number,
  ownerRole?: 'admin' | 'guest'
): Promise<StorageUsage> {
  const now = Date.now();
  const row = ownerRole
    ? await db
        .prepare(
          `SELECT
            COALESCE(SUM(total_size_bytes), 0) AS used_bytes,
            COUNT(*) AS active_shares,
            COALESCE(SUM(file_count), 0) AS active_files
           FROM shares
           WHERE owner_role = ? AND status IN ('uploading', 'active') AND expires_at > ?`
        )
        .bind(ownerRole, now)
        .first<{
          used_bytes: number;
          active_shares: number;
          active_files: number;
        }>()
    : await db
        .prepare(
          `SELECT
            COALESCE(SUM(total_size_bytes), 0) AS used_bytes,
            COUNT(*) AS active_shares,
            COALESCE(SUM(file_count), 0) AS active_files
           FROM shares
           WHERE status IN ('uploading', 'active') AND expires_at > ?`
        )
        .bind(now)
        .first<{
          used_bytes: number;
          active_shares: number;
          active_files: number;
        }>();

  const usedBytes = Number(row?.used_bytes ?? 0);
  const activeShares = Number(row?.active_shares ?? 0);
  const activeFiles = Number(row?.active_files ?? 0);
  const percent = maxBytes > 0 ? Math.min(100, Math.round((usedBytes / maxBytes) * 1000) / 10) : 0;

  return {
    usedBytes,
    maxBytes,
    activeShares,
    activeFiles,
    percent,
  };
}

interface CleanableFileRow {
  id: string;
  r2_key: string;
  r2_upload_id: string | null;
  upload_status: string;
  r2_deleted_at: number | null;
}

export async function purgeShareResources(
  env: Env,
  shareId: string
): Promise<{ deletedObjects: number; abortedMultiparts: number; fullyCleaned: boolean }> {
  const now = Date.now();
  const share = await env.DB.prepare('SELECT id, text_r2_key FROM shares WHERE id = ?')
    .bind(shareId)
    .first<{ id: string; text_r2_key: string | null }>();

  if (!share) {
    return { deletedObjects: 0, abortedMultiparts: 0, fullyCleaned: true };
  }

  const filesRes = await env.DB.prepare(
    `SELECT id, r2_key, r2_upload_id, upload_status, r2_deleted_at
     FROM share_files
     WHERE share_id = ? AND r2_deleted_at IS NULL`
  )
    .bind(shareId)
    .all<CleanableFileRow>();

  const files = filesRes.results ?? [];
  let deletedObjects = 0;
  let abortedMultiparts = 0;
  let allSucceeded = true;

  const keysToDelete: string[] = [];
  const fileIdsDeleted: string[] = [];

  for (const file of files) {
    if (file.upload_status === 'pending' && file.r2_upload_id) {
      try {
        const upload = env.BUCKET.resumeMultipartUpload(file.r2_key, file.r2_upload_id);
        await upload.abort();
        abortedMultiparts++;
      } catch {
        // Upload may already be aborted/completed; continue safely
      }
    }
    keysToDelete.push(file.r2_key);
    fileIdsDeleted.push(file.id);
  }

  if (share.text_r2_key) {
    keysToDelete.push(share.text_r2_key);
  }

  if (keysToDelete.length > 0) {
    try {
      await env.BUCKET.delete(keysToDelete);
      deletedObjects += keysToDelete.length;
      await purgeEdgeCacheKeys(keysToDelete);

      if (fileIdsDeleted.length > 0) {
        const placeholders = fileIdsDeleted.map(() => '?').join(', ');
        await env.DB.prepare(
          `UPDATE share_files
           SET r2_deleted_at = ?, upload_status = CASE WHEN upload_status = 'pending' THEN 'aborted' ELSE upload_status END
           WHERE id IN (${placeholders})`
        )
          .bind(now, ...fileIdsDeleted)
          .run();
      }
    } catch {
      allSucceeded = false;
    }
  }

  if (allSucceeded) {
    await env.DB.prepare('UPDATE shares SET cleaned_at = ?, updated_at = ? WHERE id = ?')
      .bind(now, now, shareId)
      .run();
  }

  return { deletedObjects, abortedMultiparts, fullyCleaned: allSucceeded };
}

export async function runScheduledCleanup(env: Env, batchLimit = 50): Promise<CleanupResult> {
  const now = Date.now();
  const staleCutoff = now - STALE_UPLOAD_TTL_MS;

  // 1. Mark expired active shares
  const expRes = await env.DB.prepare(
    `UPDATE shares
     SET status = 'expired', updated_at = ?
     WHERE status = 'active' AND expires_at <= ?`
  )
    .bind(now, now)
    .run();

  // 2. Mark abandoned uploading shares as expired
  const staleRes = await env.DB.prepare(
    `UPDATE shares
     SET status = 'expired', updated_at = ?
     WHERE status = 'uploading' AND (updated_at <= ? OR expires_at <= ?)`
  )
    .bind(now, staleCutoff, now)
    .run();

  // 3. Reclaim R2 storage for expired / deleted shares not yet cleaned
  const pendingClean = await env.DB.prepare(
    `SELECT id
     FROM shares
     WHERE status IN ('expired', 'deleted') AND cleaned_at IS NULL
     ORDER BY expires_at ASC
     LIMIT ?`
  )
    .bind(batchLimit)
    .all<{ id: string }>();

  let sharesCleaned = 0;
  let r2ObjectsDeleted = 0;
  let staleUploadsAborted = Number(staleRes.meta?.changes ?? 0);

  for (const row of pendingClean.results ?? []) {
    const res = await purgeShareResources(env, row.id);
    r2ObjectsDeleted += res.deletedObjects;
    staleUploadsAborted += res.abortedMultiparts;
    if (res.fullyCleaned) {
      sharesCleaned++;
    }
  }

  // 4. Prune expired rate limit entries
  const rlRes = await env.DB.prepare('DELETE FROM rate_limits WHERE window_end <= ?')
    .bind(now)
    .run();

  // 5. Prune old cleaned tombstones (> 7 days) so D1 remains tiny
  const tombstoneCutoff = now - 7 * 24 * 60 * 60 * 1000;
  await env.DB.prepare(
    `DELETE FROM shares
     WHERE status IN ('expired', 'deleted') AND cleaned_at IS NOT NULL AND cleaned_at <= ?`
  )
    .bind(tombstoneCutoff)
    .run();

  return {
    expiredMarked: Number(expRes.meta?.changes ?? 0),
    staleUploadsAborted,
    sharesCleaned,
    r2ObjectsDeleted,
    rateLimitsPruned: Number(rlRes.meta?.changes ?? 0),
  };
}
