import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, Upload } from 'lucide-react';
import { parseRegistryImportText } from '@shared/domain/scoring';
import type { ImportMemberRow } from '@shared/types';
import { useToast } from '../../../app/providers';
import { useSession } from '../../../core/auth/useSession';
import { Badge } from '../../../ui/Badge';
import { Button } from '../../../ui/Button';
import {
  fetchRegistryMembers,
  importRegistryMembers,
  reconcileScoringSummaries,
  scoringKeys,
  updateRegistryMember,
} from '../api/scoring.queries';

export function ScoringRegistryView() {
  const { user } = useSession();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const userId = user?.id ?? 'anon';
  const [csvText, setCsvText] = useState('');

  const registryQuery = useQuery({
    queryKey: scoringKeys.registry(userId),
    queryFn: fetchRegistryMembers,
    enabled: Boolean(user?.capabilities.canManageScoringRegistry),
  });

  const importMutation = useMutation({
    mutationFn: ({ members, dryRun }: { members: ImportMemberRow[]; dryRun: boolean }) =>
      importRegistryMembers({ members, dryRun }),
    onSuccess: (res) => {
      if (res.errors.length > 0) {
        pushToast(`${res.errors.length} validation errors found`, 'error');
        return;
      }
      pushToast(
        res.dryRun
          ? `Dry run OK: ${res.toCreate} create, ${res.toUpdate} update`
          : `Imported ${res.toCreate} new, ${res.toUpdate} updated`,
        'success',
      );
      if (!res.dryRun) {
        setCsvText('');
        void queryClient.invalidateQueries({ queryKey: scoringKeys.registry(userId) });
      }
    },
    onError: (err) => pushToast(err.message, 'error'),
  });

  const toggleEligibility = useMutation({
    mutationFn: ({ id, next }: { id: string; next: boolean }) =>
      updateRegistryMember(id, { scoringEligible: next }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: scoringKeys.registry(userId) });
    },
    onError: (err) => pushToast(err.message, 'error'),
  });

  const reconcileMutation = useMutation({
    mutationFn: () => reconcileScoringSummaries(),
    onSuccess: (res) => {
      pushToast(`Reconciled ${res.membersChecked} members (${res.membersRepaired} repaired)`, 'success');
    },
    onError: (err) => pushToast(err.message, 'error'),
  });

  const handleImport = (dryRun: boolean) => {
    const members: ImportMemberRow[] = parseRegistryImportText(csvText);
    if (members.length === 0) {
      pushToast('Paste 5-column CSV or direct rows from Members Directory sheet', 'error');
      return;
    }
    importMutation.mutate({ members, dryRun });
  };

  return (
    <div className="space-y-5">
      <section className="panel space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-[17px] font-medium text-ink">
              Bulk Import 26–27 Membership Registry
            </h3>
            <p className="text-[12px] text-muted">
              Paste 5-column CSV (<code className="font-mono">id,fullName,email,orgUnitId,status</code>) or copy-paste directly from the Members Directory Google Sheet tab (aliases like CBSD/RSD/SCOPE/SCORE auto-map).
            </p>
          </div>
          {user?.capabilities.canApproveScores && (
            <Button
              variant="secondary"
              size="sm"
              disabled={reconcileMutation.isPending}
              onClick={() => reconcileMutation.mutate()}
            >
              <RefreshCw className="h-4 w-4" />
              Reconcile Summaries
            </Button>
          )}
        </div>

        <textarea
          className="field font-mono text-[12px]"
          rows={4}
          placeholder={`NVMSA-2627-001,Sara Ahmed,sara@nvmsa.org,SCOME,ACTIVE\nNVMSA-2627-002,Ali Hassan,ali@nvmsa.org,SCOPH,ACTIVE`}
          value={csvText}
          onChange={(e) => setCsvText(e.target.value)}
        />

        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={importMutation.isPending}
            onClick={() => handleImport(true)}
          >
            Preview (Dry Run)
          </Button>
          <Button size="sm" disabled={importMutation.isPending} onClick={() => handleImport(false)}>
            <Upload className="h-4 w-4" />
            Import Members
          </Button>
        </div>
      </section>

      <section className="panel space-y-3 p-5">
        <h3 className="font-display text-[17px] font-medium text-ink">
          Registered Members ({registryQuery.data?.members.length ?? 0})
        </h3>
        <div className="space-y-2 overflow-y-auto" style={{ maxHeight: '24rem' }}>
          {(registryQuery.data?.members ?? []).map((m) => (
            <div
              key={m.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-elevated px-3.5 py-2.5 text-[13px]"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-ink" dir="auto">
                    {m.fullName}
                  </span>
                  <Badge>{m.orgUnitId}</Badge>
                  <Badge>{m.membershipStatus}</Badge>
                </div>
                <p className="font-mono text-[12px] text-muted">
                  {m.id} · {m.email}
                </p>
              </div>
              <Button
                variant={m.scoringEligible ? 'secondary' : 'ghost'}
                size="sm"
                onClick={() => toggleEligibility.mutate({ id: m.id, next: !m.scoringEligible })}
              >
                {m.scoringEligible ? 'Eligible' : 'Excluded'}
              </Button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
