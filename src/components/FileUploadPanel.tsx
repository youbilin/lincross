import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  File as FileIcon,
  FileArchive,
  FileAudio,
  FileCode2,
  FileImage,
  FileText,
  FileVideo,
  KeyRound,
  Loader2,
  Lock,
  Plus,
  Send,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { DOWNLOAD_LIMIT_OPTIONS, EXPIRE_OPTIONS } from '../../shared/constants';
import type { PublicConfig, ShareSummaryDTO, StorageUsage } from '../../shared/types';
import { api, ApiError } from '../lib/api';
import { formatBytes, formatEta, formatSpeed } from '../lib/format';
import { uploadBundleFiles, type UploadProgressSnapshot } from '../lib/uploader';
import { useToast } from './Toast';

interface QueuedFile {
  localId: string;
  file: File;
}

interface FileUploadPanelProps {
  config: PublicConfig;
  storage: StorageUsage | null;
  droppedFiles: File[];
  onConsumedDroppedFiles: () => void;
  onSuccess: (share: ShareSummaryDTO, manageToken: string, storage?: StorageUsage) => void;
  onStorageUpdate: (storage: StorageUsage) => void;
  onOpenCloudDrawer: () => void;
}

function getFileIcon(type: string, name: string) {
  if (type.startsWith('image/')) return FileImage;
  if (type.startsWith('video/')) return FileVideo;
  if (type.startsWith('audio/')) return FileAudio;
  if (type.includes('zip') || type.includes('compressed') || /\.(zip|rar|7z|tar|gz)$/i.test(name)) {
    return FileArchive;
  }
  if (/\.(ts|tsx|js|jsx|py|go|rs|java|cpp|json|yaml|yml|html|css|sql|sh)$/i.test(name)) {
    return FileCode2;
  }
  if (type.startsWith('text/') || /\.(md|txt|pdf|doc|docx)$/i.test(name)) {
    return FileText;
  }
  return FileIcon;
}

export function FileUploadPanel({
  config,
  storage,
  droppedFiles,
  onConsumedDroppedFiles,
  onSuccess,
  onStorageUpdate,
  onOpenCloudDrawer,
}: FileUploadPanelProps) {
  const { toast } = useToast();
  const [queue, setQueue] = useState<QueuedFile[]>([]);
  const [note, setNote] = useState('');
  const [expireMinutes, setExpireMinutes] = useState(config.defaultExpireMinutes || 720);
  const [maxDownloads, setMaxDownloads] = useState<number | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [customCode, setCustomCode] = useState('');
  const [password, setPassword] = useState('');
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<UploadProgressSnapshot | null>(null);
  const [abortController, setAbortController] = useState<AbortController | null>(null);
  const [activeShareRef, setActiveShareRef] = useState<{ id: string; manageToken: string } | null>(null);

  const addFiles = (incoming: File[]) => {
    if (incoming.length === 0 || uploading) return;
    const valid: QueuedFile[] = [];
    let rejectedSize = 0;

    for (const file of incoming) {
      if (file.size > config.maxFileSizeBytes) {
        rejectedSize++;
        continue;
      }
      valid.push({
        localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file,
      });
    }

    if (rejectedSize > 0) {
      toast(
        `${rejectedSize} 个文件超过单文件上限（${formatBytes(config.maxFileSizeBytes)}），已自动跳过`,
        'error'
      );
    }

    setQueue((prev) => {
      const merged = [...prev, ...valid];
      if (merged.length > config.maxFilesPerShare) {
        toast(`单次最多上传 ${config.maxFilesPerShare} 个文件`, 'info');
        return merged.slice(0, config.maxFilesPerShare);
      }
      return merged;
    });
  };

  useEffect(() => {
    if (droppedFiles.length > 0) {
      addFiles(droppedFiles);
      onConsumedDroppedFiles();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [droppedFiles]);

  const totalSize = queue.reduce((sum, item) => sum + item.file.size, 0);
  const overBundleLimit = totalSize > config.maxBundleSizeBytes;
  const overStorageLimit =
    storage !== null && storage.usedBytes + totalSize > storage.maxBytes;

  const handleRemoveFile = (localId: string) => {
    if (uploading) return;
    setQueue((prev) => prev.filter((item) => item.localId !== localId));
  };

  const handleCancelUpload = () => {
    abortController?.abort();
    if (activeShareRef) {
      void api
        .deleteShare(activeShareRef.id, activeShareRef.manageToken)
        .then((res) => {
          if (res.storage) onStorageUpdate(res.storage);
        })
        .catch(() => {});
    }
  };

  const handleSubmit = async () => {
    if (queue.length === 0 || uploading) return;
    if (overBundleLimit) {
      toast(`本次文件总大小超出 ${formatBytes(config.maxBundleSizeBytes)} 上限`, 'error');
      return;
    }
    if (overStorageLimit) {
      toast('剩余云端配额不足，请先在「云端记录」清理旧文件', 'error');
      onOpenCloudDrawer();
      return;
    }

    const controller = new AbortController();
    setAbortController(controller);
    setUploading(true);
    setProgress(null);

    let createdShareId: string | null = null;
    let createdManageToken: string | undefined;

    try {
      const created = await api.createShare({
        type: 'files',
        title:
          queue.length === 1
            ? queue[0].file.name
            : `${queue[0].file.name} 等 ${queue.length} 个文件`,
        textContent: note.trim() || undefined,
        customCode: customCode.trim() || undefined,
        password: password.trim() || undefined,
        expireMinutes,
        maxDownloads,
        files: queue.map((q) => ({
          filename: q.file.name,
          contentType: q.file.type || 'application/octet-stream',
          sizeBytes: q.file.size,
        })),
      });

      createdShareId = created.share.id;
      createdManageToken = created.manageToken;
      setActiveShareRef({ id: createdShareId, manageToken: created.manageToken });
      if (created.storage) onStorageUpdate(created.storage);

      const tasks = queue.map((item, idx) => ({
        localId: item.localId,
        file: item.file,
        serverFile: created.files[idx],
      }));

      await uploadBundleFiles(tasks, setProgress, controller.signal);
      const finalized = await api.finalizeShare(created.share.id);

      setQueue([]);
      setNote('');
      setCustomCode('');
      setPassword('');
      setProgress(null);
      setActiveShareRef(null);
      onSuccess(finalized.share, created.manageToken, finalized.storage);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        toast('已取消上传', 'info');
      } else {
        if (createdShareId) {
          void api
            .deleteShare(createdShareId, createdManageToken)
            .then((r) => {
              if (r.storage) onStorageUpdate(r.storage);
            })
            .catch(() => {});
        }
        if (err instanceof ApiError && err.code === 'STORAGE_QUOTA_EXCEEDED') {
          if (err.storage) onStorageUpdate(err.storage);
          toast(err.message, 'error');
          onOpenCloudDrawer();
        } else {
          toast(err instanceof Error ? err.message : '上传失败，请重试', 'error');
        }
      }
    } finally {
      setUploading(false);
      setAbortController(null);
      setActiveShareRef(null);
    }
  };

  const overallPercent =
    progress && progress.totalBytes > 0
      ? Math.min(100, Math.round((progress.uploadedBytes / progress.totalBytes) * 100))
      : 0;

  return (
    <div className="space-y-4">
      <label
        className={`group relative flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed px-6 text-center transition ${
          queue.length === 0 ? 'py-12 sm:py-16' : 'py-5'
        } ${
          uploading
            ? 'pointer-events-none border-slate-200 opacity-60 dark:border-white/10'
            : 'border-slate-300/90 bg-slate-50/70 hover:border-sky-400 hover:bg-sky-50/35 dark:border-white/15 dark:bg-white/[0.02] dark:hover:border-sky-400/50 dark:hover:bg-sky-500/[0.05]'
        }`}
      >
        <input
          type="file"
          multiple
          disabled={uploading}
          className="sr-only"
          onChange={(e) => {
            const list = Array.from(e.target.files ?? []);
            addFiles(list);
            e.target.value = '';
          }}
        />
        <div
          className={`flex items-center justify-center rounded-2xl bg-white text-sky-600 shadow-xs ring-1 ring-slate-200/80 transition group-hover:scale-105 dark:bg-white/10 dark:text-sky-300 dark:ring-white/10 ${
            queue.length === 0 ? 'mb-4 h-12 w-12' : 'mb-2 h-9 w-9'
          }`}
        >
          {queue.length === 0 ? <UploadCloud className="h-6 w-6" /> : <Plus className="h-4 w-4" />}
        </div>
        <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
          {queue.length === 0 ? '拖拽文件到此处，或点击选择多个文件' : '继续添加文件到本次合集'}
        </p>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          支持任意位置{' '}
          <kbd className="font-mono-num rounded bg-slate-200/70 px-1.5 py-0.5 text-[11px] dark:bg-white/10">
            Ctrl+V
          </kbd>{' '}
          粘贴截图或文件 · 单文件 ≤ {formatBytes(config.maxFileSizeBytes)} · 合集 ≤{' '}
          {formatBytes(config.maxBundleSizeBytes)}
        </p>
      </label>

      <AnimatePresence initial={false}>
        {queue.length > 0 && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="rounded-2xl border border-slate-200/80 bg-slate-50/50 p-3 dark:border-white/10 dark:bg-white/[0.02]">
              <div className="mb-2 flex items-center justify-between px-1 text-xs text-slate-500 dark:text-slate-400">
                <span>
                  已选{' '}
                  <strong className="font-mono-num text-slate-800 dark:text-slate-200">
                    {queue.length}
                  </strong>{' '}
                  个文件 · 共{' '}
                  <strong
                    className={`font-mono-num ${
                      overBundleLimit || overStorageLimit
                        ? 'text-red-500'
                        : 'text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    {formatBytes(totalSize)}
                  </strong>
                </span>
                {!uploading && (
                  <button
                    type="button"
                    onClick={() => setQueue([])}
                    className="inline-flex items-center gap-1 text-slate-400 transition hover:text-red-500"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>清空</span>
                  </button>
                )}
              </div>

              <div className="max-h-60 space-y-1.5 overflow-y-auto pr-0.5">
                {queue.map((item) => {
                  const Icon = getFileIcon(item.file.type, item.file.name);
                  const fp = progress?.fileProgress[item.localId];
                  const pct =
                    fp && fp.total > 0 ? Math.min(100, Math.round((fp.uploaded / fp.total) * 100)) : 0;

                  return (
                    <motion.div
                      key={item.localId}
                      layout
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.96 }}
                      className="relative overflow-hidden rounded-xl border border-slate-200/70 bg-white px-3 py-2.5 dark:border-white/8 dark:bg-white/[0.04]"
                    >
                      {uploading && fp && (
                        <div
                          className="pointer-events-none absolute inset-y-0 left-0 bg-sky-500/10 transition-[width] duration-150 dark:bg-sky-400/15"
                          style={{ width: `${pct}%` }}
                        />
                      )}
                      <div className="relative flex items-center gap-3">
                        <Icon className="h-4 w-4 shrink-0 text-slate-400" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-slate-800 dark:text-slate-100">
                            {item.file.name}
                          </p>
                          <p className="font-mono-num text-[11px] text-slate-400">
                            {formatBytes(item.file.size)}
                            {item.file.size >= config.multipartThresholdBytes && ' · 8MB 分片并发'}
                            {uploading && fp && ` · ${pct}%`}
                          </p>
                        </div>
                        {fp?.status === 'done' ? (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                        ) : fp?.status === 'uploading' ? (
                          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-sky-500" />
                        ) : !uploading ? (
                          <button
                            type="button"
                            onClick={() => handleRemoveFile(item.localId)}
                            aria-label={`移除 ${item.file.name}`}
                            className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/10 dark:hover:text-slate-200"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        ) : null}
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {uploading && progress && (
        <div className="rounded-xl border border-sky-500/25 bg-sky-500/[0.06] p-3.5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-200">
            <span>
              正在极速上传至 CF 边缘节点 ·{' '}
              <span className="font-mono-num">{overallPercent}%</span>
            </span>
            <span className="font-mono-num text-slate-500 dark:text-slate-400">
              {formatSpeed(progress.speedBps)}
              {progress.etaSeconds > 0 && ` · ${formatEta(progress.etaSeconds)}`}
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/10">
            <div
              className="h-full rounded-full bg-sky-500 transition-[width] duration-150"
              style={{ width: `${overallPercent}%` }}
            />
          </div>
        </div>
      )}

      <div className="space-y-3 rounded-2xl border border-slate-200/75 bg-slate-50/60 p-3.5 dark:border-white/10 dark:bg-white/[0.02]">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400">
            <Clock className="h-3.5 w-3.5" />
            <span>过期</span>
          </span>
          <div className="flex flex-wrap gap-1">
            {EXPIRE_OPTIONS.filter((o) => o.minutes <= config.maxExpireMinutes).map((opt) => (
              <button
                key={opt.minutes}
                type="button"
                disabled={uploading}
                onClick={() => setExpireMinutes(opt.minutes)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  expireMinutes === opt.minutes
                    ? 'bg-slate-900 text-white dark:bg-sky-500 dark:text-slate-950'
                    : 'bg-white text-slate-600 ring-1 ring-slate-200/80 hover:bg-slate-100 dark:bg-white/[0.05] dark:text-slate-300 dark:ring-white/10 dark:hover:bg-white/10'
                }`}
              >
                {opt.shortLabel}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="ml-auto inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-slate-500 transition hover:bg-slate-200/60 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-slate-200"
          >
            <span>更多选项</span>
            {showAdvanced ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        </div>

        <AnimatePresence initial={false}>
          {showAdvanced && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden"
            >
              <div className="grid grid-cols-1 gap-3 border-t border-slate-200/70 pt-3 sm:grid-cols-3 dark:border-white/10">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    提取次数限制
                  </label>
                  <select
                    value={maxDownloads === null ? '' : String(maxDownloads)}
                    disabled={uploading}
                    onChange={(e) => setMaxDownloads(e.target.value ? Number(e.target.value) : null)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#161a22] dark:text-slate-100"
                  >
                    {DOWNLOAD_LIMIT_OPTIONS.map((opt) => (
                      <option key={opt.label} value={opt.value === null ? '' : String(opt.value)}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    <KeyRound className="h-3 w-3" />
                    <span>自定义口令（可选）</span>
                  </label>
                  <input
                    type="text"
                    value={customCode}
                    disabled={uploading}
                    onChange={(e) => setCustomCode(e.target.value)}
                    placeholder="留空随机 6 位码"
                    maxLength={32}
                    className="font-mono-num w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="mb-1 flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    <Lock className="h-3 w-3" />
                    <span>二级提取密码（可选）</span>
                  </label>
                  <input
                    type="password"
                    value={password}
                    disabled={uploading}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="叠加独立密码"
                    maxLength={64}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-100"
                  />
                </div>

                <div className="sm:col-span-3">
                  <input
                    type="text"
                    value={note}
                    disabled={uploading}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="可选留言或文件备注..."
                    maxLength={200}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-100"
                  />
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="flex items-center gap-2.5">
        <button
          type="button"
          disabled={queue.length === 0 || uploading || overBundleLimit}
          onClick={handleSubmit}
          className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-3 text-sm font-medium text-white transition hover:bg-slate-800 active:scale-[0.99] disabled:opacity-45 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400"
        >
          <Send className="h-4 w-4" />
          <span>
            {uploading
              ? `上传中 ${overallPercent}%...`
              : queue.length > 0
                ? `立即发送 (${queue.length} 个文件 · ${formatBytes(totalSize)})`
                : '添加文件后发送'}
          </span>
        </button>

        {uploading && (
          <button
            type="button"
            onClick={handleCancelUpload}
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-600 transition hover:bg-red-100 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300"
          >
            取消
          </button>
        )}
      </div>
    </div>
  );
}
