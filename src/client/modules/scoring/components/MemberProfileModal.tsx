import { useQuery } from '@tanstack/react-query';
import { getOrgUnitBadgeClass, isScoreAuthoritySeat, type ScoringPillar } from '@shared/constants';
import { formatPoints } from '@shared/domain/scoring';
import type { LeaderboardEntryView } from '@shared/types';
import { useSession } from '../../../core/auth/useSession';
import { Badge } from '../../../ui/Badge';
import { BottomSheet } from '../../../ui/BottomSheet';
import {
  fetchMemberScorecard,
  fetchPublicMemberProfile,
  scoringKeys,
} from '../api/scoring.queries';
import { PillarBreakdown } from './PillarBreakdown';

const PUBLIC_PILLARS: readonly ScoringPillar[] = [
  'REPRESENTATION',
  'MANAGERIAL',
  'CORE_WORK',
];

interface MemberProfileModalProps {
  entry: LeaderboardEntryView | null;
  open: boolean;
  onClose: () => void;
  originElement?: HTMLElement | null;
  currentMemberId?: string | null;
  period?: string;
}

export function MemberProfileModal({
  entry,
  open,
  onClose,
  originElement,
  currentMemberId,
  period: requestedPeriod,
}: MemberProfileModalProps) {
  const { user } = useSession();
  const userId = user?.id ?? 'anon';
  const memberId = entry?.memberId ?? '';

  const effectiveCurrentMemberId = currentMemberId ?? user?.memberId ?? null;
  const canViewFull = Boolean(
    entry &&
      (entry.memberId === effectiveCurrentMemberId ||
        (isScoreAuthoritySeat(user) && user?.capabilities.canApproveScores)),
  );

  const fullQuery = useQuery({
    queryKey: scoringKeys.memberScorecard(userId, memberId, requestedPeriod),
    queryFn: () => fetchMemberScorecard(memberId, requestedPeriod),
    enabled: open && Boolean(entry) && canViewFull,
  });

  const publicQuery = useQuery({
    queryKey: scoringKeys.publicProfile(userId, memberId, requestedPeriod),
    queryFn: () => fetchPublicMemberProfile(memberId, requestedPeriod),
    enabled: open && Boolean(entry) && !canViewFull,
  });

  const activeQuery = canViewFull ? fullQuery : publicQuery;
  const fullCard = canViewFull ? fullQuery.data : undefined;
  const publicCard = !canViewFull ? publicQuery.data : undefined;

  const period = fullCard?.period ?? publicCard?.period;
  const aggregationMode = fullCard?.aggregationMode ?? publicCard?.aggregationMode;
  const eligibleCount = fullCard?.eligibleCount ?? publicCard?.eligibleCount;
  const rank = fullCard?.rank ?? publicCard?.rank ?? entry?.rank ?? null;
  const activeTotalX100 =
    fullCard?.activeTotalX100 ?? publicCard?.activeTotalX100 ?? entry?.activeTotalX100 ?? 0;
  const approvedEntryCount =
    fullCard?.totals.approvedEntryCount ??
    publicCard?.totals.approvedEntryCount ??
    entry?.approvedEntryCount ??
    0;
  const memberMeta = fullCard?.member ?? publicCard?.member ?? null;

  const subtitleParts = [
    period,
    entry?.orgUnitId,
    rank !== null
      ? eligibleCount
        ? `Rank #${rank} of ${eligibleCount}`
        : `Rank #${rank}`
      : null,
  ].filter(Boolean);

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      originElement={originElement}
      title={entry?.fullName ?? 'Member Profile'}
      subtitle={subtitleParts.join(' · ')}
    >
      {entry && (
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
              <Badge className={getOrgUnitBadgeClass(entry.orgUnitId)}>
                {entry.orgUnitId}
              </Badge>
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

          {canViewFull && fullCard?.member && (
            <div className="rounded-xl border border-line bg-elevated px-3.5 py-2.5 text-[12px] text-muted">
              <span className="font-mono text-ink-soft">{fullCard.member.id}</span>
              <span className="text-muted"> · </span>
              <span className="truncate">{fullCard.member.email}</span>
            </div>
          )}

          <div className="border-t border-line pt-4">
            {canViewFull && fullCard ? (
              <PillarBreakdown totals={fullCard.totals} />
            ) : (
              <PillarBreakdown
                totals={
                  publicCard?.totals ?? {
                    repPointsX100: entry.repPointsX100,
                    mgrPointsX100: entry.mgrPointsX100,
                    corePointsX100: entry.corePointsX100,
                  }
                }
                visiblePillars={PUBLIC_PILLARS}
              />
            )}
            {!canViewFull && (
              <p className="mt-3 text-[12px] text-muted">
                Private Pillar 4 &amp; 5 breakdowns are hidden from public profiles.
              </p>
            )}
          </div>

          <div className="border-t border-line pt-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-[17px] font-medium text-ink">
                {canViewFull ? 'Ledger History' : 'Public Activity'}
                {!activeQuery.isLoading && !activeQuery.isError && (
                  <> ({(canViewFull ? fullCard?.history.length : publicCard?.history.length) ?? 0})</>
                )}
              </h3>
            </div>

            {activeQuery.isLoading ? (
              <div className="space-y-2">
                <div className="skeleton h-12 w-full" />
                <div className="skeleton h-12 w-full" />
              </div>
            ) : activeQuery.isError ? (
              <p className="rounded-xl border border-line bg-elevated p-3.5 text-[13px] text-red-300">
                {activeQuery.error instanceof Error
                  ? activeQuery.error.message
                  : 'Could not load activity history.'}
              </p>
            ) : canViewFull && fullCard ? (
              fullCard.history.length === 0 ? (
                <p className="rounded-xl border border-line p-4 text-center text-[13px] text-muted">
                  No score entries recorded yet for {fullCard.period}.
                </p>
              ) : (
                <div className="space-y-2">
                  {fullCard.history.map((item) => (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-elevated px-3.5 py-2.5 text-[13px]"
                    >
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
            ) : publicCard ? (
              publicCard.history.length === 0 ? (
                <p className="rounded-xl border border-line p-4 text-center text-[13px] text-muted">
                  No public approved activity recorded yet for {publicCard.period}.
                </p>
              ) : (
                <div className="space-y-2">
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
      )}
    </BottomSheet>
  );
}
