import { useEffect, useState, type FormEvent } from 'react';
import {
  ACCENT_PALETTE,
  ACCENT_TOKENS,
  resolveAccentPalette,
  type AccentToken,
} from '@shared/constants';
import type { OrgUnit, OrgUnitKind } from '@shared/types';
import { Badge } from '../../../ui/Badge';
import { Button } from '../../../ui/Button';
import { ActiveToggle } from './ActiveToggle';

export function OrgUnitRowCard({
  unit,
  requiresReason,
  sharedReason = '',
  isBusy,
  onSave,
}: {
  unit: OrgUnit;
  requiresReason: boolean;
  sharedReason?: string;
  isBusy: boolean;
  onSave: (
    id: string,
    payload: {
      name?: string;
      kind?: OrgUnitKind;
      accentToken?: AccentToken;
      isActive?: boolean;
      reason?: string;
    },
  ) => Promise<void>;
}) {
  const [name, setName] = useState(unit.name);
  const [accentToken, setAccentToken] = useState<AccentToken>(unit.accentToken);
  const [isActive, setIsActive] = useState(unit.isActive);
  const [reason, setReason] = useState('');

  useEffect(() => {
    setName(unit.name);
    setAccentToken(unit.accentToken);
    setIsActive(unit.isActive);
  }, [unit]);

  const palette = resolveAccentPalette(accentToken);
  const dirty =
    name.trim() !== unit.name || accentToken !== unit.accentToken || isActive !== unit.isActive;
  const effectiveReason = reason.trim() || sharedReason.trim();
  const missingReason = requiresReason && effectiveReason.length < 3;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!dirty || missingReason) return;
    await onSave(unit.id, {
      ...(name.trim() !== unit.name ? { name: name.trim() } : {}),
      ...(accentToken !== unit.accentToken ? { accentToken } : {}),
      ...(isActive !== unit.isActive ? { isActive } : {}),
      ...(effectiveReason ? { reason: effectiveReason } : {}),
    });
    setReason('');
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="panel relative space-y-3 overflow-hidden p-4 sm:p-5"
    >
      <span
        aria-hidden="true"
        className={`absolute inset-y-0 start-0 w-1 ${palette.dotClass}`}
      />
      <div className="flex items-center justify-between gap-2 ps-1">
        <div className="flex items-center gap-2">
          <Badge className={palette.badgeClass}>{unit.code}</Badge>
          <span className="font-mono text-[12px] text-muted">{unit.kind}</span>
        </div>
        <ActiveToggle
          checked={isActive}
          onChange={setIsActive}
          label={`Toggle ${unit.code} active`}
        />
      </div>

      <div className="grid grid-cols-1 gap-2 ps-1 sm:grid-cols-[1fr_auto_auto]">
        <input
          type="text"
          required
          minLength={2}
          maxLength={120}
          aria-label={`Name for ${unit.code}`}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="field"
        />
        <select
          aria-label={`Color token for ${unit.code}`}
          value={accentToken}
          onChange={(e) => setAccentToken(e.target.value as AccentToken)}
          className="field"
        >
          {ACCENT_TOKENS.map((token) => (
            <option key={token} value={token}>
              {ACCENT_PALETTE[token].label}
            </option>
          ))}
        </select>
        <Button type="submit" size="sm" disabled={!dirty || isBusy || missingReason}>
          Save
        </Button>
      </div>
      {requiresReason && dirty && sharedReason.trim().length < 3 && (
        <div className="ps-1">
          <input
            type="text"
            required
            minLength={3}
            placeholder="Audit reason required..."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="field"
          />
        </div>
      )}
    </form>
  );
}
