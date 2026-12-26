import { isScoreAuthoritySeat, TIER_LABELS } from '@shared/constants';
import { wrapUntrustedData } from '@shared/domain/assistant';
import type { SeatSessionUser } from '@shared/types';
import {
  canPrepareScoreChange,
  canSearchMembersTool,
  canVerifyScoreIntegrity,
} from '../assistant.policy';

function sanitizeInline(value: string | null | undefined, fallback = 'NONE'): string {
  if (!value) return fallback;
  const cleaned = value.replace(/[\r\n\t]+/g, ' ').replace(/[<>]/g, '').trim();
  return cleaned.length > 0 ? cleaned : fallback;
}

function formatCairoNow(now: Date): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(now);
}

function deriveActorScopes(actor: SeatSessionUser) {
  const hasScoreAuthority = canPrepareScoreChange(actor);
  const canViewPrivatePillars =
    isScoreAuthoritySeat(actor) && Boolean(actor.capabilities.canLogPrivateScores);
  const readScope = canVerifyScoreIntegrity(actor)
    ? 'FULL_ROSTER'
    : canSearchMembersTool(actor)
      ? 'OWN_SCORECARD_AND_DIRECTORY_SEARCH'
      : 'OWN_SCORECARD_ONLY';
  const auditScope = canVerifyScoreIntegrity(actor) ? 'FULL_AUDIT_LOG' : 'OWN_AUDIT_ONLY';

  return { hasScoreAuthority, canViewPrivatePillars, readScope, auditScope };
}

/**
 * Layer 3 — Dynamic per-request User Context (server-verified SeatSessionUser only).
 */
export function buildUserContextPrompt(actor: SeatSessionUser, now: Date = new Date()): string {
  const { hasScoreAuthority, canViewPrivatePillars, readScope, auditScope } =
    deriveActorScopes(actor);

  const allowedUnits =
    actor.allowedOrgUnits.length > 0
      ? actor.allowedOrgUnits.map((u) => sanitizeInline(u)).join(', ')
      : 'NONE';

  const linkedMemberRule = actor.memberId
    ? `Use ${sanitizeInline(actor.memberId)} directly when the user asks about their own score or history.`
    : 'UNLINKED — if the user asks about their own score or history, do not guess their record from Display Name; explain their account is not yet linked to a scoring member profile.';

  const writeAuthorityRule = hasScoreAuthority
    ? 'PROPOSAL-ONLY WRITE AUTHORITY: You can never commit score changes directly. Use `prepare_score_change` to generate a review card and instruct the user to press the Confirm change button on the card (or its localized label in the user’s language; never claim a change is already saved). Use `verify_member_score_integrity` only when asked to audit/reconcile totals or when a discrepancy is suspected.'
    : 'STRICT READ-ONLY AUTHORITY: This user has no permission to create or modify scores. Politely refuse any request to add, deduct, approve, reject, reverse, replace, or award points for themselves or anyone else, and explain that only authorized scoring administrators (such as the Secretary General or Super Admin) can modify scores.';

  const privacyRule = canViewPrivatePillars
    ? 'Authorized to view private discipline/behavior pillars when returned by tools.'
    : 'Not authorized for other members’ private discipline/behavior pillars — never confirm, deny, or imply whether hidden/private entries exist.';

  return [
    '<user_context>',
    `Current Time: ${formatCairoNow(now)} (Africa/Cairo)`,
    `Display Name: ${wrapUntrustedData('user_name', actor.name)}`,
    `Seat: ${sanitizeInline(actor.seatCode)} (${sanitizeInline(actor.seatTitle)})`,
    `Tier: ${sanitizeInline(TIER_LABELS[actor.tier])} (${sanitizeInline(actor.tier)})`,
    `Primary Org Unit: ${sanitizeInline(actor.defaultOrgUnitId, 'NONE')}`,
    `Allowed Org Units: ${allowedUnits}`,
    `Linked Scoring Member: ${linkedMemberRule}`,
    `Read Scope: ${sanitizeInline(readScope)} | Audit Scope: ${sanitizeInline(auditScope)}`,
    `Private Pillars: ${privacyRule}`,
    `Write Authority: ${writeAuthorityRule}`,
    '</user_context>',
  ].join('\n');
}

export const buildUserContextSection = buildUserContextPrompt;
