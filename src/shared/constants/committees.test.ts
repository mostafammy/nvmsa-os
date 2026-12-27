import { describe, expect, it } from 'vitest';
import {
  ACCENT_PALETTE,
  getOrgUnitBadgeClass,
  STANDING_COMMITTEES,
  SUPPORT_DIVISIONS,
} from './index';

describe('Standing Committee Official IFMSA Colors', () => {
  it('maps each standing committee to its official IFMSA dark-OS accent token', () => {
    const byCode = Object.fromEntries(STANDING_COMMITTEES.map((c) => [c.code, c.accentToken]));
    expect(byCode).toEqual({
      SCOPH: 'orange',
      SCORA: 'red',
      SCORP: 'green',
      SCOME: 'slate',
      SCOPE: 'sky',
      SCORE: 'blue',
    });
  });

  it('keeps badgeClass synchronized with ACCENT_PALETTE for every committee and division', () => {
    for (const unit of [...STANDING_COMMITTEES, ...SUPPORT_DIVISIONS]) {
      expect(unit.badgeClass, unit.code).toBe(ACCENT_PALETTE[unit.accentToken].badgeClass);
    }
  });

  it('resolves org unit badge classes case-insensitively and falls back to slate', () => {
    expect(getOrgUnitBadgeClass('SCORP')).toBe(ACCENT_PALETTE.green.badgeClass);
    expect(getOrgUnitBadgeClass('scome')).toBe(ACCENT_PALETTE.slate.badgeClass);
    expect(getOrgUnitBadgeClass(' scope ')).toBe(ACCENT_PALETTE.sky.badgeClass);
    expect(getOrgUnitBadgeClass('SCORE')).toBe(ACCENT_PALETTE.blue.badgeClass);
    expect(getOrgUnitBadgeClass('SCORA')).toBe(ACCENT_PALETTE.red.badgeClass);
    expect(getOrgUnitBadgeClass('SCOPH')).toBe(ACCENT_PALETTE.orange.badgeClass);
    expect(getOrgUnitBadgeClass('EB')).toBe(ACCENT_PALETTE.indigo.badgeClass);
    expect(getOrgUnitBadgeClass('UNKNOWN')).toBe(ACCENT_PALETTE.slate.badgeClass);
    expect(getOrgUnitBadgeClass(null)).toBe(ACCENT_PALETTE.slate.badgeClass);
  });
});
