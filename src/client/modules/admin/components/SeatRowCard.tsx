import { useEffect, useState, type FormEvent } from 'react';
import { Lock } from 'lucide-react';
import { getTierRank, TIER_LABELS } from '@shared/constants';
import type { OfficeSeatView, OrgUnit } from '@shared/types';
import { Badge } from '../../../ui/Badge';
import { Button } from '../../../ui/Button';
import { ActiveToggle } from './ActiveToggle';

interface SeatRowCardProps {
  seat: OfficeSeatView;
  availableUnits: OrgUnit[];
  requiresReason: boolean;
  sharedReason?: string;
  isBusy: boolean;
  canManageThisSeat: boolean;
  lockLabel?: string;
  onSaveSeat: (
    seatCode: string,
    payload: { assignedEmail?: string; isActive?: boolean; reason?: string },
  ) => Promise<void>;
  onSaveScope: (
    seatCode: string,
    payload: { allowedOrgUnits: string[]; reason?: string },
  ) => Promise<void>;
}

function sameUnitSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  return b.every((item) => setA.has(item));
}

export function SeatRowCard({
  seat,
  availableUnits,
  requiresReason,
  sharedReason = '',
  isBusy,
  canManageThisSeat,
  lockLabel = 'Higher Authority · Locked',
  onSaveSeat,
  onSaveScope,
}: SeatRowCardProps) {
  const [email, setEmail] = useState(seat.assignedEmail);
  const [isActive, setIsActive] = useState(seat.isActive);
  const [selectedUnits, setSelectedUnits] = useState<string[]>(seat.allowedOrgUnits);
  const [editingScope, setEditingScope] = useState(false);
  const [reason, setReason] = useState('');

  useEffect(() => {
    setEmail(seat.assignedEmail);
    setIsActive(seat.isActive);
    setSelectedUnits(seat.allowedOrgUnits);
  }, [seat]);

  useEffect(() => {
    if (!canManageThisSeat && editingScope) {
      setEditingScope(false);
    }
  }, [canManageThisSeat, editingScope]);

  const seatDirty =
    email.trim().toLowerCase() !== seat.assignedEmail || isActive !== seat.isActive;
  const scopeDirty = !sameUnitSet(selectedUnits, seat.allowedOrgUnits);
  const anyDirty = seatDirty || scopeDirty;

  const toggleUnit = (unitId: string) => {
    if (!canManageThisSeat) return;
    setSelectedUnits((prev) =>
      prev.includes(unitId) ? prev.filter((id) => id !== unitId) : [...prev, unitId],
    );
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canManageThisSeat || !anyDirty) return;

    const effectiveReason = reason.trim() || sharedReason.trim() || undefined;
    if (seatDirty) {
      await onSaveSeat(seat.seatCode, {
        ...(email.trim().toLowerCase() !== seat.assignedEmail
          ? { assignedEmail: email.trim().toLowerCase() }
          : {}),
        ...(isActive !== seat.isActive ? { isActive } : {}),
        ...(effectiveReason ? { reason: effectiveReason } : {}),
      });
    }
    if (scopeDirty && selectedUnits.length > 0) {
      await onSaveScope(seat.seatCode, {
        allowedOrgUnits: selectedUnits,
        ...(effectiveReason ? { reason: effectiveReason } : {}),
      });
    }
    setReason('');
    setEditingScope(false);
  };

  return (
    <form onSubmit={handleSubmit} className="panel space-y-3 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[15px] font-medium text-ink">{seat.seatCode}</span>
            <Badge>{TIER_LABELS[seat.tier]}</Badge>
            <Badge className="border-line bg-sunken text-muted">
              Rank {getTierRank(seat.tier)}
            </Badge>
            {!seat.isActive && (
              <Badge className="border-red-400/35 bg-red-500/15 text-red-200">Inactive</Badge>
            )}
            {!canManageThisSeat && (
              <Badge className="border-amber-400/35 bg-amber-500/15 text-amber-200">
                <Lock className="mr-1 h-3 w-3" aria-hidden="true" />
                {lockLabel}
              </Badge>
            )}
          </div>
          <p className="mt-1 text-[14px] text-ink-soft">{seat.title}</p>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-muted">
            <span>
              Scope:{' '}
              <span className="font-mono text-brand-text">
                {selectedUnits.join(', ') || 'None'}
              </span>
            </span>
            {canManageThisSeat && (
              <button
                type="button"
                onClick={() => setEditingScope((prev) => !prev)}
                className="cursor-pointer text-[12px] font-medium text-brand-text underline underline-offset-4 hover:text-ink"
              >
                {editingScope ? 'Hide Scopes' : 'Edit Scopes'}
              </button>
            )}
          </div>
        </div>

        <ActiveToggle
          checked={isActive}
          disabled={!canManageThisSeat || isBusy}
          onChange={setIsActive}
          label={`Toggle ${seat.seatCode} active`}
        />
      </div>

      {editingScope && canManageThisSeat && (
        <div className="flex flex-wrap gap-1.5 rounded-xl border border-line bg-sunken/70 p-2.5">
          {availableUnits.map((unit) => {
            const checked = selectedUnits.includes(unit.id);
            return (
              <button
                key={unit.id}
                type="button"
                aria-pressed={checked}
                disabled={!canManageThisSeat}
                onClick={() => toggleUnit(unit.id)}
                className={`min-h-10 cursor-pointer rounded-xl border px-2.5 font-mono text-[12px] transition-colors ${
                  checked
                    ? 'border-brand-glow/55 bg-brand font-semibold text-brand-ink'
                    : 'border-line bg-elevated text-ink-soft hover:text-ink'
                }`}
              >
                {unit.code}
              </button>
            );
          })}
        </div>
      )}

      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          type="email"
          required
          disabled={!canManageThisSeat || isBusy}
          aria-label={`Assigned Gmail for ${seat.seatCode}`}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="field flex-1 disabled:cursor-not-allowed disabled:opacity-45"
        />
        {requiresReason && canManageThisSeat && sharedReason.trim().length < 3 && (
          <input
            type="text"
            required={anyDirty}
            minLength={3}
            disabled={isBusy}
            placeholder="Audit reason..."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="field sm:w-44"
          />
        )}
        <Button
          type="submit"
          size="sm"
          disabled={
            !canManageThisSeat ||
            !anyDirty ||
            selectedUnits.length === 0 ||
            isBusy ||
            (requiresReason && (reason.trim() || sharedReason.trim()).length < 3)
          }
        >
          Save Seat
        </Button>
      </div>

      {canManageThisSeat && email.trim().toLowerCase() !== seat.assignedEmail && (
        <p className="text-[13px] font-medium text-amber-200">
          Saving revokes active login sessions for {seat.assignedEmail} immediately.
        </p>
      )}
    </form>
  );
}
