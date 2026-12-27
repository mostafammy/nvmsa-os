import { lazy, Suspense, useCallback, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Download, Languages, RefreshCw } from 'lucide-react';
import type { IngestAnalyzeResponse, ScoringMemberView } from '@shared/types';
import { useToast } from '../../../app/providers';
import { useSession } from '../../../core/auth/useSession';
import { Button } from '../../../ui/Button';
import {
  auditMissingRegistryAliases,
  fetchRegistryMembers,
  reconcileScoringSummaries,
  scoringKeys,
} from '../api/scoring.queries';
import { RegisteredMembersPanel } from '../components/registry/RegisteredMembersPanel';

const LazySmartIngestWorkbench = lazy(() =>
  import('../components/ingestion/SmartIngestWorkbench').then((m) => ({
    default: m.SmartIngestWorkbench,
  })),
);

const LazyMemberRegistryEditSheet = lazy(() =>
  import('../components/registry/MemberRegistryEditSheet').then((m) => ({
    default: m.MemberRegistryEditSheet,
  })),
);

const LazyScoringExportModal = lazy(() =>
  import('../components/ScoringExportModal').then((m) => ({
    default: m.ScoringExportModal,
  })),
);

export function ScoringRegistryView() {
  const { user } = useSession();
  const { pushToast } = useToast();
  const userId = user?.id ?? 'anon';
  const workbenchRef = useRef<HTMLElement>(null);
  const [externalAnalysis, setExternalAnalysis] = useState<IngestAnalyzeResponse | null>(null);
  const [editingMember, setEditingMember] = useState<ScoringMemberView | null>(null);
  const [editOriginEl, setEditOriginEl] = useState<HTMLElement | null>(null);
  const [hasEditOpened, setHasEditOpened] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [hasExportOpened, setHasExportOpened] = useState(false);
  const [exportOrigin, setExportOrigin] = useState<HTMLElement | null>(null);

  const registryQuery = useQuery({
    queryKey: scoringKeys.registry(userId),
    queryFn: fetchRegistryMembers,
    enabled: Boolean(user?.capabilities.canManageScoringRegistry),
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

  const handleSelectMember = useCallback((member: ScoringMemberView, originEl: HTMLElement | null) => {
    setEditOriginEl(originEl);
    setEditingMember(member);
    setHasEditOpened(true);
  }, []);

  const handleCloseEdit = useCallback(() => {
    setEditingMember(null);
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
              onClick={(e) => {
                setExportOrigin(e.currentTarget);
                setHasExportOpened(true);
                setExportOpen(true);
              }}
            >
              <Download className="h-4 w-4" />
              Export Data
            </Button>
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

      <RegisteredMembersPanel
        members={registryQuery.data?.members ?? []}
        isLoading={registryQuery.isLoading}
        onSelectMember={handleSelectMember}
      />

      {(editingMember || hasEditOpened) && (
        <Suspense fallback={null}>
          <LazyMemberRegistryEditSheet
            member={editingMember}
            originElement={editOriginEl}
            onClose={handleCloseEdit}
          />
        </Suspense>
      )}

      {(exportOpen || hasExportOpened) && (
        <Suspense fallback={null}>
          <LazyScoringExportModal
            open={exportOpen}
            onClose={() => setExportOpen(false)}
            originElement={exportOrigin}
          />
        </Suspense>
      )}
    </div>
  );
}
