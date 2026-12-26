import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Sparkles, X } from 'lucide-react';
import {
  CANONICAL_ORG_UNITS,
  INELIGIBLE_MEMBERSHIP_STATUSES,
  resolveCanonicalOrgUnitId,
} from '@shared/constants';
import { mergeSearchAliases } from '@shared/domain/scoring';
import type {
  IngestAnalyzeResponse,
  IngestCandidateItem,
  IngestCommitDecision,
  IngestCommitResult,
  IngestMemberSnapshot,
} from '@shared/types';
import { useToast } from '../../../../app/providers';
import { ApiRequestError } from '../../../../core/api/client';
import { useSession } from '../../../../core/auth/useSession';
import {
  analyzeRegistryIngestionFile,
  analyzeRegistryIngestionText,
  commitRegistryIngestion,
  scoringKeys,
} from '../../api/scoring.queries';
import { ingestionDraftStorage } from './handoff-storage';
import { IngestInputPanel } from './IngestInputPanel';
import { IngestTriageQueue } from './IngestTriageQueue';

export interface SmartIngestWorkbenchProps {
  externalAnalysis?: IngestAnalyzeResponse | null;
  externalSourceLabel?: string | null;
  onExternalAnalysisConsumed?: () => void;
  onCommitted?: (result: IngestCommitResult) => void;
}

function buildInitialDecision(item: IngestCandidateItem): IngestCommitDecision {
  const rawOrg = item.proposed.orgUnitId || item.matchedMember?.orgUnitId || '';
  return {
    clientKey: item.clientKey,
    action: item.defaultAction,
    targetMemberId: item.matchedMember?.id ?? undefined,
    id: item.proposed.id ?? item.matchedMember?.id ?? undefined,
    fullName: item.proposed.fullName || item.matchedMember?.fullName || '',
    email: item.proposed.email || item.matchedMember?.email || '',
    orgUnitId: rawOrg ? resolveCanonicalOrgUnitId(rawOrg) : '',
    membershipStatus: item.proposed.membershipStatus,
    scoringEligible: item.proposed.scoringEligible,
    searchAliases: item.proposed.searchAliases.slice(0, 12),
  };
}

function buildInitialDecisions(
  items: readonly IngestCandidateItem[],
): Record<string, IngestCommitDecision> {
  const record: Record<string, IngestCommitDecision> = {};
  for (const item of items) {
    record[item.clientKey] = buildInitialDecision(item);
  }
  return record;
}

function summarizeAnalyzeToast(res: IngestAnalyzeResponse): string {
  const { total, needsDecision, createNew, enrichExisting } = res.summary;
  if (total === 0) return 'No member rows detected in input';
  return `Analyzed ${total}: ${createNew} new, ${enrichExisting} enrich, ${needsDecision} need decision`;
}

function extractCommitErrors(err: unknown): Record<string, string> | null {
  if (!(err instanceof ApiRequestError)) return null;
  if (!err.details || typeof err.details !== 'object') return null;
  const rawErrors = (err.details as { errors?: unknown }).errors;
  if (!Array.isArray(rawErrors)) return null;

  const errorMap: Record<string, string> = {};
  for (const entry of rawErrors) {
    if (
      entry &&
      typeof entry === 'object' &&
      'clientKey' in entry &&
      typeof entry.clientKey === 'string' &&
      entry.clientKey.length > 0 &&
      'message' in entry &&
      typeof entry.message === 'string' &&
      entry.message.length > 0
    ) {
      errorMap[entry.clientKey] = entry.message;
    }
  }
  return Object.keys(errorMap).length > 0 ? errorMap : null;
}

export function SmartIngestWorkbench({
  externalAnalysis = null,
  externalSourceLabel = null,
  onExternalAnalysisConsumed,
  onCommitted,
}: SmartIngestWorkbenchProps) {
  const { user } = useSession();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const userId = user?.id ?? 'anon';
  const isSuperAdmin = user?.tier === 'super_admin';

  const [analysis, setAnalysis] = useState<IngestAnalyzeResponse | null>(null);
  const [decisions, setDecisions] = useState<Record<string, IngestCommitDecision>>({});
  const [reason, setReason] = useState('');
  const [draftNotice, setDraftNotice] = useState<string | null>(null);
  const [commitErrorsByKey, setCommitErrorsByKey] = useState<Record<string, string>>({});
  const [lastCommitSummary, setLastCommitSummary] = useState<string | null>(null);
  const [queueEpoch, setQueueEpoch] = useState(0);

  const hydratedRef = useRef(false);

  const orgUnitOptions = useMemo(
    () => CANONICAL_ORG_UNITS.map((unit) => ({ code: unit.code, name: unit.name })),
    [],
  );

  const loadAnalysisIntoQueue = (next: IngestAnalyzeResponse, notice: string | null) => {
    setAnalysis(next);
    setDecisions(buildInitialDecisions(next.items));
    setCommitErrorsByKey({});
    setLastCommitSummary(null);
    setDraftNotice(notice);
    setQueueEpoch((prev) => prev + 1);
  };

  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;

    const handoff = ingestionDraftStorage.consumeHandoff();
    if (handoff) {
      loadAnalysisIntoQueue(handoff, 'Loaded draft from Nour');
      return;
    }

    const stored = ingestionDraftStorage.loadDraft();
    if (stored) {
      setAnalysis(stored.analysis);
      setDecisions(stored.decisions);
      setReason(stored.reason);
      setDraftNotice('Restored your saved ingestion draft');
      setQueueEpoch((prev) => prev + 1);
    }
  }, []);

  useEffect(() => {
    if (!externalAnalysis) return;
    loadAnalysisIntoQueue(
      externalAnalysis,
      externalSourceLabel ?? 'Loaded alias audit results',
    );
    onExternalAnalysisConsumed?.();
  }, [externalAnalysis, externalSourceLabel, onExternalAnalysisConsumed]);

  useEffect(() => {
    if (!hydratedRef.current) return;
    if (!analysis) return;
    ingestionDraftStorage.saveDraft({
      analysis,
      decisions,
      reason,
      savedAt: new Date().toISOString(),
    });
  }, [analysis, decisions, reason]);

  const analyzeTextMutation = useMutation({
    mutationFn: analyzeRegistryIngestionText,
    onSuccess: (res) => {
      if (res.items.length === 0) {
        pushToast('No member entries found in that input', 'error');
        return;
      }
      loadAnalysisIntoQueue(res, null);
      pushToast(summarizeAnalyzeToast(res), 'success');
    },
    onError: (err) => pushToast(err.message, 'error'),
  });

  const analyzeFileMutation = useMutation({
    mutationFn: ({ file, defaultOrgUnitId }: { file: File; defaultOrgUnitId?: string }) =>
      analyzeRegistryIngestionFile(file, defaultOrgUnitId),
    onSuccess: (res) => {
      if (res.items.length === 0) {
        pushToast('No member entries found in that file', 'error');
        return;
      }
      loadAnalysisIntoQueue(res, null);
      pushToast(summarizeAnalyzeToast(res), 'success');
    },
    onError: (err) => pushToast(err.message, 'error'),
  });

  const commitMutation = useMutation({
    mutationFn: commitRegistryIngestion,
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: scoringKeys.registry(userId) });
      const summary = `Committed: ${res.created} created, ${res.updated} updated, ${res.skipped} skipped`;

      if (res.errors.length === 0) {
        ingestionDraftStorage.clearDraft();
        setAnalysis(null);
        setDecisions({});
        setReason('');
        setDraftNotice(null);
        setCommitErrorsByKey({});
        setLastCommitSummary(summary);
        pushToast(summary, 'success');
        onCommitted?.(res);
        return;
      }

      const errorMap: Record<string, string> = {};
      for (const err of res.errors) {
        errorMap[err.clientKey] = err.message;
      }
      setCommitErrorsByKey(errorMap);

      setAnalysis((prev) => {
        if (!prev) return null;
        const failedItems = prev.items.filter((item) => errorMap[item.clientKey]);
        return {
          ...prev,
          items: failedItems,
          summary: {
            total: failedItems.length,
            needsDecision: failedItems.filter((i) => i.bucket === 'NEEDS_DECISION').length,
            createNew: failedItems.filter((i) => i.bucket === 'CREATE_NEW').length,
            enrichExisting: failedItems.filter((i) => i.bucket === 'ENRICH_EXISTING').length,
            noChange: failedItems.filter((i) => i.bucket === 'NO_CHANGE').length,
          },
        };
      });
      setDecisions((prev) => {
        const next: Record<string, IngestCommitDecision> = {};
        for (const key of Object.keys(errorMap)) {
          if (prev[key]) next[key] = prev[key];
        }
        return next;
      });
      setLastCommitSummary(`${summary} (${res.errors.length} failed — review below)`);
      setQueueEpoch((prev) => prev + 1);
      pushToast(`${res.errors.length} row(s) failed to commit. Please review.`, 'error');
      onCommitted?.(res);
    },
    onError: (err) => {
      const rowErrors = extractCommitErrors(err);
      if (rowErrors) {
        setCommitErrorsByKey(rowErrors);
        setQueueEpoch((prev) => prev + 1);
        const count = Object.keys(rowErrors).length;
        pushToast(
          `${err.message} (${count} ${count === 1 ? 'row' : 'rows'} need review)`,
          'error',
        );
        return;
      }
      pushToast(err.message, 'error');
    },
  });

  const clearRowCommitError = (clientKey: string) => {
    setCommitErrorsByKey((prev) => {
      if (!prev[clientKey]) return prev;
      const next = { ...prev };
      delete next[clientKey];
      return next;
    });
  };

  const handleDecisionChange = (clientKey: string, patch: Partial<IngestCommitDecision>) => {
    clearRowCommitError(clientKey);
    setDecisions((prev) => {
      const current = prev[clientKey];
      if (!current) return prev;
      const nextScoringEligible =
        patch.scoringEligible !== undefined
          ? patch.scoringEligible
          : patch.membershipStatus !== undefined &&
              patch.membershipStatus !== current.membershipStatus
            ? !INELIGIBLE_MEMBERSHIP_STATUSES.includes(patch.membershipStatus)
            : current.scoringEligible;
      return {
        ...prev,
        [clientKey]: {
          ...current,
          ...patch,
          scoringEligible: nextScoringEligible,
          orgUnitId:
            patch.orgUnitId !== undefined
              ? resolveCanonicalOrgUnitId(patch.orgUnitId)
              : current.orgUnitId,
        },
      };
    });
  };

  const handleSelectMatch = (clientKey: string, match: IngestMemberSnapshot) => {
    if (!analysis) return;
    const item = analysis.items.find((entry) => entry.clientKey === clientKey);
    if (!item) return;

    clearRowCommitError(clientKey);
    setDecisions((prev) => {
      if (!prev[clientKey]) return prev;
      const mergedAliases = mergeSearchAliases(
        match.searchAliases,
        [...item.proposed.searchAliases, ...item.suggestedNewAliases],
        match.fullName,
      );
      const proposedOrg = item.proposed.orgUnitId.trim();
      return {
        ...prev,
        [clientKey]: {
          clientKey,
          action: 'UPDATE',
          targetMemberId: match.id,
          id: match.id,
          fullName: item.proposed.fullName.trim() || match.fullName,
          email: item.proposed.email.trim() || match.email,
          orgUnitId: proposedOrg
            ? resolveCanonicalOrgUnitId(proposedOrg)
            : resolveCanonicalOrgUnitId(match.orgUnitId),
          membershipStatus: match.membershipStatus,
          scoringEligible: match.scoringEligible,
          searchAliases: mergedAliases,
        },
      };
    });
  };

  const handleDiscard = () => {
    ingestionDraftStorage.clearDraft();
    setAnalysis(null);
    setDecisions({});
    setReason('');
    setDraftNotice(null);
    setCommitErrorsByKey({});
    setQueueEpoch((prev) => prev + 1);
  };

  const handleCommit = () => {
    if (!analysis) return;
    const normalizedDecisions: IngestCommitDecision[] = analysis.items.map((item) => {
      const d = decisions[item.clientKey] ?? buildInitialDecision(item);
      return {
        clientKey: item.clientKey,
        action: d.action,
        targetMemberId: d.action === 'UPDATE' ? d.targetMemberId : undefined,
        id: d.id?.trim() || undefined,
        fullName: d.fullName.trim(),
        email: d.email.trim().toLowerCase(),
        orgUnitId: d.orgUnitId.trim().toUpperCase(),
        membershipStatus: d.membershipStatus,
        scoringEligible: d.scoringEligible,
        searchAliases: d.searchAliases
          .map((alias) => alias.trim())
          .filter((alias) => alias.length > 0)
          .slice(0, 12),
      };
    });

    commitMutation.mutate({
      source: analysis.source,
      decisions: normalizedDecisions,
      reason: isSuperAdmin ? reason.trim() : undefined,
    });
  };

  const isAnalyzing = analyzeTextMutation.isPending || analyzeFileMutation.isPending;

  return (
    <div className="space-y-4">
      {draftNotice && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-xl border border-brand-glow/45 bg-brand-soft px-3.5 py-2.5 text-[13px] text-brand-text"
        >
          <span className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 shrink-0" />
            {draftNotice}
          </span>
          <button
            type="button"
            aria-label="Dismiss notice"
            onClick={() => setDraftNotice(null)}
            className="inline-flex h-6 w-6 items-center justify-center rounded-full hover:bg-white/[0.08] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {lastCommitSummary && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-xl border border-brand-glow/45 bg-elevated px-3.5 py-2.5 text-[13px] text-ink"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-brand-text" />
            {lastCommitSummary}
          </span>
          <button
            type="button"
            aria-label="Dismiss commit summary"
            onClick={() => setLastCommitSummary(null)}
            className="inline-flex h-6 w-6 items-center justify-center rounded-full hover:bg-white/[0.08] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {!analysis ? (
        <IngestInputPanel
          orgUnitOptions={orgUnitOptions}
          isAnalyzing={isAnalyzing}
          onAnalyzeText={(payload) => analyzeTextMutation.mutate(payload)}
          onAnalyzeFile={(payload) => analyzeFileMutation.mutate(payload)}
        />
      ) : (
        <IngestTriageQueue
          key={queueEpoch}
          analysis={analysis}
          decisions={decisions}
          orgUnitOptions={orgUnitOptions}
          isSuperAdmin={isSuperAdmin}
          reason={reason}
          isCommitting={commitMutation.isPending}
          commitErrorsByKey={commitErrorsByKey}
          onReasonChange={setReason}
          onDecisionChange={handleDecisionChange}
          onSelectMatch={handleSelectMatch}
          onDiscard={handleDiscard}
          onCommit={handleCommit}
        />
      )}
    </div>
  );
}
