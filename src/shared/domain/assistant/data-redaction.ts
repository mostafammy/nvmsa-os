export const MAX_MODEL_PAYLOAD_BYTES = 6144;
export const REDACTED_PRIVATE_PLACEHOLDER = '[PRIVATE_RECORD_REDACTED]';

export interface RedactableMember {
  readonly id: string;
  readonly fullName: string;
  readonly orgUnitId: string;
  readonly membershipStatus: string;
  readonly scoringEligible: boolean;
}

export interface RedactedMemberForModel {
  readonly id: string;
  readonly fullName: string;
  readonly orgUnitId: string;
  readonly membershipStatus: string;
  readonly scoringEligible: boolean;
}

/**
 * Strips emails, phones, and internal metadata before sending member data to Gemini.
 */
export function redactMemberForModel(member: RedactableMember): RedactedMemberForModel {
  return {
    id: member.id,
    fullName: member.fullName,
    orgUnitId: member.orgUnitId,
    membershipStatus: member.membershipStatus,
    scoringEligible: member.scoringEligible,
  };
}

export interface RedactableLedgerEntry {
  readonly id: string;
  readonly memberId: string;
  readonly pillar: string;
  readonly category: string;
  readonly roleName: string;
  readonly computedPointsX100: number;
  readonly status: string;
  readonly isPrivate: boolean;
  readonly notes: string | null;
  readonly createdAt: string;
}

/**
 * Prevents raw private Pillar 4 (Discipline) / Pillar 5 (Behaviors) notes from entering LLM context.
 */
export function redactLedgerForModel(entry: RedactableLedgerEntry) {
  return {
    id: entry.id,
    memberId: entry.memberId,
    pillar: entry.pillar,
    category: entry.category,
    roleName: entry.roleName,
    computedPointsX100: entry.computedPointsX100,
    status: entry.status,
    isPrivate: entry.isPrivate,
    notes: entry.isPrivate ? REDACTED_PRIVATE_PLACEHOLDER : entry.notes,
    createdAt: entry.createdAt,
  };
}

/**
 * Wraps untrusted text (names, notes, reasons) in explicit delimiters so prompts treat it strictly as data.
 */
export function wrapUntrustedData(label: string, payload: unknown): string {
  const safeLabel = label.replace(/[^a-zA-Z0-9_-]/g, '_');
  const raw = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const sanitized = raw.replace(/<\/untrusted_data>/gi, '[escaped_tag]');
  return `<untrusted_data label="${safeLabel}">${sanitized}</untrusted_data>`;
}

const TRUNCATED_NOTICE = 'TRUNCATED_FOR_CONTEXT_BUDGET';
const TRIM_ARRAY_KEYS = ['rules', 'events', 'entries', 'members', 'pendingEvents', 'pendingClaims', 'streakAlerts', 'recentHistory'] as const;

/**
 * Caps serialized JSON payload sent back to Gemini while ALWAYS returning valid JSON.
 * Trims items from array fields cleanly before falling back to a valid JSON envelope.
 */
export function capModelPayload(payload: unknown, maxBytes = MAX_MODEL_PAYLOAD_BYTES): string {
  const serialized = JSON.stringify(payload);
  if (serialized.length <= maxBytes) {
    return serialized;
  }

  if (payload !== null && typeof payload === 'object' && !Array.isArray(payload)) {
    const clone: Record<string, unknown> = { ...(payload as Record<string, unknown>) };
    const candidateKeys = Object.keys(clone).filter((k) => Array.isArray(clone[k]));
    const prioritized = [
      ...TRIM_ARRAY_KEYS.filter((k) => candidateKeys.includes(k)),
      ...candidateKeys.filter((k) => !(TRIM_ARRAY_KEYS as readonly string[]).includes(k)),
    ];

    if (prioritized.length > 0) {
      const workingArrays = new Map<string, unknown[]>();
      for (const k of prioritized) {
        workingArrays.set(k, [...(clone[k] as unknown[])]);
      }

      while (true) {
        let longestKey: string | null = null;
        let longestLen = 0;
        for (const [k, arr] of workingArrays.entries()) {
          if (arr.length > longestLen) {
            longestLen = arr.length;
            longestKey = k;
          }
        }
        if (!longestKey || longestLen === 0) break;
        const arr = workingArrays.get(longestKey)!;
        arr.pop();
        clone[longestKey] = arr;
        clone.truncated = true;
        clone.truncatedNotice = TRUNCATED_NOTICE;
        if ('count' in clone && longestKey === prioritized[0]) {
          clone.count = arr.length;
        }
        if ('returnedCount' in clone && longestKey === prioritized[0]) {
          clone.returnedCount = arr.length;
        }
        const next = JSON.stringify(clone);
        if (next.length <= maxBytes) {
          return next;
        }
      }
    }
  }

  const minimal = JSON.stringify({ truncated: true, truncatedNotice: TRUNCATED_NOTICE });
  if (minimal.length <= maxBytes) {
    const room = maxBytes - minimal.length - 16;
    if (room > 16) {
      const previewEnvelope = JSON.stringify({
        truncated: true,
        truncatedNotice: TRUNCATED_NOTICE,
        preview: serialized.slice(0, room),
      });
      if (previewEnvelope.length <= maxBytes) {
        return previewEnvelope;
      }
    }
    return minimal;
  }
  return JSON.stringify({ truncated: true });
}
