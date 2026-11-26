import { useState, type FormEvent } from 'react';
import { ArrowRight, QrCode, Search } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { extractCodeFromText } from '../lib/format';
import { QrScannerModal } from './QrScannerModal';

interface ReceivePanelProps {
  onOpenCode: (code: string) => void;
}

export function ReceivePanel({ onOpenCode }: ReceivePanelProps) {
  const [input, setInput] = useState('');
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);

  const lookupAndNavigate = async (rawValue: string) => {
    const code = extractCodeFromText(rawValue);
    if (!code || checking) return;
    setChecking(true);
    setError(null);
    try {
      const meta = await api.getPickupMeta(code);
      onOpenCode(meta.code);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '未找到该口令或已过期');
    } finally {
      setChecking(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void lookupAndNavigate(input);
  };

  return (
    <>
      <div className="mx-auto max-w-md py-4 text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-500/12 text-sky-600 dark:text-sky-300">
          <Search className="h-5 w-5" />
        </div>
        <h2 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          凭口令或二维码取件
        </h2>
        <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
          支持输入 6 位随机口令、自定义口令，或直接粘贴分享链接
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-3">
          <input
            type="text"
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              if (error) setError(null);
            }}
            placeholder="例如：K7M-9P2 或粘贴完整链接"
            autoFocus
            className="font-mono-num w-full rounded-2xl border border-slate-200 bg-slate-50/80 px-5 py-4 text-center text-lg font-semibold tracking-[0.12em] text-slate-900 placeholder:font-sans placeholder:text-sm placeholder:font-normal placeholder:tracking-normal placeholder:text-slate-400 outline-none transition focus:border-sky-500 focus:bg-white focus:ring-4 focus:ring-sky-500/10 dark:border-white/10 dark:bg-white/[0.04] dark:text-white dark:focus:border-sky-400"
          />

          {error && (
            <p className="text-xs font-medium text-red-600 dark:text-red-400">{error}</p>
          )}

          <div className="flex items-center gap-2.5">
            <button
              type="submit"
              disabled={!input.trim() || checking}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-3 text-sm font-medium text-white transition hover:bg-slate-800 active:scale-[0.99] disabled:opacity-45 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400"
            >
              <span>{checking ? '正在查询...' : '立即取件'}</span>
              <ArrowRight className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50 dark:border-white/10 dark:bg-white/[0.05] dark:text-slate-200 dark:hover:bg-white/10"
            >
              <QrCode className="h-4 w-4 text-sky-500" />
              <span>扫码</span>
            </button>
          </div>
        </form>
      </div>

      {scannerOpen && (
        <QrScannerModal
          onClose={() => setScannerOpen(false)}
          onDetected={(code) => {
            setScannerOpen(false);
            setInput(code);
            void lookupAndNavigate(code);
          }}
        />
      )}
    </>
  );
}
