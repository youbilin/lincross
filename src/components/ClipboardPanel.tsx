import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ChevronDown,
  Code2,
  FileText,
  KeyRound,
  Loader2,
  Lock,
  PenLine,
  Send,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { DOWNLOAD_LIMIT_OPTIONS, EXPIRE_OPTIONS } from '../../shared/constants';
import type { PublicConfig, ShareSummaryDTO, StorageUsage, TextFormat } from '../../shared/types';
import { api, ApiError } from '../lib/api';
import { formatBytes } from '../lib/format';
import { useToast } from './Toast';

interface ClipboardPanelProps {
  config: PublicConfig;
  initialText?: string;
  onSuccess: (share: ShareSummaryDTO, manageToken: string, storage?: StorageUsage) => void;
  onStorageUpdate: (storage: StorageUsage) => void;
}

export function ClipboardPanel({
  config,
  initialText = '',
  onSuccess,
  onStorageUpdate,
}: ClipboardPanelProps) {
  const { toast } = useToast();
  const [title, setTitle] = useState('');
  const [content, setContent] = useState(initialText);
  const [format, setFormat] = useState<TextFormat>('plain');
  const [editable, setEditable] = useState(true);
  const [expireMinutes, setExpireMinutes] = useState<number>(config.defaultExpireMinutes || 720);
  const [maxDownloads, setMaxDownloads] = useState<number | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [customCode, setCustomCode] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const availableExpireOptions = EXPIRE_OPTIONS.filter((o) => o.minutes <= config.maxExpireMinutes);
  const byteSize = new TextEncoder().encode(content).byteLength;

  async function handleSubmit() {
    if (!content.trim() || submitting) return;
    setSubmitting(true);
    try {
      const res = await api.createShare({
        type: 'clipboard',
        title: title.trim() || undefined,
        textContent: content,
        textFormat: format,
        editable,
        expireMinutes,
        maxDownloads,
        customCode: customCode.trim() || undefined,
        password: password.trim() || undefined,
      });
      setTitle('');
      setContent('');
      setCustomCode('');
      setPassword('');
      onSuccess(res.share, res.manageToken, res.storage);
      toast('粘贴板已创建并云端同步', 'success');
    } catch (err) {
      if (err instanceof ApiError && err.storage) {
        onStorageUpdate(err.storage);
      }
      toast(err instanceof Error ? err.message : '保存失败', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center rounded-xl border border-slate-200/80 bg-slate-100/70 p-0.5 dark:border-white/10 dark:bg-white/[0.04]">
          {(
            [
              { id: 'plain', label: '纯文本', icon: FileText },
              { id: 'markdown', label: 'Markdown', icon: Sparkles },
              { id: 'code', label: '代码', icon: Code2 },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = format === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setFormat(item.id)}
                className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-white/12 dark:text-white'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200/80 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-50 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300">
          <input
            type="checkbox"
            checked={editable}
            onChange={(e) => setEditable(e.target.checked)}
            className="h-3.5 w-3.5 accent-sky-500"
          />
          <PenLine className="h-3.5 w-3.5 text-sky-500" />
          <span>允许跨设备继续编辑</span>
        </label>
      </div>

      {/* Optional Title */}
      <input
        type="text"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="标题（可选，方便在云端记录中快速辨认）"
        maxLength={100}
        className="w-full rounded-2xl border border-slate-200/80 bg-slate-50/70 px-4 py-2.5 text-sm text-slate-900 outline-none transition focus:border-sky-500 focus:bg-white dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-100 dark:focus:border-sky-400"
      />

      {/* Editor Area */}
      <div className="relative">
        <textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault();
              void handleSubmit();
            }
          }}
          rows={9}
          placeholder="粘贴文字、代码片段、链接或备忘录...（Ctrl + Enter 快速发送）"
          className={`w-full resize-y rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 text-sm leading-relaxed text-slate-900 outline-none transition focus:border-sky-500 focus:bg-white dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-100 dark:focus:border-sky-400 ${
            format === 'code' ? 'font-mono-num text-[13px]' : ''
          }`}
        />
        <span className="font-mono-num pointer-events-none absolute bottom-3 right-3.5 text-[11px] text-slate-400">
          {content.length} 字 · {formatBytes(byteSize)}
        </span>
      </div>

      {/* Settings */}
      <div className="space-y-3 rounded-2xl border border-slate-200/75 bg-slate-50/50 p-4 dark:border-white/8 dark:bg-white/[0.02]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs font-medium text-slate-500 dark:text-slate-400">
              有效期
            </span>
            {availableExpireOptions.map((opt) => {
              const active = expireMinutes === opt.minutes;
              return (
                <button
                  key={opt.minutes}
                  type="button"
                  onClick={() => setExpireMinutes(opt.minutes)}
                  className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${
                    active
                      ? 'bg-slate-900 text-white dark:bg-sky-500 dark:text-slate-950'
                      : 'bg-white text-slate-600 hover:bg-slate-100 dark:bg-white/6 dark:text-slate-300 dark:hover:bg-white/12'
                  }`}
                >
                  {opt.shortLabel}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 transition hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>高级选项</span>
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform ${showAdvanced ? 'rotate-180' : ''}`}
            />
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
              <div className="grid gap-3 border-t border-slate-200/70 pt-3.5 dark:border-white/8 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    查看次数限制
                  </label>
                  <select
                    value={maxDownloads === null ? '' : String(maxDownloads)}
                    onChange={(e) =>
                      setMaxDownloads(e.target.value ? Number(e.target.value) : null)
                    }
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#141820] dark:text-slate-100"
                  >
                    {DOWNLOAD_LIMIT_OPTIONS.map((opt) => (
                      <option key={opt.label} value={opt.value ?? ''}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    <KeyRound className="h-3 w-3" />
                    自定义口令（可选）
                  </label>
                  <input
                    type="text"
                    value={customCode}
                    onChange={(e) => setCustomCode(e.target.value)}
                    placeholder="如 clip-mac"
                    maxLength={32}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#141820] dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="mb-1 flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    <Lock className="h-3 w-3" />
                    二级提取密码（可选）
                  </label>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="留空免二次输密"
                    maxLength={64}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#141820] dark:text-slate-100"
                  />
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <button
        type="button"
        disabled={!content.trim() || submitting}
        onClick={handleSubmit}
        className="flex w-full items-center justify-center gap-2 rounded-2xl bg-slate-900 py-3.5 text-sm font-medium text-white shadow-sm transition hover:bg-slate-800 active:scale-[0.99] disabled:opacity-40 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400"
      >
        {submitting ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>正在保存...</span>
          </>
        ) : (
          <>
            <Send className="h-4 w-4" />
            <span>生成粘贴板口令与二维码</span>
          </>
        )}
      </button>
    </div>
  );
}
