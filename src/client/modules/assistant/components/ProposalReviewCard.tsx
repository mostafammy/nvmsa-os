import { useState } from 'react';
import { Check, ChevronRight, XCircle } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { PILLAR_LABELS } from '@shared/constants';
import { formatPoints } from '@shared/domain/scoring';
import type { AssistantProposalView, ProposalMemberItem } from '@shared/types';
import { MOTION_EASE } from '../../../core/motion/tokens';
import { Badge } from '../../../ui/Badge';
import { Button } from '../../../ui/Button';

interface ProposalReviewCardProps {
  proposal: AssistantProposalView;
  onConfirm: (id: string) => Promise<void>;
  onCancel: (id: string) => Promise<void>;
  onInspectMember?: (memberId: string) => void;
}

export function ProposalReviewCard({
  proposal,
  onConfirm,
  onCancel,
  onInspectMember,
}: ProposalReviewCardProps) {
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const { preview } = proposal;

  const items: readonly ProposalMemberItem[] =
    proposal.commitResults && proposal.commitResults.length > 0
      ? proposal.commitResults
      : (preview.items ?? []);
  const actionableItems = items.filter((item) => item.status !== 'SKIPPED_DUPLICATE');
  const skippedItems = items.filter((item) => item.status === 'SKIPPED_DUPLICATE');
  const isBatch = actionableItems.length > 1;
  const updatedCount = actionableItems.filter((item) => item.status === 'UPDATED').length;
  const hasCommitVerification = actionableItems.some(
    (item) => item.status === 'UPDATED' || item.status === 'FAILED',
  );

  const handleConfirm = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await onConfirm(proposal.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to confirm proposal');
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await onCancel(proposal.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to cancel proposal');
    } finally {
      setBusy(false);
    }
  };

  const statusToneClass =
    proposal.status === 'CONFIRMED'
      ? 'border-brand-glow/30 bg-brand-soft text-brand-text'
      : proposal.status === 'PENDING'
        ? 'border-line-strong bg-surface/85 text-ink-soft'
        : 'border-red-400/35 bg-surface/85 text-red-300';

  return (
    <div className="panel-glow space-y-3 p-3.5 text-[13px]" dir="auto">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <span className="font-display font-medium text-ink" style={{ display: 'block' }}>
            {preview.title}
          </span>
          {(preview.pillar || preview.ruleLabel) && (
            <div className="flex flex-wrap items-center gap-1.5">
              {preview.pillar && (
                <Badge className="border-brand-glow/30 bg-brand-soft text-brand-text">
                  {PILLAR_LABELS[preview.pillar]}
                </Badge>
              )}
              {preview.ruleLabel && (
                <span className="text-[12px] text-ink-soft">{preview.ruleLabel}</span>
              )}
            </div>
          )}
        </div>

        <AnimatePresence mode="wait" initial={false}>
          <m.span
            key={proposal.status}
            initial={{ opacity: 0, scale: 0.9, y: 2 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, y: -2 }}
            transition={{ duration: 0.16, ease: MOTION_EASE.ui }}
            style={{ display: 'inline-flex', willChange: 'transform, opacity' }}
          >
            <Badge className={statusToneClass}>{proposal.status}</Badge>
          </m.span>
        </AnimatePresence>
      </div>

      {/* Points summary */}
      {preview.deltaPointsX100 !== null && (
        <div className="flex flex-wrap items-center gap-2 font-mono text-[12px] tabular-nums">
          {!isBatch && preview.beforeTotalX100 !== null && (
            <span className="text-muted">
              {formatPoints(preview.beforeTotalX100)} →{' '}
              <span className="text-ink">{formatPoints(preview.afterTotalX100 ?? 0)}</span>
            </span>
          )}
          <span
            className={
              preview.deltaPointsX100 < 0
                ? 'font-semibold text-red-300'
                : 'font-semibold text-brand-text'
            }
          >
            {formatPoints(preview.deltaPointsX100)} pts{isBatch ? ' / member' : ''}
          </span>
        </div>
      )}

      {/* Affected members list (batch or single item) */}
      {items.length > 0 ? (
        <div
          className="overflow-y-auto rounded-xl border border-line bg-surface/85"
          style={{ maxHeight: '14rem', overscrollBehavior: 'contain' }}
        >
          {items.map((item, idx) => {
            const isFailed = item.status === 'FAILED';
            const isUpdated = item.status === 'UPDATED';
            const isSkipped = item.status === 'SKIPPED_DUPLICATE';
            const rowContent = (
              <>
                <div className="flex min-w-0 items-center gap-2">
                  {isUpdated && (
                    <Check
                      className="h-3.5 w-3.5 text-brand-text"
                      style={{ flexShrink: 0 }}
                      aria-label="Updated"
                    />
                  )}
                  {isFailed && (
                    <XCircle
                      className="h-3.5 w-3.5 text-red-300"
                      style={{ flexShrink: 0 }}
                      aria-label="Failed"
                    />
                  )}
                  <span
                    className={`truncate font-medium ${isSkipped ? 'text-muted' : 'text-ink'}`}
                    dir="auto"
                  >
                    {item.memberName}
                  </span>
                  {item.orgUnitId && <Badge>{item.orgUnitId}</Badge>}
                  {isSkipped && (
                    <Badge className="border-line bg-surface/60 text-muted">
                      Already awarded
                    </Badge>
                  )}
                </div>

                <div className="flex items-center gap-1.5 font-mono text-[12px] tabular-nums" style={{ flexShrink: 0 }}>
                  {isFailed ? (
                    <span
                      className="text-red-300 truncate"
                      style={{ maxWidth: '10rem' }}
                      title={item.error ?? 'Failed to update score'}
                    >
                      {item.error ? `Failed: ${item.error}` : 'Failed'}
                    </span>
                  ) : isSkipped ? (
                    <span
                      className="truncate text-muted"
                      style={{ maxWidth: '11rem' }}
                      title={item.duplicateOf?.occasionText ?? 'Duplicate credit skipped'}
                    >
                      0 ({formatPoints(item.beforeTotalX100)})
                    </span>
                  ) : (
                    <>
                      <span className="text-muted">
                        {formatPoints(item.beforeTotalX100)} →{' '}
                        <span className="text-ink">{formatPoints(item.afterTotalX100)}</span>
                      </span>
                      <span
                        className={
                          item.deltaPointsX100 < 0 ? 'text-red-300' : 'text-brand-text'
                        }
                      >
                        ({formatPoints(item.deltaPointsX100)})
                      </span>
                    </>
                  )}
                  {onInspectMember && (
                    <ChevronRight className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                  )}
                </div>
              </>
            );

            const rowStyle = {
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.5rem',
              padding: '0.5rem 0.75rem',
              borderTop: idx > 0 ? '1px solid var(--color-line)' : undefined,
              textAlign: 'start' as const,
            };

            return onInspectMember ? (
              <button
                key={item.memberId}
                type="button"
                onClick={() => onInspectMember(item.memberId)}
                className="press cursor-pointer transition-colors hover:bg-white/[0.08]"
                style={rowStyle}
              >
                {rowContent}
              </button>
            ) : (
              <div key={item.memberId} style={rowStyle}>
                {rowContent}
              </div>
            );
          })}
        </div>
      ) : (
        preview.memberName && (
          <div className="flex items-center gap-2 text-[12px] text-ink-soft">
            <span>Target:</span>
            {onInspectMember && preview.memberId ? (
              <button
                type="button"
                onClick={() => onInspectMember(preview.memberId!)}
                className="press cursor-pointer font-medium text-brand-text hover:text-ink"
              >
                {preview.memberName}
              </button>
            ) : (
              <span className="font-medium text-ink">{preview.memberName}</span>
            )}
          </div>
        )
      )}

      <p className="text-[12px] text-muted">{preview.reason}</p>

      {preview.warnings.map((w, i) => (
        <p key={i} className="text-[12px] text-brand-text">
          {w}
        </p>
      ))}

      {errorMsg && <p className="text-[12px] text-red-300">{errorMsg}</p>}

      <AnimatePresence initial={false}>
        {proposal.status === 'CONFIRMED' && (
          <m.p
            key="proposal-receipt"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, ease: MOTION_EASE.enter }}
            className="font-mono text-[12px] text-brand-text"
          >
            {hasCommitVerification
              ? isBatch
                ? `Verified: ${updatedCount}/${actionableItems.length} members updated${
                    skippedItems.length > 0 ? ` · ${skippedItems.length} skipped` : ''
                  } · Audit ${proposal.committedAuditId?.slice(0, 8) ?? 'ok'}`
                : `Verified · Score updated${
                    skippedItems.length > 0 ? ` · ${skippedItems.length} skipped` : ''
                  } · Audit ${proposal.committedAuditId?.slice(0, 8) ?? 'ok'}`
              : `Committed · Audit ${proposal.committedAuditId?.slice(0, 8) ?? 'ok'}`}
          </m.p>
        )}
      </AnimatePresence>

      <div
        aria-hidden={proposal.status !== 'PENDING'}
        style={{
          display: 'grid',
          gridTemplateRows: proposal.status === 'PENDING' ? '1fr' : '0fr',
          opacity: proposal.status === 'PENDING' ? 1 : 0,
          transition:
            'grid-template-rows 240ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease',
          pointerEvents: proposal.status === 'PENDING' ? 'auto' : 'none',
        }}
      >
        <div style={{ overflow: 'hidden' }}>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <Button
              variant="ghost"
              size="sm"
              tabIndex={proposal.status === 'PENDING' ? 0 : -1}
              disabled={busy}
              onClick={() => void handleCancel()}
            >
              <XCircle className="h-4 w-4" />
              Cancel
            </Button>
            <Button
              size="sm"
              tabIndex={proposal.status === 'PENDING' ? 0 : -1}
              disabled={busy}
              onClick={() => void handleConfirm()}
            >
              <Check className="h-4 w-4" />
              {busy
                ? 'Confirming…'
                : isBatch
                  ? `Confirm change (${actionableItems.length} members)`
                  : 'Confirm change'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
