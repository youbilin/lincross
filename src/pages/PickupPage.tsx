import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { motion } from 'motion/react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import QRCode from 'qrcode';
import {
  Archive,
  ArrowLeft,
  Check,
  Clock,
  Code2,
  Copy,
  Download,
  Eye,
  File as FileIcon,
  FileText,
  Lock,
  PenLine,
  QrCode,
  Save,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  PickupMetaResponse,
  PickupUnlockResponse,
  ShareFileDTO,
  StorageUsage,
  TextFormat,
  UserRole,
} from '../../shared/types';
import { api, ApiError } from '../lib/api';
import { copyToClipboard, formatBytes, formatCodeDisplay, formatCountdown } from '../lib/format';
import { downloadFilesAsZip, type ZipProgress } from '../lib/zipDownload';
import { FilePreviewModal } from '../components/FilePreviewModal';
import { useToast } from '../components/Toast';

interface PickupPageProps {
  code: string;
  userRole: UserRole;
  onBackHome: () => void;
  onStorageUpdate: (storage: StorageUsage) => void;
}

function getSessionCacheKey(code: string) {
  return `lincross-pickup-session:${code.toUpperCase()}`;
}

export function PickupPage({ code, userRole, onBackHome, onStorageUpdate }: PickupPageProps) {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [meta, setMeta] = useState<PickupMetaResponse | null>(null);
  const [unlocked, setUnlocked] = useState<PickupUnlockResponse | null>(null);
  const [sharePwd, setSharePwd] = useState('');
  const [pwdError, setPwdError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);
  const [now, setNow] = useState(Date.now());

  // Preview & ZIP & QR
  const [previewFile, setPreviewFile] = useState<ShareFileDTO | null>(null);
  const [zipProgress, setZipProgress] = useState<ZipProgress | null>(null);
  const [qrModalUrl, setQrModalUrl] = useState<string | null>(null);

  // Clipboard editing
  const [viewFormat, setViewFormat] = useState<TextFormat>('plain');
  const [editing, setEditing] = useState(false);
  const [draftText, setDraftText] = useState('');
  const [savingText, setSavingText] = useState(false);
  const [copiedText, setCopiedText] = useState(false);

  const performUnlock = useCallback(
    async (pwd?: string) => {
      setUnlocking(true);
      setPwdError(null);
      try {
        const cachedToken = sessionStorage.getItem(getSessionCacheKey(code)) ?? undefined;
        const data = await api.unlockPickup(code, {
          password: pwd,
          existingSessionToken: cachedToken,
        });
        sessionStorage.setItem(getSessionCacheKey(code), data.sessionToken);
        setUnlocked(data);
        setViewFormat(data.share.textFormat);
        setDraftText(data.textContent ?? '');
      } catch (err) {
        if (err instanceof ApiError) {
          if (err.code === 'INVALID_SHARE_PASSWORD' || err.code === 'PASSWORD_REQUIRED') {
            setPwdError(err.message);
          } else {
            setError(err.message);
          }
        } else {
          setError('取件失败，请稍后重试');
        }
      } finally {
        setUnlocking(false);
      }
    },
    [code]
  );

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setMeta(null);
    setUnlocked(null);

    api
      .getPickupMeta(code)
      .then(async (m) => {
        if (!active) return;
        setMeta(m);
        const cachedToken = sessionStorage.getItem(getSessionCacheKey(code));
        if (!m.hasPassword || cachedToken) {
          await performUnlock();
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof ApiError ? err.message : '无法加载该口令');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [code, performUnlock]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!sharePwd.trim() || unlocking) return;
    await performUnlock(sharePwd.trim());
  };

  const handleDownloadZip = async () => {
    if (!unlocked || zipProgress) return;
    try {
      await downloadFilesAsZip(
        unlocked.files,
        unlocked.sessionToken,
        `lincross-${unlocked.share.code}.zip`,
        setZipProgress
      );
      toast('ZIP 打包下载已开始', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '打包下载失败', 'error');
    } finally {
      setZipProgress(null);
    }
  };

  const handleSaveClipboard = async () => {
    if (!unlocked || savingText || !draftText.trim()) return;
    setSavingText(true);
    try {
      const res = await api.updateClipboard(unlocked.share.code, {
        sessionToken: unlocked.sessionToken,
        textContent: draftText,
        textFormat: viewFormat,
      });
      setUnlocked((prev) =>
        prev
          ? { ...prev, share: res.share, textContent: res.textContent }
          : prev
      );
      setEditing(false);
      toast('粘贴板内容已同步更新', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '保存失败', 'error');
    } finally {
      setSavingText(false);
    }
  };

  const handleDestroy = async () => {
    if (!unlocked) return;
    try {
      const res = await api.deleteShare(unlocked.share.id);
      sessionStorage.removeItem(getSessionCacheKey(code));
      if (res.storage) onStorageUpdate(res.storage);
      toast('分享已彻底销毁', 'success');
      onBackHome();
    } catch (err) {
      toast(err instanceof Error ? err.message : '销毁失败', 'error');
    }
  };

  const handleOpenQr = async () => {
    const shareUrl = `${window.location.origin}/s/${encodeURIComponent(unlocked?.share.code ?? code)}`;
    const dataUrl = await QRCode.toDataURL(shareUrl, {
      width: 440,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' },
    });
    setQrModalUrl(dataUrl);
  };

  const handleDownloadText = () => {
    if (!unlocked?.textContent) return;
    const ext = viewFormat === 'markdown' ? 'md' : 'txt';
    const blob = new Blob([unlocked.textContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lincross-${unlocked.share.code}.${ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  return (
    <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6 sm:py-10">
      <div className="mb-4 flex items-center justify-between">
        <button
          type="button"
          onClick={onBackHome}
          className="inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium text-slate-500 transition hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-slate-100"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>返回工作台</span>
        </button>

        <span className="font-mono-num rounded-lg bg-slate-200/70 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:bg-white/10 dark:text-slate-200">
          {formatCodeDisplay(unlocked?.share.code ?? code)}
        </span>
      </div>

      {loading ? (
        <div className="surface-card rounded-2xl p-10 text-center text-sm text-slate-500">
          正在连接 CF 边缘节点获取数据...
        </div>
      ) : error ? (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="surface-card rounded-2xl p-8 text-center"
        >
          <p className="text-base font-semibold text-slate-900 dark:text-slate-100">{error}</p>
          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            请确认口令是否正确，或内容可能已到期自动清理
          </p>
          <button
            type="button"
            onClick={onBackHome}
            className="mt-5 rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-medium text-white hover:bg-slate-800 dark:bg-sky-500 dark:text-slate-950"
          >
            回到首页
          </button>
        </motion.div>
      ) : !unlocked && meta?.hasPassword ? (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="surface-card mx-auto max-w-md rounded-2xl p-7"
        >
          <div className="mb-4 flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/12 text-amber-600 dark:text-amber-300">
              <Lock className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                需要二级提取密码
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {meta.title || (meta.type === 'files' ? `${meta.fileCount} 个文件` : '在线粘贴板')}
              </p>
            </div>
          </div>

          <form onSubmit={handlePasswordSubmit} className="space-y-3">
            <input
              type="password"
              value={sharePwd}
              onChange={(e) => {
                setSharePwd(e.target.value);
                setPwdError(null);
              }}
              placeholder="输入此分享的独立提取密码"
              autoFocus
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm outline-none focus:border-sky-500 focus:bg-white dark:border-white/10 dark:bg-white/[0.04]"
            />
            {pwdError && <p className="text-xs text-red-500">{pwdError}</p>}
            <button
              type="submit"
              disabled={!sharePwd.trim() || unlocking}
              className="w-full rounded-xl bg-slate-900 py-3 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-500 dark:text-slate-950"
            >
              {unlocking ? '正在验证...' : '验证并提取'}
            </button>
          </form>
        </motion.div>
      ) : unlocked ? (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="surface-card overflow-hidden rounded-2xl"
        >
          {/* Top Summary */}
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200/80 px-5 py-5 sm:px-6 dark:border-white/10">
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                {unlocked.share.title ||
                  (unlocked.share.type === 'files'
                    ? `文件合集 (${unlocked.files.length} 个文件)`
                    : '在线粘贴板')}
              </h1>
              <div className="mt-1.5 flex flex-wrap items-center gap-2.5 text-xs text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5 text-sky-500" />
                  <span className="font-mono-num">
                    剩余 {formatCountdown(unlocked.share.expiresAt, now)}
                  </span>
                </span>
                <span className="font-mono-num">
                  {formatBytes(unlocked.share.totalSizeBytes)}
                </span>
                {unlocked.share.maxDownloads !== null && (
                  <span>
                    已取 {unlocked.share.downloadCount}/{unlocked.share.maxDownloads} 次
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleOpenQr}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-white/[0.05] dark:text-slate-200 dark:hover:bg-white/10"
              >
                <QrCode className="h-3.5 w-3.5" />
                <span>二维码</span>
              </button>
              {(userRole === 'admin' || unlocked.share.ownerRole === userRole) && (
                <button
                  type="button"
                  onClick={handleDestroy}
                  className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-500/12"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>销毁</span>
                </button>
              )}
            </div>
          </div>

          {/* Body: Files Bundle OR Clipboard */}
          {unlocked.share.type === 'files' ? (
            <div className="p-5 sm:p-6">
              {unlocked.textContent && (
                <div className="mb-4 rounded-xl border border-slate-200/80 bg-slate-50/80 px-4 py-3 text-sm text-slate-700 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-300">
                  {unlocked.textContent}
                </div>
              )}

              {unlocked.files.length > 1 && (
                <div className="mb-4 flex items-center justify-between gap-3 rounded-xl bg-sky-500/[0.07] px-4 py-3">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                    共 {unlocked.files.length} 个文件，支持浏览器端打包一次下载
                  </span>
                  <button
                    type="button"
                    disabled={Boolean(zipProgress)}
                    onClick={handleDownloadZip}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400"
                  >
                    <Archive className="h-3.5 w-3.5" />
                    <span>
                      {zipProgress
                        ? zipProgress.stage === 'packing'
                          ? '正在打包 ZIP...'
                          : `拉取中 ${zipProgress.completedFiles}/${zipProgress.totalFiles}`
                        : '全部打包下载 (.zip)'}
                    </span>
                  </button>
                </div>
              )}

              <div className="divide-y divide-slate-200/70 rounded-2xl border border-slate-200/80 dark:divide-white/8 dark:border-white/10">
                {unlocked.files.map((file) => (
                  <div
                    key={file.id}
                    className="flex items-center justify-between gap-3 px-4 py-3.5 transition hover:bg-slate-50/70 dark:hover:bg-white/[0.02]"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <FileIcon className="h-4 w-4 shrink-0 text-slate-400" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                          {file.filename}
                        </p>
                        <p className="font-mono-num text-[11px] text-slate-400">
                          {formatBytes(file.sizeBytes)}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {file.previewable && (
                        <button
                          type="button"
                          onClick={() => setPreviewFile(file)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-white/[0.05] dark:text-slate-200 dark:hover:bg-white/10"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>预览</span>
                        </button>
                      )}
                      <a
                        href={api.buildFileUrl(file.id, unlocked.sessionToken, false)}
                        download={file.filename}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>下载</span>
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="p-5 sm:p-6">
              {/* Clipboard Toolbar */}
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5 dark:bg-white/[0.06]">
                  {(
                    [
                      { id: 'plain', label: '纯文本', icon: FileText },
                      { id: 'markdown', label: 'Markdown', icon: Sparkles },
                      { id: 'code', label: '代码', icon: Code2 },
                    ] as const
                  ).map((fmt) => {
                    const Icon = fmt.icon;
                    return (
                      <button
                        key={fmt.id}
                        type="button"
                        onClick={() => setViewFormat(fmt.id)}
                        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                          viewFormat === fmt.id
                            ? 'bg-white text-slate-900 shadow-xs dark:bg-white/15 dark:text-white'
                            : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                        }`}
                      >
                        <Icon className="h-3 w-3" />
                        <span>{fmt.label}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await copyToClipboard(unlocked.textContent ?? '');
                      if (ok) {
                        setCopiedText(true);
                        toast('已复制全部内容', 'success');
                        setTimeout(() => setCopiedText(false), 1800);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400"
                  >
                    {copiedText ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedText ? '已复制' : '一键复制'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadText}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-white/[0.05] dark:text-slate-200"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>下载</span>
                  </button>

                  {!unlocked.share.hasPassword && (
                    <a
                      href={`/raw/${encodeURIComponent(unlocked.share.code)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="font-mono-num inline-flex items-center rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:bg-white/[0.05] dark:text-slate-300"
                    >
                      Raw
                    </a>
                  )}

                  {unlocked.share.editable && !editing && (
                    <button
                      type="button"
                      onClick={() => {
                        setDraftText(unlocked.textContent ?? '');
                        setEditing(true);
                      }}
                      className="inline-flex items-center gap-1 rounded-xl border border-sky-500/30 bg-sky-500/10 px-2.5 py-1.5 text-xs font-medium text-sky-700 hover:bg-sky-500/20 dark:text-sky-300"
                    >
                      <PenLine className="h-3.5 w-3.5" />
                      <span>编辑同步</span>
                    </button>
                  )}
                </div>
              </div>

              {editing ? (
                <div className="space-y-3">
                  <textarea
                    value={draftText}
                    onChange={(e) => setDraftText(e.target.value)}
                    rows={12}
                    className="font-mono-num w-full rounded-xl border border-sky-500/50 bg-slate-50 p-4 text-sm leading-relaxed text-slate-900 outline-none dark:bg-white/[0.04] dark:text-slate-100"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditing(false)}
                      className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-600 dark:border-white/10 dark:text-slate-300"
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      disabled={savingText}
                      onClick={handleSaveClipboard}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:bg-sky-500 dark:text-slate-950"
                    >
                      <Save className="h-3.5 w-3.5" />
                      <span>{savingText ? '保存中...' : '保存并同步'}</span>
                    </button>
                  </div>
                </div>
              ) : viewFormat === 'markdown' ? (
                <div className="lc-markdown rounded-2xl border border-slate-200/80 bg-slate-50/50 p-5 text-slate-800 dark:border-white/10 dark:bg-white/[0.02] dark:text-slate-200">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>
                    {unlocked.textContent ?? ''}
                  </ReactMarkdown>
                </div>
              ) : (
                <pre
                  className={`max-h-[65vh] overflow-auto rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 text-sm leading-relaxed whitespace-pre-wrap break-words text-slate-800 dark:border-white/10 dark:bg-[#0c0f15] dark:text-slate-100 ${
                    viewFormat === 'code' ? 'font-mono-num text-[13px]' : ''
                  }`}
                >
                  {unlocked.textContent ?? ''}
                </pre>
              )}
            </div>
          )}
        </motion.div>
      ) : null}

      {previewFile && unlocked && (
        <FilePreviewModal
          file={previewFile}
          sessionToken={unlocked.sessionToken}
          onClose={() => setPreviewFile(null)}
        />
      )}

      {qrModalUrl && (
        <div
          onClick={() => setQrModalUrl(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            onClick={(e) => e.stopPropagation()}
            className="flex flex-col items-center rounded-3xl bg-white p-6 text-slate-900 shadow-2xl"
          >
            <div className="mb-3 flex w-full items-center justify-between">
              <span className="font-mono-num text-base font-bold">
                {formatCodeDisplay(unlocked?.share.code ?? code)}
              </span>
              <button
                type="button"
                onClick={() => setQrModalUrl(null)}
                className="rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img src={qrModalUrl} alt="分享二维码" className="h-64 w-64" />
            <p className="mt-2.5 text-xs text-slate-500">扫码在另一台设备打开此分享</p>
          </motion.div>
        </div>
      )}
    </div>
  );
}
