import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Clipboard, Upload, UploadCloud } from 'lucide-react';
import type { AuthStatusResponse, PublicConfig, ShareSummaryDTO, StorageUsage, UserRole } from '../shared/types';
import { api } from './lib/api';
import { CloudDrawer } from './components/CloudDrawer';
import { ClipboardPanel } from './components/ClipboardPanel';
import { FileUploadPanel } from './components/FileUploadPanel';
import { Header, type NavTab } from './components/Header';
import { LockScreen } from './components/LockScreen';
import { ReceivePanel } from './components/ReceivePanel';
import { ShareSuccessCard } from './components/ShareSuccessCard';
import { ToastProvider, useToast } from './components/Toast';
import { PickupPage } from './pages/PickupPage';

type SendMode = 'files' | 'clipboard';

function parsePickupCodeFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/s\/([^/?#]+)/i);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

function AppShell() {
  const { toast } = useToast();
  const [authLoading, setAuthLoading] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [configured, setConfigured] = useState(true);
  const [role, setRole] = useState<UserRole>('guest');
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [storage, setStorage] = useState<StorageUsage | null>(null);

  const [pickupCode, setPickupCode] = useState<string | null>(() =>
    parsePickupCodeFromPath(window.location.pathname)
  );
  const [activeTab, setActiveTab] = useState<NavTab>('send');
  const [sendMode, setSendMode] = useState<SendMode>('files');
  const [createdShare, setCreatedShare] = useState<{ share: ShareSummaryDTO; manageToken: string } | null>(null);
  const [cloudDrawerOpen, setCloudDrawerOpen] = useState(false);

  const isAdmin = role === 'admin';

  // Global drag & paste bridges
  const [globalDragActive, setGlobalDragActive] = useState(false);
  const [droppedFiles, setDroppedFiles] = useState<File[]>([]);
  const [pastedText, setPastedText] = useState<string | null>(null);

  // Theme state
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    document.documentElement.classList.contains('dark') ? 'dark' : 'light'
  );

  const toggleTheme = () => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      document.documentElement.classList.toggle('dark', next === 'dark');
      try {
        localStorage.setItem('lincross-theme', next);
      } catch {
        // ignore
      }
      return next;
    });
  };

  const applyAuthStatus = useCallback((status: AuthStatusResponse) => {
    setConfigured(status.configured);
    setAuthenticated(status.authenticated);
    setRole(status.role ?? 'guest');
    if (status.config) setConfig(status.config);
    setStorage(status.storage ?? null);
  }, []);

  useEffect(() => {
    api
      .getAuthStatus()
      .then(applyAuthStatus)
      .catch(() => {
        setAuthenticated(false);
      })
      .finally(() => setAuthLoading(false));
  }, [applyAuthStatus]);

  // Browser history sync
  useEffect(() => {
    const onPopState = () => {
      setPickupCode(parsePickupCodeFromPath(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateToPickup = useCallback((code: string) => {
    const clean = code.trim();
    if (!clean) return;
    const nextUrl = `/s/${encodeURIComponent(clean)}`;
    if (window.location.pathname !== nextUrl) {
      window.history.pushState({}, '', nextUrl);
    }
    setPickupCode(clean);
  }, []);

  const navigateHome = useCallback((tab: NavTab = 'send') => {
    if (window.location.pathname !== '/') {
      window.history.pushState({}, '', '/');
    }
    setPickupCode(null);
    setActiveTab(tab);
  }, []);

  // Global drag-and-drop overlay (works anywhere when logged in on send/home view)
  useEffect(() => {
    if (!authenticated || pickupCode) return;
    let dragDepth = 0;

    const onDragEnter = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
      dragDepth++;
      setGlobalDragActive(true);
    };

    const onDragOver = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
    };

    const onDragLeave = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) setGlobalDragActive(false);
    };

    const onDrop = (e: DragEvent) => {
      if (!e.dataTransfer?.files?.length) return;
      e.preventDefault();
      dragDepth = 0;
      setGlobalDragActive(false);
      const files = Array.from(e.dataTransfer.files);
      setCreatedShare(null);
      setActiveTab('send');
      setSendMode('files');
      setDroppedFiles(files);
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [authenticated, pickupCode]);

  // Global Ctrl+V paste support (files/screenshots -> file queue; text -> clipboard tab when not typing in an input)
  useEffect(() => {
    if (!authenticated || pickupCode) return;

    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditingField =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      const files = Array.from(e.clipboardData?.files ?? []);
      if (files.length > 0) {
        e.preventDefault();
        setCreatedShare(null);
        setActiveTab('send');
        setSendMode('files');
        setDroppedFiles(files);
        toast(`已从剪贴板添加 ${files.length} 个文件`, 'info');
        return;
      }

      if (!isEditingField) {
        const text = e.clipboardData?.getData('text/plain');
        if (text && text.trim().length > 0 && activeTab === 'send') {
          e.preventDefault();
          setCreatedShare(null);
          setSendMode('clipboard');
          setPastedText(text);
          toast('已粘贴文本到在线粘贴板', 'info');
        }
      }
    };

    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [authenticated, pickupCode, activeTab, toast]);

  const handleLogout = async () => {
    await api.logout().catch(() => {});
    setAuthenticated(false);
    setCreatedShare(null);
    toast('已锁定当前设备', 'info');
  };

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-xs text-slate-400">
        正在连接 Lincross...
      </div>
    );
  }

  if (!authenticated) {
    return <LockScreen configured={configured} onUnlocked={applyAuthStatus} />;
  }

  return (
    <div className="min-h-screen">
      <Header
        activeTab={activeTab}
        isPickupRoute={Boolean(pickupCode)}
        onSelectTab={(tab) => navigateHome(tab)}
        storage={storage}
        onOpenCloudDrawer={() => setCloudDrawerOpen(true)}
        theme={theme}
        onToggleTheme={toggleTheme}
        onLogout={handleLogout}
      />

      {pickupCode ? (
        <PickupPage
          code={pickupCode}
          userRole={role}
          onBackHome={() => navigateHome('send')}
          onStorageUpdate={setStorage}
        />
      ) : (
        <main className="mx-auto max-w-3xl px-4 py-7 sm:px-6 sm:py-11">
          <AnimatePresence mode="wait">
            {activeTab === 'send' ? (
              <motion.div
                key="tab-send"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18 }}
              >
                {createdShare ? (
                  <ShareSuccessCard
                    share={createdShare.share}
                    onReset={() => setCreatedShare(null)}
                    onOpenShare={navigateToPickup}
                    onDeleteShare={async (id) => {
                      const res = await api.deleteShare(id, createdShare.manageToken);
                      if (res.storage) setStorage(res.storage);
                    }}
                  />
                ) : (
                  <div className="surface-card rounded-3xl p-5 sm:p-7">
                    {/* Sub-mode switcher: Files vs Clipboard */}
                    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                      <div className="relative inline-flex items-center rounded-xl bg-slate-100 p-1 dark:bg-white/[0.06]">
                        {(
                          [
                            { id: 'files', label: '传文件', icon: Upload },
                            { id: 'clipboard', label: '在线粘贴板', icon: Clipboard },
                          ] as const
                        ).map((item) => {
                          const Icon = item.icon;
                          const active = sendMode === item.id;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => setSendMode(item.id)}
                              className={`relative z-10 inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors sm:text-sm ${
                                active
                                  ? 'text-slate-900 dark:text-white'
                                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                              }`}
                            >
                              {active && (
                                <motion.span
                                  layoutId="send-mode-pill"
                                  transition={{ type: 'spring', stiffness: 480, damping: 34 }}
                                  className="absolute inset-0 -z-10 rounded-lg bg-white shadow-xs dark:bg-white/14"
                                />
                              )}
                              <Icon className="h-3.5 w-3.5" />
                              <span>{item.label}</span>
                            </button>
                          );
                        })}
                      </div>

                      <span className="text-xs text-slate-400 dark:text-slate-500">
                        默认 12h 定时自动删除 · 走 CF 边缘节点加速
                      </span>
                    </div>

                    {config && (
                      <AnimatePresence mode="wait">
                        {sendMode === 'files' ? (
                          <motion.div
                            key="mode-files"
                            initial={{ opacity: 0, x: -6 }}
                            animate={{ opacity: 1, x: 0 }}
                            exit={{ opacity: 0, x: 6 }}
                            transition={{ duration: 0.14 }}
                          >
                            <FileUploadPanel
                              config={config}
                              storage={storage}
                              droppedFiles={droppedFiles}
                              onConsumedDroppedFiles={() => setDroppedFiles([])}
                              onSuccess={(share, manageToken, nextStorage) => {
                                setCreatedShare({ share, manageToken });
                                if (nextStorage) setStorage(nextStorage);
                                toast('上传完成，口令与二维码已生成', 'success');
                              }}
                              onStorageUpdate={setStorage}
                              onOpenCloudDrawer={() => setCloudDrawerOpen(true)}
                            />
                          </motion.div>
                        ) : (
                          <motion.div
                            key="mode-clipboard"
                            initial={{ opacity: 0, x: 6 }}
                            animate={{ opacity: 1, x: 0 }}
                            exit={{ opacity: 0, x: -6 }}
                            transition={{ duration: 0.14 }}
                          >
                            <ClipboardPanel
                              key={pastedText ? 'pasted' : 'normal'}
                              config={config}
                              initialText={pastedText ?? ''}
                              onSuccess={(share, manageToken, nextStorage) => {
                                setPastedText(null);
                                setCreatedShare({ share, manageToken });
                                if (nextStorage) setStorage(nextStorage);
                                toast('粘贴板已保存，口令已生成', 'success');
                              }}
                              onStorageUpdate={setStorage}
                            />
                          </motion.div>
                        )}
                      </AnimatePresence>
                    )}
                  </div>
                )}
              </motion.div>
            ) : (
              <motion.div
                key="tab-receive"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18 }}
                className="surface-card rounded-3xl p-6 sm:p-10"
              >
                <ReceivePanel onOpenCode={navigateToPickup} />
              </motion.div>
            )}
          </AnimatePresence>
        </main>
      )}

      {/* Fullscreen Magnetic Drop Overlay */}
      <AnimatePresence>
        {globalDragActive && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-6 backdrop-blur-sm"
          >
            <motion.div
              initial={{ scale: 0.94 }}
              animate={{ scale: 1 }}
              exit={{ scale: 0.96 }}
              className="flex flex-col items-center rounded-3xl border-2 border-dashed border-sky-400 bg-white/95 px-12 py-10 text-center shadow-2xl dark:bg-[#11151d]/95"
            >
              <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-sky-500/15 text-sky-500">
                <UploadCloud className="h-7 w-7" />
              </div>
              <p className="text-lg font-semibold text-slate-900 dark:text-white">
                松开鼠标即可加入上传队列
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                支持一次拖入多个文件，自动合并为同一取件口令
              </p>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <CloudDrawer
        open={cloudDrawerOpen}
        isAdmin={isAdmin}
        onClose={() => setCloudDrawerOpen(false)}
        storage={storage}
        onStorageChange={setStorage}
        onOpenShare={navigateToPickup}
      />
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AppShell />
    </ToastProvider>
  );
}
