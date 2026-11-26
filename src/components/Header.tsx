import { motion } from 'motion/react';
import { Cloud, Lock, Moon, Sun } from 'lucide-react';
import type { StorageUsage } from '../../shared/types';
import { formatBytes } from '../lib/format';
import { BrandLogo } from './BrandLogo';

export type NavTab = 'send' | 'receive';

interface HeaderProps {
  activeTab: NavTab;
  isPickupRoute: boolean;
  onSelectTab: (tab: NavTab) => void;
  storage: StorageUsage | null;
  onOpenCloudDrawer: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onLogout: () => void;
}

export function Header({
  activeTab,
  isPickupRoute,
  onSelectTab,
  storage,
  onOpenCloudDrawer,
  theme,
  onToggleTheme,
  onLogout,
}: HeaderProps) {
  const usagePercent = storage?.percent ?? 0;
  const isNearFull = usagePercent >= 80;

  return (
    <header className="glass-bar sticky top-0 z-30">
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
        {/* Brand */}
        <button
          type="button"
          onClick={() => onSelectTab('send')}
          className="group flex items-center gap-2.5 text-left"
        >
          <BrandLogo
            size={32}
            className="shrink-0 drop-shadow-xs transition-transform duration-200 group-hover:scale-105"
          />
          <span className="text-[15px] font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Lincross
          </span>
        </button>

        {/* Center Segmented Nav */}
        <nav
          aria-label="主功能切换"
          className="relative flex items-center rounded-full border border-slate-200/80 bg-slate-200/55 p-0.5 dark:border-white/10 dark:bg-white/[0.05]"
        >
          {(
            [
              { id: 'send', label: '发送' },
              { id: 'receive', label: '取件' },
            ] as const
          ).map((item) => {
            const active = !isPickupRoute && activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`relative z-10 rounded-full px-4 py-1 text-xs font-medium transition-colors sm:px-5 sm:text-sm ${
                  active
                    ? 'text-slate-900 dark:text-white'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="main-nav-pill"
                    transition={{ type: 'spring', stiffness: 480, damping: 34 }}
                    className="absolute inset-0 -z-10 rounded-full bg-white shadow-sm dark:bg-white/15"
                  />
                )}
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Right Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={onOpenCloudDrawer}
            title="打开跨设备云端记录与空间管理"
            className="flex items-center gap-2 rounded-full border border-slate-200/80 bg-white/80 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:border-slate-300 hover:bg-white dark:border-white/10 dark:bg-white/[0.05] dark:text-slate-200 dark:hover:bg-white/[0.09]"
          >
            <Cloud className={`h-3.5 w-3.5 ${isNearFull ? 'text-amber-500' : 'text-sky-500'}`} />
            <span className="hidden sm:inline">云端</span>
            {storage && (
              <span className="font-mono-num hidden text-[11px] text-slate-500 md:inline dark:text-slate-400">
                {formatBytes(storage.usedBytes)} / {formatBytes(storage.maxBytes)}
              </span>
            )}
            {storage && storage.activeShares > 0 && (
              <span className="font-mono-num rounded-full bg-sky-500/12 px-1.5 py-0.5 text-[10px] font-semibold text-sky-600 dark:text-sky-300">
                {storage.activeShares}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? '切换浅色模式' : '切换深色模式'}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-200/80 bg-white/80 text-slate-600 transition hover:bg-white hover:text-slate-900 dark:border-white/10 dark:bg-white/[0.05] dark:text-slate-300 dark:hover:bg-white/[0.09] dark:hover:text-white"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={onLogout}
            title="锁定设备并退出登录"
            aria-label="锁定设备"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-200/80 bg-white/80 text-slate-500 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600 dark:border-white/10 dark:bg-white/[0.05] dark:text-slate-400 dark:hover:border-red-500/30 dark:hover:bg-red-500/15 dark:hover:text-red-300"
          >
            <Lock className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
}
