import { normalizeArabic } from './name-aliases';

export interface NormalizedOccasion {
  readonly raw: string;
  readonly canonicalKey: string;
  readonly tokens: ReadonlySet<string>;
  readonly ordinals: ReadonlySet<string>;
  readonly months: ReadonlySet<string>;
}

const ARABIC_PHRASE_EXPANSIONS: readonly (readonly [RegExp, string])[] = [
  [/الجمعيه\s+العموميه/g, 'general assembly'],
  [/الجمعيه/g, 'assembly'],
  [/العموميه/g, 'general'],
  [/المحليه/g, 'local'],
  [/محلي/g, 'local'],
  [/الوطنيه/g, 'national'],
  [/وطني/g, 'national'],
  [/الدوليه/g, 'international'],
  [/دولي/g, 'international'],
  [/اجتماع/g, 'meeting'],
  [/ورشه/g, 'workshop'],
  [/تدريب/g, 'training'],
  [/شهري/g, 'monthly'],
  [/الاولي|الاول/g, '1'],
  [/الثانيه|الثاني/g, '2'],
  [/الثالثه|الثالث/g, '3'],
  [/الرابعه|الرابع/g, '4'],
  [/الخامسه|الخامس/g, '5'],
  [/السادسه|السادس/g, '6'],
  [/السابعه|السابع/g, '7'],
  [/الثامنه|الثامن/g, '8'],
  [/التاسعه|التاسع/g, '9'],
  [/العاشره|العاشر/g, '10'],
];

const ACRONYM_EXPANSIONS: Readonly<Record<string, string>> = {
  lga: 'local general assembly',
  nga: 'national general assembly',
  ga: 'general assembly',
  mm: 'monthly meeting',
  gm: 'general meeting',
  eb: 'executive board',
  sc: 'standing committee',
  cb: 'capacity building',
  srt: 'sub regional training',
  tnt: 'training new trainers',
  t4t: 'training for trainers',
};

const ORDINAL_WORD_MAP: Readonly<Record<string, string>> = {
  '1st': '1',
  first: '1',
  '2nd': '2',
  second: '2',
  '3rd': '3',
  third: '3',
  '4th': '4',
  fourth: '4',
  '5th': '5',
  fifth: '5',
  '6th': '6',
  sixth: '6',
  '7th': '7',
  seventh: '7',
  '8th': '8',
  eighth: '8',
  '9th': '9',
  ninth: '9',
  '10th': '10',
  tenth: '10',
};

const MONTH_MAP: Readonly<Record<string, string>> = {
  jan: 'jan',
  january: 'jan',
  يناير: 'jan',
  feb: 'feb',
  february: 'feb',
  فبراير: 'feb',
  mar: 'mar',
  march: 'mar',
  مارس: 'mar',
  apr: 'apr',
  april: 'apr',
  ابريل: 'apr',
  may: 'may',
  مايو: 'may',
  jun: 'jun',
  june: 'jun',
  يونيو: 'jun',
  jul: 'jul',
  july: 'jul',
  يوليو: 'jul',
  aug: 'aug',
  august: 'aug',
  اغسطس: 'aug',
  sep: 'sep',
  sept: 'sep',
  september: 'sep',
  سبتمبر: 'sep',
  oct: 'oct',
  october: 'oct',
  اكتوبر: 'oct',
  nov: 'nov',
  november: 'nov',
  نوفمبر: 'nov',
  dec: 'dec',
  december: 'dec',
  ديسمبر: 'dec',
};

const STOP_WORDS = new Set([
  'attendance',
  'attending',
  'attended',
  'attendee',
  'attendees',
  'participated',
  'participation',
  'participant',
  'member',
  'members',
  'nvmsa',
  'of',
  'in',
  'for',
  'the',
  'a',
  'an',
  'at',
  'on',
  'to',
  'by',
  'with',
  'from',
  'and',
  'points',
  'point',
  'score',
  'scoring',
  'award',
  'awarded',
  'credit',
  'credited',
  'logged',
  'direct',
  'entry',
  'event',
  'term',
  'حضور',
  'مشاركه',
  'في',
  'عن',
  'من',
  'نقاط',
  'نقطه',
  'علي',
  'تم',
  'تسجيل',
  'فعاليه',
]);

function expandDomainTerms(text: string): string {
  let out = normalizeArabic(text)
    .replace(/[()[\]{}.,;:/\\|_\-–—―]+/g, ' ')
    .replace(/#(\d+)/g, ' $1 ')
    .replace(/\s+/g, ' ')
    .trim();

  for (const [pattern, replacement] of ARABIC_PHRASE_EXPANSIONS) {
    out = out.replace(pattern, ` ${replacement} `);
  }

  return out
    .split(/\s+/)
    .filter(Boolean)
    .map((tok) => ACRONYM_EXPANSIONS[tok] ?? tok)
    .join(' ');
}

function parseOrdinalToken(tok: string): string | null {
  const mapped = ORDINAL_WORD_MAP[tok];
  if (mapped) return mapped;
  if (/^\d+$/.test(tok)) {
    const num = Number(tok);
    // Treat small integers 1..20 as occasion ordinals; exclude years (2020..2035) and term markers (26/27)
    if (num >= 1 && num <= 20) return String(num);
  }
  return null;
}

/**
 * Normalizes bilingual Arabic/English NVMSA event descriptions into a canonical
 * token set plus extracted ordinals and months for semantic duplicate detection.
 */
export function normalizeEventOccasion(text: string): NormalizedOccasion {
  const raw = text.trim();
  if (!raw) {
    return {
      raw: '',
      canonicalKey: '',
      tokens: new Set(),
      ordinals: new Set(),
      months: new Set(),
    };
  }

  const expanded = expandDomainTerms(raw);
  const tokens = new Set<string>();
  const ordinals = new Set<string>();
  const months = new Set<string>();

  for (const tok of expanded.split(/\s+/)) {
    if (!tok) continue;
    // Ignore year tokens (2020..2035) and term markers (26, 27)
    if (/^(202\d|203[0-5]|26|27)$/.test(tok)) continue;

    const month = MONTH_MAP[tok];
    if (month) {
      months.add(month);
      tokens.add(month);
      continue;
    }

    const ordinal = parseOrdinalToken(tok);
    if (ordinal) {
      ordinals.add(ordinal);
      tokens.add(ordinal);
      continue;
    }

    if (STOP_WORDS.has(tok)) continue;
    tokens.add(tok);
  }

  const canonicalKey = [...tokens].sort().join(' ');
  return { raw, canonicalKey, tokens, ordinals, months };
}
