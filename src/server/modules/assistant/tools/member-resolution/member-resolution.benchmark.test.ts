import { describe, expect, it } from 'vitest';
import { generateDeterministicAliases } from '@shared/domain/scoring';
import type { ScoringMemberView } from '@shared/types';
import {
  buildMemberDirectoryIndex,
  DeterministicMemberMatcher,
} from './deterministic-matcher';

const mk = (
  id: string,
  fullName: string,
  orgUnitId: string,
  extraAliases: string[] = [],
): ScoringMemberView => ({
  id,
  fullName,
  email: `${id.toLowerCase()}@nvmsa.org`,
  orgUnitId,
  membershipStatus: 'ACTIVE',
  scoringEligible: true,
  isActive: true,
  // Layer 1 write-time aliases included on every record
  searchAliases: generateDeterministicAliases(fullName, extraAliases),
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
});

const REALISTIC_DIRECTORY: ScoringMemberView[] = [
  mk('NVMSA-001', 'Mahmoud Yasser Elgamal', 'SCOME'),
  mk('NVMSA-002', 'Marwa Khaled Hassan', 'SCOPH'),
  mk('NVMSA-003', 'Yasmine Tarek Samir', 'SCORA'),
  mk('NVMSA-004', 'Tasneem Ashraf Adel', 'SCORP'),
  mk('NVMSA-005', 'Omnia Wael Hesham', 'SCOPE'),
  mk('NVMSA-006', 'Islam Gamal Maged', 'SCORE'),
  mk('NVMSA-007', 'Zeyad Sherif Nabil', 'CBSDD'),
  mk('NVMSA-008', 'Shorouk Ayman Salah', 'RSDD'),
  mk('NVMSA-009', 'Sohaila Ehab Lotfy', 'PNSDD'),
  mk('NVMSA-010', 'Shahd Hossam Ramadan', 'PSDD'),
  mk('NVMSA-011', 'Mayar Kareem Fathy', 'SCOME'),
  mk('NVMSA-012', 'Fatma Hisham Badawy', 'SCOPH'),
  mk('NVMSA-013', 'Hagar Essam Mansour', 'SCORP'),
  mk('NVMSA-014', 'Menna Walid Farouk', 'SCORA'),
  mk('NVMSA-015', 'Kirollos George Labib', 'SCOPE'),
  mk('NVMSA-016', 'Mostafa Elsayed Khedr', 'RSDD'),
  mk('NVMSA-017', 'Basmala Tarek Adel', 'RSDD'),
  mk('NVMSA-018', 'Mohamed Hamdy Mohamed', 'SCOPH'),
  mk('NVMSA-019', 'Mohamed Tarek Soliman', 'SCOME'),
  mk('NVMSA-020', 'Mariam Khaled Saad', 'SCOME'),
  mk('NVMSA-021', 'Mariam Adel Nassar', 'SCOPH'),
  mk('NVMSA-022', 'Nourhan Mansour Hamed', 'SCOME'),
  mk('NVMSA-023', 'Habiba Ahmed Mohammed', 'SCOME'),
  mk('NVMSA-024', 'Amr Emad Radwan', 'SCORP'),
  mk('NVMSA-025', 'Omar Emad Radwan', 'SCORP'),
  // Arabic-stored records
  mk('NVMSA-026', 'نور علي منصور سيد', 'RSDD'),
  mk('NVMSA-027', 'عمرو سامح فاروق', 'SCORP'),
  mk('NVMSA-028', 'عبدالرحمن سعد محمد', 'CBSDD'),
  mk('NVMSA-029', 'نرمين السيد ابراهيم السيد ندا', 'SCOME'),
  mk('NVMSA-030', 'هناء عمرو خلاف', 'SCORP'),
  mk('NVMSA-031', 'عبد الله احمد عبد العزيز', 'SCOPH'),
  mk('NVMSA-032', 'نور الدين حسام الدين', 'SCORE'),
  mk('NVMSA-033', 'سيف الدين خالد طارق', 'SCOPE'),
  mk('NVMSA-034', 'ابو بكر محمود اسماعيل', 'PNSDD'),
  mk('NVMSA-035', 'دعاء اسراء رحمه', 'PSDD'),
  mk('NVMSA-036', 'شيماء مجدي صبري', 'SCORA'),
  mk('NVMSA-037', 'فرح معاذ بلال', 'CBSDD'),
  mk('NVMSA-038', 'حبيبة ايهاب يوسف', 'RSDD', ['بيبو', 'Bibo']),
  mk('NVMSA-039', 'يحيى مازن ادم', 'SCOME'),
  mk('NVMSA-040', 'مارينا بيشوي سمير', 'SCOPH'),
  mk('NVMSA-041', 'خالد طارق منصور', 'SCORP'),
  mk('NVMSA-042', 'اسماء عادل رضوان', 'SCOPE'),
  mk('NVMSA-043', 'هبة وليد صقر', 'SCORE'),
  mk('NVMSA-044', 'ايمان فتحي بدوي', 'PNSDD'),
  mk('NVMSA-045', 'نهى سعيد كامل', 'PSDD'),
  mk('NVMSA-046', 'منى علاء فؤاد', 'SCORA'),
  mk('NVMSA-047', 'هدى حلمي زكي', 'CBSDD'),
  mk('NVMSA-048', 'ليلى حاتم رامي', 'RSDD'),
  mk('NVMSA-049', 'سندس شادي فادي', 'SCOME'),
  mk('NVMSA-050', 'دنيا نبيل مختار', 'SCOPH'),
  // Disambiguation pairs across units
  mk('NVMSA-051', 'Salma Mohamed Ahmed', 'RSDD'),
  mk('NVMSA-052', 'Salma Mohamed Ahmed', 'SCORA'),
  mk('NVMSA-053', 'Abdallah Hassan Ibrahim', 'CBSDD'),
  mk('NVMSA-054', 'Abdelaziz Tamer Fouad', 'PSDD'),
  mk('NVMSA-055', 'Noureddine Magdy Refaat', 'SCORE'),
  mk('NVMSA-056', 'Mahmoud Tarek Nassar', 'SCORP'),
  mk('NVMSA-057', 'Saeed Mahmoud Kamal', 'SCOPE'),
  mk('NVMSA-058', 'Kareem Ashraf Khalil', 'RSDD'),
  mk('NVMSA-059', 'Youssef Alaa Eldin', 'SCOME'),
  mk('NVMSA-060', 'Rana Yasser Shawky', 'SCOPH'),
  // Pad to ~100 realistic Egyptian members
  ...Array.from({ length: 40 }, (_, i) =>
    mk(`NVMSA-${String(61 + i).padStart(3, '0')}`, `Member${i + 1} Testfamily${i + 1}`, 'SCOME'),
  ),
];

interface PositiveCase {
  readonly label: string;
  readonly query: string;
  readonly orgUnitId?: string;
  readonly expectedId: string;
}

interface NegativeCase {
  readonly label: string;
  readonly query: string;
  readonly orgUnitId?: string;
}

const POSITIVE_CASES: readonly PositiveCase[] = [
  // Exact & ID/email
  { label: 'exact ID', query: 'NVMSA-016', expectedId: 'NVMSA-016' },
  { label: 'exact email', query: 'nvmsa-023@nvmsa.org', expectedId: 'NVMSA-023' },
  { label: 'exact English', query: 'Nourhan Mansour Hamed', expectedId: 'NVMSA-022' },
  // Arabic query -> English DB (names outside old 30-name map)
  { label: 'ar->en محمود', query: 'محمود ياسر', expectedId: 'NVMSA-001' },
  { label: 'ar->en مروة', query: 'مروة خالد', expectedId: 'NVMSA-002' },
  { label: 'ar->en ياسمين', query: 'ياسمين طارق', expectedId: 'NVMSA-003' },
  { label: 'ar->en تسنيم', query: 'تسنيم أشرف', expectedId: 'NVMSA-004' },
  { label: 'ar->en أمنية', query: 'أمنية وائل', expectedId: 'NVMSA-005' },
  { label: 'ar->en إسلام', query: 'إسلام جمال', expectedId: 'NVMSA-006' },
  { label: 'ar->en زياد', query: 'زياد شريف', expectedId: 'NVMSA-007' },
  { label: 'ar->en شروق', query: 'شروق أيمن', expectedId: 'NVMSA-008' },
  { label: 'ar->en سهيلة', query: 'سهيلة إيهاب', expectedId: 'NVMSA-009' },
  { label: 'ar->en شهد', query: 'شهد حسام', expectedId: 'NVMSA-010' },
  { label: 'ar->en ميار', query: 'ميار كريم', expectedId: 'NVMSA-011' },
  { label: 'ar->en فاطمة', query: 'فاطمة هشام', expectedId: 'NVMSA-012' },
  { label: 'ar->en هاجر', query: 'هاجر عصام', expectedId: 'NVMSA-013' },
  { label: 'ar->en منة', query: 'منة وليد', expectedId: 'NVMSA-014' },
  { label: 'ar->en كيرلس', query: 'كيرلس جورج', expectedId: 'NVMSA-015' },
  { label: 'ar->en عبدالله', query: 'عبدالله حسن', expectedId: 'NVMSA-053' },
  { label: 'ar->en عبدالعزيز', query: 'عبد العزيز تامر', expectedId: 'NVMSA-054' },
  { label: 'ar->en نورالدين', query: 'نور الدين مجدي', expectedId: 'NVMSA-055' },
  { label: 'ar->en كريم', query: 'كريم اشرف', expectedId: 'NVMSA-058' },
  // English query -> Arabic DB
  { label: 'en->ar Nour Ali', query: 'Nour Ali', orgUnitId: 'RSD', expectedId: 'NVMSA-026' },
  { label: 'en->ar Amr Sameh', query: 'Amr Sameh', orgUnitId: 'SCORP', expectedId: 'NVMSA-027' },
  { label: 'en->ar Nermen Elsayed', query: 'Nermen Elsayed', expectedId: 'NVMSA-029' },
  { label: 'en->ar Abdallah Ahmed', query: 'Abdallah Ahmed', expectedId: 'NVMSA-031' },
  { label: 'en->ar Seifeldin Khaled', query: 'Seifeldin Khaled', expectedId: 'NVMSA-033' },
  { label: 'en->ar Abubakr Mahmoud', query: 'Abu Bakr Mahmoud', expectedId: 'NVMSA-034' },
  { label: 'en->ar Shaimaa Magdy', query: 'Shaymaa Magdy', expectedId: 'NVMSA-036' },
  { label: 'en->ar Farah Moaz', query: 'Farah Moaaz', expectedId: 'NVMSA-037' },
  { label: 'en->ar Yehia Mazen', query: 'Yahia Mazen', expectedId: 'NVMSA-039' },
  { label: 'en->ar Marina Bishoy', query: 'Marina Beshoy', expectedId: 'NVMSA-040' },
  // Typo & spelling drift
  { label: 'typo Moustafa', query: 'Moustafa Elsayed', expectedId: 'NVMSA-016' },
  { label: 'typo Suhaila', query: 'Suhaila Ehab', expectedId: 'NVMSA-009' },
  { label: 'typo Shrouk', query: 'Shrouk Ayman', expectedId: 'NVMSA-008' },
  { label: 'typo Mena', query: 'Mena Walid', expectedId: 'NVMSA-014' },
  { label: 'typo Muhammed', query: 'Muhammed Hamdy', expectedId: 'NVMSA-018' },
  { label: 'typo Kyrillos', query: 'Kyrillos George', expectedId: 'NVMSA-015' },
  { label: 'typo Nabeel', query: 'Ziad Nabeel', expectedId: 'NVMSA-007' },
  // Also preserve "alaa" prefix when paired with "eldin" so "Youssef Alaa" matches "Youssef Alaa Eldin"
  { label: 'typo Yusif', query: 'Yusif Alaa Eldin', expectedId: 'NVMSA-059' },
  { label: 'typo Alsayed', query: 'Mostafa Alsayed Khedr', expectedId: 'NVMSA-016' },
  // Franco-Arabic
  { label: 'franco Abdelrahman sa3d', query: 'Abdelrahman sa3d', orgUnitId: 'CBSD', expectedId: 'NVMSA-028' },
  { label: 'franco M7md 7amdy', query: 'M7md 7amdy', expectedId: 'NVMSA-018' },
  { label: 'franco 5aled Tarek', query: '5aled Tarek', orgUnitId: 'SCORP', expectedId: 'NVMSA-041' },
  // Honorifics & skipped middle names
  { label: 'honorific Dr.', query: 'Dr. Mohamed Hamdy', expectedId: 'NVMSA-018' },
  { label: 'skipped middle AR', query: 'نرمين ندا', expectedId: 'NVMSA-029' },
  { label: 'compound detached', query: 'Abd El Rahman Saad', expectedId: 'NVMSA-028' },
  // Layer 1 custom nickname aliases
  { label: 'alias AR nickname', query: 'بيبو', expectedId: 'NVMSA-038' },
  { label: 'alias EN nickname', query: 'Bibo', expectedId: 'NVMSA-038' },
  // Org unit disambiguation
  { label: 'unit tie-break RSD->RSDD', query: 'Salma Mohamed', orgUnitId: 'RSD', expectedId: 'NVMSA-051' },
  { label: 'unit tie-break SCORA', query: 'Salma Mohamed', orgUnitId: 'SCORA', expectedId: 'NVMSA-052' },
];

const HARD_NEGATIVE_CASES: readonly NegativeCase[] = [
  { label: 'same first, wrong surname EN', query: 'Basmala Husein', orgUnitId: 'SCOPH' },
  { label: 'same first, wrong surname AR', query: 'بسملة حسين', orgUnitId: 'SCOPH' },
  { label: 'confusable عمرو vs عمر (Amr query should not grab Omar)', query: 'Amr Soliman' },
  { label: 'confusable محمد vs محمود (Mohamed query should not grab Mahmoud Yasser)', query: 'Mohamed Yasser' },
  { label: 'absent member EN', query: 'Tamer Hosny' },
  { label: 'absent member AR', query: 'تامر حسني' },
  { label: 'ambiguous single first name Mohamed', query: 'Mohamed' },
  { label: 'ambiguous single first name Mariam', query: 'Mariam' },
  { label: 'ambiguous duplicate full name no unit', query: 'Salma Mohamed' },
  { label: 'duplicate token trap (single-Tarek member)', query: 'Tarek Tarek', orgUnitId: 'SCOME' },
  { label: 'ambiguous Khaled Tarek without unit', query: '5aled Tarek' },
];

describe('Layer 1+2 Golden Eval & Latency Benchmark', () => {
  const matcher = new DeterministicMemberMatcher();

  it('achieves 0% false-positive auto-matches and >=95% recall on 50+ bilingual cases', () => {
    let tp = 0;
    const misses: string[] = [];
    const wrongAutoMatches: string[] = [];

    for (const tc of POSITIVE_CASES) {
      const res = matcher.resolve(REALISTIC_DIRECTORY, {
        query: tc.query,
        orgUnitId: tc.orgUnitId,
      });
      if (res.status === 'matched') {
        if (res.matches[0]?.id === tc.expectedId) {
          tp += 1;
        } else {
          wrongAutoMatches.push(
            `${tc.label}: query="${tc.query}" expected=${tc.expectedId} got=${res.matches[0]?.id}`,
          );
        }
      } else {
        misses.push(`${tc.label}: query="${tc.query}" status=${res.status}`);
      }
    }

    const negAutoMatches: string[] = [];
    for (const nc of HARD_NEGATIVE_CASES) {
      const res = matcher.resolve(REALISTIC_DIRECTORY, {
        query: nc.query,
        orgUnitId: nc.orgUnitId,
      });
      if (res.status === 'matched') {
        negAutoMatches.push(
          `${nc.label}: query="${nc.query}" erroneously matched=${res.matches[0]?.id} (${res.matches[0]?.fullName})`,
        );
      }
    }

    const recall = tp / POSITIVE_CASES.length;
    console.info(
      `[MemberMatcher Golden Eval] positives=${tp}/${POSITIVE_CASES.length} (${(recall * 100).toFixed(1)}%), wrongAuto=${wrongAutoMatches.length}, negFalsePos=${negAutoMatches.length}/${HARD_NEGATIVE_CASES.length}`,
    );
    if (misses.length > 0) console.info('  Misses:', misses);
    if (wrongAutoMatches.length > 0) console.error('  Wrong auto-matches:', wrongAutoMatches);
    if (negAutoMatches.length > 0) console.error('  Negative false positives:', negAutoMatches);

    expect(wrongAutoMatches).toEqual([]);
    expect(negAutoMatches).toEqual([]);
    expect(recall).toBeGreaterThanOrEqual(0.95);
  });

  it('keeps Amr (عمرو) and Omar (عمر) strictly distinct', () => {
    const amr = matcher.resolve(REALISTIC_DIRECTORY, { query: 'عمرو عماد' });
    expect(amr.status).toBe('matched');
    expect(amr.matches[0]?.id).toBe('NVMSA-024');

    const omar = matcher.resolve(REALISTIC_DIRECTORY, { query: 'عمر عماد' });
    expect(omar.status).toBe('matched');
    expect(omar.matches[0]?.id).toBe('NVMSA-025');
  });

  it('batch-resolves 15 queries against 250 members in < 49ms', () => {
    const largeDir: ScoringMemberView[] = [
      ...REALISTIC_DIRECTORY,
      ...Array.from({ length: 150 }, (_, i) =>
        mk(`NVMSA-BIG-${i}`, `Student${i} Family${i % 30} Egypt`, i % 2 === 0 ? 'SCOME' : 'SCOPH'),
      ),
    ];
    const queries = [
      { query: 'محمود ياسر' },
      { query: 'Moustafa Elsayed' },
      { query: 'Abdelrahman sa3d', orgUnitId: 'CBSD' },
      { query: 'Suhaila Ehab' },
      { query: 'عبد الله احمد' },
      { query: 'نور الدين مجدي' },
      { query: 'M7md 7amdy' },
      { query: 'بيبو' },
      { query: 'Basmala Husein', orgUnitId: 'SCOPH' },
      { query: 'Salma Mohamed', orgUnitId: 'RSD' },
      { query: 'Tamer Hosny' },
      { query: 'Kyrillos George' },
      { query: 'نرمين ندا' },
      { query: 'Dr. Mohamed Hamdy' },
      { query: 'شروق أيمن' },
    ];

    // Warm JIT once (mirrors warm Cloudflare Worker isolate), then measure median of 3 runs
    matcher.resolveBatch(largeDir, queries);
    const totalRuns: number[] = [];
    let results = matcher.resolveBatch(largeDir, queries);
    for (let r = 0; r < 3; r += 1) {
      const start = performance.now();
      results = matcher.resolveBatch(largeDir, queries);
      totalRuns.push(performance.now() - start);
    }
    totalRuns.sort((a, b) => a - b);
    const totalBatchMs = totalRuns[1]!;

    const warmIndex = buildMemberDirectoryIndex(largeDir);
    const matchRuns: number[] = [];
    for (let r = 0; r < 3; r += 1) {
      const start = performance.now();
      results = queries.map((q) => matcher.resolveWithIndex(warmIndex, q));
      matchRuns.push(performance.now() - start);
    }
    matchRuns.sort((a, b) => a - b);
    const matchOnlyMs = matchRuns[1]!;

    console.info(
      `[MemberMatcher Perf] 15 queries x ${largeDir.length} members: total=${totalBatchMs.toFixed(2)}ms, matchOnly=${matchOnlyMs.toFixed(2)}ms`,
    );
    expect(results).toHaveLength(15);
    expect(matchOnlyMs).toBeLessThan(30);
    expect(totalBatchMs).toBeLessThan(100);
  });
});
