import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  Download,
  FileJson,
  FileSpreadsheet,
  FileText,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import { isScoreAuthoritySeat } from '@shared/constants';
import type { ScoringExportFormat, ScoringExportScope } from '@shared/types';
import { useToast } from '../../../app/providers';
import { useSession } from '../../../core/auth/useSession';
import { Badge } from '../../../ui/Badge';
import { BottomSheet } from '../../../ui/BottomSheet';
import { Button } from '../../../ui/Button';
import {
  downloadScoringExport,
  fetchScoringExportPeriods,
  scoringKeys,
} from '../api/scoring.queries';

interface ScoringExportModalProps {
  open: boolean;
  onClose: () => void;
  originElement?: HTMLElement | null;
  defaultPeriod?: string;
  defaultOrgUnitId?: string;
}

const FORMAT_OPTIONS: readonly {
  id: ScoringExportFormat;
  label: string;
  hint: string;
  Icon: typeof FileSpreadsheet;
}[] = [
  { id: 'xlsx', label: 'Excel (.xlsx)', hint: 'Multi-sheet workbook', Icon: FileSpreadsheet },
  { id: 'csv', label: 'CSV', hint: 'UTF-8 BOM / ZIP bundle', Icon: FileText },
  { id: 'json', label: 'JSON', hint: 'Lossless migration snapshot', Icon: FileJson },
];

export function ScoringExportModal({
  open,
  onClose,
  originElement,
  defaultPeriod,
  defaultOrgUnitId,
}: ScoringExportModalProps) {
  const { user } = useSession();
  const { pushToast } = useToast();
  const userId = user?.id ?? 'anon';
  const canExportFull =
    isScoreAuthoritySeat(user) && Boolean(user?.capabilities.canLogPrivateScores);

  const [scope, setScope] = useState<ScoringExportScope>('standard');
  const [format, setFormat] = useState<ScoringExportFormat>('xlsx');
  const [period, setPeriod] = useState<string>(defaultPeriod ?? '');
  const [orgUnitId, setOrgUnitId] = useState<string>(defaultOrgUnitId ?? '');

  useEffect(() => {
    if (!open) return;
    if (!canExportFull) setScope('standard');
    setPeriod(defaultPeriod ?? '');
    setOrgUnitId(defaultOrgUnitId ?? '');
  }, [open, canExportFull, defaultPeriod, defaultOrgUnitId]);

  const periodsQuery = useQuery({
    queryKey: scoringKeys.exportPeriods(userId),
    queryFn: fetchScoringExportPeriods,
    enabled: open && Boolean(user?.capabilities.canManageScoringRegistry),
    staleTime: 60 * 1000,
  });

  useEffect(() => {
    if (!open) return;
    if (!period && periodsQuery.data?.activePeriod) {
      setPeriod(periodsQuery.data.activePeriod);
    }
  }, [open, period, periodsQuery.data?.activePeriod]);

  const exportMutation = useMutation({
    mutationFn: () => {
      const normalizedUnit = orgUnitId.trim().toUpperCase();
      return downloadScoringExport({
        scope,
        format,
        period: period || undefined,
        orgUnitId: scope === 'standard' && normalizedUnit ? normalizedUnit : undefined,
      });
    },
    onSuccess: ({ filename }) => {
      pushToast(`Downloaded ${filename}`, 'success');
      onClose();
    },
    onError: (err) => {
      pushToast(err instanceof Error ? err.message : 'Export failed', 'error');
    },
  });

  const effectiveScope: ScoringExportScope = canExportFull ? scope : 'standard';
  const availablePeriods = periodsQuery.data?.periods ?? (defaultPeriod ? [defaultPeriod] : []);
  const activePeriod = periodsQuery.data?.activePeriod;

  const summaryText = (() => {
    if (effectiveScope === 'standard') {
      if (format === 'xlsx') {
        return '3 sheets: Leaderboard (P1–P3 + profile), Members directory, Metadata.';
      }
      if (format === 'csv') {
        return 'Single UTF-8 BOM CSV with Leaderboard rankings, member emails, and P1–P3 totals.';
      }
      return 'Versioned JSON (v1.0) with public leaderboard, member directory, and metadata.';
    }
    if (format === 'xlsx') {
      return '7 sheets: Leaderboard (P1–P5 + Raw/Weighted), Members, Score Ledger, Events, Rules, Org Units, Metadata.';
    }
    if (format === 'csv') {
      return 'ZIP archive with 6 UTF-8 BOM CSV tables (leaderboard, members, score-ledger, events, rules, org-units) + metadata.json.';
    }
    return 'Lossless JSON snapshot (v1.0, exact ×100 integer scale) containing all members, pillars, ledger, events, rules, and org units.';
  })();

  const downloadLabel = (() => {
    if (exportMutation.isPending) return 'Preparing…';
    if (format === 'xlsx') return 'Download .xlsx';
    if (format === 'json') return 'Download .json';
    return effectiveScope === 'full' ? 'Download .zip (CSVs)' : 'Download .csv';
  })();

  const handleScopeChange = (next: ScoringExportScope) => {
    setScope(next);
    if (next === 'standard' && period === 'ALL') {
      setPeriod(activePeriod ?? defaultPeriod ?? '');
    }
  };

  return (
    <BottomSheet
      open={open}
      title="Export Scoring Data"
      subtitle="Download ranked leaderboards, member profiles, or full migration snapshots."
      onClose={onClose}
      originElement={originElement}
    >
      <div className="space-y-5">
        <div className="space-y-2">
          <div className="text-[12px] font-medium text-muted">
            Export Scope
          </div>
          <div className="grid gap-2">
            <button
              type="button"
              onClick={() => handleScopeChange('standard')}
              className={`press flex w-full cursor-pointer items-start justify-between gap-3 rounded-2xl border p-3.5 text-start transition-colors ${
                effectiveScope === 'standard'
                  ? 'border-line-strong bg-brand-soft'
                  : 'border-line bg-elevated hover:bg-white/[0.08]'
              }`}
            >
              <div>
                <div className="text-[14px] font-medium text-ink">Standard Export</div>
                <div className="mt-0.5 text-[12px] text-muted">
                  Leaderboard + full member directory (P1–P3 only).
                </div>
              </div>
              <Badge>Public Pillars</Badge>
            </button>

            {canExportFull ? (
              <button
                type="button"
                onClick={() => handleScopeChange('full')}
                className={`press flex w-full cursor-pointer items-start justify-between gap-3 rounded-2xl border p-3.5 text-start transition-colors ${
                  effectiveScope === 'full'
                    ? 'border-line-strong bg-brand-soft'
                    : 'border-line bg-elevated hover:bg-white/[0.08]'
                }`}
              >
                <div>
                  <div className="flex items-center gap-1.5 text-[14px] font-medium text-ink">
                    <ShieldCheck className="h-4 w-4 text-brand-text" />
                    <span>Full Migration Package</span>
                  </div>
                  <div className="mt-0.5 text-[12px] text-muted">
                    All members, P1–P5 (incl. private), ledger, events, rules, and org units.
                  </div>
                </div>
                <Badge>Score Authority</Badge>
              </button>
            ) : (
              <div className="flex items-center gap-2 rounded-2xl border border-line bg-surface/60 px-3.5 py-2.5 text-[12px] text-muted">
                <Lock className="h-3.5 w-3.5 shrink-0" />
                <span>
                  Full migration packages with private Pillar 4 &amp; 5 data require Secretary
                  General (Score Authority) access.
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-[12px] font-medium text-muted">Format</div>
          <div className="flex flex-wrap gap-2">
            {FORMAT_OPTIONS.map(({ id, label, hint, Icon }) => {
              const active = format === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setFormat(id)}
                  className={`press flex flex-1 cursor-pointer flex-col items-start gap-1 rounded-2xl border p-3 text-start transition-colors ${
                    active
                      ? 'border-line-strong bg-brand-soft text-ink'
                      : 'border-line bg-elevated text-ink-soft hover:bg-white/[0.08]'
                  }`}
                >
                  <Icon className={`h-4 w-4 ${active ? 'text-brand-text' : 'text-muted'}`} />
                  <span className="text-[13px] font-medium leading-tight">{label}</span>
                  <span className="text-[11px] leading-tight text-muted">{hint}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1.5 text-[13px]">
            <span className="block font-medium text-ink-soft">Scoring Period</span>
            <select
              className="field w-full"
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
              disabled={periodsQuery.isLoading}
            >
              {availablePeriods.map((p) => (
                <option key={p} value={p}>
                  {p === activePeriod ? `${p} (Active)` : p}
                </option>
              ))}
              {effectiveScope === 'full' && (
                <option value="ALL">All Periods (Complete History)</option>
              )}
            </select>
          </label>

          {effectiveScope === 'standard' && (
            <label className="space-y-1.5 text-[13px]">
              <span className="block font-medium text-ink-soft">Committee Filter (optional)</span>
              <input
                className="field w-full"
                placeholder="All committees (e.g. SCOME)"
                value={orgUnitId}
                onChange={(e) => setOrgUnitId(e.target.value.toUpperCase())}
              />
            </label>
          )}
        </div>

        <div className="rounded-2xl border border-line bg-surface/60 px-3.5 py-3 text-[12px] leading-relaxed text-muted">
          <span className="font-medium text-ink-soft">Includes: </span>
          {summaryText}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <Button variant="secondary" size="sm" onClick={onClose} disabled={exportMutation.isPending}>
            Cancel
          </Button>
          <Button
            size="sm"
            onClick={() => exportMutation.mutate()}
            disabled={exportMutation.isPending}
          >
            <Download className="h-4 w-4" />
            <span>{downloadLabel}</span>
          </Button>
        </div>
      </div>
    </BottomSheet>
  );
}
