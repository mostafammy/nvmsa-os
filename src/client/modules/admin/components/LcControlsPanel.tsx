import { useEffect, useState, type FormEvent } from 'react';
import { Lock, SlidersHorizontal, Unlock } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import type { LcConfig, UpdateLcConfigInput } from '@shared/types';
import { MOTION_EASE } from '../../../core/motion/tokens';
import { Badge } from '../../../ui/Badge';
import { Button } from '../../../ui/Button';
import { ActiveToggle } from './ActiveToggle';

interface LcControlsPanelProps {
  config: LcConfig;
  requiresReason: boolean;
  isBusy: boolean;
  overrideExceptionCount: number;
  onSave: (payload: UpdateLcConfigInput) => Promise<void>;
}

export function LcControlsPanel({
  config,
  requiresReason,
  isBusy,
  overrideExceptionCount,
  onSave,
}: LcControlsPanelProps) {
  const [officerBookingEnabled, setOfficerBookingEnabled] = useState(config.officerBookingEnabled);
  const [pnsddFollowsOfficerFreeze, setPnsddFollowsOfficerFreeze] = useState(
    config.pnsddFollowsOfficerFreeze,
  );
  const [bookingFreezeNotice, setBookingFreezeNotice] = useState(config.bookingFreezeNotice ?? '');
  const [maxAdvanceDays, setMaxAdvanceDays] = useState(
    config.maxAdvanceBookingDays !== null ? String(config.maxAdvanceBookingDays) : '',
  );
  const [relocationsEnabled, setRelocationsEnabled] = useState(config.relocationsEnabled);
  const [clearBookingOverrides, setClearBookingOverrides] = useState(false);
  const [reason, setReason] = useState('');

  useEffect(() => {
    setOfficerBookingEnabled(config.officerBookingEnabled);
    setPnsddFollowsOfficerFreeze(config.pnsddFollowsOfficerFreeze);
    setBookingFreezeNotice(config.bookingFreezeNotice ?? '');
    setMaxAdvanceDays(
      config.maxAdvanceBookingDays !== null ? String(config.maxAdvanceBookingDays) : '',
    );
    setRelocationsEnabled(config.relocationsEnabled);
    setClearBookingOverrides(false);
  }, [config]);

  const parsedAdvanceDays = maxAdvanceDays.trim() === '' ? null : Number(maxAdvanceDays);
  const normalizedNotice = bookingFreezeNotice.trim() || null;

  const dirty =
    officerBookingEnabled !== config.officerBookingEnabled ||
    pnsddFollowsOfficerFreeze !== config.pnsddFollowsOfficerFreeze ||
    normalizedNotice !== (config.bookingFreezeNotice ?? null) ||
    parsedAdvanceDays !== config.maxAdvanceBookingDays ||
    relocationsEnabled !== config.relocationsEnabled;

  const handleQuickFreezeToggle = async () => {
    const nextEnabled = !config.officerBookingEnabled;
    if (requiresReason && reason.trim().length < 3) return;
    await onSave({
      officerBookingEnabled: nextEnabled,
      ...(!nextEnabled && overrideExceptionCount > 0 ? { clearBookingOverrides } : {}),
      ...(reason.trim() ? { reason: reason.trim() } : {}),
    });
    setReason('');
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!dirty) return;
    await onSave({
      ...(officerBookingEnabled !== config.officerBookingEnabled ? { officerBookingEnabled } : {}),
      ...(pnsddFollowsOfficerFreeze !== config.pnsddFollowsOfficerFreeze
        ? { pnsddFollowsOfficerFreeze }
        : {}),
      ...(normalizedNotice !== (config.bookingFreezeNotice ?? null)
        ? { bookingFreezeNotice: normalizedNotice }
        : {}),
      ...(parsedAdvanceDays !== config.maxAdvanceBookingDays
        ? { maxAdvanceBookingDays: parsedAdvanceDays }
        : {}),
      ...(relocationsEnabled !== config.relocationsEnabled ? { relocationsEnabled } : {}),
      ...(!officerBookingEnabled && overrideExceptionCount > 0 ? { clearBookingOverrides } : {}),
      ...(reason.trim() ? { reason: reason.trim() } : {}),
    });
    setReason('');
  };

  return (
    <div className="space-y-4">
      <m.div
        animate={{
          borderColor: config.officerBookingEnabled
            ? 'rgb(52 211 153 / 0.25)'
            : 'rgb(251 191 36 / 0.35)',
        }}
        transition={{ duration: 0.26, ease: MOTION_EASE.ui }}
        className="panel-glow flex flex-col justify-between gap-4 p-4 sm:flex-row sm:items-center sm:p-5"
      >
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <AnimatePresence mode="wait" initial={false}>
              {config.officerBookingEnabled ? (
                <m.span
                  key="unlock-icon"
                  initial={{ opacity: 0, scale: 0.72 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.72 }}
                  transition={{ duration: 0.16, ease: MOTION_EASE.ui }}
                  className="inline-flex"
                >
                  <Unlock className="h-4 w-4 text-emerald-200" />
                </m.span>
              ) : (
                <m.span
                  key="lock-icon"
                  initial={{ opacity: 0, scale: 0.72 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.72 }}
                  transition={{ duration: 0.16, ease: MOTION_EASE.ui }}
                  className="inline-flex"
                >
                  <Lock className="h-4 w-4 text-amber-300" />
                </m.span>
              )}
            </AnimatePresence>
            <span className="text-[15px] font-medium text-ink">Officer Spot Booking</span>
            <AnimatePresence mode="wait" initial={false}>
              <m.span
                key={config.officerBookingEnabled ? 'open' : 'frozen'}
                initial={{ opacity: 0, y: 3, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -3, scale: 0.96 }}
                transition={{ duration: 0.16, ease: MOTION_EASE.ui }}
                className="inline-flex"
              >
                <Badge
                  className={
                    config.officerBookingEnabled
                      ? 'border-emerald-400/35 bg-emerald-500/20 text-emerald-200'
                      : 'border-amber-400/35 bg-amber-500/20 text-amber-200'
                  }
                >
                  {config.officerBookingEnabled ? 'Officers Can Book' : 'EB Only Freeze Active'}
                </Badge>
              </m.span>
            </AnimatePresence>
          </div>
          <p className="text-[13px] leading-relaxed text-muted">
            {config.officerBookingEnabled
              ? 'Standing Committee Officers and Support Division Directors can book spots for their units.'
              : 'Committee and Division officers are blocked from creating new bookings; Executive Board members remain unrestricted.'}
          </p>
          {overrideExceptionCount > 0 && (
            <p className="text-[12px] text-brand-text">
              {overrideExceptionCount} seat{overrideExceptionCount > 1 ? 's' : ''} currently carry an explicit booking override.
            </p>
          )}
        </div>

        <Button
          type="button"
          variant={config.officerBookingEnabled ? 'secondary' : 'primary'}
          size="sm"
          disabled={isBusy || (requiresReason && reason.trim().length < 3)}
          onClick={() => void handleQuickFreezeToggle()}
        >
          {config.officerBookingEnabled ? 'Restrict to EB Only' : 'Restore Officer Access'}
        </Button>
      </m.div>

      <form onSubmit={handleSubmit} className="panel space-y-4 p-4 sm:p-5">
        <div className="flex items-center gap-2 text-[15px] font-medium text-ink">
          <SlidersHorizontal className="h-4 w-4 text-brand-text" />
          <span>LC Operational Policies</span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-sunken/70 px-3.5 py-2.5">
            <div>
              <p className="text-[13px] font-medium text-ink">Allow Officer Booking</p>
              <p className="text-[12px] text-muted">Master switch for `officer_sc` and `officer_sd`</p>
            </div>
            <ActiveToggle
              checked={officerBookingEnabled}
              onChange={setOfficerBookingEnabled}
              label="Allow officer booking"
              text=""
            />
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-sunken/70 px-3.5 py-2.5">
            <div>
              <p className="text-[13px] font-medium text-ink">Include PNSDD in Freeze</p>
              <p className="text-[12px] text-muted">Also block Calendar Ops Lead when officers are frozen</p>
            </div>
            <ActiveToggle
              checked={pnsddFollowsOfficerFreeze}
              onChange={setPnsddFollowsOfficerFreeze}
              label="Include PNSDD in officer freeze"
              text=""
            />
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-sunken/70 px-3.5 py-2.5">
            <div>
              <p className="text-[13px] font-medium text-ink">Allow Slot Relocations</p>
              <p className="text-[12px] text-muted">Let seat holders queue and move existing slots</p>
            </div>
            <ActiveToggle
              checked={relocationsEnabled}
              onChange={setRelocationsEnabled}
              label="Allow slot relocations"
              text=""
            />
          </div>

          <div className="rounded-xl border border-line bg-sunken/70 px-3.5 py-2.5">
            <label htmlFor="lc-advance-days" className="block text-[13px] font-medium text-ink">
              Max Advance Booking Days
            </label>
            <input
              id="lc-advance-days"
              type="number"
              min={1}
              max={365}
              placeholder="Unlimited"
              value={maxAdvanceDays}
              onChange={(e) => setMaxAdvanceDays(e.target.value)}
              className="field mt-1.5"
            />
          </div>
        </div>

        <div>
          <label htmlFor="lc-freeze-notice" className="field-label">
            Calendar Freeze / Policy Notice Banner (optional)
          </label>
          <input
            id="lc-freeze-notice"
            type="text"
            maxLength={280}
            placeholder="e.g. Booking is restricted to EB members during campaign freeze."
            value={bookingFreezeNotice}
            onChange={(e) => setBookingFreezeNotice(e.target.value)}
            className="field"
          />
        </div>

        {!officerBookingEnabled && overrideExceptionCount > 0 && (
          <label className="flex cursor-pointer items-center gap-2 text-[13px] text-amber-200">
            <input
              type="checkbox"
              checked={clearBookingOverrides}
              onChange={(e) => setClearBookingOverrides(e.target.checked)}
              className="h-4 w-4 rounded border-line bg-sunken"
            />
            <span>Clear all per-seat `Book Spots` exceptions when saving freeze</span>
          </label>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {requiresReason && (
            <input
              type="text"
              minLength={3}
              maxLength={280}
              placeholder="Audit reason (required for System)..."
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="field flex-1"
            />
          )}
          <Button type="submit" size="sm" disabled={!dirty || isBusy || (requiresReason && reason.trim().length < 3)}>
            Save LC Policies
          </Button>
        </div>
      </form>
    </div>
  );
}
