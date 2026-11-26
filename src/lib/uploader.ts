import { MULTIPART_CHUNK_SIZE, MULTIPART_CONCURRENCY } from '../../shared/constants';
import type { ShareFileDTO } from '../../shared/types';
import { api } from './api';

export interface FileUploadTask {
  localId: string;
  file: File;
  serverFile: ShareFileDTO;
}

export interface UploadProgressSnapshot {
  totalBytes: number;
  uploadedBytes: number;
  speedBps: number;
  etaSeconds: number;
  fileProgress: Record<string, { uploaded: number; total: number; status: 'queued' | 'uploading' | 'done' | 'error' }>;
}

function putBlobWithProgress(
  url: string,
  blob: Blob,
  contentType: string,
  onProgress: (loaded: number) => void,
  signal: AbortSignal
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('上传已取消', 'AbortError'));
      return;
    }

    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url, true);
    xhr.withCredentials = true;
    xhr.setRequestHeader('Content-Type', contentType || 'application/octet-stream');

    const onAbort = () => {
      xhr.abort();
      reject(new DOMException('上传已取消', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) {
        onProgress(ev.loaded);
      }
    };

    xhr.onload = () => {
      signal.removeEventListener('abort', onAbort);
      let json: Record<string, unknown> = {};
      try {
        json = JSON.parse(xhr.responseText) as Record<string, unknown>;
      } catch {
        // non-json response
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(blob.size);
        resolve(json);
      } else {
        reject(new Error(typeof json.error === 'string' ? json.error : `上传分片失败 (${xhr.status})`));
      }
    };

    xhr.onerror = () => {
      signal.removeEventListener('abort', onAbort);
      reject(new Error('网络连接中断，上传失败'));
    };

    xhr.send(blob);
  });
}

async function withRetries<T>(fn: () => Promise<T>, maxAttempts: number, signal: AbortSignal): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (signal.aborted) {
      throw new DOMException('上传已取消', 'AbortError');
    }
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 400 * attempt));
      }
    }
  }
  throw lastErr;
}

export async function uploadBundleFiles(
  tasks: FileUploadTask[],
  onSnapshot: (snapshot: UploadProgressSnapshot) => void,
  signal: AbortSignal
): Promise<void> {
  const totalBytes = tasks.reduce((acc, t) => acc + t.file.size, 0);
  const fileProgress: UploadProgressSnapshot['fileProgress'] = {};
  for (const t of tasks) {
    fileProgress[t.localId] = {
      uploaded: 0,
      total: t.file.size,
      status: 'queued',
    };
  }

  const startedAt = performance.now();
  let lastEmit = 0;

  const emit = (force = false) => {
    const now = performance.now();
    if (!force && now - lastEmit < 60) return;
    lastEmit = now;

    let uploadedBytes = 0;
    for (const k of Object.keys(fileProgress)) {
      uploadedBytes += fileProgress[k].uploaded;
    }

    const elapsedSec = Math.max(0.15, (now - startedAt) / 1000);
    const speedBps = uploadedBytes / elapsedSec;
    const remaining = Math.max(0, totalBytes - uploadedBytes);
    const etaSeconds = speedBps > 0 ? remaining / speedBps : 0;

    onSnapshot({
      totalBytes,
      uploadedBytes,
      speedBps,
      etaSeconds,
      fileProgress: { ...fileProgress },
    });
  };

  emit(true);

  for (const task of tasks) {
    if (signal.aborted) {
      throw new DOMException('上传已取消', 'AbortError');
    }
    fileProgress[task.localId] = {
      ...fileProgress[task.localId],
      status: 'uploading',
    };
    emit(true);

    try {
      if (task.serverFile.uploadMode === 'direct') {
        await withRetries(
          () =>
            putBlobWithProgress(
              `/api/uploads/${encodeURIComponent(task.serverFile.id)}/direct`,
              task.file,
              task.file.type || 'application/octet-stream',
              (loaded) => {
                fileProgress[task.localId].uploaded = Math.min(task.file.size, loaded);
                emit(false);
              },
              signal
            ),
          3,
          signal
        );
      } else {
        const init = await api.initMultipart(task.serverFile.id);
        const chunkSize = init.chunkSize || MULTIPART_CHUNK_SIZE;
        const totalParts = Math.max(1, Math.ceil(task.file.size / chunkSize));
        const partLoaded = new Array<number>(totalParts).fill(0);
        const completedParts: Array<{ partNumber: number; etag: string }> = [];

        const updatePartProgress = (idx: number, loaded: number) => {
          partLoaded[idx] = loaded;
          let sum = 0;
          for (let i = 0; i < partLoaded.length; i++) sum += partLoaded[i];
          fileProgress[task.localId].uploaded = Math.min(task.file.size, sum);
          emit(false);
        };

        let nextIndex = 0;
        const worker = async () => {
          while (nextIndex < totalParts) {
            const current = nextIndex++;
            const partNumber = current + 1;
            const start = current * chunkSize;
            const end = Math.min(task.file.size, start + chunkSize);
            const slice = task.file.slice(start, end);

            const res = await withRetries(
              () =>
                putBlobWithProgress(
                  `/api/uploads/${encodeURIComponent(task.serverFile.id)}/multipart/part/${partNumber}?uploadId=${encodeURIComponent(init.uploadId)}`,
                  slice,
                  'application/octet-stream',
                  (loaded) => updatePartProgress(current, loaded),
                  signal
                ),
              3,
              signal
            );

            completedParts.push({
              partNumber,
              etag: String(res.etag),
            });
          }
        };

        try {
          const workers = Array.from(
            { length: Math.min(MULTIPART_CONCURRENCY, totalParts) },
            () => worker()
          );
          await Promise.all(workers);
          await api.completeMultipart(task.serverFile.id, init.uploadId, completedParts);
        } catch (err) {
          if (signal.aborted) {
            void api.abortMultipart(task.serverFile.id).catch(() => {});
          }
          throw err;
        }
      }

      fileProgress[task.localId] = {
        uploaded: task.file.size,
        total: task.file.size,
        status: 'done',
      };
      emit(true);
    } catch (err) {
      fileProgress[task.localId] = {
        ...fileProgress[task.localId],
        status: 'error',
      };
      emit(true);
      throw err;
    }
  }
}
