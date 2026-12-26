import { describe, expect, it } from 'vitest';
import {
  aggregateMemberScore,
  calculateBasePoints,
  calculateLedgerPoints,
  computeSummaryTotals,
  formatPoints,
  isModifierAllowedForPillar,
  isPrivatePillar,
  isSafeProofUrl,
  normalizeArabicEnglishName,
  PointsScaled,
} from './index';

describe('Deterministic Fixed-Point Scoring Engine', () => {
  const standardRule = {
    levelMultiplierX100: 150, // National 1.50
    roleMultiplierX100: 200,  // Moderator 2.00
    baseUnitPointsX100: 600,  // Base 6.00
    isFlatPoints: false,
    flatPointsX100: null,
  };

  const localBaseRule = {
    levelMultiplierX100: 100, // Local 1.00
    roleMultiplierX100: 100,  // Attendee 1.00
    baseUnitPointsX100: 600,  // Base 6.00
    isFlatPoints: false,
    flatPointsX100: null,
  };

  const flatPenaltyRule = {
    levelMultiplierX100: 100,
    roleMultiplierX100: -100,
    baseUnitPointsX100: 600,
    isFlatPoints: true,
    flatPointsX100: -100,
  };

  it('computes exact integer base points for multiplier and flat rules', () => {
    expect(calculateBasePoints(standardRule)).toBe(1800); // 18.00
    expect(calculateBasePoints(localBaseRule)).toBe(600); // 6.00
    expect(calculateBasePoints(flatPenaltyRule)).toBe(-100); // -1.00
    expect(() =>
      calculateBasePoints({ ...flatPenaltyRule, flatPointsX100: null }),
    ).toThrow('Flat-points rule is missing flatPointsX100');
  });

  it('applies all 5 modifier strategies with zero IEEE-754 float drift', () => {
    expect(calculateLedgerPoints(localBaseRule, 'NONE')).toBe(600);
    expect(calculateLedgerPoints(localBaseRule, 'ONLINE_PAIR_MINUS_THIRD')).toBe(400);
    expect(calculateLedgerPoints(localBaseRule, 'CI_VIOLATION_MINUS_50')).toBe(300);
    expect(calculateLedgerPoints(localBaseRule, 'ACTIVE_BONUS_PLUS_2')).toBe(800);
    expect(calculateLedgerPoints(localBaseRule, 'FAIR_WIN_DOUBLE_BONUS')).toBe(1200);

    // 1000 * 2 / 3 = 666.666... -> rounded cleanly to 667 (6.67)
    const oddRule = { ...localBaseRule, baseUnitPointsX100: 1000 };
    expect(calculateLedgerPoints(oddRule, 'ONLINE_PAIR_MINUS_THIRD')).toBe(667);
    expect(Number.isSafeInteger(calculateLedgerPoints(oddRule, 'ONLINE_PAIR_MINUS_THIRD'))).toBe(true);
  });

  it('handles negative multipliers and negation cleanly', () => {
    const cocRule = {
      levelMultiplierX100: 100,
      roleMultiplierX100: -500,
      baseUnitPointsX100: 100,
      isFlatPoints: true,
      flatPointsX100: -500,
    };
    expect(calculateLedgerPoints(cocRule, 'NONE')).toBe(-500);
    expect(PointsScaled.negate(PointsScaled.fromRaw(-500))).toBe(500);
    expect(PointsScaled.negate(PointsScaled.fromRaw(0))).toBe(0);
    expect(PointsScaled.toDisplay(PointsScaled.fromRaw(667))).toBe(6.67);
  });

  it('aggregates raw and weighted pillar scores deterministically via basis points', () => {
    const pillars = {
      repPointsX100: 1000,   // 30% -> 300
      mgrPointsX100: 2000,   // 20% -> 400
      corePointsX100: 3000,  // 40% -> 1200
      discPointsX100: -200,  // 5%  -> -10
      behavPointsX100: 400,  // 5%  -> 20
    };

    expect(aggregateMemberScore(pillars, 'RAW_ACCUMULATIVE')).toBe(6200);
    expect(aggregateMemberScore(pillars, 'WEIGHTED_PILLAR')).toBe(1910);

    const summary = computeSummaryTotals(pillars);
    expect(summary.rawTotalX100).toBe(6200);
    expect(summary.weightedTotalX100).toBe(1910);
    expect(summary.publicTotalX100).toBe(6000);
  });

  it('enforces modifier pillar restrictions and private pillar defaults', () => {
    expect(isPrivatePillar('DISCIPLINE')).toBe(true);
    expect(isPrivatePillar('BEHAVIORS')).toBe(true);
    expect(isPrivatePillar('CORE_WORK')).toBe(false);
    expect(isModifierAllowedForPillar('NONE', 'DISCIPLINE')).toBe(true);
    expect(isModifierAllowedForPillar('CI_VIOLATION_MINUS_50', 'CORE_WORK')).toBe(true);
    expect(isModifierAllowedForPillar('CI_VIOLATION_MINUS_50', 'DISCIPLINE')).toBe(false);
    expect(isModifierAllowedForPillar('ONLINE_PAIR_MINUS_THIRD', 'MANAGERIAL')).toBe(false);
  });

  it('validates safe https proof URLs and rejects unsafe schemes or local hosts', () => {
    expect(isSafeProofUrl('https://drive.google.com/file/d/abc123/view')).toBe(true);
    expect(isSafeProofUrl('http://drive.google.com/file/d/abc')).toBe(false);
    expect(isSafeProofUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeProofUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSafeProofUrl('https://127.0.0.1/proof')).toBe(false);
    expect(isSafeProofUrl('https://localhost:3000/proof')).toBe(false);
    expect(isSafeProofUrl('https://192.168.1.5/proof')).toBe(false);
    expect(isSafeProofUrl('https://user:pass@drive.google.com/file')).toBe(false);
    expect(isSafeProofUrl('https://drive.google.com/' + 'a'.repeat(1025))).toBe(false);
  });

  it('normalizes Arabic and English names and formats display points', () => {
    expect(normalizeArabicEnglishName('  أَحْمَدُ   إبراهيم  ')).toBe('احمد ابراهيم');
    expect(normalizeArabicEnglishName('  Nour  El-Din ')).toBe('nour el-din');
    expect(formatPoints(600)).toBe('+6');
    expect(formatPoints(667)).toBe('+6.67');
    expect(formatPoints(650)).toBe('+6.5');
    expect(formatPoints(-100)).toBe('-1');
    expect(formatPoints(0)).toBe('0');
  });
});
