import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { RefreshCw, X } from 'lucide-react';
import { Button } from '../ui/Button';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface PwaContextValue {
  needRefresh: boolean;
  canInstall: boolean;
  isStandalone: boolean;
  isIosSafari: boolean;
  promptInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
  checkForUpdate: () => Promise<boolean>;
  applyUpdate: () => Promise<void>;
}

const PwaContext = createContext<PwaContextValue | null>(null);

export function PwaProvider({ children }: { children: ReactNode }) {
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const [dismissedUpdate, setDismissedUpdate] = useState(false);
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true
    );
  });

  const isIosSafari =
    typeof navigator !== 'undefined' &&
    /iPad|iPhone|iPod/.test(navigator.userAgent) &&
    !/CriOS|FxiOS|EdgiOS/.test(navigator.userAgent);

  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      registrationRef.current = registration;
      // Check immediately on load
      registration.update().catch(() => {});
    },
    onRegisterError(err) {
      console.warn('Service Worker registration skipped:', err);
    },
  });

  // Periodic check every 60s, on tab return (visibilitychange), and on reconnect (online)
  useEffect(() => {
    const triggerCheck = () => {
      registrationRef.current?.update().catch(() => {});
    };

    const intervalId = window.setInterval(triggerCheck, 60_000);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        triggerCheck();
      }
    };
    const handleOnline = () => {
      triggerCheck();
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('online', handleOnline);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  // Capture beforeinstallprompt & display-mode changes
  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallEvent(e as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setInstallEvent(null);
      setIsStandalone(true);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  // Reset dismiss banner if a new update arrives
  useEffect(() => {
    if (needRefresh) {
      setDismissedUpdate(false);
    }
  }, [needRefresh]);

  const checkForUpdate = useCallback(async (): Promise<boolean> => {
    const reg = registrationRef.current;
    if (!reg) return false;
    try {
      await reg.update();
      return Boolean(reg.waiting || reg.installing);
    } catch {
      return false;
    }
  }, []);

  const applyUpdate = useCallback(async () => {
    await updateServiceWorker(true);
  }, [updateServiceWorker]);

  const promptInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (!installEvent) return 'unavailable';
    await installEvent.prompt();
    const { outcome } = await installEvent.userChoice;
    if (outcome === 'accepted') {
      setInstallEvent(null);
    }
    return outcome;
  }, [installEvent]);

  return (
    <PwaContext.Provider
      value={{
        needRefresh,
        canInstall: Boolean(installEvent) && !isStandalone,
        isStandalone,
        isIosSafari,
        promptInstall,
        checkForUpdate,
        applyUpdate,
      }}
    >
      {children}
      {needRefresh && !dismissedUpdate && (
        <div
          role="alert"
          className="fixed inset-x-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] z-50 mx-auto flex max-w-md items-center justify-between gap-3 rounded-md border border-brand/40 bg-surface-raised px-4 py-3 md:right-6 md:left-auto md:bottom-6"
        >
          <div className="min-w-0">
            <p className="text-sm font-semibold text-ink">Đã có phiên bản mới</p>
            <p className="text-xs text-ink-muted">
              Tải lại để cập nhật GV Star mới nhất.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <Button size="sm" variant="primary" onClick={() => void applyUpdate()}>
              <RefreshCw className="h-3.5 w-3.5" />
              Tải lại
            </Button>
            <button
              type="button"
              onClick={() => setDismissedUpdate(true)}
              aria-label="Để sau"
              className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-md text-xs font-medium text-ink-muted hover:bg-surface-subtle hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </PwaContext.Provider>
  );
}

export function usePwa(): PwaContextValue {
  const ctx = useContext(PwaContext);
  if (!ctx) {
    throw new Error('usePwa phải được dùng bên trong PwaProvider');
  }
  return ctx;
}
