import { useState } from 'react';
import { RotateCcw, Shield } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import {
  CONFIGURABLE_CAPABILITIES,
  PRESIDENT_LOCKED_CAPABILITIES,
  TIER_LABELS,
  type ConfigurableCapabilityKey,
  type VisibleSeatTier,
} from '@shared/constants';
import type {
  PermissionsOverviewResponse,
  SeatOverrideView,
  TierPolicyView,
  UpdateSeatOverrideInput,
  UpdateTierPolicyInput,
} from '@shared/types';
import { MOTION_EASE } from '../../../core/motion/tokens';
import { Badge } from '../../../ui/Badge';
import { Button } from '../../../ui/Button';

interface PermissionsMatrixPanelProps {
  overview: PermissionsOverviewResponse;
  requiresReason: boolean;
  isBusy: boolean;
  onUpdateTier: (tier: VisibleSeatTier, payload: UpdateTierPolicyInput) => Promise<void>;
  onUpdateSeatOverride: (seatCode: string, payload: UpdateSeatOverrideInput) => Promise<void>;
  onResetSeatOverride: (seatCode: string, reason?: string) => Promise<void>;
}

function CapabilityTogglePill({
  enabled,
  locked,
  overridden,
  label,
  disabled,
  onClick,
}: {
  enabled: boolean;
  locked?: boolean;
  overridden?: boolean;
  label: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled || locked}
      aria-pressed={enabled}
      title={locked ? 'Required governance safeguard for President' : label}
      onClick={onClick}
      className={`press inline-flex min-h-10 items-center gap-1.5 rounded-xl border px-2.5 text-[12px] font-medium transition-colors ${
        locked
          ? 'cursor-not-allowed border-brand-glow/30 bg-brand-soft text-brand-text opacity-35'
          : enabled
            ? 'cursor-pointer border-emerald-400/35 bg-emerald-500/20 text-emerald-200 hover:brightness-125'
            : 'cursor-pointer border-line bg-sunken text-muted hover:border-line-strong hover:text-ink'
      }`}
    >
      <AnimatePresence mode="wait" initial={false}>
        <m.span
          key={enabled ? 'allowed' : 'blocked'}
          initial={{ opacity: 0, y: 3 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -3 }}
          transition={{ duration: 0.13, ease: MOTION_EASE.ui }}
        >
          {enabled ? 'Allowed' : 'Blocked'}
        </m.span>
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {overridden && (
          <m.span
            key="override-dot"
            initial={{ opacity: 0, scale: 0 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0 }}
            transition={{ duration: 0.18, ease: MOTION_EASE.enter }}
            className="h-1.5 w-1.5 rounded-full bg-brand-glow"
            aria-label="Overridden"
          />
        )}
      </AnimatePresence>
    </button>
  );
}

function TierPolicyRow({
  policy,
  requiresReason,
  reason,
  isBusy,
  onToggle,
}: {
  policy: TierPolicyView;
  requiresReason: boolean;
  reason: string;
  isBusy: boolean;
  onToggle: (tier: VisibleSeatTier, key: ConfigurableCapabilityKey, nextValue: boolean) => Promise<void>;
}) {
  const isPresident = policy.tier === 'eb_president';
  const missingReason = requiresReason && reason.trim().length < 3;

  return (
    <tr className="border-t border-line">
      <td className="px-2 py-2">
        <p className="text-[13px] font-medium text-ink">{TIER_LABELS[policy.tier]}</p>
        <p className="font-mono text-[12px] text-muted">{policy.tier}</p>
      </td>
      {CONFIGURABLE_CAPABILITIES.map(({ key, label }) => {
        const locked = isPresident && PRESIDENT_LOCKED_CAPABILITIES.includes(key);
        return (
          <td key={key} className="px-2 py-2 text-center">
            <CapabilityTogglePill
              enabled={policy[key]}
              locked={locked}
              label={`${TIER_LABELS[policy.tier]} · ${label}`}
              disabled={isBusy || missingReason}
              onClick={() => void onToggle(policy.tier, key, !policy[key])}
            />
          </td>
        );
      })}
    </tr>
  );
}

function SeatOverrideCard({
  seat,
  requiresReason,
  reason,
  isBusy,
  onToggleOverride,
  onReset,
}: {
  seat: SeatOverrideView;
  requiresReason: boolean;
  reason: string;
  isBusy: boolean;
  onToggleOverride: (
    seatCode: string,
    key: ConfigurableCapabilityKey,
    nextValue: boolean | null,
  ) => Promise<void>;
  onReset: (seatCode: string) => Promise<void>;
}) {
  const hasAnyOverride = CONFIGURABLE_CAPABILITIES.some(
    ({ key }) => seat.overrides[key] !== null && seat.overrides[key] !== undefined,
  );
  const missingReason = requiresReason && reason.trim().length < 3;

  return (
    <div className="panel space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[14px] font-medium text-ink">{seat.seatCode}</span>
          <Badge>{TIER_LABELS[seat.tier]}</Badge>
          {hasAnyOverride && (
            <Badge className="border-brand-glow/30 bg-brand-soft text-brand-text">
              Custom Override
            </Badge>
          )}
        </div>
        {hasAnyOverride && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={isBusy || missingReason}
            onClick={() => void onReset(seat.seatCode)}
          >
            <RotateCcw className="h-4 w-4" />
            Reset to Tier
          </Button>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {CONFIGURABLE_CAPABILITIES.map(({ key, label }) => {
          const overrideVal = seat.overrides[key];
          const isOverridden = overrideVal !== null && overrideVal !== undefined;
          const effective = seat.effectiveCapabilities[key];
          const locked = seat.tier === 'eb_president' && PRESIDENT_LOCKED_CAPABILITIES.includes(key);

          return (
            <div
              key={key}
              className="flex flex-col items-start justify-between gap-1.5 rounded-xl border border-line bg-sunken/70 p-3.5"
            >
              <span className="text-[12px] font-medium leading-tight text-ink-soft">{label}</span>
              <CapabilityTogglePill
                enabled={effective}
                locked={locked}
                overridden={isOverridden}
                label={`${seat.seatCode} · ${label}`}
                disabled={isBusy || missingReason}
                onClick={() => void onToggleOverride(seat.seatCode, key, !effective)}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function PermissionsMatrixPanel({
  overview,
  requiresReason,
  isBusy,
  onUpdateTier,
  onUpdateSeatOverride,
  onResetSeatOverride,
}: PermissionsMatrixPanelProps) {
  const [reason, setReason] = useState('');

  return (
    <div className="space-y-4">
      {requiresReason && (
        <div className="panel p-4">
          <label htmlFor="perm-audit-reason" className="field-label">
            System Audit Reason (required before toggling permissions)
          </label>
          <input
            id="perm-audit-reason"
            type="text"
            minLength={3}
            maxLength={280}
            placeholder="Describe why tier or seat permissions are changing..."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="field"
          />
        </div>
      )}

      <div className="panel space-y-3 p-4 sm:p-5">
        <div className="flex items-center gap-2 text-[15px] font-medium text-ink">
          <Shield className="h-4 w-4 text-brand-text" />
          <span>Tier Permission Baselines</span>
        </div>
        <p className="text-[13px] text-muted">
          Click any cell to change default permissions for an entire leadership tier.
        </p>

        <div className="overflow-x-auto">
          <table className="w-full text-start">
            <thead>
              <tr className="text-[12px] font-medium text-muted">
                <th className="py-2 text-start">Leadership Tier</th>
                {CONFIGURABLE_CAPABILITIES.map((cap) => (
                  <th key={cap.key} className="px-2 py-2 text-center" title={cap.description}>
                    {cap.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {overview.tiers.map((policy) => (
                <TierPolicyRow
                  key={policy.tier}
                  policy={policy}
                  requiresReason={requiresReason}
                  reason={reason}
                  isBusy={isBusy}
                  onToggle={async (tier, key, nextValue) => {
                    await onUpdateTier(tier, {
                      [key]: nextValue,
                      ...(reason.trim() ? { reason: reason.trim() } : {}),
                    });
                  }}
                />
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="space-y-3">
        <div className="px-1">
          <h3 className="text-[15px] font-medium text-ink">Per-Seat Permission Exceptions</h3>
          <p className="text-[13px] text-muted">
            Override individual seats (marked with a gold dot) without changing their entire tier.
          </p>
        </div>
        {overview.seats.map((seat) => (
          <SeatOverrideCard
            key={seat.seatCode}
            seat={seat}
            requiresReason={requiresReason}
            reason={reason}
            isBusy={isBusy}
            onToggleOverride={async (seatCode, key, nextValue) => {
              await onUpdateSeatOverride(seatCode, {
                [key]: nextValue,
                ...(reason.trim() ? { reason: reason.trim() } : {}),
              });
            }}
            onReset={async (seatCode) => {
              await onResetSeatOverride(seatCode, reason.trim() || undefined);
            }}
          />
        ))}
      </div>
    </div>
  );
}
