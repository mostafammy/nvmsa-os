import { History } from 'lucide-react';
import type { GovernanceAuditTargetType, SeatGovernanceAuditEntry } from '@shared/types';
import { Badge } from '../../../ui/Badge';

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
  targetFilter,
  onTargetFilterChange,
}: {
  logs: SeatGovernanceAuditEntry[];
  isLoading: boolean;
  targetFilter: '' | GovernanceAuditTargetType;
  onTargetFilterChange: (next: '' | GovernanceAuditTargetType) => void;
}) {
  return (
    <div className="space-y-4">
      <div className="panel flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex items-center gap-2 text-[15px] font-medium text-ink">
          <History className="h-4 w-4 text-brand-text" />
          <span>Governance Audit Trail</span>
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
      ) : logs.length === 0 ? (
        <div className="panel p-6 text-center text-[14px] text-muted">
          No governance audit records found for this filter.
        </div>
      ) : (
        <ul className="space-y-2.5">
          {logs.map((entry) => (
            <li key={entry.id} className="panel space-y-2 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge>{entry.targetType}</Badge>
                  <span className="font-mono text-[13px] font-medium text-ink">
                    {entry.targetId}
                  </span>
                  <span className="text-[12px] text-brand-text">{entry.action}</span>
                </div>
                <span className="font-mono text-[12px] text-muted">
                  {new Date(entry.createdAt).toLocaleString()}
                </span>
              </div>
              <p className="text-[12px] text-muted">
                Actor role: <span className="font-mono text-ink-soft">{entry.actorRole}</span>
              </p>
              <pre className="overflow-x-auto rounded-xl border border-line bg-sunken/70 p-3.5 font-mono text-[12px] leading-relaxed text-ink-soft">
                {entry.diffJson}
              </pre>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
