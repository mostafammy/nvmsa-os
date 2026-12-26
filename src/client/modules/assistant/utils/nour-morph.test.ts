import { describe, expect, it } from 'vitest';
import {
  computeNourMorphGeometry,
  getCloseDropOffset,
  getTargetPanelRect,
  shiftMorphRect,
  type MorphRect,
} from './nour-morph';

function extractPxValues(clipPath: string): number[] {
  return [...clipPath.matchAll(/(\d+)px/g)].map((m) => Number(m[1]));
}

describe('nour-morph', () => {
  it('maps desktop 1440x900 pill rect to exact panel-relative insets', () => {
    const viewport = { width: 1440, height: 900 };
    const panel = getTargetPanelRect(viewport, true, false);
    const pill: MorphRect = {
      width: 112,
      height: 44,
      right: 1416,
      bottom: 876,
      left: 1304,
      top: 832,
    };

    const geom = computeNourMorphGeometry(pill, viewport, true, false);
    const collapsed = extractPxValues(geom.collapsedClipPath);
    const expanded = extractPxValues(geom.expandedClipPath);

    expect(collapsed).toHaveLength(8);
    expect(expanded).toHaveLength(8);

    const [top, right, bottom, left] = collapsed as [number, number, number, number];
    expect(top + bottom + pill.height).toBe(panel.height);
    expect(left + right + pill.width).toBe(panel.width);
    expect(expanded).toEqual([0, 0, 0, 0, 28, 28, 28, 28]);
    expect(geom.originCenterX).toBe(Math.round(left + pill.width / 2));
    expect(geom.originCenterY).toBe(Math.round(top + pill.height / 2));
  });

  it('maps mobile 390x844 pill rect to exact insets and rounded-top expanded corners', () => {
    const viewport = { width: 390, height: 844 };
    const panel = getTargetPanelRect(viewport, false, false);
    const pill: MorphRect = {
      width: 96,
      height: 44,
      right: 374,
      bottom: 760,
      left: 278,
      top: 716,
    };

    const geom = computeNourMorphGeometry(pill, viewport, false, false);
    const collapsed = extractPxValues(geom.collapsedClipPath);
    const expanded = extractPxValues(geom.expandedClipPath);

    expect(collapsed).toHaveLength(8);
    expect(expanded).toHaveLength(8);

    const [top, right, bottom, left] = collapsed as [number, number, number, number];
    expect(top + bottom + pill.height).toBe(panel.height);
    expect(left + right + pill.width).toBe(panel.width);
    expect(expanded).toEqual([0, 0, 0, 0, 28, 28, 0, 0]);
  });

  it('uses a valid non-negative bottom-right fallback when origin is null', () => {
    const viewport = { width: 1280, height: 720 };
    const geom = computeNourMorphGeometry(null, viewport, true, false);
    const collapsed = extractPxValues(geom.collapsedClipPath);
    const expanded = extractPxValues(geom.expandedClipPath);

    expect(collapsed).toHaveLength(8);
    expect(expanded).toHaveLength(8);
    for (const val of collapsed) {
      expect(val).toBeGreaterThanOrEqual(0);
    }
    expect(geom.originCenterX).toBeGreaterThan(0);
    expect(geom.originCenterY).toBeGreaterThan(0);
  });

  it('shifts close target slightly above and inward before the button drops home', () => {
    const desktopOffset = getCloseDropOffset(true);
    const mobileOffset = getCloseDropOffset(false);
    expect(desktopOffset.y).toBeLessThan(0);
    expect(desktopOffset.x).toBeLessThan(0);
    expect(mobileOffset.y).toBeLessThan(0);
    expect(mobileOffset.x).toBe(0);

    const pill: MorphRect = {
      width: 112,
      height: 44,
      right: 1416,
      bottom: 876,
      left: 1304,
      top: 832,
    };
    const shifted = shiftMorphRect(pill, desktopOffset);
    expect(shifted.width).toBe(pill.width);
    expect(shifted.height).toBe(pill.height);
    expect(shifted.top).toBe(pill.top + desktopOffset.y);
    expect(shifted.left).toBe(pill.left + desktopOffset.x);
  });
});
