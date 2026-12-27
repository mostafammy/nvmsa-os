import { type FormEvent, type JSX, useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, m } from 'motion/react';
import { AlertCircle } from 'lucide-react';
import { MODIFIER_LABELS, SCORE_MODIFIERS, type ScoreModifier } from '@shared/constants';
import { calculateLedgerPoints, formatPoints } from '@shared/domain/scoring';
import type { ScoringRuleView } from '@shared/types';
import { useToast } from '../../../../app/providers';
import { useSession } from '../../../../core/auth/useSession';
import { MOTION_EASE } from '../../../../core/motion/tokens';
import { Button } from '../../../../ui/Button';
import { invalidateMemberScoringQueries } from '../../api/scoring-cache';
import { logDirectPrivateEntry } from '../../api/scoring.queries';
import {
  canSubmitWithAuditReason,
  type MemberInspectorPolicy,
} from '../../policies/member-inspector.policy';
import { filterAdjustRules, isDuplicateLedgerConflict } from './adjust-score.helpers';

export interface MemberAdjustScoreTabProps {
  memberId: string;
  fullName: string;
  orgUnitId: string;
  policy: MemberInspectorPolicy;
  rules: readonly ScoringRuleView[];
  isLoadingRules?: boolean;
  onEntryLogged?: () => void;
}

export function MemberAdjustScoreTab({
  memberId,
  fullName,
  orgUnitId,
  policy,
  rules,
  isLoadingRules = false,
  onEntryLogged,
}: MemberAdjustScoreTabProps): JSX.Element {
  const { user } = useSession();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const userId = user?.id ?? 'anon';

  const [showAllRules, setShowAllRules] = useState(false);
  const [ruleId, setRuleId] = useState('');
  const [modifier, setModifier] = useState<ScoreModifier>('NONE');
  const [notes, setNotes] = useState('');
  const [reason, setReason] = useState('');
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);

  useEffect(() => {
    setNotes('');
    setReason('');
    setDuplicateWarning(null);
  }, [memberId]);

  const filteredRules = useMemo(
    () => filterAdjustRules(rules, showAllRules),
    [rules, showAllRules],
  );

  const selectedRule = filteredRules.find((r) => r.id === ruleId) ?? filteredRules[0];
  const previewPoints = selectedRule ? calculateLedgerPoints(selectedRule, modifier) : null;

  const canSubmit =
    Boolean(selectedRule) &&
    canSubmitWithAuditReason(policy.requiresSuperAdminReason, reason);

  const logMutation = useMutation({
    mutationFn: logDirectPrivateEntry,
    onSuccess: async (res) => {
      await invalidateMemberScoringQueries(queryClient, userId, memberId);
      setNotes('');
      setReason('');
      setDuplicateWarning(null);
      pushToast(`Entry logged (${formatPoints(res.computedPointsX100)} pts)`, 'success');
      onEntryLogged?.();
    },
    onError: (err) => {
      if (isDuplicateLedgerConflict(err) && err instanceof Error) {
        setDuplicateWarning(err.message);
        return;
      }
      pushToast(err instanceof Error ? err.message : 'Could not log entry', 'error');
    },
  });

  const submitEntry = (allowDuplicateOverride: boolean) => {
    if (!selectedRule || !canSubmit || logMutation.isPending) return;
    logMutation.mutate({
      memberId,
      ruleId: selectedRule.id,
      modifier,
      notes: notes.trim() || undefined,
      ...(policy.requiresSuperAdminReason ? { reason: reason.trim() } : {}),
      ...(allowDuplicateOverride ? { allowDuplicateOverride: true } : {}),
    });
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    submitEntry(false);
  };

  const handleScopeChange = (nextShowAll: boolean) => {
    setShowAllRules(nextShowAll);
    setDuplicateWarning(null);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="rounded-xl border border-line bg-elevated px-3.5 py-2.5 text-[12px] text-muted">
        <span className="font-medium text-ink" dir="auto">
          {fullName}
        </span>
        <span> · </span>
        <span className="font-mono text-ink-soft">{memberId}</span>
        <span> · </span>
        <span className="font-mono text-ink-soft">{orgUnitId}</span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="field-label" style={{ marginBottom: 0 }}>
          Rule Scope
        </span>
        <div role="group" aria-label="Rule scope" className="inline-flex items-center gap-1.5">
          <button
            type="button"
            aria-pressed={!showAllRules}
            onClick={() => handleScopeChange(false)}
            className={`press inline-flex min-h-8 cursor-pointer items-center rounded-full border px-3 text-[12px] font-medium transition-colors ${
              !showAllRules
                ? 'border-brand-glow/45 bg-brand-soft text-brand-text'
                : 'border-line-strong bg-surface/85 text-ink-soft hover:bg-white/[0.08]'
            }`}
          >
            Pillar 4 / 5 Only
          </button>
          <button
            type="button"
            aria-pressed={showAllRules}
            onClick={() => handleScopeChange(true)}
            className={`press inline-flex min-h-8 cursor-pointer items-center rounded-full border px-3 text-[12px] font-medium transition-colors ${
              showAllRules
                ? 'border-brand-glow/45 bg-brand-soft text-brand-text'
                : 'border-line-strong bg-surface/85 text-ink-soft hover:bg-white/[0.08]'
            }`}
          >
            All Active Rules
          </button>
        </div>
      </div>

      {isLoadingRules ? (
        <div className="space-y-2">
          <div className="skeleton h-12 w-full" />
          <div className="skeleton h-12 w-full" />
        </div>
      ) : filteredRules.length === 0 ? (
        <p className="rounded-xl border border-line bg-elevated p-4 text-center text-[13px] text-muted">
          No active scoring rules available for this scope.
        </p>
      ) : (
        <>
          <div>
            <div className="flex items-center justify-between gap-2">
              <label className="field-label" htmlFor="adjust-rule" style={{ marginBottom: 0 }}>
                {showAllRules ? 'Scoring Rule' : 'Pillar 4 / 5 Rule'}
              </label>
              <AnimatePresence mode="wait" initial={false}>
                {selectedRule && previewPoints !== null && (
                  <m.span
                    key={`${selectedRule.id}:${modifier}`}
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
              id="adjust-rule"
              className="field mt-1.5 text-[13px]"
              value={selectedRule?.id ?? ''}
              disabled={logMutation.isPending}
              onChange={(e) => {
                setRuleId(e.target.value);
                setDuplicateWarning(null);
              }}
              required
            >
              {filteredRules.map((r) => (
                <option key={r.id} value={r.id}>
                  [{r.pillar}] {r.roleName} ({formatPoints(calculateLedgerPoints(r, modifier))})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="field-label" htmlFor="adjust-modifier">
              Modifier
            </label>
            <select
              id="adjust-modifier"
              className="field text-[13px]"
              value={modifier}
              disabled={logMutation.isPending}
              onChange={(e) => {
                setModifier(e.target.value as ScoreModifier);
                setDuplicateWarning(null);
              }}
            >
              {SCORE_MODIFIERS.map((code) => (
                <option key={code} value={code}>
                  {MODIFIER_LABELS[code]}
                </option>
              ))}
            </select>
          </div>
        </>
      )}

      <div>
        <label className="field-label" htmlFor="adjust-notes">
          Notes
        </label>
        <textarea
          id="adjust-notes"
          dir="auto"
          className="field text-[13px]"
          disabled={logMutation.isPending}
          placeholder="Context for audit log & member transparency…"
          value={notes}
          onChange={(e) => {
            setNotes(e.target.value);
            setDuplicateWarning(null);
          }}
        />
      </div>

      {policy.requiresSuperAdminReason && (
        <div>
          <label className="field-label" htmlFor="adjust-reason">
            Audit Reason (min 3 chars, required for Super Admin)
          </label>
          <input
            id="adjust-reason"
            type="text"
            dir="auto"
            className="field text-[13px]"
            disabled={logMutation.isPending}
            placeholder="e.g. Verified attendance exception"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
      )}

      <AnimatePresence initial={false}>
        {duplicateWarning && (
          <m.div
            role="alert"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.14, ease: MOTION_EASE.ui }}
            className="space-y-3 rounded-2xl border border-amber-400/35 bg-amber-500/15 p-3.5 text-[13px] text-amber-100"
          >
            <div className="flex gap-2.5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
              <div className="min-w-0 space-y-1">
                <p className="font-medium">Possible Duplicate Entry</p>
                <p className="leading-relaxed text-amber-200/90" dir="auto">
                  {duplicateWarning}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2" style={{ justifyContent: 'flex-end' }}>
              <Button
                variant="secondary"
                size="sm"
                disabled={!canSubmit || logMutation.isPending}
                onClick={() => submitEntry(true)}
              >
                {logMutation.isPending ? 'Logging…' : 'Log anyway (Override duplicate)'}
              </Button>
            </div>
          </m.div>
        )}
      </AnimatePresence>

      <div className="flex flex-wrap items-center gap-2 pt-2" style={{ justifyContent: 'flex-end' }}>
        <Button type="submit" size="sm" disabled={!canSubmit || logMutation.isPending}>
          {logMutation.isPending ? 'Logging…' : 'Log Score Entry'}
        </Button>
      </div>
    </form>
  );
}
