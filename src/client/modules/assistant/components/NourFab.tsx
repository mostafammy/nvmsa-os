import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Sparkles } from 'lucide-react';
import { useSession } from '../../../core/auth/useSession';
import { Button } from '../../../ui/Button';
import { bindSingleDockPill } from '../utils/dock-magnify';
import { getCloseDropOffset, type MorphRect } from '../utils/nour-morph';

const loadNourPanel = () =>
  import('./NourPanel').then((m) => ({ default: m.NourPanel }));

const loadDomMotion = () => import('../../../core/motion/domAnimation');

const LazyNourPanel = lazy(loadNourPanel);

export function NourFab() {
  const { user } = useSession();
  const [open, setOpen] = useState(false);
  const [hasOpened, setHasOpened] = useState(false);
  const [originRect, setOriginRect] = useState<MorphRect | null>(null);
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)').matches : false,
  );
  const buttonWrapRef = useRef<HTMLDivElement>(null);
  const dockPillRef = useRef<HTMLDivElement>(null);
  const openRef = useRef(open);
  const wasOpenRef = useRef(false);
  const closeReasonRef = useRef<'drag' | 'default'>('default');
  const dropAnimRef = useRef<Animation | null>(null);

  const cancelDropAnimation = useCallback(() => {
    if (dropAnimRef.current) {
      dropAnimRef.current.cancel();
      dropAnimRef.current = null;
    }
  }, []);

  useEffect(() => {
    openRef.current = open;
  }, [open]);

  // Play the mid-air catch & gravity drop settle when closing from the panel morph
  useEffect(() => {
    const el = buttonWrapRef.current;
    if (open) {
      wasOpenRef.current = true;
      cancelDropAnimation();
      return;
    }
    if (!wasOpenRef.current || !el) return;
    wasOpenRef.current = false;

    const wasDragDismiss = closeReasonRef.current === 'drag';
    closeReasonRef.current = 'default';
    if (wasDragDismiss) return;

    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced || typeof el.animate !== 'function') return;

    const { x: dx, y: dy } = getCloseDropOffset(window.innerWidth >= 640);
    cancelDropAnimation();

    const anim = el.animate(
      [
        {
          transform: `translate3d(${dx}px, ${dy}px, 0) scale(1.06)`,
          opacity: 0,
          offset: 0,
        },
        {
          transform: `translate3d(${dx}px, ${dy}px, 0) scale(1.05)`,
          opacity: 1,
          offset: 0.14,
        },
        {
          transform: `translate3d(${Math.round(dx * 0.55)}px, ${Math.round(dy * 0.7)}px, 0) scale(1.02)`,
          opacity: 1,
          offset: 0.28,
        },
        {
          transform: 'translate3d(0px, 3px, 0) scale(1.04, 0.94)',
          opacity: 1,
          offset: 0.62,
        },
        {
          transform: 'translate3d(0px, -4px, 0) scale(0.99, 1.02)',
          opacity: 1,
          offset: 0.79,
        },
        {
          transform: 'translate3d(0px, 0px, 0) scale(1, 1)',
          opacity: 1,
          offset: 1,
        },
      ],
      {
        duration: 620,
        delay: 340,
        easing: 'linear',
        fill: 'backwards',
      },
    );
    dropAnimRef.current = anim;
    anim.onfinish = () => {
      if (dropAnimRef.current === anim) {
        dropAnimRef.current = null;
      }
    };
  }, [open, cancelDropAnimation]);

  const handleClose = useCallback((reason: 'drag' | 'default' = 'default') => {
    closeReasonRef.current = reason;
    setOpen(false);
  }, []);

  useEffect(() => {
    return () => cancelDropAnimation();
  }, [cancelDropAnimation]);

  useEffect(() => {
    const el = dockPillRef.current;
    if (!el || !user) return;
    return bindSingleDockPill(el, {
      radius: 152,
      maxBoost: 0.16,
      maxLiftPx: 5,
      isDisabled: () => openRef.current,
    });
  }, [user]);

  const captureOriginRect = useCallback(() => {
    const rect = buttonWrapRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;
    setOriginRect({
      top: rect.top,
      left: rect.left,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
    });
  }, []);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const handleChange = () => setIsDesktop(mq.matches);
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  useEffect(() => {
    if (!user) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'j') {
        event.preventDefault();
        setOpen((prev) => {
          if (!prev) {
            captureOriginRect();
            setHasOpened(true);
          }
          return !prev;
        });
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [user, captureOriginRect]);

  if (!user) return null;

  const handleOpen = () => {
    cancelDropAnimation();
    captureOriginRect();
    setHasOpened(true);
    setOpen(true);
  };

  const handlePrefetch = () => {
    void loadNourPanel();
    void loadDomMotion();
  };

  return createPortal(
    <>
      <div
        ref={buttonWrapRef}
        className="fixed z-40"
        style={{
          right: isDesktop ? '1.5rem' : '1rem',
          bottom: isDesktop ? '1.5rem' : '5.25rem',
          opacity: open ? 0 : 1,
          transform: open ? 'scale(0.94)' : 'scale(1)',
          pointerEvents: open ? 'none' : 'auto',
          willChange: 'transform, opacity',
          transition: open
            ? 'opacity 160ms ease, transform 200ms cubic-bezier(0.32, 0.02, 0.16, 1)'
            : 'opacity 140ms ease',
        }}
      >
        <div
          ref={dockPillRef}
          style={{ willChange: 'transform', transformOrigin: 'center bottom' }}
        >
          <Button
            size="sm"
            aria-label="Open Nour NVMSA Assistant (Command J)"
            onPointerEnter={handlePrefetch}
            onFocus={handlePrefetch}
            onClick={handleOpen}
          >
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            <span>Nour</span>
            {isDesktop && (
              <kbd
                className="inline-flex rounded border px-1.5 py-0.5 font-mono text-[12px] leading-none"
                style={{
                  borderColor: 'rgb(20 14 7 / 0.25)',
                  backgroundColor: 'rgb(20 14 7 / 0.1)',
                }}
              >
                ⌘J
              </kbd>
            )}
          </Button>
        </div>
      </div>

      {hasOpened && (
        <Suspense fallback={null}>
          <LazyNourPanel
            open={open}
            originRect={originRect}
            onClose={handleClose}
          />
        </Suspense>
      )}
    </>,
    document.body,
  );
}
