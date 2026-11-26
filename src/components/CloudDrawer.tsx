import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Clock,
  Cloud,
  Copy,
  ExternalLink,
  FileStack,
  FileText,
  HardDrive,
  Lock,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { ShareSummaryDTO, StorageUsage } from '../../shared/types';
import { api } from '../lib/api';
import {
  copyToClipboard,
  formatBytes,
  formatCodeDisplay,
  formatCountdown,
  formatRelativeTime,
} from '../lib/format';
import { useToast } from './Toast';

interface CloudDrawerProps {
  open: boolean;
  isAdmin: boolean;
  onClose: () => void;
  storage: StorageUsage | null;
  onStorageChange: (storage: StorageUsage) => void;
  onOpenShare: (code: string) => void;
}

export function CloudDrawer({
  open,
  isAdmin,
  onClose,
  storage,
  onStorageChange,
  onOpenShare,
}: CloudDrawerProps) {
  const { toast } = useToast();
  const [shares, setShares] = useState<ShareSummaryDTO[]>([]);
  const [scope, setScope] = useState<'mine' | 'all'>('mine');
  const [loading, setLoading] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());

  const fetchShares = async (targetScope: 'mine' | 'all' = scope) => {
    setLoading(true);
    try {
      const data = await api.listShares(isAdmin ? targetScope : 'mine');
      setShares(data.shares);
      onStorageChange(data.storage);
    } catch (err) {
      toast(err instanceof Error ? err.message : '加载云端记录失败', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    void fetchShares(scope);
    const id = window.setInterval(() => setNow(Date.now()), 5000);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('keydown', onKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, scope]);

  const handleDelete = async (id: string) => {
    if (deletingId) return;
    setDeletingId(id);
    try {
      const res = await api.deleteShare(id);
      setShares((prev) => prev.filter((s) => s.id !== id));
      if (res.storage) onStorageChange(res.storage);
      toast('已彻底删除并回收 R2 空间', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '删除失败', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  const handleCleanupExpired = async () => {
    if (cleaning) return;
    setCleaning(true);
    try {
      const res = await api.cleanupExpired();
      onStorageChange(res.storage);
      await fetchShares();
      toast(
        res.result.r2ObjectsDeleted > 0 || res.result.sharesCleaned > 0
          ? `已回收 ${res.result.sharesCleaned} 条过期记录（${res.result.r2ObjectsDeleted} 个对象）`
          : '暂无待回收的过期文件',
        'success'
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : '清理失败', 'error');
    } finally {
      setCleaning(false);
    }
  };

  const handleCopyCode = async (code: string) => {
    const ok = await copyToClipboard(code);
    if (ok) toast(`已复制口令 ${formatCodeDisplay(code)}`, 'success');
  };

  const pct = storage?.percent ?? 0;

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-40 flex justify-end">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-slate-950/45 backdrop-blur-xs"
          />

          <motion.aside
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', stiffness: 420, damping: 38 }}
            className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-slate-200/80 bg-white shadow-2xl dark:border-white/10 dark:bg-[#0e1116]"
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-200/75 px-5 py-4 dark:border-white/10">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-500/12 text-sky-600 dark:text-sky-400">
                  <Cloud className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    跨设备云端记录
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    当前密码空间的独立记录，互不干扰
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1">
                {isAdmin && (
                  <div className="mr-1 inline-flex rounded-lg bg-slate-100 p-0.5 text-[11px] dark:bg-white/[0.07]">
                    <button
                      type="button"
                      onClick={() => setScope('mine')}
                      className={`rounded-md px-2 py-0.5 font-medium transition ${
                        scope === 'mine'
                          ? 'bg-white text-slate-900 shadow-xs dark:bg-white/15 dark:text-white'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      我的
                    </button>
                    <button
                      type="button"
                      onClick={() => setScope('all')}
                      className={`rounded-md px-2 py-0.5 font-medium transition ${
                        scope === 'all'
                          ? 'bg-white text-slate-900 shadow-xs dark:bg-white/15 dark:text-white'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      全部
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => void fetchShares(scope)}
                  disabled={loading}
                  aria-label="刷新列表"
                  className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
                >
                  <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="关闭抽屉"
                  className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Quota Monitor */}
            {storage && (
              <div className="border-b border-slate-200/75 bg-slate-50/70 px-5 py-3.5 dark:border-white/10 dark:bg-white/[0.02]">
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200">
                    <HardDrive className="h-3.5 w-3.5 text-sky-500" />
                    <span>R2 免费配额安全池</span>
                  </span>
                  <span className="font-mono-num text-slate-500 dark:text-slate-400">
                    {formatBytes(storage.usedBytes)} / {formatBytes(storage.maxBytes)} ({pct}%)
                  </span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-white/10">
                  <div
                    className={`h-full rounded-full transition-[width] duration-300 ${
                      pct >= 85 ? 'bg-amber-500' : 'bg-sky-500'
                    }`}
                    style={{ width: `${Math.min(100, pct)}%` }}
                  />
                </div>
                <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                  <span>
                    活跃 {storage.activeShares} 份 · 共 {storage.activeFiles} 个文件
                  </span>
                  <button
                    type="button"
                    disabled={cleaning}
                    onClick={handleCleanupExpired}
                    className="inline-flex items-center gap-1 font-medium text-sky-600 transition hover:text-sky-700 disabled:opacity-50 dark:text-sky-400"
                  >
                    <Sparkles className="h-3 w-3" />
                    <span>{cleaning ? '清理中...' : '立即回收过期'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Shares List */}
            <div className="flex-1 overflow-y-auto px-4 py-3">
              {loading && shares.length === 0 ? (
                <div className="space-y-2.5 py-2">
                  {[0, 1, 2].map((i) => (
                    <div
                      key={i}
                      className="h-20 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/[0.05]"
                    />
                  ))}
                </div>
              ) : shares.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 text-center">
                  <Cloud className="mb-3 h-9 w-9 text-slate-300 dark:text-slate-700" />
                  <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                    云端暂无活跃传输
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    在任一设备发送文件或粘贴板后，都会自动同步出现在这里
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {shares.map((item) => (
                    <div
                      key={item.id}
                      className="group rounded-2xl border border-slate-200/80 bg-white p-3.5 transition hover:border-sky-400/50 dark:border-white/8 dark:bg-white/[0.03] dark:hover:border-sky-400/40"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenShare(item.code);
                          }}
                          className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
                        >
                          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600 transition group-hover:bg-sky-500/12 group-hover:text-sky-600 dark:bg-white/8 dark:text-slate-300 dark:group-hover:text-sky-300">
                            {item.type === 'files' ? (
                              <FileStack className="h-4 w-4" />
                            ) : (
                              <FileText className="h-4 w-4" />
                            )}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono-num rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-bold tracking-wider text-slate-800 dark:bg-white/10 dark:text-slate-100">
                                {formatCodeDisplay(item.code)}
                              </span>
                              {item.hasPassword && (
                                <Lock className="h-3 w-3 text-amber-500" />
                              )}
                              <span className="truncate text-xs font-medium text-slate-900 dark:text-slate-100">
                                {item.title ||
                                  (item.type === 'files'
                                    ? `${item.fileCount} 个文件`
                                    : item.textPreview || '在线粘贴板')}
                              </span>
                            </div>

                            {item.type === 'clipboard' && item.textPreview && item.title && (
                              <p className="mt-1 truncate text-[11px] text-slate-500 dark:text-slate-400">
                                {item.textPreview}
                              </p>
                            )}

                            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                              <span className="font-mono-num">
                                {formatBytes(item.totalSizeBytes)}
                              </span>
                              <span>·</span>
                              <span className="inline-flex items-center gap-0.5">
                                <Clock className="h-3 w-3" />
                                {formatCountdown(item.expiresAt, now)}
                              </span>
                              <span>·</span>
                              <span>{formatRelativeTime(item.createdAt)}</span>
                            </div>
                          </div>
                        </button>

                        <div className="flex shrink-0 items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => void handleCopyCode(item.code)}
                            title="复制口令"
                            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/10 dark:hover:text-slate-200"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenShare(item.code);
                            }}
                            title="打开取件页"
                            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-sky-600 dark:hover:bg-white/10 dark:hover:text-sky-300"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={deletingId === item.id}
                            onClick={() => void handleDelete(item.id)}
                            title="彻底删除"
                            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-red-50 hover:text-red-500 disabled:opacity-40 dark:hover:bg-red-500/15"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
