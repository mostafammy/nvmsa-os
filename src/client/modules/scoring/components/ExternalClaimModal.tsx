import { useMemo, useState, type FormEvent } from 'react';
import { calculateLedgerPoints, formatPoints, isPrivatePillar } from '@shared/domain/scoring';
import type { ScoringRuleView, SubmitClaimInput } from '@shared/types';
import { BottomSheet } from '../../../ui/BottomSheet';
import { Button } from '../../../ui/Button';

interface ExternalClaimModalProps {
  open: boolean;
  onClose: () => void;
  rules: readonly ScoringRuleView[];
  isSubmitting: boolean;
  onSubmit: (input: SubmitClaimInput) => Promise<void>;
}

export function ExternalClaimModal({
  open,
  onClose,
  rules,
  isSubmitting,
  onSubmit,
}: ExternalClaimModalProps) {
  const claimableRules = useMemo(
    () => rules.filter((r) => !r.isPrivateDefault && !isPrivatePillar(r.pillar)),
    [rules],
  );
  const [ruleId, setRuleId] = useState<string>(() => claimableRules[0]?.id ?? '');
  const [proofUrl, setProofUrl] = useState('');
  const [notes, setNotes] = useState('');

  const selectedRule = claimableRules.find((r) => r.id === ruleId) ?? claimableRules[0];
  const previewPts = selectedRule ? calculateLedgerPoints(selectedRule, 'NONE') : 0;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedRule) return;
    await onSubmit({
      ruleId: selectedRule.id,
      modifier: 'NONE',
      proofUrl: proofUrl.trim(),
      notes: notes.trim() || undefined,
    });
    setProofUrl('');
    setNotes('');
    onClose();
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Claim External / National Activity"
      subtitle="Reviewed by the Secretary General before points are added."
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div>
          <label className="field-label" htmlFor="claim-rule">
            Activity & Role
          </label>
          <select
            id="claim-rule"
            className="field"
            value={selectedRule?.id ?? ''}
            onChange={(e) => setRuleId(e.target.value)}
            required
          >
            {claimableRules.map((r) => (
              <option key={r.id} value={r.id}>
                [{r.level}] {r.category} — {r.roleName}
              </option>
            ))}
          </select>
          {selectedRule && (
            <p className="mt-1.5 text-[12px] text-muted">
              Estimated points: <span className="font-mono text-brand-text">{formatPoints(previewPts)} pts</span>
            </p>
          )}
        </div>

        <div>
          <label className="field-label" htmlFor="claim-proof">
            Proof URL (https:// Google Drive / Certificate)
          </label>
          <input
            id="claim-proof"
            type="url"
            className="field"
            placeholder="https://drive.google.com/..."
            value={proofUrl}
            onChange={(e) => setProofUrl(e.target.value)}
            required
          />
        </div>

        <div>
          <label className="field-label" htmlFor="claim-notes">
            Notes (optional)
          </label>
          <textarea
            id="claim-notes"
            className="field"
            placeholder="IFMSA-Egypt team name, GA date, or extra context"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-3">
          <Button variant="secondary" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={isSubmitting || !selectedRule}>
            {isSubmitting ? 'Submitting…' : 'Submit Claim'}
          </Button>
        </div>
      </form>
    </BottomSheet>
  );
}
