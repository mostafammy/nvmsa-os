import { type JSX, useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, m } from 'motion/react';
import { Check, Copy, RotateCcw } from 'lucide-react';
import {
  getOrgUnitBadgeClass,
  type ScoringAggregationMode,
  type ScoringPillar,
} from '@shared/constants';
import { formatPoints } from '@shared/domain/scoring';
import type {
  MemberScorecardResponse,
  PillarTotalsView,
  PublicMemberProfileResponse,
} from '@shared/types';
import { useToast } from '../../../../app/providers';
import { useSession } from '../../../../core/auth/useSession';
import { MOTION_EASE } from '../../../../core/motion/tokens';
import { Badge } from '../../../../ui/Badge';
import { Button } from '../../../../ui/Button';
import { invalidateMemberScoringQueries } from '../../api/scoring-cache';
import { reverseLedgerEntry } from '../../api/scoring.queries';
import {
  canSubmitWithAuditReason,
  getReversedEntryIds,
  isLedgerEntryReversible,
  type MemberInspectorPolicy,
} from '../../policies/member-inspector.policy';
import { PillarBreakdown } from '../PillarBreakdown';

const PUBLIC_PILLARS: readonly ScoringPillar[] = [
  'REPRESENTATION',
  'MANAGERIAL',
  'CORE_WORK',
];

export interface MemberOverviewTabProps {
  memberId: string;
  orgUnitId: string;
  policy: MemberInspectorPolicy;
  fullCard?: MemberScorecardResponse;
  publicCard?: PublicMemberProfileResponse;
  activeTotalX100: number;
  approvedEntryCount: number;
  aggregationMode?: ScoringAggregationMode;
  fallbackTotals: Pick<PillarTotalsView, 'repPointsX100' | 'mgrPointsX100' | 'corePointsX100'>;
  hasPillarSeed?: boolean;
  isLoading: boolean;
  isError: boolean;
  error?: unknown;
}

export function MemberOverviewTab({
  memberId,
  orgUnitId,
  policy,
  fullCard,
  publicCard,
  activeTotalX100,
  approvedEntryCount,
  aggregationMode,
  fallbackTotals,
  hasPillarSeed = false,
  isLoading,
  isError,
  error,
}: MemberOverviewTabProps): JSX.Element {
  const { user } = useSession();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const userId = user?.id ?? 'anon';

  const [reversingId, setReversingId] = useState<string | null>(null);
  const [reversalReason, setReversalReason] = useState('');
  const [copiedField, setCopiedField] = useState<'id' | 'email' | null>(null);

  useEffect(() => {
    setReversingId(null);
    setReversalReason('');
    setCopiedField(null);
  }, [memberId]);

  const handleCopyMeta = async (field: 'id' | 'email', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      pushToast(`Copied ${field === 'id' ? 'member ID' : 'email'}`, 'success');
      window.setTimeout(() => {
        setCopiedField((prev) => (prev === field ? null : prev));
      }, 1500);
    } catch {
      pushToast('Could not copy to clipboard', 'error');
    }
  };

  const reversedIds = useMemo(
    () => getReversedEntryIds(fullCard?.history ?? []),
    [fullCard?.history],
  );

  const memberMeta = fullCard?.member ?? publicCard?.member ?? null;

  const trimmedReason = reversalReason.trim();
  const canConfirmReverse =
    trimmedReason.length >= 3 &&
    canSubmitWithAuditReason(policy.requiresSuperAdminReason, trimmedReason);

  const reverseMutation = useMutation({
    mutationFn: ({ ledgerId, reason }: { ledgerId: string; reason: string }) =>
      reverseLedgerEntry(ledgerId, {
        reversalReason: reason,
        ...(policy.requiresSuperAdminReason ? { reason } : {}),
      }),
    onSuccess: async () => {
      await invalidateMemberScoringQueries(queryClient, userId, memberId);
      setReversingId(null);
      setReversalReason('');
      pushToast('Ledger entry reversed', 'success');
    },
    onError: (err) => {
      pushToast(err instanceof Error ? err.message : 'Could not reverse ledger entry', 'error');
    },
  });

  const handleToggleReverse = (ledgerId: string) => {
    if (reverseMutation.isPending) return;
    if (reversingId === ledgerId) {
      setReversingId(null);
      setReversalReason('');
    } else {
      setReversingId(ledgerId);
      setReversalReason('');
    }
  };

  const handleConfirmReverse = (ledgerId: string) => {
    if (!canConfirmReverse || reverseMutation.isPending) return;
    reverseMutation.mutate({ ledgerId, reason: trimmedReason });
  };

  const historyCount = (policy.canViewFull ? fullCard?.history.length : publicCard?.history.length) ?? 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-4">
          <div className="font-mono text-[40px] font-medium leading-none tabular-nums text-brand-text">
            {formatPoints(activeTotalX100)}
          </div>
          <div className="text-[13px] text-muted">
            <div>
              {aggregationMode === 'WEIGHTED_PILLAR'
                ? 'Weighted pts'
                : aggregationMode === 'RAW_ACCUMULATIVE'
                  ? 'Raw pts'
                  : 'Points'}
            </div>
            <div className="font-mono text-ink-soft tabular-nums">
              {approvedEntryCount} approved
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge className={getOrgUnitBadgeClass(orgUnitId)}>{orgUnitId}</Badge>
          {memberMeta && (
            <Badge
              className={
                memberMeta.scoringEligible
                  ? 'border-brand-glow/30 bg-brand-soft text-brand-text'
                  : 'border-line-strong bg-elevated text-ink-soft'
              }
            >
              {memberMeta.scoringEligible ? 'Eligible' : memberMeta.membershipStatus}
            </Badge>
          )}
        </div>
      </div>

      {policy.canViewFull && fullCard?.member && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-elevated px-3.5 py-2 text-[12px] text-muted">
          <button
            type="button"
            onClick={() => void handleCopyMeta('id', fullCard.member!.id)}
            title="Copy member ID"
            aria-label={`Copy member ID ${fullCard.member.id}`}
            className="press inline-flex cursor-pointer items-center gap-1.5 rounded-full px-2 py-1 font-mono text-ink-soft transition-colors hover:bg-white/[0.08] hover:text-ink"
          >
            <span>{fullCard.member.id}</span>
            {copiedField === 'id' ? (
              <Check className="h-3.5 w-3.5 text-brand-text" aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            onClick={() => void handleCopyMeta('email', fullCard.member!.email)}
            title="Copy email"
            aria-label={`Copy email ${fullCard.member.email}`}
            className="press inline-flex min-w-0 cursor-pointer items-center gap-1.5 rounded-full px-2 py-1 text-ink-soft transition-colors hover:bg-white/[0.08] hover:text-ink"
          >
            <span className="truncate">{fullCard.member.email}</span>
            {copiedField === 'email' ? (
              <Check className="h-3.5 w-3.5 shrink-0 text-brand-text" aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden="true" />
            )}
          </button>
        </div>
      )}

      <div className="border-t border-line pt-4">
        {isLoading && !fullCard && !publicCard && !hasPillarSeed ? (
          <div className="space-y-3" role="status" aria-label="Loading score breakdown">
            {Array.from({ length: policy.canViewPrivatePillars ? 5 : 3 }, (_, idx) => (
              <div key={idx} className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="skeleton h-4 w-32 rounded-full" />
                  <div className="skeleton h-4 w-10 rounded-full" />
                </div>
                <div className="skeleton h-2 w-full rounded-full" />
              </div>
            ))}
          </div>
        ) : policy.canViewFull && fullCard ? (
          <PillarBreakdown
            totals={fullCard.totals}
            visiblePillars={policy.canViewPrivatePillars ? undefined : PUBLIC_PILLARS}
          />
        ) : (
          <PillarBreakdown
            totals={publicCard?.totals ?? fallbackTotals}
            visiblePillars={PUBLIC_PILLARS}
          />
        )}
        {!policy.canViewPrivatePillars && (
          <p className="mt-3 text-[12px] text-muted">
            Private Pillar 4 &amp; 5 breakdowns are hidden from this view.
          </p>
        )}
      </div>

      <div className="border-t border-line pt-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-[17px] font-medium text-ink">
            {policy.canViewFull ? 'Ledger History' : 'Public Activity'}
            {!isLoading && !isError && <> ({historyCount})</>}
          </h3>
        </div>

        {isLoading ? (
          <div className="space-y-2">
            <div className="skeleton h-12 w-full" />
            <div className="skeleton h-12 w-full" />
          </div>
        ) : isError ? (
          <p className="rounded-xl border border-line bg-elevated p-3.5 text-[13px] text-red-300">
            {error instanceof Error ? error.message : 'Could not load activity history.'}
          </p>
        ) : policy.canViewFull && fullCard ? (
          fullCard.history.length === 0 ? (
            <p className="rounded-xl border border-line p-4 text-center text-[13px] text-muted">
              No score entries recorded yet for {fullCard.period}.
            </p>
          ) : (
            <div
              className="space-y-2"
              style={{
                maxHeight: '340px',
                overflowY: 'auto',
                paddingBlock: '2px',
                maskImage:
                  fullCard.history.length > 4
                    ? 'linear-gradient(to bottom, transparent 0, #000 8px, #000 calc(100% - 14px), transparent 100%)'
                    : undefined,
                WebkitMaskImage:
                  fullCard.history.length > 4
                    ? 'linear-gradient(to bottom, transparent 0, #000 8px, #000 calc(100% - 14px), transparent 100%)'
                    : undefined,
              }}
            >
              {fullCard.history.map((item) => {
                const isReversed = reversedIds.has(item.id);
                const canReverse = isLedgerEntryReversible(
                  item,
                  reversedIds,
                  policy.canReverseLedger,
                );
                const isConfirming = reversingId === item.id;

                return (
                  <div
                    key={item.id}
                    className="rounded-xl bg-elevated px-3.5 py-2.5 text-[13px] space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-ink" dir="auto">
                            {item.eventTitle ?? item.category}
                          </span>
                          <Badge>{item.roleName}</Badge>
                          {item.isPrivate && (
                            <Badge className="border-brand-glow/30 bg-brand-soft text-brand-text">
                              Private
                            </Badge>
                          )}
                          {isReversed && (
                            <Badge className="border-amber-400/35 bg-amber-500/15 text-amber-200">
                              Reversed
                            </Badge>
                          )}
                          {item.status !== 'APPROVED' && (
                            <Badge className="border-line-strong bg-surface/85 text-ink-soft">
                              {item.status}
                            </Badge>
                          )}
                        </div>
                        {item.notes && (
                          <p className="mt-0.5 text-[12px] text-muted" dir="auto">
                            {item.notes}
                          </p>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <span
                          className={`font-mono text-[14px] font-semibold tabular-nums ${
                            item.computedPointsX100 < 0 ? 'text-red-300' : 'text-brand-text'
                          }`}
                        >
                          {formatPoints(item.computedPointsX100)}
                        </span>
                        {canReverse && (
                          <button
                            type="button"
                            aria-expanded={isConfirming}
                            aria-controls={`reverse-panel-${item.id}`}
                            aria-label={`Reverse ${item.eventTitle ?? item.category}`}
                            disabled={reverseMutation.isPending}
                            onClick={() => handleToggleReverse(item.id)}
                            className={`press inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-[12px] font-medium transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                              isConfirming
                                ? 'border-red-400/35 bg-red-500/15 text-red-300'
                                : 'border-line-strong bg-surface/85 text-ink-soft hover:bg-white/[0.08]'
                            }`}
                          >
                            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Reverse</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <AnimatePresence initial={false}>
                      {isConfirming && (
                        <m.form
                          id={`reverse-panel-${item.id}`}
                          onSubmit={(e) => {
                            e.preventDefault();
                            handleConfirmReverse(item.id);
                          }}
                          initial={{ opacity: 0, y: -4 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -4 }}
                          transition={{ duration: 0.14, ease: MOTION_EASE.ui }}
                          className="space-y-2.5 rounded-xl border border-red-400/35 bg-red-500/15 p-3"
                        >
                          <div>
                            <label
                              htmlFor={`reverse-reason-${item.id}`}
                              className="field-label"
                            >
                              {policy.requiresSuperAdminReason
                                ? 'Reversal & Audit Reason (min 3 chars, required for Super Admin)'
                                : 'Reversal Reason (min 3 chars)'}
                            </label>
                            <input
                              id={`reverse-reason-${item.id}`}
                              type="text"
                              dir="auto"
                              value={reversalReason}
                              onChange={(e) => setReversalReason(e.target.value)}
                              disabled={reverseMutation.isPending}
                              placeholder="Explain why this entry is being reversed…"
                              className="field text-[13px]"
                            />
                          </div>
                          <div
                            className="flex flex-wrap items-center gap-2"
                            style={{ justifyContent: 'flex-end' }}
                          >
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={reverseMutation.isPending}
                              onClick={() => handleToggleReverse(item.id)}
                            >
                              Cancel
                            </Button>
                            <Button
                              type="submit"
                              variant="danger"
                              size="sm"
                              disabled={!canConfirmReverse || reverseMutation.isPending}
                            >
                              {reverseMutation.isPending ? 'Reversing…' : 'Confirm Reverse'}
                            </Button>
                          </div>
                        </m.form>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          )
        ) : publicCard ? (
          publicCard.history.length === 0 ? (
            <p className="rounded-xl border border-line p-4 text-center text-[13px] text-muted">
              No public approved activity recorded yet for {publicCard.period}.
            </p>
          ) : (
            <div
              className="space-y-2"
              style={{
                maxHeight: '340px',
                overflowY: 'auto',
                paddingBlock: '2px',
                maskImage:
                  publicCard.history.length > 4
                    ? 'linear-gradient(to bottom, transparent 0, #000 8px, #000 calc(100% - 14px), transparent 100%)'
                    : undefined,
                WebkitMaskImage:
                  publicCard.history.length > 4
                    ? 'linear-gradient(to bottom, transparent 0, #000 8px, #000 calc(100% - 14px), transparent 100%)'
                    : undefined,
              }}
            >
              {publicCard.history.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-elevated px-3.5 py-2.5 text-[13px]"
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="font-medium text-ink" dir="auto">
                      {item.eventTitle ?? item.category}
                    </span>
                    <Badge>{item.roleName}</Badge>
                  </div>
                  <span
                    className={`font-mono text-[14px] font-semibold tabular-nums ${
                      item.computedPointsX100 < 0 ? 'text-red-300' : 'text-brand-text'
                    }`}
                  >
                    {formatPoints(item.computedPointsX100)}
                  </span>
                </div>
              ))}
            </div>
          )
        ) : null}
      </div>
    </div>
  );
}
