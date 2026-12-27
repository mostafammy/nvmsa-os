import { AlertTriangle, ArrowRight, Check, Mail, Sparkles } from 'lucide-react';
import { getOrgUnitBadgeClass, MEMBERSHIP_STATUSES, type MembershipStatus } from '@shared/constants';
import type {
  IngestAction,
  IngestCandidateItem,
  IngestCommitDecision,
  IngestMemberSnapshot,
  IngestTriageBucket,
} from '@shared/types';
import { Badge } from '../../../../ui/Badge';
import { AliasChipEditor } from './AliasChipEditor';

interface IngestCandidateCardProps {
  item: IngestCandidateItem;
  decision: IngestCommitDecision;
  orgUnitOptions: readonly { code: string; name: string }[];
  emailValid: boolean;
  emailSuggestion: string | null;
  missingFullName: boolean;
  missingOrgUnit: boolean;
  unknownOrgUnit: boolean;
  missingTargetMember: boolean;
  commitError?: string;
  disabled?: boolean;
  onChange: (patch: Partial<IngestCommitDecision>) => void;
  onSelectMatch: (match: IngestMemberSnapshot) => void;
}

const BUCKET_META: Record<IngestTriageBucket, { label: string; className: string }> = {
  NEEDS_DECISION: {
    label: 'Needs Decision',
    className: 'border-red-400/35 bg-red-500/15 text-red-300',
  },
  CREATE_NEW: {
    label: 'New',
    className: 'border-brand-glow/45 bg-brand-soft text-brand-text',
  },
  ENRICH_EXISTING: {
    label: 'Enrich',
    className: 'border-line-strong bg-white/[0.08] text-ink',
  },
  NO_CHANGE: {
    label: 'No Change',
    className: 'border-line bg-elevated text-muted',
  },
};

const ACTION_OPTIONS: readonly { value: IngestAction; label: string }[] = [
  { value: 'CREATE', label: 'Create' },
  { value: 'UPDATE', label: 'Update' },
  { value: 'SKIP', label: 'Skip' },
];

export function IngestCandidateCard({
  item,
  decision,
  orgUnitOptions,
  emailValid,
  emailSuggestion,
  missingFullName,
  missingOrgUnit,
  unknownOrgUnit,
  missingTargetMember,
  commitError,
  disabled = false,
  onChange,
  onSelectMatch,
}: IngestCandidateCardProps) {
  const bucket = BUCKET_META[item.bucket];
  const isSkipped = decision.action === 'SKIP';
  const canUpdate = Boolean(
    item.matchedMember || item.candidateMatches.length > 0 || decision.targetMemberId,
  );
  const displayId = decision.action === 'UPDATE' ? decision.targetMemberId || decision.id : decision.id;
  const knownOrgCodes = new Set(orgUnitOptions.map((u) => u.code));
  const hasUnknownCurrentOrg =
    decision.orgUnitId.length > 0 && !knownOrgCodes.has(decision.orgUnitId);
  const hasBlockers =
    !isSkipped && (missingFullName || !emailValid || missingOrgUnit || missingTargetMember);

  const idPrefix = `ingest-${item.clientKey}`;

  return (
    <article
      className={`rounded-2xl border p-4 transition-colors ${
        commitError
          ? 'border-red-400/35 bg-red-500/15'
          : hasBlockers
            ? 'border-brand-glow/45 bg-elevated'
            : isSkipped
              ? 'border-line bg-sunken opacity-60'
              : 'border-line bg-elevated'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge className={bucket.className}>{bucket.label}</Badge>
            {displayId && <Badge>{displayId}</Badge>}
            {hasBlockers && (
              <Badge className="border-red-400/35 bg-red-500/15 text-red-300">
                <AlertTriangle className="mr-1 h-3 w-3" />
                Action required
              </Badge>
            )}
          </div>
          <p className="truncate text-[14px] font-medium text-ink" dir="auto">
            {decision.fullName || item.proposed.fullName || 'Unnamed member'}
          </p>
        </div>

        <div
          role="radiogroup"
          aria-label={`Action for ${decision.fullName || item.clientKey}`}
          className="inline-flex rounded-full border border-line-strong bg-sunken p-1"
        >
          {ACTION_OPTIONS.map((opt) => {
            const active = decision.action === opt.value;
            const optDisabled = disabled || (opt.value === 'UPDATE' && !canUpdate);
            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={optDisabled}
                title={
                  opt.value === 'UPDATE' && !canUpdate
                    ? 'No existing member match found to update'
                    : undefined
                }
                onClick={() => {
                  if (opt.value === 'UPDATE' && !decision.targetMemberId) {
                    const fallback = item.matchedMember ?? item.candidateMatches[0];
                    if (fallback) {
                      onSelectMatch(fallback);
                      return;
                    }
                  }
                  onChange({ action: opt.value });
                }}
                className={`rounded-full border px-3 py-1 text-[12px] font-medium transition-colors cursor-pointer disabled:opacity-45 ${
                  active
                    ? opt.value === 'CREATE' || opt.value === 'UPDATE'
                      ? 'border-brand-glow/45 bg-brand-soft text-brand-text'
                      : 'border-line-strong bg-white/[0.08] text-ink'
                    : 'border-line text-muted hover:text-ink'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {commitError && (
        <p role="alert" className="mt-2 rounded-xl border border-red-400/35 bg-elevated px-3 py-2 text-[12px] text-red-300">
          Commit failed: {commitError}
        </p>
      )}

      {item.reasons.length > 0 && (
        <ul className="mt-2 space-y-1 text-[12px] text-ink-soft">
          {item.reasons.map((reason, idx) => (
            <li key={idx} className="flex items-start gap-1.5">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand" aria-hidden="true" />
              <span dir="auto">{reason}</span>
            </li>
          ))}
        </ul>
      )}

      {!isSkipped && (missingFullName || !emailValid || missingOrgUnit || unknownOrgUnit || missingTargetMember) && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {missingFullName && (
            <Badge className="border-red-400/35 bg-red-500/15 text-red-300">Missing name</Badge>
          )}
          {!emailValid && (
            <Badge className="border-red-400/35 bg-red-500/15 text-red-300">
              {decision.email.trim() ? 'Invalid email' : 'Missing email'}
            </Badge>
          )}
          {missingOrgUnit && (
            <Badge className="border-red-400/35 bg-red-500/15 text-red-300">Missing committee</Badge>
          )}
          {!missingOrgUnit && unknownOrgUnit && (
            <Badge className="border-brand-glow/45 bg-brand-soft text-brand-text">
              Unknown committee: {decision.orgUnitId}
            </Badge>
          )}
          {missingTargetMember && (
            <Badge className="border-brand-glow/45 bg-brand-soft text-brand-text">
              Select target member
            </Badge>
          )}
        </div>
      )}

      {item.candidateMatches.length > 0 && !isSkipped && (
        <fieldset className="mt-3 space-y-1.5 rounded-xl border border-line bg-sunken p-3">
          <legend className="px-1 text-[12px] font-medium text-ink-soft">
            Possible existing matches ({item.candidateMatches.length})
          </legend>
          <div className="space-y-1.5">
            {item.candidateMatches.map((match) => {
              const selected =
                decision.action === 'UPDATE' && decision.targetMemberId === match.id;
              return (
                <label
                  key={match.id}
                  className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-[12px] transition-colors ${
                    selected
                      ? 'border-brand-glow/45 bg-brand-soft text-ink'
                      : 'border-line bg-elevated text-ink-soft hover:border-line-strong'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <input
                      type="radio"
                      name={`${idPrefix}-match`}
                      checked={selected}
                      disabled={disabled}
                      onChange={() => onSelectMatch(match)}
                    />
                    <span className="min-w-0 truncate">
                      <span className="font-medium text-ink" dir="auto">
                        {match.fullName}
                      </span>{' '}
                      <span className="font-mono text-[12px] text-muted">{match.id}</span>
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1">
                    <Badge className={getOrgUnitBadgeClass(match.orgUnitId)}>
                      {match.orgUnitId}
                    </Badge>
                    <Badge>{match.membershipStatus}</Badge>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
      )}

      {item.fieldDiffs.length > 0 && (
        <div className="mt-3 space-y-1 rounded-xl border border-line bg-sunken p-2.5 text-[12px]">
          <p className="font-medium text-ink-soft">Proposed changes</p>
          <div className="space-y-1">
            {item.fieldDiffs.map((diff, idx) => (
              <div
                key={`${diff.field}-${idx}`}
                className="flex flex-wrap items-center gap-1.5 font-mono text-[12px]"
              >
                <span className="text-muted">{diff.field}:</span>
                <span className="max-w-xs truncate rounded bg-white/[0.07] px-1.5 py-0.5 text-muted" dir="auto">
                  {diff.before ?? '∅'}
                </span>
                <ArrowRight className="h-3 w-3 shrink-0 text-brand-text" aria-hidden="true" />
                <span className="max-w-xs truncate rounded bg-brand-soft px-1.5 py-0.5 text-brand-text" dir="auto">
                  {diff.after ?? '∅'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {!isSkipped && (
        <div className="mt-3 space-y-3">
          <div className="grid gap-2.5 sm:grid-cols-2">
            <div>
              <label htmlFor={`${idPrefix}-name`} className="field-label text-[12px] text-muted">
                Full name
              </label>
              <input
                id={`${idPrefix}-name`}
                type="text"
                dir="auto"
                disabled={disabled}
                value={decision.fullName}
                onChange={(event) => onChange({ fullName: event.target.value })}
                className="field px-3 py-2 text-[13px]"
              />
            </div>

            <div>
              <label htmlFor={`${idPrefix}-email`} className="field-label text-[12px] text-muted">
                Email
              </label>
              <div className="space-y-1.5">
                <input
                  id={`${idPrefix}-email`}
                  type="email"
                  disabled={disabled}
                  value={decision.email}
                  onChange={(event) => onChange({ email: event.target.value })}
                  className={`field px-3 py-2 text-[13px] ${
                    !emailValid ? 'border-red-400/35' : ''
                  }`}
                />
                {emailSuggestion && emailSuggestion.toLowerCase() !== decision.email.trim().toLowerCase() && (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onChange({ email: emailSuggestion })}
                    className="inline-flex min-h-6 items-center gap-1 rounded-full border border-brand-glow/45 bg-brand-soft px-2.5 py-0.5 text-[12px] font-medium text-brand-text transition-colors hover:bg-white/[0.08] cursor-pointer"
                  >
                    <Mail className="h-3 w-3" />
                    Use {emailSuggestion}
                    <Check className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>

            <div>
              <label htmlFor={`${idPrefix}-org`} className="field-label text-[12px] text-muted">
                Committee / Org unit
              </label>
              <select
                id={`${idPrefix}-org`}
                disabled={disabled}
                value={decision.orgUnitId}
                onChange={(event) => onChange({ orgUnitId: event.target.value })}
                className={`field px-3 py-2 text-[13px] ${
                  missingOrgUnit || unknownOrgUnit ? 'border-brand-glow/45' : ''
                }`}
              >
                <option value="">Select committee…</option>
                {hasUnknownCurrentOrg && (
                  <option value={decision.orgUnitId}>{decision.orgUnitId} (unrecognized)</option>
                )}
                {orgUnitOptions.map((unit) => (
                  <option key={unit.code} value={unit.code}>
                    {unit.code} — {unit.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor={`${idPrefix}-status`} className="field-label text-[12px] text-muted">
                Membership status
              </label>
              <select
                id={`${idPrefix}-status`}
                disabled={disabled}
                value={decision.membershipStatus}
                onChange={(event) =>
                  onChange({ membershipStatus: event.target.value as MembershipStatus })
                }
                className="field px-3 py-2 text-[13px]"
              >
                {MEMBERSHIP_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {status}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <AliasChipEditor
            aliases={decision.searchAliases}
            suggestedNewAliases={item.suggestedNewAliases}
            disabled={disabled}
            inputId={`${idPrefix}-alias`}
            onChange={(searchAliases) => onChange({ searchAliases })}
          />
        </div>
      )}

      {item.rawSnippet && (
        <details className="mt-2 text-[12px] text-muted">
          <summary className="inline-flex cursor-pointer items-center gap-1 hover:text-ink">
            <Sparkles className="h-3 w-3" />
            Source snippet
          </summary>
          <p
            dir="auto"
            className="mt-1 break-words rounded-xl bg-sunken px-2.5 py-2 font-mono text-[12px] text-ink-soft"
          >
            {item.rawSnippet}
          </p>
        </details>
      )}
    </article>
  );
}
