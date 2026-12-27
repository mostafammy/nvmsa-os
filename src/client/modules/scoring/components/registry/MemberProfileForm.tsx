import { type JSX, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, Mail } from 'lucide-react';
import {
  CANONICAL_ORG_UNITS,
  getOrgUnitBadgeClass,
  INELIGIBLE_MEMBERSHIP_STATUSES,
  MEMBERSHIP_STATUSES,
  type MembershipStatus,
} from '@shared/constants';
import { validateAndSuggestEmail } from '@shared/domain/scoring';
import type { ScoringMemberView, UpdateScoringMemberInput } from '@shared/types';
import { useToast } from '../../../../app/providers';
import { useSession } from '../../../../core/auth/useSession';
import { Badge } from '../../../../ui/Badge';
import { Button } from '../../../../ui/Button';
import { invalidateMemberScoringQueries } from '../../api/scoring-cache';
import { updateRegistryMember } from '../../api/scoring.queries';
import { canSubmitWithAuditReason } from '../../policies/member-inspector.policy';
import { AliasChipEditor } from '../ingestion/AliasChipEditor';

export interface MemberProfileFormProps {
  member: ScoringMemberView;
  idPrefix?: string;
  onSaved?: (updated: ScoringMemberView) => void;
  onCancel?: () => void;
}

function normalizeAliasesForCompare(list: readonly string[]): string {
  return JSON.stringify(list.map((a) => a.trim()));
}

export function MemberProfileForm({
  member,
  idPrefix = 'member-profile',
  onSaved,
  onCancel,
}: MemberProfileFormProps): JSX.Element {
  const { user } = useSession();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const userId = user?.id ?? 'anon';
  const requiresReason = user?.tier === 'super_admin';

  const [fullName, setFullName] = useState(member.fullName);
  const [email, setEmail] = useState(member.email);
  const [orgUnitId, setOrgUnitId] = useState(member.orgUnitId);
  const [membershipStatus, setMembershipStatus] = useState<MembershipStatus>(
    member.membershipStatus,
  );
  const [scoringEligible, setScoringEligible] = useState(member.scoringEligible);
  const [searchAliases, setSearchAliases] = useState<string[]>(member.searchAliases ?? []);
  const [reason, setReason] = useState('');

  const syncKey = `${member.id}\0${member.updatedAt}`;
  const lastSyncKeyRef = useRef<string>(syncKey);

  useEffect(() => {
    if (lastSyncKeyRef.current === syncKey) return;
    lastSyncKeyRef.current = syncKey;
    setFullName(member.fullName);
    setEmail(member.email);
    setOrgUnitId(member.orgUnitId);
    setMembershipStatus(member.membershipStatus);
    setScoringEligible(member.scoringEligible);
    setSearchAliases(member.searchAliases ?? []);
    setReason('');
  }, [member, syncKey]);

  const orgUnitOptions = useMemo(() => {
    const options = CANONICAL_ORG_UNITS.map((u) => ({ code: u.code, name: u.name }));
    if (!options.some((o) => o.code === member.orgUnitId)) {
      options.push({ code: member.orgUnitId, name: member.orgUnitId });
    }
    return options;
  }, [member.orgUnitId]);

  const emailCheck = useMemo(() => validateAndSuggestEmail(email), [email]);

  const isDirty = useMemo(() => {
    return (
      fullName.trim() !== member.fullName ||
      emailCheck.normalized !== member.email.trim().toLowerCase() ||
      orgUnitId !== member.orgUnitId ||
      membershipStatus !== member.membershipStatus ||
      scoringEligible !== member.scoringEligible ||
      normalizeAliasesForCompare(searchAliases) !==
        normalizeAliasesForCompare(member.searchAliases ?? [])
    );
  }, [
    emailCheck.normalized,
    fullName,
    member,
    membershipStatus,
    orgUnitId,
    scoringEligible,
    searchAliases,
  ]);

  const canSave =
    isDirty &&
    fullName.trim().length >= 2 &&
    emailCheck.valid &&
    orgUnitId.trim().length >= 2 &&
    canSubmitWithAuditReason(requiresReason, reason);

  const saveMutation = useMutation({
    mutationFn: (payload: { id: string; patch: UpdateScoringMemberInput }) =>
      updateRegistryMember(payload.id, payload.patch),
    onSuccess: async (res) => {
      await invalidateMemberScoringQueries(queryClient, userId, res.member.id);
      pushToast(`Saved ${res.member.fullName}`, 'success');
      onSaved?.(res.member);
    },
    onError: (err) => pushToast(err.message, 'error'),
  });

  const handleStatusChange = (nextStatus: MembershipStatus) => {
    setMembershipStatus(nextStatus);
    if (nextStatus !== member.membershipStatus) {
      setScoringEligible(!INELIGIBLE_MEMBERSHIP_STATUSES.includes(nextStatus));
    }
  };

  const handleSave = () => {
    if (!canSave) return;
    const patch: UpdateScoringMemberInput = {
      ...(fullName.trim() !== member.fullName ? { fullName: fullName.trim() } : {}),
      ...(emailCheck.normalized !== member.email.trim().toLowerCase()
        ? { email: emailCheck.normalized }
        : {}),
      ...(orgUnitId !== member.orgUnitId ? { orgUnitId } : {}),
      ...(membershipStatus !== member.membershipStatus ? { membershipStatus } : {}),
      ...(scoringEligible !== member.scoringEligible ? { scoringEligible } : {}),
      ...(normalizeAliasesForCompare(searchAliases) !==
      normalizeAliasesForCompare(member.searchAliases ?? [])
        ? { searchAliases }
        : {}),
      ...(requiresReason ? { reason: reason.trim() } : {}),
    };
    saveMutation.mutate({ id: member.id, patch });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge className={getOrgUnitBadgeClass(member.orgUnitId)}>{member.orgUnitId}</Badge>
        <Badge>{member.membershipStatus}</Badge>
        <Badge
          className={
            scoringEligible
              ? 'border-brand-glow/45 bg-brand-soft text-brand-text'
              : 'border-line-strong bg-elevated text-muted'
          }
        >
          {scoringEligible ? 'Scoring: On' : 'Scoring: Off'}
        </Badge>
      </div>

      <div className="space-y-3">
        <div>
          <label htmlFor={`${idPrefix}-name`} className="field-label">
            Full Name
          </label>
          <input
            id={`${idPrefix}-name`}
            type="text"
            dir="auto"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="field text-[14px]"
          />
        </div>

        <div>
          <label htmlFor={`${idPrefix}-email`} className="field-label">
            Google Account Email
          </label>
          <input
            id={`${idPrefix}-email`}
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="field font-mono text-[13px]"
          />
          {!emailCheck.valid && (
            <p className="mt-1 text-[12px] text-red-300" role="alert">
              Enter a valid email address before saving.
            </p>
          )}
          {emailCheck.suggestion && (
            <button
              type="button"
              onClick={() => setEmail(emailCheck.suggestion!)}
              className="press mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-brand-glow/45 bg-brand-soft px-3 py-1 text-[12px] font-medium text-brand-text"
            >
              <Mail className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Use {emailCheck.suggestion}</span>
            </button>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor={`${idPrefix}-unit`} className="field-label">
              Committee / Division
            </label>
            <select
              id={`${idPrefix}-unit`}
              value={orgUnitId}
              onChange={(e) => setOrgUnitId(e.target.value)}
              className="field text-[13px]"
            >
              {orgUnitOptions.map((unit) => (
                <option key={unit.code} value={unit.code}>
                  {unit.code}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={`${idPrefix}-status`} className="field-label">
              Membership Status
            </label>
            <select
              id={`${idPrefix}-status`}
              value={membershipStatus}
              onChange={(e) => handleStatusChange(e.target.value as MembershipStatus)}
              className="field text-[13px]"
            >
              {MEMBERSHIP_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-line bg-elevated p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <p className="text-[13px] font-medium text-ink">Leaderboard Scoring Eligibility</p>
            <p className="text-[12px] text-muted">
              {scoringEligible
                ? 'Member appears in rankings and earns points.'
                : 'Excluded from leaderboard rankings (still able to sign in).'}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={scoringEligible}
            onClick={() => setScoringEligible((prev) => !prev)}
            className={`press inline-flex min-h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-[12px] font-semibold transition-colors ${
              scoringEligible
                ? 'border-brand-glow/45 bg-brand-soft text-brand-text'
                : 'border-line-strong bg-surface/85 text-ink-soft'
            }`}
          >
            {scoringEligible && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
            <span>{scoringEligible ? 'Scoring: On' : 'Scoring: Off'}</span>
          </button>
        </div>
      </div>

      <AliasChipEditor
        inputId={`${idPrefix}-alias`}
        aliases={searchAliases}
        disabled={saveMutation.isPending}
        onChange={setSearchAliases}
      />

      {requiresReason && (
        <div>
          <label htmlFor={`${idPrefix}-reason`} className="field-label">
            Audit Reason (required for Super Admin)
          </label>
          <input
            id={`${idPrefix}-reason`}
            type="text"
            value={reason}
            placeholder="e.g. Verified bilingual alias & status"
            onChange={(e) => setReason(e.target.value)}
            className="field text-[13px]"
          />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 pt-2" style={{ justifyContent: 'flex-end' }}>
        {onCancel && (
          <Button variant="ghost" size="sm" onClick={onCancel} disabled={saveMutation.isPending}>
            Cancel
          </Button>
        )}
        <Button size="sm" disabled={!canSave || saveMutation.isPending} onClick={handleSave}>
          {saveMutation.isPending ? 'Saving…' : 'Save Changes'}
        </Button>
      </div>
    </div>
  );
}
