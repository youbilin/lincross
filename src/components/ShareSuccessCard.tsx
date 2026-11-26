import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import QRCode from 'qrcode';
import {
  Check,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Link2,
  Maximize2,
  Plus,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import type { ShareSummaryDTO } from '../../shared/types';
import { copyToClipboard, formatBytes, formatCodeDisplay, formatCountdown } from '../lib/format';
import { useToast } from './Toast';

interface ShareSuccessCardProps {
  share: ShareSummaryDTO;
  onReset: () => void;
  onOpenShare: (code: string) => void;
  onDeleteShare: (id: string) => Promise<void>;
}

export function ShareSuccessCard({
  share,
  onReset,
  onOpenShare,
  onDeleteShare,
}: ShareSuccessCardProps) {
  const { toast } = useToast();
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<'code' | 'link' | null>(null);
  const [zoomQr, setZoomQr] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [now, setNow] = useState(Date.now());

  const shareUrl = `${window.location.origin}/s/${encodeURIComponent(share.code)}`;
  const displayCode = formatCodeDisplay(share.code);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(shareUrl, {
      width: 480,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [shareUrl]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const handleCopy = async (key: 'code' | 'link', value: string, label: string) => {
    const ok = await copyToClipboard(value);
    if (ok) {
      setCopiedKey(key);
      toast(`已复制${label}`, 'success');
      window.setTimeout(() => setCopiedKey(null), 1800);
    }
  };

  const handleSaveQr = () => {
    if (!qrDataUrl) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `lincross-${share.code}.png`;
    a.click();
    toast('二维码 PNG 已保存', 'success');
  };

  const handleNativeShare = async () => {
    if (!navigator.share) return;
    try {
      await navigator.share({
        title: share.title || `Lincross 取件码 ${displayCode}`,
        text: `取件口令：${displayCode}`,
        url: shareUrl,
      });
    } catch {
      // user cancelled
    }
  };

  const handleDelete = async () => {
    if (deleting) return;
    setDeleting(true);
    try {
      await onDeleteShare(share.id);
      toast('已立即销毁并释放空间', 'success');
      onReset();
    } catch (err) {
      toast(err instanceof Error ? err.message : '销毁失败', 'error');
      setDeleting(false);
    }
  };

  return (
    <>
      <motion.div
        initial={{ opacity: 0, y: 12, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: 'spring', stiffness: 380, damping: 30 }}
        className="surface-card rounded-2xl p-6 sm:p-8"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/70 pb-5 dark:border-white/10">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/12 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-300">
              <Check className="h-3.5 w-3.5" />
              <span>{share.type === 'files' ? '文件已上传就绪' : '粘贴板已保存'}</span>
            </div>
            <h2 className="mt-2 text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              {share.title ||
                (share.type === 'files'
                  ? `共 ${share.fileCount} 个文件 · ${formatBytes(share.totalSizeBytes)}`
                  : `在线粘贴板 · ${formatBytes(share.totalSizeBytes)}`)}
            </h2>
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <Clock className="h-3.5 w-3.5" />
            <span className="font-mono-num">剩余 {formatCountdown(share.expiresAt, now)}</span>
            {share.maxDownloads !== null && (
              <span className="rounded-md bg-slate-100 px-2 py-0.5 font-medium text-slate-600 dark:bg-white/10 dark:text-slate-300">
                限 {share.maxDownloads} 次
              </span>
            )}
          </div>
        </div>

        <div className="mt-6 grid grid-cols-1 items-center gap-6 md:grid-cols-[1fr_200px]">
          {/* Left: Code & Quick actions */}
          <div className="space-y-4">
            <div>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                取件口令（点击复制）
              </p>
              <button
                type="button"
                onClick={() => handleCopy('code', share.code, '取件口令')}
                className="group mt-2 flex w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50/80 px-5 py-4 text-left transition hover:border-sky-400 hover:bg-sky-50/40 dark:border-white/10 dark:bg-white/[0.03] dark:hover:border-sky-400/50 dark:hover:bg-sky-500/[0.06]"
              >
                <span className="font-mono-num text-3xl font-bold tracking-[0.14em] text-slate-900 sm:text-4xl dark:text-white">
                  {displayCode}
                </span>
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white text-slate-500 shadow-xs transition group-hover:text-sky-600 dark:bg-white/10 dark:text-slate-300 dark:group-hover:text-sky-300">
                  {copiedKey === 'code' ? (
                    <Check className="h-4 w-4 text-emerald-500" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                </span>
              </button>
            </div>

            <div>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">直达链接</p>
              <div className="mt-1.5 flex items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50/60 px-3.5 py-2.5 dark:border-white/10 dark:bg-white/[0.03]">
                <Link2 className="h-4 w-4 shrink-0 text-slate-400" />
                <span className="font-mono-num min-w-0 flex-1 truncate text-xs text-slate-600 dark:text-slate-300">
                  {shareUrl}
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy('link', shareUrl, '分享链接')}
                  className="shrink-0 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-slate-800 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400"
                >
                  {copiedKey === 'link' ? '已复制' : '复制链接'}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => onOpenShare(share.code)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-white/10 dark:bg-white/[0.05] dark:text-slate-200 dark:hover:bg-white/10"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>打开取件页</span>
              </button>

              {'share' in navigator && (
                <button
                  type="button"
                  onClick={handleNativeShare}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-white/10 dark:bg-white/[0.05] dark:text-slate-200 dark:hover:bg-white/10"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  <span>系统分享</span>
                </button>
              )}

              <button
                type="button"
                onClick={onReset}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500/12 px-3.5 py-2 text-xs font-medium text-sky-700 transition hover:bg-sky-500/20 dark:text-sky-300"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>继续发送</span>
              </button>

              <button
                type="button"
                onClick={handleDelete}
                disabled={deleting}
                className="ml-auto inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium text-red-600 transition hover:bg-red-50 disabled:opacity-50 dark:text-red-400 dark:hover:bg-red-500/12"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{deleting ? '销毁中...' : '立即销毁'}</span>
              </button>
            </div>
          </div>

          {/* Right: QR Code */}
          <div className="flex flex-col items-center rounded-2xl border border-slate-200/80 bg-white p-3.5 dark:border-white/10 dark:bg-white/[0.04]">
            <button
              type="button"
              onClick={() => setZoomQr(true)}
              className="group relative overflow-hidden rounded-xl bg-white p-2"
              title="点击放大二维码"
            >
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`取件二维码 ${displayCode}`}
                  className="h-40 w-40 object-contain"
                />
              ) : (
                <div className="h-40 w-40 animate-pulse rounded-lg bg-slate-100" />
              )}
              <span className="absolute right-2 bottom-2 flex h-7 w-7 items-center justify-center rounded-full bg-slate-900/75 text-white opacity-0 transition group-hover:opacity-100">
                <Maximize2 className="h-3.5 w-3.5" />
              </span>
            </button>

            <div className="mt-2.5 flex w-full items-center justify-between gap-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span>扫码直接接收</span>
              <button
                type="button"
                onClick={handleSaveQr}
                className="inline-flex items-center gap-1 font-medium text-sky-600 hover:text-sky-700 dark:text-sky-400"
              >
                <Download className="h-3 w-3" />
                <span>存图</span>
              </button>
            </div>
          </div>
        </div>
      </motion.div>

      {/* Fullscreen QR modal */}
      {zoomQr && qrDataUrl && (
        <div
          onClick={() => setZoomQr(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.92 }}
            animate={{ opacity: 1, scale: 1 }}
            onClick={(e) => e.stopPropagation()}
            className="flex flex-col items-center rounded-3xl bg-white p-6 text-slate-900 shadow-2xl"
          >
            <div className="mb-3 flex w-full items-center justify-between">
              <span className="font-mono-num text-lg font-bold tracking-widest">{displayCode}</span>
              <button
                type="button"
                onClick={() => setZoomQr(false)}
                className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <img src={qrDataUrl} alt="放大二维码" className="h-72 w-72 sm:h-80 sm:w-80" />
            <p className="mt-3 text-xs text-slate-500">使用手机相机或 Lincross 扫一扫立即取件</p>
          </motion.div>
        </div>
      )}
    </>
  );
}
