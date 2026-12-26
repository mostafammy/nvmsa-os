export interface MorphRect {
  readonly top: number;
  readonly left: number;
  readonly right: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

export interface NourMorphGeometry {
  readonly collapsedClipPath: string;
  readonly expandedClipPath: string;
  readonly originCenterX: number;
  readonly originCenterY: number;
}

const DESKTOP_MARGIN = 12;
const DESKTOP_COMPACT_WIDTH = 448;
const DESKTOP_WIDE_WIDTH = 560;
const FALLBACK_PILL_WIDTH = 104;
const FALLBACK_PILL_HEIGHT = 44;
const FALLBACK_PILL_INSET = 12;

export function getCloseDropOffset(isDesktop: boolean): { readonly x: number; readonly y: number } {
  return isDesktop ? { x: -10, y: -32 } : { x: 0, y: -26 };
}

export function shiftMorphRect(
  rect: MorphRect,
  offset: { readonly x: number; readonly y: number },
): MorphRect {
  return {
    top: rect.top + offset.y,
    bottom: rect.bottom + offset.y,
    left: rect.left + offset.x,
    right: rect.right + offset.x,
    width: rect.width,
    height: rect.height,
  };
}

export function getTargetPanelRect(
  viewport: { width: number; height: number },
  isDesktop: boolean,
  wide: boolean,
): MorphRect {
  if (isDesktop) {
    const width = Math.min(
      wide ? DESKTOP_WIDE_WIDTH : DESKTOP_COMPACT_WIDTH,
      Math.max(280, viewport.width - DESKTOP_MARGIN * 2),
    );
    const height = Math.max(320, viewport.height - DESKTOP_MARGIN * 2);
    const top = DESKTOP_MARGIN;
    const right = viewport.width - DESKTOP_MARGIN;
    const left = right - width;
    const bottom = viewport.height - DESKTOP_MARGIN;
    return { top, left, right, bottom, width, height };
  }

  const width = viewport.width;
  const height = Math.round(viewport.height * 0.9);
  const left = 0;
  const right = viewport.width;
  const bottom = viewport.height;
  const top = viewport.height - height;
  return { top, left, right, bottom, width, height };
}

export function computeNourMorphGeometry(
  origin: MorphRect | null,
  viewport: { width: number; height: number },
  isDesktop: boolean,
  wide: boolean,
): NourMorphGeometry {
  const panel = getTargetPanelRect(viewport, isDesktop, wide);

  const source: MorphRect = origin ?? {
    width: FALLBACK_PILL_WIDTH,
    height: FALLBACK_PILL_HEIGHT,
    right: panel.right - FALLBACK_PILL_INSET,
    bottom: panel.bottom - FALLBACK_PILL_INSET,
    left: panel.right - FALLBACK_PILL_INSET - FALLBACK_PILL_WIDTH,
    top: panel.bottom - FALLBACK_PILL_INSET - FALLBACK_PILL_HEIGHT,
  };

  const pillH = Math.max(1, Math.min(source.height, panel.height));
  const pillW = Math.max(1, Math.min(source.width, panel.width));

  const top = Math.max(0, Math.min(source.top - panel.top, panel.height - pillH));
  const bottom = Math.max(0, Math.min(panel.bottom - source.bottom, panel.height - top - pillH));
  const left = Math.max(0, Math.min(source.left - panel.left, panel.width - pillW));
  const right = Math.max(0, Math.min(panel.right - source.right, panel.width - left - pillW));
  const pillRadius = Math.max(16, Math.round(pillH / 2));

  const collapsedClipPath = `inset(${Math.round(top)}px ${Math.round(right)}px ${Math.round(bottom)}px ${Math.round(left)}px round ${pillRadius}px ${pillRadius}px ${pillRadius}px ${pillRadius}px)`;
  const expandedClipPath = isDesktop
    ? 'inset(0px 0px 0px 0px round 28px 28px 28px 28px)'
    : 'inset(0px 0px 0px 0px round 28px 28px 0px 0px)';

  return {
    collapsedClipPath,
    expandedClipPath,
    originCenterX: Math.round(left + pillW / 2),
    originCenterY: Math.round(top + pillH / 2),
  };
}
