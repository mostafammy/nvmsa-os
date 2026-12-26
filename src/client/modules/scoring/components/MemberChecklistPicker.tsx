import { Search } from 'lucide-react';
import type { ScoreModifier } from '@shared/constants';
import { calculateLedgerPoints, formatPoints } from '@shared/domain/scoring';
import type { ScoringMemberView, ScoringRuleView } from '@shared/types';

export interface SelectedAttendee {
  memberId: string;
  ruleId: string;
  modifier: ScoreModifier;
}

interface MemberChecklistPickerProps {
  members: readonly ScoringMemberView[];
  availableRules: readonly ScoringRuleView[];
  defaultRuleId: string;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  selectedMap: ReadonlyMap<string, SelectedAttendee>;
  onToggleMember: (memberId: string) => void;
  onChangeMemberRule: (memberId: string, ruleId: string) => void;
  hasPhysicalPair: boolean;
  isOnlineCategory: boolean;
}

export function MemberChecklistPicker({
  members,
  availableRules,
  defaultRuleId,
  searchQuery,
  onSearchChange,
  selectedMap,
  onToggleMember,
  onChangeMemberRule,
  hasPhysicalPair,
  isOnlineCategory,
}: MemberChecklistPickerProps) {
  const rulesById = new Map(availableRules.map((r) => [r.id, r]));

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 rounded-xl border border-line-strong bg-sunken px-3">
        <Search className="h-4 w-4 shrink-0 text-muted" />
        <input
          type="search"
          className="w-full min-h-11 bg-transparent py-2 text-[14px] text-ink"
          placeholder="Search member name, Arabic name, ID, or email…"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
        />
      </div>

      <div
        className="space-y-2 overflow-y-auto rounded-2xl border border-line bg-sunken p-2.5"
        style={{ maxHeight: '18rem' }}
      >
        {members.length === 0 && (
          <p className="p-4 text-center text-[13px] text-muted">
            No matching members found. Try clearing the filter.
          </p>
        )}
        {members.map((member) => {
          const selection = selectedMap.get(member.id);
          const isChecked = Boolean(selection);
          const effectiveRule = rulesById.get(selection?.ruleId ?? defaultRuleId) ?? availableRules[0];
          const mod: ScoreModifier =
            hasPhysicalPair && isOnlineCategory ? 'ONLINE_PAIR_MINUS_THIRD' : (selection?.modifier ?? 'NONE');
          const pts = effectiveRule ? calculateLedgerPoints(effectiveRule, mod) : 0;

          return (
            <div
              key={member.id}
              className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 transition-colors ${
                isChecked
                  ? 'border-brand-glow/45 bg-brand-soft'
                  : 'border-line bg-elevated'
              }`}
            >
              <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={isChecked}
                  onChange={() => onToggleMember(member.id)}
                  className="h-4 w-4"
                  style={{ accentColor: 'var(--color-brand)' }}
                />
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-medium text-ink" dir="auto">
                    {member.fullName}
                  </div>
                  <div className="font-mono text-[12px] text-muted">
                    {member.id} · {member.orgUnitId}
                  </div>
                </div>
              </label>

              {isChecked && selection && (
                <div className="flex items-center gap-2">
                  <select
                    aria-label={`Role for ${member.fullName}`}
                    className="rounded-full border border-line-strong bg-surface/85 px-3 py-1 text-[12px] text-ink"
                    value={selection.ruleId}
                    onChange={(e) => onChangeMemberRule(member.id, e.target.value)}
                  >
                    {availableRules.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.roleName}
                      </option>
                    ))}
                  </select>
                  <span className="font-mono text-[12px] font-medium tabular-nums text-brand-text">
                    {formatPoints(pts)}
                  </span>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
