import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, m } from 'motion/react';
import { calculateLedgerPoints, formatPoints, isPrivatePillar } from '@shared/domain/scoring';
import type { ScoringRuleView } from '@shared/types';
import { useToast } from '../../../app/providers';
import { useSession } from '../../../core/auth/useSession';
import { MOTION_EASE } from '../../../core/motion/tokens';
import { BottomSheet } from '../../../ui/BottomSheet';
import { Button } from '../../../ui/Button';
import {
  logDirectPrivateEntry,
  scoringKeys,
  searchScoringMembers,
} from '../api/scoring.queries';

interface QuickDisciplineDrawerProps {
  open: boolean;
  onClose: () => void;
  rules: readonly ScoringRuleView[];
}

export function QuickDisciplineDrawer({ open, onClose, rules }: QuickDisciplineDrawerProps) {
  const { user } = useSession();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const privateRules = useMemo(
    () => rules.filter((r) => r.isPrivateDefault || isPrivatePillar(r.pillar)),
    [rules],
  );
  const [search, setSearch] = useState('');
  const [memberId, setMemberId] = useState('');
  const [ruleId, setRuleId] = useState(() => privateRules[0]?.id ?? '');
  const [notes, setNotes] = useState('');

  const membersQuery = useQuery({
    queryKey: scoringKeys.members(user?.id ?? 'anon', search),
    queryFn: () => searchScoringMembers({ q: search, limit: 25 }),
    enabled: open && Boolean(user),
  });

  const selectedRule = privateRules.find((r) => r.id === ruleId) ?? privateRules[0];
  const previewPoints = selectedRule ? calculateLedgerPoints(selectedRule, 'NONE') : null;

  const logMutation = useMutation({
    mutationFn: logDirectPrivateEntry,
    onSuccess: (res) => {
      pushToast(`Private entry logged (${formatPoints(res.computedPointsX100)} pts)`, 'success');
      if (user) {
        void queryClient.invalidateQueries({ queryKey: scoringKeys.all(user.id) });
      }
      setNotes('');
      setMemberId('');
      onClose();
    },
    onError: (err) => pushToast(err.message, 'error'),
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!memberId || !selectedRule) return;
    logMutation.mutate({
      memberId,
      ruleId: selectedRule.id,
      modifier: 'NONE',
      notes: notes.trim() || undefined,
    });
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Quick Discipline / Behavior Entry"
      subtitle="Strictly private to SecGen and the affected member (⌘K)."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="field-label" htmlFor="qd-search">
            Find Member
          </label>
          <input
            id="qd-search"
            className="field"
            placeholder="Search name, ID, or email…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select
            className="field mt-2"
            value={memberId}
            onChange={(e) => setMemberId(e.target.value)}
            required
          >
            <option value="">Select member…</option>
            {(membersQuery.data?.members ?? []).map((m) => (
              <option key={m.id} value={m.id}>
                {m.fullName} ({m.id} · {m.orgUnitId})
              </option>
            ))}
          </select>
        </div>

        <div>
          <div className="flex items-center justify-between gap-2">
            <label className="field-label" htmlFor="qd-rule" style={{ marginBottom: 0 }}>
              Pillar 4 / 5 Rule
            </label>
            <AnimatePresence mode="wait" initial={false}>
              {selectedRule && previewPoints !== null && (
                <m.span
                  key={selectedRule.id}
                  initial={{ opacity: 0, y: 4, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -4, scale: 0.96 }}
                  transition={{ duration: 0.14, ease: MOTION_EASE.ui }}
                  className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-[12px] font-semibold tabular-nums ${
                    previewPoints < 0
                      ? 'border-red-400/35 bg-red-500/15 text-red-300'
                      : 'border-brand-glow/30 bg-brand-soft text-brand-text'
                  }`}
                >
                  {formatPoints(previewPoints)} pts
                </m.span>
              )}
            </AnimatePresence>
          </div>
          <select
            id="qd-rule"
            className="field mt-1.5"
            value={selectedRule?.id ?? ''}
            onChange={(e) => setRuleId(e.target.value)}
            required
          >
            {privateRules.map((r) => (
              <option key={r.id} value={r.id}>
                [{r.pillar}] {r.roleName} ({formatPoints(calculateLedgerPoints(r, 'NONE'))})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="field-label" htmlFor="qd-notes">
            Private Notes
          </label>
          <textarea
            id="qd-notes"
            className="field"
            placeholder="Context for LGA audit log & member transparency…"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-3">
          <Button variant="secondary" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={logMutation.isPending || !memberId || !selectedRule}>
            {logMutation.isPending ? 'Logging…' : 'Log Private Entry'}
          </Button>
        </div>
      </form>
    </BottomSheet>
  );
}
