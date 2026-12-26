import {
  MAX_PROOF_URL_LENGTH,
  PRIVATE_PILLARS,
  type ScoringPillar,
} from '../../constants/scoring';

export type PointsScaled = number & { readonly __brand: 'PointsScaled' };
export type MultiplierScaled = number & { readonly __brand: 'MultiplierScaled' };

export const PointsScaled = {
  ZERO: 0 as PointsScaled,

  fromUnits(units: number): PointsScaled {
    if (!Number.isFinite(units)) {
      throw new Error('Points value must be a finite number');
    }
    return Math.round(units * 100) as PointsScaled;
  },

  fromRaw(rawInt: number): PointsScaled {
    if (!Number.isSafeInteger(rawInt)) {
      throw new Error('PointsScaled requires a safe integer');
    }
    return rawInt as PointsScaled;
  },

  toDisplay(scaled: PointsScaled): number {
    return scaled / 100;
  },

  add(a: PointsScaled, b: PointsScaled): PointsScaled {
    return PointsScaled.fromRaw(a + b);
  },

  negate(a: PointsScaled): PointsScaled {
    return PointsScaled.fromRaw(a === 0 ? 0 : -a);
  },
};

export const MultiplierScaled = {
  fromRaw(rawInt: number): MultiplierScaled {
    if (!Number.isSafeInteger(rawInt)) {
      throw new Error('MultiplierScaled requires a safe integer');
    }
    return rawInt as MultiplierScaled;
  },
};

export function isPrivatePillar(pillar: ScoringPillar): boolean {
  return PRIVATE_PILLARS.includes(pillar);
}

/**
 * Normalizes English & Arabic names for resilient member lookup
 * (folds diacritics/tashkeel, hamza variants, ta marbuta, and extra whitespace).
 */
export function normalizeArabicEnglishName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ');
}

function isBlockedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower === '[::1]' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }

  // RFC1918 / link-local IPv4 ranges
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 10 || a === 127 || (a === 192 && b === 168) || (a === 169 && b === 254)) {
      return true;
    }
    if (a === 172 && b >= 16 && b <= 31) {
      return true;
    }
  }

  return false;
}

export function isSafeProofUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_PROOF_URL_LENGTH) {
    return false;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'https:') {
    return false;
  }
  if (parsed.username || parsed.password) {
    return false;
  }
  if (!parsed.hostname || isBlockedHostname(parsed.hostname)) {
    return false;
  }

  return true;
}
