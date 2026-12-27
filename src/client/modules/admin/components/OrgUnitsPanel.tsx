import { useState, type FormEvent } from 'react';
import { Users } from 'lucide-react';
import { ACCENT_PALETTE, ACCENT_TOKENS, type AccentToken } from '@shared/constants';
import type { OrgUnit, OrgUnitKind, PatchOrgUnitInput, UpsertOrgUnitInput } from '@shared/types';
import { Button } from '../../../ui/Button';
import { OrgUnitRowCard } from './OrgUnitRowCard';

interface OrgUnitsPanelProps {
  units: OrgUnit[];
  requiresReason: boolean;
  sharedReason?: string;
  isCreateBusy: boolean;
  isUpdateBusy: boolean;
  onCreate: (input: UpsertOrgUnitInput) => Promise<void>;
  onUpdate: (id: string, input: PatchOrgUnitInput) => Promise<void>;
}

export function OrgUnitsPanel({
  units,
  requiresReason,
  sharedReason = '',
  isCreateBusy,
  isUpdateBusy,
  onCreate,
  onUpdate,
}: OrgUnitsPanelProps) {
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [newKind, setNewKind] = useState<OrgUnitKind>('COMMITTEE');
  const [newAccent, setNewAccent] = useState<AccentToken>('teal');
  const [newReason, setNewReason] = useState('');

  const effectiveReason = newReason.trim() || sharedReason.trim();
  const missingReason = requiresReason && effectiveReason.length < 3;

  const handleCreateUnit = async (event: FormEvent) => {
    event.preventDefault();
    if (missingReason) return;
    await onCreate({
      code: newCode.trim().toUpperCase(),
      name: newName.trim(),
      kind: newKind,
      accentToken: newAccent,
      isActive: true,
      ...(effectiveReason ? { reason: effectiveReason } : {}),
    });
    setNewCode('');
    setNewName('');
    setNewReason('');
  };

  return (
    <section className="space-y-4">
      <form onSubmit={handleCreateUnit} className="panel-glow space-y-3.5 p-4 sm:p-5">
        <div className="flex items-center gap-2 text-[15px] font-medium text-ink">
          <Users className="h-4 w-4 text-brand-text" aria-hidden="true" />
          <span>Add Organization Unit</span>
        </div>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
          <input
            type="text"
            required
            minLength={2}
            maxLength={24}
            aria-label="Unit code"
            placeholder="Code (e.g. FSD)"
            value={newCode}
            onChange={(e) => setNewCode(e.target.value.toUpperCase())}
            className="field"
          />
          <input
            type="text"
            required
            minLength={2}
            maxLength={120}
            aria-label="Full unit name"
            placeholder="Full Unit Name"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            className="field sm:col-span-2"
          />
          <select
            aria-label="Organization unit kind"
            value={newKind}
            onChange={(e) => setNewKind(e.target.value as OrgUnitKind)}
            className="field"
          >
            <option value="COMMITTEE">Committee</option>
            <option value="DIVISION">Division</option>
            <option value="BOARD">Board</option>
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="New organization unit color"
            value={newAccent}
            onChange={(e) => setNewAccent(e.target.value as AccentToken)}
            className="field sm:w-44"
          >
            {ACCENT_TOKENS.map((token) => (
              <option key={token} value={token}>
                {ACCENT_PALETTE[token].label}
              </option>
            ))}
          </select>
          {requiresReason && sharedReason.trim().length < 3 && (
            <input
              type="text"
              required
              minLength={3}
              aria-label="Audit reason"
              placeholder="Audit reason..."
              value={newReason}
              onChange={(e) => setNewReason(e.target.value)}
              className="field flex-1"
            />
          )}
          <Button type="submit" size="sm" disabled={isCreateBusy || missingReason}>
            Add Org Unit
          </Button>
        </div>
      </form>

      {units.map((unit) => (
        <OrgUnitRowCard
          key={unit.id}
          unit={unit}
          requiresReason={requiresReason}
          sharedReason={sharedReason}
          isBusy={isUpdateBusy}
          onSave={onUpdate}
        />
      ))}
    </section>
  );
}
