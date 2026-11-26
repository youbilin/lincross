import { zip } from 'fflate';
import type { ShareFileDTO } from '../../shared/types';
import { api } from './api';

export interface ZipProgress {
  completedFiles: number;
  totalFiles: number;
  loadedBytes: number;
  totalBytes: number;
  stage: 'fetching' | 'packing';
}

function deduplicateName(name: string, used: Set<string>): string {
  if (!used.has(name)) {
    used.add(name);
    return name;
  }
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  let idx = 2;
  while (used.has(`${stem} (${idx})${ext}`)) {
    idx++;
  }
  const next = `${stem} (${idx})${ext}`;
  used.add(next);
  return next;
}

export async function downloadFilesAsZip(
  files: ShareFileDTO[],
  sessionToken: string,
  archiveName: string,
  onProgress?: (p: ZipProgress) => void
): Promise<void> {
  const totalBytes = files.reduce((s, f) => s + f.sizeBytes, 0);
  let loadedBytes = 0;
  let completedFiles = 0;
  const entries: Record<string, Uint8Array> = {};
  const usedNames = new Set<string>();

  for (const file of files) {
    const url = api.buildFileUrl(file.id, sessionToken, false);
    const res = await fetch(url, { credentials: 'same-origin' });
    if (!res.ok) {
      throw new Error(`下载「${file.filename}」失败 (${res.status})`);
    }
    const buf = new Uint8Array(await res.arrayBuffer());
    const safeName = deduplicateName(file.filename, usedNames);
    entries[safeName] = buf;
    loadedBytes += buf.byteLength;
    completedFiles++;
    onProgress?.({
      completedFiles,
      totalFiles: files.length,
      loadedBytes,
      totalBytes,
      stage: 'fetching',
    });
  }

  onProgress?.({
    completedFiles,
    totalFiles: files.length,
    loadedBytes: totalBytes,
    totalBytes,
    stage: 'packing',
  });

  const zipped = await new Promise<Uint8Array>((resolve, reject) => {
    zip(entries, { level: 0 }, (err, data) => {
      if (err) reject(err);
      else resolve(data);
    });
  });

  const blob = new Blob([zipped.buffer as ArrayBuffer], { type: 'application/zip' });
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = archiveName.endsWith('.zip') ? archiveName : `${archiveName}.zip`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 10_000);
}
