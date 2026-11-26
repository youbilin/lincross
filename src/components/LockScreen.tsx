import { useEffect, useRef, useState, type FormEvent } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type { AuthStatusResponse } from '../../shared/types';
import { BrandLogo } from './BrandLogo';

interface LockScreenProps {
  configured: boolean;
  onUnlocked: (status: AuthStatusResponse) => void;
}

export function LockScreen({ configured, onUnlocked }: LockScreenProps) {
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shakeKey, setShakeKey] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password.trim() || loading) return;
    setLoading(true);
    setError(null);

    try {
      const status = await api.login(password.trim());
      onUnlocked(status);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '解锁失败，请重试');
      setShakeKey((k) => k + 1);
      inputRef.current?.select();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-4 py-10">
      <motion.div
        key={shakeKey}
        initial={{ opacity: 0, y: 14, scale: 0.98 }}
        animate={
          shakeKey > 0
            ? { opacity: 1, y: 0, scale: 1, x: [0, -8, 8, -5, 5, 0] }
            : { opacity: 1, y: 0, scale: 1 }
        }
        transition={
          shakeKey > 0
            ? { duration: 0.36 }
            : { type: 'spring', stiffness: 360, damping: 30 }
        }
        className="surface-card w-full max-w-[380px] rounded-2xl p-7"
      >
        <div className="mb-6 flex items-center gap-3.5">
          <BrandLogo size={42} className="shrink-0 drop-shadow-sm" />
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Lincross
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              输入访问密码解锁此设备（自动记住 30 天）
            </p>
          </div>
        </div>

        {!configured ? (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-800 dark:text-amber-200">
            服务端尚未设置 <code className="font-mono-num font-semibold">ACCESS_PASSWORD</code>。请在本地{' '}
            <code className="font-mono-num">.dev.vars</code> 或 Cloudflare Secrets 中配置后刷新。
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="relative">
              <input
                ref={inputRef}
                type={showPwd ? 'text' : 'password'}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="输入访问密码"
                autoComplete="current-password"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/80 py-3 pr-11 pl-4 text-sm text-slate-900 outline-none transition focus:border-sky-500 focus:bg-white focus:ring-4 focus:ring-sky-500/10 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-100 dark:focus:border-sky-400 dark:focus:bg-white/[0.06]"
              />
              <button
                type="button"
                onClick={() => setShowPwd((v) => !v)}
                aria-label={showPwd ? '隐藏密码' : '显示密码'}
                className="absolute top-1/2 right-3 -translate-y-1/2 rounded-lg p-1.5 text-slate-400 transition hover:text-slate-600 dark:hover:text-slate-200"
              >
                {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>

            {error && (
              <p className="text-xs font-medium text-red-600 dark:text-red-400">{error}</p>
            )}

            <button
              type="submit"
              disabled={loading || !password.trim()}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800 active:scale-[0.99] disabled:opacity-50 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400"
            >
              <span>{loading ? '正在验证...' : '解锁并进入'}</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        )}

        <div className="mt-5 flex items-center justify-center gap-1.5 text-xs text-slate-400 dark:text-slate-500">
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>HttpOnly 签名 Cookie · 上传与取件全站加密保护</span>
        </div>
      </motion.div>
    </div>
  );
}
