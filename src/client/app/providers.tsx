import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '../core/auth/useSession';

interface ToastItem {
  id: string;
  message: string;
  tone: 'info' | 'success' | 'error';
  phase: 'enter' | 'open' | 'exit';
}

interface ToastContextValue {
  pushToast: (message: string, tone?: ToastItem['tone']) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
    },
  },
});

function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const id of timers) {
        window.clearTimeout(id);
      }
      timers.clear();
    };
  }, []);

  const pushToast = useCallback((message: string, tone: ToastItem['tone'] = 'info') => {
    const id = crypto.randomUUID().slice(0, 8);
    setToasts((prev) => [...prev.slice(-3), { id, message, tone, phase: 'enter' }]);
    const openTimerId = window.setTimeout(() => {
      timersRef.current.delete(openTimerId);
      setToasts((prev) =>
        prev.map((item) => (item.id === id && item.phase === 'enter' ? { ...item, phase: 'open' } : item)),
      );
    }, 16);
    timersRef.current.add(openTimerId);

    const exitTimerId = window.setTimeout(() => {
      timersRef.current.delete(exitTimerId);
      setToasts((prev) =>
        prev.map((item) => (item.id === id ? { ...item, phase: 'exit' } : item)),
      );
      const removeTimerId = window.setTimeout(() => {
        timersRef.current.delete(removeTimerId);
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, 200);
      timersRef.current.add(removeTimerId);
    }, 3320);
    timersRef.current.add(exitTimerId);
  }, []);

  return (
    <ToastContext.Provider value={{ pushToast }}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-24 z-50 flex flex-col items-center gap-2 px-4 lg:bottom-8"
      >
        {toasts.map((toast) => {
          const isOpen = toast.phase === 'open';
          const isExit = toast.phase === 'exit';
          return (
            <div
              key={toast.id}
              role="status"
              className={`pointer-events-auto rounded-full border px-4 py-2.5 text-[13px] font-medium shadow-[0_18px_40px_-10px_rgb(0_0_0/0.8)] backdrop-blur-xl ${
                toast.tone === 'error'
                  ? 'border-red-400/35 bg-red-700/95 text-white'
                  : toast.tone === 'success'
                    ? 'border-brand-glow/45 bg-brand text-brand-ink font-semibold'
                    : 'border-line-strong bg-elevated/95 text-ink'
              }`}
              style={{
                opacity: isOpen ? 1 : 0,
                transform: isOpen
                  ? 'translate3d(0, 0, 0) scale(1)'
                  : isExit
                    ? 'translate3d(0, 10px, 0) scale(0.95)'
                    : 'translate3d(0, 18px, 0) scale(0.96)',
                transition: isExit
                  ? 'opacity 180ms cubic-bezier(0.4, 0, 0.2, 1), transform 180ms cubic-bezier(0.4, 0, 0.2, 1)'
                  : 'opacity 240ms cubic-bezier(0.22, 1, 0.36, 1), transform 240ms cubic-bezier(0.22, 1, 0.36, 1)',
                willChange: 'transform, opacity',
              }}
            >
              {toast.message}
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

function ServiceWorkerUpdateBanner() {
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const handleSwWaiting = (event: Event) => {
      const custom = event as CustomEvent<ServiceWorker>;
      if (custom.detail) {
        setWaitingWorker(custom.detail);
        window.requestAnimationFrame(() => setVisible(true));
      }
    };
    window.addEventListener('nvmsa-sw-waiting', handleSwWaiting);
    return () => window.removeEventListener('nvmsa-sw-waiting', handleSwWaiting);
  }, []);

  if (!waitingWorker) return null;

  return (
    <div
      role="status"
      className="fixed inset-x-4 top-[72px] z-40 mx-auto flex max-w-md items-center justify-between gap-3 rounded-full border border-brand-glow/35 bg-elevated/95 py-2 ps-4 pe-2 text-[13px] font-medium text-ink shadow-[0_18px_40px_-12px_rgb(0_0_0/0.85)] backdrop-blur-xl"
      style={{
        opacity: visible ? 1 : 0,
        transform: visible ? 'translate3d(0, 0, 0) scale(1)' : 'translate3d(0, -14px, 0) scale(0.97)',
        transition:
          'opacity 240ms cubic-bezier(0.22, 1, 0.36, 1), transform 240ms cubic-bezier(0.22, 1, 0.36, 1)',
        willChange: 'transform, opacity',
      }}
    >
      <span>A new NVMSA OS update is ready.</span>
      <button
        type="button"
        onClick={() => {
          waitingWorker.postMessage({ type: 'SKIP_WAITING' });
          window.location.reload();
        }}
        className="press inline-flex min-h-11 cursor-pointer items-center rounded-full bg-brand px-4 text-[13px] font-semibold text-brand-ink transition-colors hover:bg-brand-strong"
      >
        Reload
      </button>
    </div>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used inside AppProviders');
  }
  return ctx;
}

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <ToastProvider>
          <ServiceWorkerUpdateBanner />
          {children}
        </ToastProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}
