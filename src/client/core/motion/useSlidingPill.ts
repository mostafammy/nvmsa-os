import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';

interface PillGeometry {
  left: number;
  width: number;
  height: number;
  top: number;
  ready: boolean;
}

const INITIAL_PILL: PillGeometry = { left: 0, width: 0, height: 0, top: 0, ready: false };

/**
 * Tracks the active tab button inside a scrollable or wrapped tab container
 * and returns GPU-friendly inline styles for a single gliding active pill.
 * Zero extra bundle cost compared to layout projection.
 */
export function useSlidingPill<T extends string>(activeKey: T) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Map<string, HTMLElement>>(new Map());
  const [pill, setPill] = useState<PillGeometry>(INITIAL_PILL);
  const hasAnimatedRef = useRef(false);

  const registerItem = useCallback((key: T) => {
    return (node: HTMLElement | null) => {
      if (node) {
        itemRefs.current.set(key, node);
      } else {
        itemRefs.current.delete(key);
      }
    };
  }, []);

  const measure = useCallback(() => {
    const container = containerRef.current;
    const activeEl = itemRefs.current.get(activeKey);
    if (!container || !activeEl) {
      setPill((prev) => (prev.ready ? INITIAL_PILL : prev));
      return;
    }
    const next: PillGeometry = {
      left: activeEl.offsetLeft,
      top: activeEl.offsetTop,
      width: activeEl.offsetWidth,
      height: activeEl.offsetHeight,
      ready: activeEl.offsetWidth > 0,
    };
    setPill((prev) =>
      prev.ready === next.ready &&
      prev.left === next.left &&
      prev.top === next.top &&
      prev.width === next.width &&
      prev.height === next.height
        ? prev
        : next,
    );
  }, [activeKey]);

  useLayoutEffect(() => {
    measure();
    const raf = window.requestAnimationFrame(() => {
      hasAnimatedRef.current = true;
    });
    return () => window.cancelAnimationFrame(raf);
  }, [measure]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    const activeEl = itemRefs.current.get(activeKey);
    if (activeEl) observer.observe(activeEl);
    return () => observer.disconnect();
  }, [activeKey, measure]);

  const prefersReduced =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const pillStyle: CSSProperties = {
    position: 'absolute',
    left: 0,
    top: 0,
    width: `${pill.width}px`,
    height: `${pill.height}px`,
    borderRadius: '9999px',
    backgroundColor: 'var(--color-brand)',
    pointerEvents: 'none',
    transform: `translate3d(${pill.left}px, ${pill.top}px, 0)`,
    opacity: pill.ready ? 1 : 0,
    transition:
      hasAnimatedRef.current && !prefersReduced
        ? 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), width 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 160ms ease'
        : 'opacity 140ms ease',
    willChange: 'transform, width',
  };

  return { containerRef, registerItem, pillStyle, ready: pill.ready };
}
