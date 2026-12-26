import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, Trash2 } from 'lucide-react';
import { validateAndSuggestEmail } from '@shared/domain/scoring';
import type {
  IngestAnalyzeResponse,
  IngestCommitDecision,
  IngestMemberSnapshot,
  IngestSourceType,
  IngestTriageBucket,
} from '@shared/types';
import { Badge } from '../../../../ui/Badge';
import { Button } from '../../../../ui/Button';
import { IngestCandidateCard } from './IngestCandidateCard';

type BucketFilter = 'ALL' | IngestTriageBucket;

interface IngestTriageQueueProps {
  analysis: IngestAnalyzeResponse;
  decisions: Record<string, IngestCommitDecision>;
  orgUnitOptions: readonly { code: string; name: string }[];
  isSuperAdmin: boolean;
  reason: string;
  isCommitting: boolean;
  commitErrorsByKey: Record<string, string>;
  onReasonChange: (value: string) => void;
  onDecisionChange: (clientKey: string, patch: Partial<IngestCommitDecision>) => void;
  onSelectMatch: (clientKey: string, match: IngestMemberSnapshot) => void;
  onDiscard: () => void;
  onCommit: () => void;
}

const SOURCE_LABELS: Record<IngestSourceType, string> = {
  xlsx: 'Excel (.xlsx)',
  csv: 'CSV',
  tsv: 'TSV',
  unstructured_text: 'AI Text Extraction',
  alias_audit: 'Alias Audit',
};

const BUCKET_FILTERS: readonly { id: BucketFilter; label: string }[] = [
  { id: 'NEEDS_DECISION', label: 'Needs Decision' },
  { id: 'CREATE_NEW', label: 'New' },
  { id: 'ENRICH_EXISTING', label: 'Enrich' },
  { id: 'NO_CHANGE', label: 'No Change' },
  { id: 'ALL', label: 'All' },
];

function getInitialBucket(
  analysis: IngestAnalyzeResponse,
  commitErrorsByKey: Record<string, string>,
): BucketFilter {
  const failingBuckets = new Set(
    analysis.items
      .filter((item) => Boolean(commitErrorsByKey[item.clientKey]))
      .map((item) => item.bucket),
  );
  if (failingBuckets.size === 1) {
    return [...failingBuckets][0]!;
  }
  if (failingBuckets.size > 1) {
    return 'ALL';
  }
  if (analysis.summary.needsDecision > 0) return 'NEEDS_DECISION';
  if (analysis.summary.createNew > 0) return 'CREATE_NEW';
  if (analysis.summary.enrichExisting > 0) return 'ENRICH_EXISTING';
  return 'NO_CHANGE';
}

export function IngestTriageQueue({
  analysis,
  decisions,
  orgUnitOptions,
  isSuperAdmin,
  reason,
  isCommitting,
  commitErrorsByKey,
  onReasonChange,
  onDecisionChange,
  onSelectMatch,
  onDiscard,
  onCommit,
}: IngestTriageQueueProps) {
  const [activeBucket, setActiveBucket] = useState<BucketFilter>(() =>
    getInitialBucket(analysis, commitErrorsByKey),
  );

  const orgUnitCodes = useMemo(
    () => new Set(orgUnitOptions.map((unit) => unit.code)),
    [orgUnitOptions],
  );

  const stats = useMemo(() => {
    const bucketCounts: Record<BucketFilter, number> = {
      ALL: analysis.items.length,
      NEEDS_DECISION: 0,
      CREATE_NEW: 0,
      ENRICH_EXISTING: 0,
      NO_CHANGE: 0,
    };
    let createCount = 0;
    let updateCount = 0;
    let skipCount = 0;
    let invalidApprovedCount = 0;

    for (const item of analysis.items) {
      bucketCounts[item.bucket] += 1;
      const decision = decisions[item.clientKey];
      if (!decision || decision.action === 'SKIP') {
        skipCount += 1;
        continue;
      }
      if (decision.action === 'CREATE') createCount += 1;
      else updateCount += 1;

      const emailValid = validateAndSuggestEmail(decision.email).valid;
      const missingName = decision.fullName.trim().length < 2;
      const missingOrg = decision.orgUnitId.trim().length < 2;
      const unknownOrg = !missingOrg && !orgUnitCodes.has(decision.orgUnitId);
      const missingTarget = decision.action === 'UPDATE' && !decision.targetMemberId;

      if (!emailValid || missingName || missingOrg || unknownOrg || missingTarget) {
        invalidApprovedCount += 1;
      }
    }

    return {
      bucketCounts,
      createCount,
      updateCount,
      skipCount,
      invalidApprovedCount,
    };
  }, [analysis.items, decisions, orgUnitCodes]);

  const visibleItems = useMemo(
    () =>
      activeBucket === 'ALL'
        ? analysis.items
        : analysis.items.filter((item) => item.bucket === activeBucket),
    [analysis.items, activeBucket],
  );

  const approvedTotal = stats.createCount + stats.updateCount;
  const reasonMissing = isSuperAdmin && reason.trim().length < 3;
  const commitBlocked =
    isCommitting || approvedTotal === 0 || stats.invalidApprovedCount > 0 || reasonMissing;

  const blockerMessage =
    stats.invalidApprovedCount > 0
      ? `${stats.invalidApprovedCount} approved ${stats.invalidApprovedCount === 1 ? 'row is' : 'rows are'} missing valid name, email, committee, or target member`
      : approvedTotal === 0
        ? 'Approve at least one Create or Update row to commit'
        : reasonMissing
          ? 'Platform admin reason (min 3 characters) is required'
          : undefined;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge className="border-brand-glow/30 bg-brand-soft text-brand-text">
            {SOURCE_LABELS[analysis.source]}
          </Badge>
          <Badge>{analysis.aiUsed ? 'AI Assisted' : 'Deterministic'}</Badge>
          <span className="font-mono text-[12px] text-muted">
            {analysis.items.length} {analysis.items.length === 1 ? 'item' : 'items'}
          </span>
        </div>
        <Button variant="ghost" size="sm" disabled={isCommitting} onClick={onDiscard}>
          <Trash2 className="h-3.5 w-3.5" />
          Discard Draft
        </Button>
      </div>

      {analysis.aiFallbackReason && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-xl border border-line-strong bg-elevated px-3.5 py-2.5 text-[12px] text-ink-soft"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand-text" />
          <p>
            <strong className="font-medium text-ink">AI fallback active:</strong>{' '}
            {analysis.aiFallbackReason}
          </p>
        </div>
      )}

      <div
        role="tablist"
        aria-label="Filter analyzed members by triage bucket"
        className="flex flex-wrap gap-1.5"
      >
        {BUCKET_FILTERS.map((filter) => {
          const active = activeBucket === filter.id;
          const count = stats.bucketCounts[filter.id];
          return (
            <button
              key={filter.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveBucket(filter.id)}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium transition-colors cursor-pointer ${
                active
                  ? 'border-brand-glow/45 bg-brand-soft text-brand-text'
                  : 'border-line-strong bg-elevated text-ink-soft hover:bg-white/[0.08]'
              }`}
            >
              <span>{filter.label}</span>
              <span
                className={`font-mono text-[12px] ${
                  active ? 'text-brand-text' : 'text-muted'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {visibleItems.length === 0 ? (
        <div className="rounded-2xl border border-line bg-sunken px-4 py-10 text-center text-[13px] text-muted">
          No items in this bucket.
        </div>
      ) : (
        <div className="space-y-3">
          {visibleItems.map((item) => {
            const decision = decisions[item.clientKey];
            if (!decision) return null;
            const emailInfo = validateAndSuggestEmail(decision.email);
            const emailSuggestion = emailInfo.suggestion ?? item.emailSuggestion;
            const missingFullName = decision.fullName.trim().length < 2;
            const missingOrgUnit = decision.orgUnitId.trim().length < 2;
            const unknownOrgUnit = !missingOrgUnit && !orgUnitCodes.has(decision.orgUnitId);
            const missingTargetMember =
              decision.action === 'UPDATE' && !decision.targetMemberId;

            return (
              <IngestCandidateCard
                key={item.clientKey}
                item={item}
                decision={decision}
                orgUnitOptions={orgUnitOptions}
                emailValid={emailInfo.valid}
                emailSuggestion={emailSuggestion}
                missingFullName={missingFullName}
                missingOrgUnit={missingOrgUnit}
                unknownOrgUnit={unknownOrgUnit}
                missingTargetMember={missingTargetMember}
                commitError={commitErrorsByKey[item.clientKey]}
                disabled={isCommitting}
                onChange={(patch) => onDecisionChange(item.clientKey, patch)}
                onSelectMatch={(match) => onSelectMatch(item.clientKey, match)}
              />
            );
          })}
        </div>
      )}

      <div className="panel-glow sticky bottom-0 z-20 space-y-3 p-4">
        {isSuperAdmin && (
          <div>
            <label htmlFor="ingest-superadmin-reason" className="field-label text-[12px]">
              Platform admin audit reason (required, min 3 chars)
            </label>
            <input
              id="ingest-superadmin-reason"
              type="text"
              maxLength={280}
              disabled={isCommitting}
              value={reason}
              onChange={(event) => onReasonChange(event.target.value)}
              placeholder="e.g. Term 26–27 roster import approved by SecGen"
              className="field py-2 text-[13px]"
            />
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <p className="font-mono text-[13px] font-medium text-ink">
              Create {stats.createCount} · Update {stats.updateCount} · Skip {stats.skipCount}
            </p>
            {blockerMessage && (
              <p className="flex items-center gap-1.5 text-[12px] text-brand-text" role="status">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>{blockerMessage}</span>
              </p>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={isCommitting}
              onClick={onDiscard}
            >
              Discard Draft
            </Button>
            <Button
              size="sm"
              disabled={commitBlocked}
              title={blockerMessage}
              onClick={onCommit}
            >
              <CheckCircle2 className="h-4 w-4" />
              {isCommitting ? 'Committing…' : 'Commit Changes'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
