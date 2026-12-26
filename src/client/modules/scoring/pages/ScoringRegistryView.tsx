import { lazy, Suspense, useCallback, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Languages, RefreshCw } from 'lucide-react';
import type { IngestAnalyzeResponse } from '@shared/types';
import { useToast } from '../../../app/providers';
import { useSession } from '../../../core/auth/useSession';
import { Badge } from '../../../ui/Badge';
import { Button } from '../../../ui/Button';
import {
  auditMissingRegistryAliases,
  fetchRegistryMembers,
  reconcileScoringSummaries,
  scoringKeys,
  updateRegistryMember,
} from '../api/scoring.queries';

const LazySmartIngestWorkbench = lazy(() =>
  import('../components/ingestion/SmartIngestWorkbench').then((m) => ({
    default: m.SmartIngestWorkbench,
  })),
);

export function ScoringRegistryView() {
  const { user } = useSession();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const userId = user?.id ?? 'anon';
  const workbenchRef = useRef<HTMLElement>(null);
  const [externalAnalysis, setExternalAnalysis] = useState<IngestAnalyzeResponse | null>(null);

  const registryQuery = useQuery({
    queryKey: scoringKeys.registry(userId),
    queryFn: fetchRegistryMembers,
    enabled: Boolean(user?.capabilities.canManageScoringRegistry),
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

  const aliasAuditMutation = useMutation({
    mutationFn: () => auditMissingRegistryAliases(),
    onSuccess: (res) => {
      if (res.items.length === 0) {
        pushToast('All active members already have bilingual aliases', 'success');
        return;
      }
      setExternalAnalysis(res);
      pushToast(`Found ${res.items.length} member(s) missing bilingual aliases`, 'success');
      workbenchRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },
    onError: (err) => pushToast(err.message, 'error'),
  });

  const handleExternalAnalysisConsumed = useCallback(() => {
    setExternalAnalysis(null);
  }, []);

  return (
    <div className="space-y-5">
      <section ref={workbenchRef} className="panel space-y-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-display text-[17px] font-medium text-ink">
              Smart Member Ingest Workbench
            </h3>
            <p className="text-[12px] text-muted">
              Paste raw Arabic/English lists, drop <code className="font-mono">.xlsx</code> /{' '}
              <code className="font-mono">.csv</code> / <code className="font-mono">.tsv</code>{' '}
              sheets, or add one member with automatic matching, typo detection, and bilingual alias enrichment.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={aliasAuditMutation.isPending}
              onClick={() => aliasAuditMutation.mutate()}
            >
              <Languages className="h-4 w-4" />
              {aliasAuditMutation.isPending ? 'Auditing…' : 'Audit Missing Aliases'}
            </Button>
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
        </div>

        <Suspense
          fallback={
            <div
              className="skeleton h-20 w-full rounded-2xl"
              aria-busy="true"
              aria-label="Loading Smart Ingest Workbench"
            />
          }
        >
          <LazySmartIngestWorkbench
            externalAnalysis={externalAnalysis}
            externalSourceLabel="Loaded alias audit results — review and commit bilingual aliases"
            onExternalAnalysisConsumed={handleExternalAnalysisConsumed}
          />
        </Suspense>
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
