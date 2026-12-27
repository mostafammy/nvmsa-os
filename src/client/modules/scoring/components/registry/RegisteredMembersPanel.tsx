import { useMemo, useState } from 'react';
import { ChevronRight, Search, X } from 'lucide-react';
import { getOrgUnitBadgeClass } from '@shared/constants';
import { hasBilingualAliasCoverage, normalizeArabic } from '@shared/domain/scoring';
import type { ScoringMemberView } from '@shared/types';
import { Badge } from '../../../../ui/Badge';
import { Button } from '../../../../ui/Button';

type RegistryFilter = 'ALL' | 'ELIGIBLE' | 'EXCLUDED' | 'MISSING_ALIAS';

interface RegisteredMembersPanelProps {
  members: readonly ScoringMemberView[];
  isLoading: boolean;
  onSelectMember: (member: ScoringMemberView, originEl: HTMLElement | null) => void;
}

const MAX_VISIBLE_ALIASES = 3;

function memberMatchesQuery(member: ScoringMemberView, normalizedQuery: string): boolean {
  if (!normalizedQuery) return true;
  if (normalizeArabic(member.fullName).includes(normalizedQuery)) return true;
  if (member.id.toLowerCase().includes(normalizedQuery)) return true;
  if (member.email.toLowerCase().includes(normalizedQuery)) return true;
  if (member.orgUnitId.toLowerCase().includes(normalizedQuery)) return true;
  return (member.searchAliases ?? []).some((alias) =>
    normalizeArabic(alias).includes(normalizedQuery),
  );
}

export function RegisteredMembersPanel({
  members,
  isLoading,
  onSelectMember,
}: RegisteredMembersPanelProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<RegistryFilter>('ALL');
  const [unitFilter, setUnitFilter] = useState('ALL');

  const unitOptions = useMemo(() => {
    const units = new Set(members.map((m) => m.orgUnitId));
    return ['ALL', ...Array.from(units).sort()];
  }, [members]);

  const counts = useMemo(() => {
    let eligible = 0;
    let excluded = 0;
    let missingAlias = 0;
    for (const member of members) {
      if (member.scoringEligible) eligible += 1;
      else excluded += 1;
      if (!hasBilingualAliasCoverage(member.fullName, member.searchAliases ?? [])) {
        missingAlias += 1;
      }
    }
    return { total: members.length, eligible, excluded, missingAlias };
  }, [members]);

  const normalizedQuery = normalizeArabic(query.trim());

  const filtered = useMemo(
    () =>
      members.filter((member) => {
        if (unitFilter !== 'ALL' && member.orgUnitId !== unitFilter) return false;
        if (filter === 'ELIGIBLE' && !member.scoringEligible) return false;
        if (filter === 'EXCLUDED' && member.scoringEligible) return false;
        if (
          filter === 'MISSING_ALIAS' &&
          hasBilingualAliasCoverage(member.fullName, member.searchAliases ?? [])
        ) {
          return false;
        }
        return memberMatchesQuery(member, normalizedQuery);
      }),
    [filter, members, normalizedQuery, unitFilter],
  );

  const hasActiveFilters = query.trim().length > 0 || filter !== 'ALL' || unitFilter !== 'ALL';

  const filterPills: ReadonlyArray<{ id: RegistryFilter; label: string; count: number }> = [
    { id: 'ALL', label: 'All', count: counts.total },
    { id: 'ELIGIBLE', label: 'Scoring: On', count: counts.eligible },
    { id: 'EXCLUDED', label: 'Scoring: Off', count: counts.excluded },
    { id: 'MISSING_ALIAS', label: 'Missing Alias', count: counts.missingAlias },
  ];

  const clearFilters = () => {
    setQuery('');
    setFilter('ALL');
    setUnitFilter('ALL');
  };

  return (
    <section className="panel space-y-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-display text-[17px] font-medium text-ink">
            Registered Members ({counts.total})
          </h3>
          <p className="text-[12px] text-muted">
            Select any member to review scoring eligibility, update details, or edit bilingual aliases for Nour lookup.
          </p>
        </div>
        <span className="font-mono text-[12px] text-muted tabular-nums" aria-live="polite">
          Showing {filtered.length} of {counts.total}
        </span>
      </div>

      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-0 flex-1">
          <Search
            className="h-4 w-4 text-muted"
            aria-hidden="true"
            style={{
              pointerEvents: 'none',
              position: 'absolute',
              insetInlineStart: '0.875rem',
              top: '50%',
              transform: 'translateY(-50%)',
            }}
          />
          <input
            type="search"
            dir="auto"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search Arabic/English name, alias, ID, or email…"
            aria-label="Search registered members"
            className="field text-[13px]"
            style={{ paddingInlineStart: '2.5rem', paddingInlineEnd: query ? '2.5rem' : undefined }}
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-muted transition-colors hover:bg-white/[0.08] hover:text-ink"
              style={{
                position: 'absolute',
                insetInlineEnd: '0.375rem',
                top: '50%',
                transform: 'translateY(-50%)',
              }}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <select
          value={unitFilter}
          onChange={(e) => setUnitFilter(e.target.value)}
          aria-label="Filter by committee or division"
          className="field text-[13px]"
          style={{ width: 'auto', minWidth: '10rem' }}
        >
          {unitOptions.map((unit) => (
            <option key={unit} value={unit}>
              {unit === 'ALL' ? 'All Committees' : unit}
            </option>
          ))}
        </select>
      </div>

      <div
        role="tablist"
        aria-label="Filter registered members"
        className="no-scrollbar flex items-center gap-1.5 overflow-x-auto"
      >
        {filterPills.map((pill) => {
          const active = filter === pill.id;
          return (
            <button
              key={pill.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setFilter(pill.id)}
              className={`press inline-flex min-h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium transition-colors ${
                active
                  ? 'border-brand-glow/45 bg-brand-soft text-brand-text'
                  : 'border-line bg-elevated text-ink-soft hover:border-brand-glow/45 hover:text-ink'
              }`}
            >
              <span>{pill.label}</span>
              <span className="font-mono text-[12px] tabular-nums">{pill.count}</span>
            </button>
          );
        })}
      </div>

      {isLoading ? (
        <div className="space-y-2" aria-busy="true" aria-label="Loading registered members">
          <div className="skeleton h-20 w-full" />
          <div className="skeleton h-20 w-full" />
          <div className="skeleton h-20 w-full" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-line bg-elevated px-4 py-5 text-center">
          <p className="text-[13px] font-medium text-ink">No matching members found</p>
          <p className="mt-1 text-[12px] text-muted">
            Try a different Arabic/English spelling or reset the active filters.
          </p>
          {hasActiveFilters && (
            <Button variant="secondary" size="sm" onClick={clearFilters} className="mt-3">
              Clear Filters
            </Button>
          )}
        </div>
      ) : (
        <div className="space-y-2 overflow-y-auto" style={{ maxHeight: '28rem' }}>
          {filtered.map((member) => {
            const aliases = member.searchAliases ?? [];
            const missingAlias = !hasBilingualAliasCoverage(member.fullName, aliases);
            const visibleAliases = aliases.slice(0, MAX_VISIBLE_ALIASES);
            const hiddenCount = Math.max(0, aliases.length - visibleAliases.length);

            return (
              <button
                key={member.id}
                type="button"
                aria-label={`Edit ${member.fullName} (${member.id})`}
                onClick={(e) => onSelectMember(member, e.currentTarget)}
                className="lift press flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-line bg-elevated px-3.5 py-2.5 transition-colors hover:border-brand-glow/45"
                style={{ textAlign: 'start' }}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium text-ink" dir="auto">
                      {member.fullName}
                    </span>
                    <Badge className={getOrgUnitBadgeClass(member.orgUnitId)}>
                      {member.orgUnitId}
                    </Badge>
                    <Badge>{member.membershipStatus}</Badge>
                    {missingAlias && (
                      <Badge className="border-brand-glow/30 bg-brand-soft text-brand-text">
                        Missing alias
                      </Badge>
                    )}
                  </div>

                  <p className="truncate font-mono text-[12px] text-muted">
                    {member.id} · {member.email}
                  </p>

                  {visibleAliases.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {visibleAliases.map((alias, idx) => (
                        <span
                          key={`${alias}-${idx}`}
                          dir="auto"
                          className="inline-flex items-center rounded-full border border-line bg-surface/85 px-2.5 py-0.5 text-[12px] text-ink-soft"
                        >
                          {alias}
                        </span>
                      ))}
                      {hiddenCount > 0 && (
                        <span className="font-mono text-[12px] text-muted tabular-nums">
                          +{hiddenCount}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <Badge
                    className={
                      member.scoringEligible
                        ? 'border-brand-glow/45 bg-brand-soft text-brand-text'
                        : 'border-line-strong bg-surface/85 text-muted'
                    }
                  >
                    {member.scoringEligible ? 'Scoring: On' : 'Scoring: Off'}
                  </Badge>
                  <ChevronRight className="h-4 w-4 text-muted" aria-hidden="true" />
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
