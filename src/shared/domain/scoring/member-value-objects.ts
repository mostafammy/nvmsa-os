import { hasArabicScript, normalizeArabic } from './name-aliases';

export const DEFAULT_MEMBER_ID_PREFIX = 'NVMSA-2627-';
export const DEFAULT_MAX_SEARCH_ALIASES = 12;
const MIN_MEMBER_ID_DIGITS = 3;
const MAX_EMAIL_LENGTH = 254;
const LATIN_LETTER_RE = /[a-z]/i;
const DIGITS_ONLY_RE = /^\d+$/;
const EMAIL_FORMAT_RE =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

export const COMMON_EMAIL_DOMAIN_TYPOS: Readonly<Record<string, string>> = {
  'gamil.com': 'gmail.com',
  'gmial.com': 'gmail.com',
  'gmal.com': 'gmail.com',
  'gmail.co': 'gmail.com',
  'hotmial.com': 'hotmail.com',
  'hotmal.com': 'hotmail.com',
  'outlok.com': 'outlook.com',
  'yaho.com': 'yahoo.com',
  'yahoo.co': 'yahoo.com',
};

export interface EmailValidationResult {
  normalized: string;
  valid: boolean;
  suggestion: string | null;
}

function isValidEmailAddress(normalized: string): boolean {
  if (!normalized || normalized.length > MAX_EMAIL_LENGTH) return false;
  if (!EMAIL_FORMAT_RE.test(normalized)) return false;

  const atIndex = normalized.lastIndexOf('@');
  const local = normalized.slice(0, atIndex);
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) {
    return false;
  }

  return true;
}

/**
 * Normalizes an email address, validates its syntax, and suggests corrections for common domain typos.
 */
export function validateAndSuggestEmail(raw: string): EmailValidationResult {
  const normalized = raw.trim().toLowerCase();
  if (!isValidEmailAddress(normalized)) {
    return { normalized, valid: false, suggestion: null };
  }

  const atIndex = normalized.lastIndexOf('@');
  const local = normalized.slice(0, atIndex);
  const domain = normalized.slice(atIndex + 1);
  const correctedDomain = COMMON_EMAIL_DOMAIN_TYPOS[domain];

  return {
    normalized,
    valid: true,
    suggestion: correctedDomain ? `${local}@${correctedDomain}` : null,
  };
}

/**
 * Extracts the numeric sequence suffix from a sequential member ID (e.g. NVMSA-2627-059 -> 59).
 */
export function parseMemberIdSequence(
  id: string,
  prefix: string = DEFAULT_MEMBER_ID_PREFIX,
): number | null {
  const trimmed = id.trim().toUpperCase();
  const normalizedPrefix = prefix.toUpperCase();
  if (!trimmed.startsWith(normalizedPrefix)) return null;

  const suffix = trimmed.slice(normalizedPrefix.length);
  if (!DIGITS_ONLY_RE.test(suffix)) return null;

  const sequence = Number.parseInt(suffix, 10);
  return Number.isSafeInteger(sequence) && sequence >= 0 ? sequence : null;
}

/**
 * Allocates `count` sequential member IDs strictly after the maximum existing sequence for `prefix`.
 */
export function allocateNextMemberIds(
  existingIds: Iterable<string>,
  count: number,
  prefix: string = DEFAULT_MEMBER_ID_PREFIX,
): string[] {
  if (!Number.isInteger(count) || count <= 0) return [];

  let maxSequence = 0;
  for (const existingId of existingIds) {
    const seq = parseMemberIdSequence(existingId, prefix);
    if (seq !== null && seq > maxSequence) {
      maxSequence = seq;
    }
  }

  const allocated: string[] = [];
  for (let offset = 1; offset <= count; offset += 1) {
    const padded = String(maxSequence + offset).padStart(MIN_MEMBER_ID_DIGITS, '0');
    allocated.push(`${prefix}${padded}`);
  }
  return allocated;
}

function cleanAliasText(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

function appendUniqueAliases(
  target: string[],
  seen: Set<string>,
  source: readonly string[],
  max: number,
  omitKey?: string,
): void {
  for (const raw of source) {
    if (target.length >= max) return;
    const cleaned = cleanAliasText(raw);
    if (!cleaned) continue;
    const key = normalizeArabic(cleaned);
    if (!key || seen.has(key)) continue;
    if (omitKey && key === omitKey) continue;
    seen.add(key);
    target.push(cleaned);
  }
}

/**
 * Union-merges search aliases, keeping `existing` first (deduped by normalizeArabic),
 * omitting normalized duplicates of `fullName` from `incoming`, and capping strictly at `max`.
 */
export function mergeSearchAliases(
  existing: readonly string[],
  incoming: readonly string[],
  fullName?: string,
  max: number = DEFAULT_MAX_SEARCH_ALIASES,
): string[] {
  if (!Number.isInteger(max) || max <= 0) return [];

  const merged: string[] = [];
  const seen = new Set<string>();
  appendUniqueAliases(merged, seen, existing, max);

  const cleanedFullName = fullName ? cleanAliasText(fullName) : '';
  const fullNameKey = cleanedFullName ? normalizeArabic(cleanedFullName) : undefined;
  appendUniqueAliases(merged, seen, incoming, max, fullNameKey);

  return merged;
}

/**
 * Checks whether `aliases` contains at least one opposite-script counterpart for `fullName`.
 */
export function hasBilingualAliasCoverage(
  fullName: string,
  aliases: readonly string[],
): boolean {
  const trimmed = fullName.trim();
  if (!trimmed) return false;

  if (hasArabicScript(trimmed)) {
    return aliases.some((alias) => LATIN_LETTER_RE.test(alias));
  }

  if (LATIN_LETTER_RE.test(trimmed)) {
    return aliases.some((alias) => hasArabicScript(alias));
  }

  return false;
}
