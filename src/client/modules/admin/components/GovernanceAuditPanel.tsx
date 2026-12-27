import { History } from 'lucide-react';
import type { GovernanceAuditTargetType, SeatGovernanceAuditEntry } from '@shared/types';
import { Badge } from '../../../ui/Badge';
import { Button } from '../../../ui/Button';
import { parseAuditDiffSummary } from '../utils/admin-ui.helpers';

const TARGET_FILTERS: Array<{ value: '' | GovernanceAuditTargetType; label: string }> = [
  { value: '', label: 'All Events' },
  { value: 'LC_CONFIG', label: 'LC Controls' },
  { value: 'TIER_POLICY', label: 'Tier Policies' },
  { value: 'SEAT_OVERRIDE', label: 'Seat Overrides' },
  { value: 'SEAT_SCOPE', label: 'Seat Scopes' },
  { value: 'SEAT', label: 'Seat Handovers' },
  { value: 'MEMBER_ROLE', label: 'Member Roles' },
  { value: 'MEMBER_OVERRIDE', label: 'Member Overrides' },
  { value: 'ORG_UNIT', label: 'Org Units' },
];

export function GovernanceAuditPanel({
  logs,
  isLoading,
  isError = false,
  errorMessage,
  onRetry,
  targetFilter,
  onTargetFilterChange,
}: {
  logs: SeatGovernanceAuditEntry[];
  isLoading: boolean;
  isError?: boolean;
  errorMessage?: string;
  onRetry?: () => void;
  targetFilter: '' | GovernanceAuditTargetType;
  onTargetFilterChange: (next: '' | GovernanceAuditTargetType) => void;
}) {
  return (
    <div className="space-y-4">
      <div className="panel flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex items-center gap-2 text-[15px] font-medium text-ink">
          <History className="h-4 w-4 text-brand-text" aria-hidden="true" />
          <span>Governance Audit Trail</span>
          {!isLoading && !isError && (
            <Badge className="border-line bg-sunken text-muted tabular-nums">
              {logs.length} event{logs.length === 1 ? '' : 's'}
            </Badge>
          )}
        </div>
        <select
          aria-label="Filter governance audit logs"
          value={targetFilter}
          onChange={(e) => onTargetFilterChange(e.target.value as '' | GovernanceAuditTargetType)}
          className="field sm:w-44"
        >
          {TARGET_FILTERS.map((opt) => (
            <option key={opt.label} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      {isLoading ? (
        <div className="space-y-3" aria-busy="true">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="panel space-y-2 p-4">
              <div className="skeleton h-4 w-44" />
              <div className="skeleton h-10 w-full" />
            </div>
          ))}
        </div>
      ) : isError ? (
        <div
          role="alert"
          className="panel space-y-3 border-red-400/35 bg-red-500/15 p-6 text-center text-[14px] text-red-200"
        >
          <p>{errorMessage || 'Failed to load governance audit records.'}</p>
          {onRetry && (
            <Button type="button" size="sm" variant="secondary" onClick={onRetry}>
              Retry
            </Button>
          )}
        </div>
      ) : logs.length === 0 ? (
        <div className="panel p-6 text-center text-[14px] text-muted">
          No governance audit records found for this filter.
        </div>
      ) : (
        <ul className="space-y-2.5">
          {logs.map((entry) => {
            const summary = parseAuditDiffSummary(entry.diffJson);
            return (
              <li key={entry.id} className="panel space-y-2.5 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge>{entry.targetType}</Badge>
                    <span className="font-mono text-[13px] font-medium text-ink">
                      {entry.targetId}
                    </span>
                    <span className="text-[12px] font-medium text-brand-text">{entry.action}</span>
                  </div>
                  <span className="font-mono text-[12px] text-muted tabular-nums">
                    {new Date(entry.createdAt).toLocaleString()}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted">
                  <span>
                    Actor: <span className="font-mono text-ink-soft">{entry.actorRole}</span>
                  </span>
                  {summary.reason && (
                    <span className="text-ink-soft">· {summary.reason}</span>
                  )}
                </div>

                {summary.highlights.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {summary.highlights.map((chip) => (
                      <Badge key={chip} className="border-line bg-sunken text-ink-soft font-mono">
                        {chip}
                      </Badge>
                    ))}
                  </div>
                )}

                <details className="rounded-xl border border-line bg-sunken/70">
                  <summary className="cursor-pointer px-3.5 py-2 text-[12px] font-medium text-muted hover:text-ink">
                    Raw diff JSON
                  </summary>
                  <pre className="overflow-x-auto border-t border-line p-3.5 font-mono text-[12px] leading-relaxed text-ink-soft">
                    {summary.prettyJson}
                  </pre>
                </details>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
