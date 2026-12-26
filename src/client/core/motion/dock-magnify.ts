/**
 * Smooth macOS Dock magnification physics (cosine-squared bell curve).
 * Slope is 0 at both the peak and the outer edge for seamless entry/exit.
 */
export function computeDockMagnification(
  distance: number,
  radius: number,
  maxBoost: number,
): number {
  if (radius <= 0 || maxBoost <= 0 || distance < 0 || distance >= radius) {
    return 1;
  }
  const normalized = distance / radius;
  const bell = Math.cos(normalized * Math.PI * 0.5);
  return 1 + maxBoost * bell * bell;
}

export function canUseDockMagnify(): boolean {
  if (typeof window === 'undefined') return false;
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return finePointer && !reduced;
}

/**
 * Binds continuous proximity magnification onto a single floating Dock pill (e.g. NourFab).
 * Updates GPU transform directly inside rAF for zero React re-renders.
 */
export function bindSingleDockPill(
  el: HTMLElement,
  options: {
    radius?: number;
    maxBoost?: number;
    maxLiftPx?: number;
    isDisabled?: () => boolean;
  } = {},
): () => void {
  if (!canUseDockMagnify()) return () => undefined;

  const radius = options.radius ?? 148;
  const maxBoost = options.maxBoost ?? 0.16;
  const maxLiftPx = options.maxLiftPx ?? 5;

  let rafId: number | null = null;
  let lastScale = 1;
  let lastLift = 0;

  const apply = (scale: number, lift: number) => {
    lastScale = scale;
    lastLift = lift;
    el.style.transform = `translate3d(0, ${(-lift).toFixed(2)}px, 0) scale(${scale.toFixed(4)})`;
  };

  const reset = () => {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (lastScale !== 1 || lastLift !== 0) {
      el.style.transition = 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1)';
      apply(1, 0);
    }
  };

  const onPointerMove = (event: PointerEvent) => {
    if (options.isDisabled?.()) {
      reset();
      return;
    }
    if (rafId !== null) return;
    const { clientX, clientY } = event;
    rafId = window.requestAnimationFrame(() => {
      rafId = null;
      if (options.isDisabled?.()) return;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dist = Math.hypot(clientX - cx, clientY - cy);
      if (dist >= radius) {
        if (lastScale !== 1 || lastLift !== 0) {
          el.style.transition = 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)';
          apply(1, 0);
        }
        return;
      }
      const scale = computeDockMagnification(dist, radius, maxBoost);
      const lift = ((scale - 1) / maxBoost) * maxLiftPx;
      el.style.transition = 'transform 90ms ease-out';
      apply(scale, lift);
    });
  };

  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('pointerleave', reset);
  window.addEventListener('blur', reset);

  return () => {
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerleave', reset);
    window.removeEventListener('blur', reset);
    if (rafId !== null) window.cancelAnimationFrame(rafId);
    el.style.transform = '';
  };
}

/**
 * Binds macOS Dock neighbor magnification onto a horizontal row of buttons/controls.
 * Each `[data-dock-item]` inside `container` magnifies smoothly based on cursor X distance.
 */
export function bindDockRow(
  container: HTMLElement,
  options: {
    radius?: number;
    maxBoost?: number;
    maxLiftPx?: number;
  } = {},
): () => void {
  if (!canUseDockMagnify()) return () => undefined;

  const radius = options.radius ?? 96;
  const maxBoost = options.maxBoost ?? 0.16;
  const maxLiftPx = options.maxLiftPx ?? 3.5;

  let rafId: number | null = null;

  const getItems = () =>
    Array.from(container.querySelectorAll<HTMLElement>('[data-dock-item]'));

  const resetAll = () => {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    for (const item of getItems()) {
      item.style.transition = 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)';
      item.style.transform = 'translate3d(0, 0px, 0) scale(1)';
    }
  };

  const onPointerMove = (event: PointerEvent) => {
    if (rafId !== null) return;
    const { clientX } = event;
    rafId = window.requestAnimationFrame(() => {
      rafId = null;
      for (const item of getItems()) {
        const rect = item.getBoundingClientRect();
        if (rect.width === 0) continue;
        const cx = rect.left + rect.width / 2;
        const dist = Math.abs(clientX - cx);
        const scale = computeDockMagnification(dist, radius, maxBoost);
        const lift = maxBoost > 0 ? ((scale - 1) / maxBoost) * maxLiftPx : 0;
        item.style.transition = 'transform 95ms ease-out';
        item.style.transform = `translate3d(0, ${(-lift).toFixed(2)}px, 0) scale(${scale.toFixed(4)})`;
      }
    });
  };

  container.addEventListener('pointermove', onPointerMove, { passive: true });
  container.addEventListener('pointerleave', resetAll);

  return () => {
    container.removeEventListener('pointermove', onPointerMove);
    container.removeEventListener('pointerleave', resetAll);
    if (rafId !== null) window.cancelAnimationFrame(rafId);
    for (const item of getItems()) {
      item.style.transition = 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)';
      item.style.transform = '';
    }
  };
}
