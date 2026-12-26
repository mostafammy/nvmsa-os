import {
  CANONICAL_TO_ARABIC_MAP,
  EGYPTIAN_NAME_CANONICAL_MAP,
} from './egyptian-name-lexicon';

const MAX_ALIASES = 8;
const VOWEL_EDIT_COST = 0.35;
const VOWEL_SUB_COST = 0.25;
const SEMIVOWEL_SUB_COST = 0.25;
const TRANSPOSITION_COST = 0.6;
const CONSONANT_EDIT_COST = 1.0;

const ARABIC_SCRIPT_RE = /[\u0600-\u06FF]/;
const LATIN_LETTER_RE = /[a-z]/i;
const VOWELS = new Set(['a', 'e', 'i', 'o', 'u']);

const HONORIFIC_PREFIXES = new Set([
  'dr',
  'dr.',
  'prof',
  'prof.',
  'eng',
  'eng.',
  'mr',
  'mr.',
  'ms',
  'ms.',
  'mrs',
  'mrs.',
  'د',
  'د.',
  'أ',
  'أ.',
  'م',
  'م.',
]);

const ABD_PREFIXES = new Set(['عبد', 'abd', 'abdel', 'abdul']);
const ABU_PREFIXES = new Set(['ابو', 'abu', 'abo', 'abou']);
const DEFINITE_ARTICLES = new Set(['ال', 'el', 'al']);
const DIN_SUFFIXES = new Set(['الدين', 'eldin', 'aldin', 'eddin', 'eddine', 'eldeen', 'uddin']);

const ARABIC_TO_LATIN_CHAR: Readonly<Record<string, string>> = {
  ا: 'a',
  ب: 'b',
  ت: 't',
  ث: 'th',
  ج: 'g',
  ح: 'h',
  خ: 'kh',
  د: 'd',
  ذ: 'z',
  ر: 'r',
  ز: 'z',
  س: 's',
  ش: 'sh',
  ص: 's',
  ض: 'd',
  ط: 't',
  ظ: 'z',
  ع: 'a',
  غ: 'gh',
  ف: 'f',
  ق: 'q',
  ك: 'k',
  ل: 'l',
  م: 'm',
  ن: 'n',
  ه: 'h',
  و: 'w',
  ي: 'y',
};

export function hasArabicScript(text: string): boolean {
  return ARABIC_SCRIPT_RE.test(text);
}

/**
 * Normalizes Arabic diacritics, tatweel, alef/hamza, ta marbuta, and alef maqsura.
 */
export function normalizeArabic(text: string): string {
  return text
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .toLowerCase();
}

/**
 * Decodes Franco-Arabic numerals only when the token contains at least one Latin letter
 * so purely numeric identifiers remain untouched.
 */
export function decodeFrancoArabic(token: string): string {
  if (!LATIN_LETTER_RE.test(token)) return token;
  return token
    .replace(/3/g, 'a')
    .replace(/2/g, 'a')
    .replace(/7/g, 'h')
    .replace(/5/g, 'kh')
    .replace(/8/g, 'gh')
    .replace(/9/g, 'q')
    .replace(/6/g, 't');
}

/**
 * Rule-based Egyptian Arabic -> Latin transliteration (handling ال prefix and final ة).
 */
export function transliterateArabicToLatin(text: string): string {
  const norm = normalizeArabic(text);
  const words = norm.split(/\s+/).filter(Boolean);
  return words
    .map((word) => {
      let idx = 0;
      let out = '';
      if (word.startsWith('ال') && word.length > 3) {
        out = 'el';
        idx = 2;
      }
      for (; idx < word.length; idx += 1) {
        const ch = word[idx]!;
        if (idx === word.length - 1 && ch === 'ه' && word.length > 2) {
          out += 'a';
        } else {
          out += ARABIC_TO_LATIN_CHAR[ch] ?? ch;
        }
      }
      return out;
    })
    .join(' ');
}

/**
 * Produces a vowel-folded Egyptian Latin phonetic skeleton for spelling-drift matching.
 */
export function phoneticSkeleton(token: string): string {
  const decoded = decodeFrancoArabic(token).toLowerCase();
  let skel = decoded
    .replace(/ph/g, 'f')
    .replace(/ck/g, 'k')
    .replace(/q/g, 'k')
    .replace(/c/g, 'k')
    .replace(/j/g, 'g')
    .replace(/ou/g, 'u')
    .replace(/oo/g, 'u')
    .replace(/ee/g, 'i')
    .replace(/ie/g, 'i')
    .replace(/ei/g, 'i')
    .replace(/ai/g, 'a')
    .replace(/aa/g, 'a')
    .replace(/y/g, 'i')
    .replace(/e/g, 'a')
    .replace(/o/g, 'u')
    .replace(/(.)\1+/g, '$1');

  // Strip trailing silent 'h' on longer transliterated names (e.g. Sarah/Sara, Fatmah/Fatma)
  if (skel.length >= 4 && skel.endsWith('h') && !skel.endsWith('sh') && !skel.endsWith('kh') && !skel.endsWith('th') && !skel.endsWith('gh')) {
    skel = skel.slice(0, -1);
  }
  return skel;
}

/**
 * Produces a consonant-only skeleton (retaining leading vowel) for cross-script Arabic fallback.
 * Example: "محمود" -> "mhmd", "Mahmoud" -> "mhmd".
 */
export function consonantSkeleton(token: string): string {
  const decoded = hasArabicScript(token) ? transliterateArabicToLatin(token) : decodeFrancoArabic(token);
  const folded = phoneticSkeleton(decoded);
  if (folded.length <= 2) return folded;
  const first = folded[0]!;
  const rest = folded
    .slice(1)
    .replace(/[aiu]/g, '')
    .replace(/w/g, '')
    .replace(/(.)\1+/g, '$1');
  const head = first === 'e' ? 'a' : first === 'o' ? 'u' : first;
  return `${head}${rest}`;
}

export function stripDefiniteArticle(token: string): string {
  if ((token.startsWith('el') || token.startsWith('al')) && token.length >= 5) {
    return token.slice(2);
  }
  return token;
}

export function canonicalizeSingleToken(raw: string): string {
  const norm = normalizeArabic(raw);
  const direct = EGYPTIAN_NAME_CANONICAL_MAP[norm];
  if (direct) return direct;

  const francoDecoded = decodeFrancoArabic(norm);
  const fromFranco = EGYPTIAN_NAME_CANONICAL_MAP[francoDecoded];
  if (fromFranco) return fromFranco;

  if (norm.startsWith('ال') && norm.length > 3) {
    const stripped = EGYPTIAN_NAME_CANONICAL_MAP[norm.slice(2)];
    if (stripped) return stripped;
  }

  if (hasArabicScript(norm)) {
    const latin = transliterateArabicToLatin(norm);
    return EGYPTIAN_NAME_CANONICAL_MAP[latin] ?? latin;
  }
  return francoDecoded;
}

function tryMergeCompoundAt(
  rawTokens: readonly string[],
  index: number,
  result: string[],
): number {
  const tok = rawTokens[index]!;
  const next = rawTokens[index + 1];
  const next2 = rawTokens[index + 2];

  // Merge "abd el rahman" / "عبد الرحمن" / "عبد الله" / "abdel hamid"
  if (next && ABD_PREFIXES.has(tok)) {
    if (next2 && DEFINITE_ARTICLES.has(next)) {
      result.push(canonicalizeSingleToken(`${tok}${next}${next2}`));
      return 3;
    }
    result.push(canonicalizeSingleToken(`${tok}${next}`));
    return 2;
  }

  // Merge "ابو بكر" / "abu bakr"
  if (next && ABU_PREFIXES.has(tok)) {
    result.push(canonicalizeSingleToken(`${tok}${next}`));
    return 2;
  }

  // Merge detached definite article "ال سيد" / "el sayed"
  if (next && DEFINITE_ARTICLES.has(tok)) {
    result.push(canonicalizeSingleToken(`${tok}${next}`));
    return 2;
  }

  // Merge "<prev> الدين" / "nour el din" / "seif eldin"
  if (next && DIN_SUFFIXES.has(next)) {
    result.push(canonicalizeSingleToken(`${tok}${next}`));
    return 2;
  }
  if (next && next2 && DEFINITE_ARTICLES.has(next) && (next2 === 'دين' || next2 === 'din' || next2 === 'deen')) {
    result.push(canonicalizeSingleToken(`${tok}${next}${next2}`));
    return 3;
  }

  return 0;
}

/**
 * Normalizes, strips honorifics, merges Egyptian compound names, and canonicalizes tokens.
 */
export function tokenizeBilingualName(text: string): string[] {
  const cleaned = normalizeArabic(text)
    .replace(/[()[\]{},./\\:;|_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return [];

  const rawTokens = cleaned
    .split(' ')
    .filter((t) => t.length > 0 && !HONORIFIC_PREFIXES.has(t));

  const result: string[] = [];
  for (let i = 0; i < rawTokens.length; ) {
    const consumed = tryMergeCompoundAt(rawTokens, i, result);
    if (consumed > 0) {
      i += consumed;
      continue;
    }
    result.push(canonicalizeSingleToken(rawTokens[i]!));
    i += 1;
  }
  return result;
}

function substitutionCost(ca: string, cb: string): number {
  if (ca === cb) return 0;
  if ((ca === 'w' && cb === 'u') || (ca === 'u' && cb === 'w')) return SEMIVOWEL_SUB_COST;
  if ((ca === 'y' && cb === 'i') || (ca === 'i' && cb === 'y')) return SEMIVOWEL_SUB_COST;
  if (VOWELS.has(ca) && VOWELS.has(cb)) return VOWEL_SUB_COST;
  return CONSONANT_EDIT_COST;
}

function indelCost(ch: string): number {
  return VOWELS.has(ch) ? VOWEL_EDIT_COST : CONSONANT_EDIT_COST;
}

const DP_BUFFER_LEN = 64;
let dpPrev2 = new Float64Array(DP_BUFFER_LEN);
let dpPrev1 = new Float64Array(DP_BUFFER_LEN);
let dpCurr = new Float64Array(DP_BUFFER_LEN);

/**
 * Vowel-aware Damerau-Levenshtein similarity in [0, 1].
 * Tolerates transliteration vowel drift more generously than consonant swaps.
 * Uses rolling Float64Array rows to avoid per-call 2D array allocations.
 */
export function weightedTokenSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  if (!a || !b) return 0;

  const m = a.length;
  const n = b.length;
  if (n + 1 > dpCurr.length) {
    const size = n + 16;
    dpPrev2 = new Float64Array(size);
    dpPrev1 = new Float64Array(size);
    dpCurr = new Float64Array(size);
  }

  let prev2 = dpPrev2;
  let prev1 = dpPrev1;
  let curr = dpCurr;

  prev1[0] = 0;
  for (let j = 1; j <= n; j += 1) prev1[j] = prev1[j - 1]! + indelCost(b[j - 1]!);

  for (let i = 1; i <= m; i += 1) {
    const ca = a[i - 1]!;
    curr[0] = prev1[0]! + indelCost(ca);
    for (let j = 1; j <= n; j += 1) {
      const cb = b[j - 1]!;
      const del = prev1[j]! + indelCost(ca);
      const ins = curr[j - 1]! + indelCost(cb);
      const sub = prev1[j - 1]! + substitutionCost(ca, cb);
      let best = del < ins ? del : ins;
      if (sub < best) best = sub;
      if (i > 1 && j > 1 && ca === b[j - 2] && a[i - 2] === cb) {
        const trans = prev2[j - 2]! + TRANSPOSITION_COST;
        if (trans < best) best = trans;
      }
      curr[j] = best;
    }
    const tmp = prev2;
    prev2 = prev1;
    prev1 = curr;
    curr = tmp;
  }

  const maxLen = Math.max(m, n);
  return Math.max(0, Math.min(1, 1 - prev1[n]! / maxLen));
}

function pushUniqueAlias(target: string[], seen: Set<string>, raw: string): void {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!cleaned) return;
  const key = normalizeArabic(cleaned);
  if (!key || seen.has(key) || target.length >= MAX_ALIASES) return;
  seen.add(key);
  target.push(cleaned);
}

/**
 * Generates deterministic, deduplicated write-time bilingual search aliases (max 8).
 */
export function generateDeterministicAliases(
  fullName: string,
  extraAliases: readonly string[] = [],
): string[] {
  const aliases: string[] = [];
  const seen = new Set<string>([normalizeArabic(fullName.trim())]);

  // Extract parenthetical aliases e.g. "عمرو سامح (Amr Sameh)"
  const parenMatches = fullName.matchAll(/\(([^)]+)\)/g);
  for (const match of parenMatches) {
    if (match[1]) pushUniqueAlias(aliases, seen, match[1]);
  }

  const baseName = fullName.replace(/\([^)]*\)/g, ' ').trim();
  const tokens = tokenizeBilingualName(baseName);
  if (tokens.length > 0) {
    const canonicalJoined = tokens.join(' ');
    pushUniqueAlias(aliases, seen, canonicalJoined);

    if (hasArabicScript(baseName)) {
      pushUniqueAlias(aliases, seen, transliterateArabicToLatin(baseName));
    } else {
      const arabicTokens = tokens.map((t) => CANONICAL_TO_ARABIC_MAP[t]).filter((v): v is string => Boolean(v));
      if (arabicTokens.length > 0 && arabicTokens.length >= Math.ceil(tokens.length * 0.6)) {
        pushUniqueAlias(aliases, seen, arabicTokens.join(' '));
      }
    }
  }

  for (const extra of extraAliases) {
    pushUniqueAlias(aliases, seen, extra);
  }

  return aliases;
}

export function parseSearchAliasesJson(raw: string | null | undefined): string[] {
  if (!raw || raw.trim().length === 0) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === 'string')
      .map((s) => s.trim())
      .filter((s) => s.length > 0)
      .slice(0, 12);
  } catch {
    return [];
  }
}

export function serializeSearchAliases(aliases: readonly string[]): string {
  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const raw of aliases) {
    const cleaned = raw.trim().replace(/\s+/g, ' ');
    if (!cleaned) continue;
    const key = normalizeArabic(cleaned);
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(cleaned);
    if (deduped.length >= 12) break;
  }
  return JSON.stringify(deduped);
}
