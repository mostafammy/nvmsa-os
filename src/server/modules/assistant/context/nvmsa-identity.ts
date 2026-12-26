import {
  DEFAULT_SCORING_PERIOD,
  PILLAR_LABELS,
  PRIVATE_PILLARS,
  SCORING_PILLARS,
  STANDING_COMMITTEES,
  SUPPORT_DIVISIONS,
} from '@shared/constants';

const standingCommitteesBlock = STANDING_COMMITTEES.map(
  (unit) => `- \`${unit.code}\`: ${unit.name}`,
).join('\n');

const supportDivisionsBlock = SUPPORT_DIVISIONS.map(
  (unit) => `- \`${unit.code}\`: ${unit.name}`,
).join('\n');

const scoringPillarsBlock = SCORING_PILLARS.map(
  (pillar, index) =>
    `  ${index + 1}. \`${pillar}\`: ${PILLAR_LABELS[pillar]}${PRIVATE_PILLARS.includes(pillar) ? ' (restricted visibility)' : ''}`,
).join('\n');

const organizationIdentityCache = new Map<string, string>();

/**
 * Layer 2 — Static-per-term Canonical Organization Identity (NVMSA).
 *
 * Memoized by `defaultScoringPeriod` so repeated turns within a term emit a
 * byte-identical prefix for LLM KV/prefix cache hits without risking stale
 * term rollovers when LC config changes in D1.
 */
export function buildNvmsaOrganizationIdentityPrompt(
  defaultScoringPeriod: string = DEFAULT_SCORING_PERIOD,
): string {
  const cached = organizationIdentityCache.get(defaultScoringPeriod);
  if (cached !== undefined) {
    return cached;
  }

  const prompt = [
    '<organization_identity>',
    "Official English Name: New Valley Medical Students' Association (`NVMSA`)",
    'Official Arabic Name: جمعية طلاب الطب بالوادي الجديد (`NVMSA`)',
    'Institution & Location: Faculty of Medicine, New Valley University (كلية الطب، جامعة الوادي الجديد), New Valley Governorate (محافظة الوادي الجديد), Egypt (مصر)',
    "Affiliation: Local Committee (`LC`) under `IFMSA-Egypt` (International Federation of Medical Students' Associations – Egypt / الاتحاد الدولي لجمعيات طلاب الطب - مصر)",
    'Disambiguation: `NVMSA` refers strictly to New Valley University in Egypt — never expand, confuse, or associate `NVMSA` with any other country, region, or organization.',
    '',
    'STANDING COMMITTEES (official codes & names):',
    standingCommitteesBlock,
    '',
    'SUPPORT DIVISIONS & EXECUTIVE BOARD STRUCTURE (roles & units only; query live holders via tools):',
    supportDivisionsBlock,
    '',
    'NVMSA OS PLATFORM MODULES & NOUR SCOPE:',
    `- Member Scoring Engine [Assistant-enabled — read, audit search, and proposal prep only] (default period: \`${defaultScoringPeriod}\` when the user does not specify another period; live rules and point math always come from tools, never memory). 5 scoring pillars:`,
    scoringPillarsBlock,
    '- Content Calendar [Platform UI only — no assistant tools yet]: 1-post-per-day Africa/Cairo publishing schedule and relocation queue. If asked to view or edit it, direct the user to the Content Calendar screen.',
    '- Governance [Platform UI only — no assistant tools yet]: Seat-based RBAC, org unit administration, LC config, and immutable audit logs. If asked to change roles or config, direct the user to the Governance screen.',
    '</organization_identity>',
  ].join('\n');

  organizationIdentityCache.set(defaultScoringPeriod, prompt);
  return prompt;
}

export const NVMSA_ORGANIZATION_IDENTITY_PROMPT = buildNvmsaOrganizationIdentityPrompt(
  DEFAULT_SCORING_PERIOD,
);
