import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

interface BottomSheetProps {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  originElement?: HTMLElement | null;
  glass?: boolean;
  offsetEndPx?: number;
  disableEscape?: boolean;
  disableFocusTrap?: boolean;
  children: ReactNode;
}

const DISMISS_THRESHOLD_PX = 110;
const MORPH_OPEN_MS = 420;
const MORPH_CLOSE_MS = 320;
const SHEET_OPEN_MS = 360;
const SHEET_CLOSE_MS = 230;
const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const MORPH_OPEN_EASING = 'cubic-bezier(0.16, 1, 0.3, 1)';
const MORPH_CLOSE_EASING = 'cubic-bezier(0.32, 0.72, 0, 1)';
const ENTER_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';
const EXIT_EASING = 'cubic-bezier(0.4, 0, 0.2, 1)';

const SPLIT_MOTION_MS = 440;
const SPLIT_MOTION_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

function computeSplitTransform(offsetEndPx: number, viewportWidth: number): string {
  if (offsetEndPx <= 0 || viewportWidth < 1024) {
    return 'none';
  }
  const leftZoneStart = 24;
  const leftZoneEnd = viewportWidth - offsetEndPx - 20;
  const availableWidth = Math.max(320, leftZoneEnd - leftZoneStart);
  const naturalSheetWidth = Math.min(512, viewportWidth - 48);
  const fitScale = Math.min(1, availableWidth / naturalSheetWidth);
  const targetCenter = (leftZoneStart + leftZoneEnd) / 2;
  const shiftX = Math.round(targetCenter - viewportWidth / 2);
  return `translate3d(${shiftX}px, 0, 0) scale(${fitScale.toFixed(3)})`;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function getLiveRect(el: HTMLElement | null | undefined): DOMRect | null {
  if (!el || !el.isConnected) return null;
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return null;
  return r;
}

function getOriginRadiusPx(el: HTMLElement | null | undefined): string {
  if (!el || typeof window === 'undefined') return '12px';
  const radius = window.getComputedStyle(el).borderRadius;
  return radius && radius !== '0px' ? radius : '12px';
}

function clearMorphStyles(panel: HTMLElement, content: HTMLElement | null): void {
  panel.style.position = '';
  panel.style.left = '';
  panel.style.top = '';
  panel.style.width = '';
  panel.style.height = '';
  panel.style.margin = '';
  panel.style.borderRadius = '';
  panel.style.overflow = '';
  panel.style.transition = '';
  panel.style.transform = '';
  panel.style.opacity = '';
  if (content) {
    content.style.opacity = '';
    content.style.transform = '';
    content.style.transition = '';
    content.style.minWidth = '';
  }
}

export function BottomSheet({
  open,
  title,
  subtitle,
  onClose,
  originElement,
  glass = false,
  offsetEndPx = 0,
  disableEscape = false,
  disableFocusTrap = false,
  children,
}: BottomSheetProps) {
  const backdropRef = useRef<HTMLDivElement>(null);
  const splitWrapperRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const dragStartY = useRef<number | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  const activeOriginRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const [rendered, setRendered] = useState(open);
  const [phase, setPhase] = useState<'enter' | 'open' | 'exit'>('enter');
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [keyboardOffsetPx, setKeyboardOffsetPx] = useState(0);
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280,
  );

  const disableEscapeRef = useRef(disableEscape);
  const disableFocusTrapRef = useRef(disableFocusTrap);

  onCloseRef.current = onClose;
  disableEscapeRef.current = disableEscape;
  disableFocusTrapRef.current = disableFocusTrap;

  if (open && originElement !== undefined) {
    activeOriginRef.current = originElement;
  }

  useLayoutEffect(() => {
    const reduced = prefersReducedMotion();
    const panel = sheetRef.current;
    const content = contentRef.current;
    const backdrop = backdropRef.current;

    if (open) {
      if (!rendered) {
        setRendered(true);
        return;
      }

      if (!panel || !backdrop) return;

      if (reduced) {
        clearMorphStyles(panel, content);
        backdrop.style.opacity = '1';
        backdrop.style.transition = 'none';
        setPhase('open');
        return;
      }

      const sourceEl = activeOriginRef.current;
      const originRect = getLiveRect(sourceEl);

      if (originRect) {
        // Measure natural final modal rect before overriding inline styles.
        clearMorphStyles(panel, content);
        const targetRect = panel.getBoundingClientRect();
        const originRadius = getOriginRadiusPx(sourceEl);
        const targetRadius = window.getComputedStyle(panel).borderRadius || '28px';

        // Pin panel at exact source row geometry (First frame).
        panel.style.position = 'fixed';
        panel.style.margin = '0';
        panel.style.left = `${originRect.left}px`;
        panel.style.top = `${originRect.top}px`;
        panel.style.width = `${originRect.width}px`;
        panel.style.height = `${originRect.height}px`;
        panel.style.borderRadius = originRadius;
        panel.style.overflow = 'hidden';
        panel.style.opacity = '1';
        panel.style.transform = 'translate3d(0, 0, 0)';
        panel.style.transition = 'none';

        if (content) {
          content.style.opacity = '0';
          content.style.transform = 'translate3d(0, 14px, 0)';
          content.style.transition = 'none';
          content.style.minWidth = `${targetRect.width}px`;
        }

        backdrop.style.opacity = '0';
        backdrop.style.transition = 'none';

        // Commit initial frame before starting morph.
        void panel.offsetWidth;

        // Play morph straight into target modal geometry.
        const geomTransition = `left ${MORPH_OPEN_MS}ms ${MORPH_OPEN_EASING}, top ${MORPH_OPEN_MS}ms ${MORPH_OPEN_EASING}, width ${MORPH_OPEN_MS}ms ${MORPH_OPEN_EASING}, height ${MORPH_OPEN_MS}ms ${MORPH_OPEN_EASING}, border-radius ${MORPH_OPEN_MS}ms ${MORPH_OPEN_EASING}`;
        panel.style.transition = geomTransition;
        panel.style.left = `${targetRect.left}px`;
        panel.style.top = `${targetRect.top}px`;
        panel.style.width = `${targetRect.width}px`;
        panel.style.height = `${targetRect.height}px`;
        panel.style.borderRadius = targetRadius;

        if (content) {
          content.style.transition = `opacity 260ms ${ENTER_EASING} 90ms, transform 340ms ${MORPH_OPEN_EASING} 70ms`;
          content.style.opacity = '1';
          content.style.transform = 'translate3d(0, 0, 0)';
        }

        backdrop.style.transition = `opacity 300ms ${ENTER_EASING}, background-color 360ms ${ENTER_EASING}`;
        backdrop.style.opacity = '1';

        const settleTimer = window.setTimeout(() => {
          if (sheetRef.current) {
            clearMorphStyles(sheetRef.current, contentRef.current);
          }
          if (backdropRef.current) {
            backdropRef.current.style.transition = '';
          }
          setPhase('open');
        }, MORPH_OPEN_MS + 20);

        return () => {
          window.clearTimeout(settleTimer);
        };
      }

      // Fallback smooth sheet entrance when no originElement is supplied.
      clearMorphStyles(panel, content);
      panel.style.opacity = '0';
      panel.style.transform = 'translate3d(0, 32px, 0) scale(0.965)';
      panel.style.transition = 'none';
      backdrop.style.opacity = '0';
      backdrop.style.transition = 'none';

      void panel.offsetWidth;

      panel.style.transition = `transform ${SHEET_OPEN_MS}ms ${ENTER_EASING}, opacity 260ms ${ENTER_EASING}`;
      panel.style.opacity = '1';
      panel.style.transform = 'translate3d(0, 0, 0) scale(1)';
      backdrop.style.transition = `opacity 280ms ${ENTER_EASING}, background-color 360ms ${ENTER_EASING}`;
      backdrop.style.opacity = '1';

      const timer = window.setTimeout(() => {
        if (backdropRef.current) {
          backdropRef.current.style.transition = '';
        }
        setPhase('open');
      }, SHEET_OPEN_MS + 10);
      return () => window.clearTimeout(timer);
    }

    if (!rendered) return;
    if (reduced || !panel || !backdrop) {
      setRendered(false);
      setPhase('enter');
      return;
    }

    setPhase('exit');
    const sourceEl = activeOriginRef.current;
    const originRect = getLiveRect(sourceEl);

    if (originRect) {
      const currentRect = panel.getBoundingClientRect();
      const originRadius = getOriginRadiusPx(sourceEl);

      // Clear split wrapper transform so position: fixed morph uses true viewport coords.
      if (splitWrapperRef.current) {
        splitWrapperRef.current.style.transition = 'none';
        splitWrapperRef.current.style.transform = 'none';
      }

      // Pin panel at its live current box so return morph starts smoothly from exact spot.
      panel.style.position = 'fixed';
      panel.style.margin = '0';
      panel.style.left = `${currentRect.left}px`;
      panel.style.top = `${currentRect.top}px`;
      panel.style.width = `${currentRect.width}px`;
      panel.style.height = `${currentRect.height}px`;
      panel.style.overflow = 'hidden';
      panel.style.transform = 'translate3d(0, 0, 0)';
      panel.style.transition = 'none';

      if (content) {
        content.style.minWidth = `${currentRect.width}px`;
        content.style.transition = `opacity 110ms ${EXIT_EASING}, transform 140ms ${EXIT_EASING}`;
        content.style.opacity = '0';
        content.style.transform = 'translate3d(0, 8px, 0)';
      }

      void panel.offsetWidth;

      const geomTransition = `left ${MORPH_CLOSE_MS}ms ${MORPH_CLOSE_EASING}, top ${MORPH_CLOSE_MS}ms ${MORPH_CLOSE_EASING}, width ${MORPH_CLOSE_MS}ms ${MORPH_CLOSE_EASING}, height ${MORPH_CLOSE_MS}ms ${MORPH_CLOSE_EASING}, border-radius ${MORPH_CLOSE_MS}ms ${MORPH_CLOSE_EASING}, opacity ${MORPH_CLOSE_MS}ms ${EXIT_EASING}`;
      panel.style.transition = geomTransition;
      panel.style.left = `${originRect.left}px`;
      panel.style.top = `${originRect.top}px`;
      panel.style.width = `${originRect.width}px`;
      panel.style.height = `${originRect.height}px`;
      panel.style.borderRadius = originRadius;
      panel.style.opacity = '0.25';

      backdrop.style.transition = `opacity ${MORPH_CLOSE_MS - 40}ms ${EXIT_EASING}`;
      backdrop.style.opacity = '0';

      const timer = window.setTimeout(() => {
        setRendered(false);
        setPhase('enter');
        activeOriginRef.current = null;
      }, MORPH_CLOSE_MS + 20);
      return () => window.clearTimeout(timer);
    }

    panel.style.transition = `transform 220ms ${EXIT_EASING}, opacity 180ms ${EXIT_EASING}`;
    panel.style.opacity = '0';
    panel.style.transform = 'translate3d(0, 24px, 0) scale(0.97)';
    backdrop.style.transition = `opacity 200ms ${EXIT_EASING}`;
    backdrop.style.opacity = '0';

    const timer = window.setTimeout(() => {
      setRendered(false);
      setPhase('enter');
    }, SHEET_CLOSE_MS);
    return () => window.clearTimeout(timer);
  }, [open, rendered]);

  useEffect(() => {
    if (!open) {
      setDragOffsetY(0);
      setKeyboardOffsetPx(0);
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        previousFocusRef.current?.focus?.();
      }
      return;
    }

    wasOpenRef.current = true;
    previousFocusRef.current = document.activeElement as HTMLElement | null;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (!disableEscapeRef.current && !event.defaultPrevented) {
          onCloseRef.current();
        }
        return;
      }

      if (disableFocusTrapRef.current || event.key !== 'Tab' || !sheetRef.current) return;
      const focusables = Array.from(
        sheetRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      );
      if (focusables.length === 0) return;

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (!first || !last) return;

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    const handleViewportResize = () => {
      setViewportWidth(window.innerWidth);
      const vv = window.visualViewport;
      if (!vv) return;
      const offset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      setKeyboardOffsetPx(offset);
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleViewportResize);
    window.visualViewport?.addEventListener('resize', handleViewportResize);
    window.visualViewport?.addEventListener('scroll', handleViewportResize);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleViewportResize);
      window.visualViewport?.removeEventListener('resize', handleViewportResize);
      window.visualViewport?.removeEventListener('scroll', handleViewportResize);
    };
  }, [open]);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (phase !== 'open') return;
    dragStartY.current = event.clientY;
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragStartY.current === null) return;
    const delta = Math.max(0, event.clientY - dragStartY.current);
    setDragOffsetY(delta);
  };

  const handlePointerUp = () => {
    if (dragStartY.current === null) return;
    const shouldDismiss = dragOffsetY >= DISMISS_THRESHOLD_PX;
    dragStartY.current = null;
    setDragOffsetY(0);
    if (shouldDismiss) {
      onCloseRef.current();
    }
  };

  if (!rendered) return null;

  const reduced = prefersReducedMotion();
  const splitTransform = computeSplitTransform(offsetEndPx, viewportWidth);

  const glassBackdropStyle = glass
    ? {
        backgroundColor: offsetEndPx > 0 ? 'rgb(0 0 0 / 0.24)' : 'rgb(0 0 0 / 0.36)',
        transition: reduced
          ? 'none'
          : `opacity 300ms ${ENTER_EASING}, background-color ${SPLIT_MOTION_MS}ms ${SPLIT_MOTION_EASING}`,
      }
    : undefined;

  const glassSheetStyle = glass
    ? {
        backgroundColor: 'rgb(20 16 12 / 0.80)',
        backgroundImage:
          'linear-gradient(160deg, rgb(255 241 214 / 0.06), transparent 34%), radial-gradient(26rem 14rem at 0% 0%, rgb(229 162 36 / 0.14), transparent 70%)',
        backdropFilter: 'blur(18px) saturate(150%)',
        WebkitBackdropFilter: 'blur(18px) saturate(150%)',
        borderColor: 'rgb(255 241 214 / 0.18)',
        boxShadow:
          '0 28px 80px -20px rgb(0 0 0 / 0.88), inset 0 1px 0 rgb(255 241 214 / 0.18), inset 0 0 0 1px rgb(246 196 83 / 0.06)',
      }
    : undefined;

  return createPortal(
    <div
      ref={backdropRef}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-6"
      role="dialog"
      aria-modal={disableFocusTrap ? undefined : 'true'}
      aria-label={title}
      style={{
        opacity: 0,
        willChange: 'opacity',
        ...glassBackdropStyle,
        ...(keyboardOffsetPx > 0 ? { paddingBottom: `${keyboardOffsetPx}px` } : {}),
      }}
      onClick={() => onCloseRef.current()}
    >
      <div
        ref={splitWrapperRef}
        className="flex w-full max-w-lg justify-center"
        style={{
          transform: open ? splitTransform : 'none',
          transformOrigin: 'center center',
          transition: reduced
            ? 'none'
            : `transform ${SPLIT_MOTION_MS}ms ${SPLIT_MOTION_EASING}`,
          willChange: offsetEndPx > 0 ? 'transform' : undefined,
        }}
      >
        <div
          ref={sheetRef}
          className="safe-bottom flex max-h-[90dvh] w-full max-w-lg flex-col rounded-t-[28px] border border-line-strong bg-[#14100d] shadow-[0_-18px_64px_-12px_rgb(0_0_0/0.85),inset_0_1px_0_rgb(255_241_214/0.08)] sm:rounded-[28px]"
          style={{
            willChange: 'transform, opacity, width, height, left, top, border-radius',
            ...glassSheetStyle,
            ...(dragOffsetY > 0
              ? {
                  transform: `translate3d(0, ${dragOffsetY}px, 0)`,
                  transition: 'none',
                }
              : {}),
          }}
          onClick={(event) => event.stopPropagation()}
        >
        <div
          ref={contentRef}
          className="flex min-h-0 flex-1 flex-col"
          style={{ willChange: 'transform, opacity' }}
        >
          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className="flex cursor-grab touch-none justify-center pt-3 pb-1 active:cursor-grabbing sm:hidden"
          >
            <div className="h-1.5 w-11 rounded-full bg-white/20" />
          </div>

          <div className="flex items-start justify-between gap-3 px-6 pt-3 pb-4 sm:pt-6">
            <div className="min-w-0">
              <h2
                dir="auto"
                className="font-display text-[22px] font-medium leading-tight tracking-[-0.02em] text-ink"
              >
                {title}
              </h2>
              {subtitle && (
                <p className="mt-1 text-[13px] leading-snug text-muted">{subtitle}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => onCloseRef.current()}
              aria-label="Close panel"
              className="-me-2 inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-white/[0.08] text-ink-soft transition-[transform,background-color,color] duration-150 hover:bg-white/[0.15] hover:text-ink active:scale-95"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="mx-6 h-px bg-line" />
          <div className="overflow-y-auto overscroll-contain px-6 py-5">{children}</div>
        </div>
      </div>
      </div>
    </div>,
    document.body,
  );
}
