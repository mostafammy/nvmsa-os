import type {
  ApproveEventBatchInput,
  AwardStreakInput,
  DirectLedgerEntryInput,
  ImportMembersInput,
  ImportMembersResult,
  IngestAnalyzeJsonInput,
  IngestAnalyzeResponse,
  IngestCommitInput,
  IngestCommitResult,
  LeaderboardResponse,
  MemberScorecardResponse,
  PublicMemberProfileResponse,
  ReconcileSummariesResult,
  RejectEventBatchInput,
  ReverseLedgerEntryInput,
  ReviewClaimInput,
  ScoreAuditQuery,
  ScoreAuditResponse,
  ScoringEventSummaryView,
  ScoringExportFormat,
  ScoringExportPeriodsResponse,
  ScoringExportScope,
  ScoringExportTable,
  ScoringMemberView,
  ScoringRuleView,
  SecGenQueueResponse,
  SubmitClaimInput,
  SubmitEventBatchInput,
  UpdateScoringMemberInput,
} from '@shared/types';
import { apiClient, createIdempotencyKey, parseApiError } from '../../../core/api/client';

export const scoringKeys = {
  all: (userId: string) => ['scoring', userId] as const,
  rules: (userId: string) => ['scoring', userId, 'rules'] as const,
  scorecard: (userId: string, period?: string) =>
    ['scoring', userId, 'me', period ?? 'active'] as const,
  memberScorecard: (userId: string, memberId: string, period?: string) =>
    ['scoring', userId, 'member-scorecard', memberId, period ?? 'active'] as const,
  leaderboard: (userId: string, orgUnitId?: string, period?: string) =>
    ['scoring', userId, 'leaderboard', period ?? 'active', orgUnitId ?? 'ALL'] as const,
  publicProfile: (userId: string, memberId: string, period?: string) =>
    ['scoring', userId, 'public-profile', memberId, period ?? 'active'] as const,
  members: (userId: string, q: string, orgUnitId?: string) =>
    ['scoring', userId, 'members', orgUnitId ?? 'ALL', q] as const,
  myEvents: (userId: string) => ['scoring', userId, 'events', 'mine'] as const,
  queue: (userId: string, period?: string) =>
    ['scoring', userId, 'queue', period ?? 'active'] as const,
  registry: (userId: string) => ['scoring', userId, 'registry'] as const,
  exportPeriods: (userId: string) => ['scoring', userId, 'export-periods'] as const,
  audit: (
    userId: string,
    params: { memberId?: string; operation?: string; period?: string },
  ) =>
    [
      'scoring',
      userId,
      'audit',
      params.period ?? 'active',
      params.memberId ?? 'ALL',
      params.operation ?? 'ALL',
    ] as const,
};

export async function fetchScoringRules(): Promise<{ rules: ScoringRuleView[] }> {
  const res = await apiClient.api.v1.scoring.rules.$get();
  if (!res.ok) throw await parseApiError(res, 'Failed to load scoring rules');
  return (await res.json()) as { rules: ScoringRuleView[] };
}

export async function fetchMyScorecard(period?: string): Promise<MemberScorecardResponse> {
  const res = await apiClient.api.v1.scoring.me.$get({ query: { period } });
  if (!res.ok) throw await parseApiError(res, 'Failed to load your scorecard');
  return (await res.json()) as MemberScorecardResponse;
}

export async function fetchMemberScorecard(
  memberId: string,
  period?: string,
): Promise<MemberScorecardResponse> {
  const res = await apiClient.api.v1.scoring.members[':memberId'].scorecard.$get({
    param: { memberId },
    query: { period },
  });
  if (!res.ok) throw await parseApiError(res, 'Failed to load member scorecard');
  return (await res.json()) as MemberScorecardResponse;
}

export async function fetchPublicMemberProfile(
  memberId: string,
  period?: string,
): Promise<PublicMemberProfileResponse> {
  const res = await apiClient.api.v1.scoring.leaderboard[':memberId'].profile.$get({
    param: { memberId },
    query: { period },
  });
  if (!res.ok) throw await parseApiError(res, 'Failed to load member profile');
  return (await res.json()) as PublicMemberProfileResponse;
}

export async function fetchLeaderboard(params: {
  period?: string;
  orgUnitId?: string;
}): Promise<LeaderboardResponse> {
  const res = await apiClient.api.v1.scoring.leaderboard.$get({
    query: { period: params.period, orgUnitId: params.orgUnitId },
  });
  if (!res.ok) throw await parseApiError(res, 'Failed to load leaderboard');
  return (await res.json()) as LeaderboardResponse;
}

export async function searchScoringMembers(params: {
  q?: string;
  orgUnitId?: string;
  limit?: number;
}): Promise<{ members: ScoringMemberView[] }> {
  const res = await apiClient.api.v1.scoring.members.search.$get({
    query: {
      q: params.q || undefined,
      orgUnitId: params.orgUnitId || undefined,
      limit: params.limit ? String(params.limit) : undefined,
    },
  });
  if (!res.ok) throw await parseApiError(res, 'Failed to search members');
  return (await res.json()) as { members: ScoringMemberView[] };
}

export async function submitExternalClaim(
  input: SubmitClaimInput,
): Promise<{ id: string; status: 'PENDING'; computedPointsX100: number }> {
  const res = await apiClient.api.v1.scoring.claims.$post(
    { json: input },
    { headers: { 'Idempotency-Key': createIdempotencyKey() } },
  );
  if (!res.ok) throw await parseApiError(res, 'Could not submit claim');
  return (await res.json()) as { id: string; status: 'PENDING'; computedPointsX100: number };
}

export async function submitEventBatch(
  input: SubmitEventBatchInput,
): Promise<{ event: ScoringEventSummaryView }> {
  const res = await apiClient.api.v1.scoring.events.batch.$post(
    { json: input },
    { headers: { 'Idempotency-Key': createIdempotencyKey() } },
  );
  if (!res.ok) throw await parseApiError(res, 'Could not submit event batch');
  return (await res.json()) as { event: ScoringEventSummaryView };
}

export async function fetchMySubmittedEvents(): Promise<{ events: ScoringEventSummaryView[] }> {
  const res = await apiClient.api.v1.scoring.events.mine.$get();
  if (!res.ok) throw await parseApiError(res, 'Failed to load submitted events');
  return (await res.json()) as { events: ScoringEventSummaryView[] };
}

export async function fetchSecGenQueue(period?: string): Promise<SecGenQueueResponse> {
  const res = await apiClient.api.v1.scoring.admin.queue.$get({ query: { period } });
  if (!res.ok) throw await parseApiError(res, 'Failed to load approval queue');
  return (await res.json()) as SecGenQueueResponse;
}

export async function approveEventBatch(eventId: string, input: ApproveEventBatchInput) {
  const res = await apiClient.api.v1.scoring.admin.events[':id'].approve.$post(
    { param: { id: eventId }, json: input },
    { headers: { 'Idempotency-Key': createIdempotencyKey() } },
  );
  if (!res.ok) throw await parseApiError(res, 'Could not approve event batch');
  return res.json();
}

export async function rejectEventBatch(eventId: string, input: RejectEventBatchInput) {
  const res = await apiClient.api.v1.scoring.admin.events[':id'].reject.$post(
    { param: { id: eventId }, json: input },
    { headers: { 'Idempotency-Key': createIdempotencyKey() } },
  );
  if (!res.ok) throw await parseApiError(res, 'Could not reject event batch');
  return res.json();
}

export async function reviewClaim(claimId: string, input: ReviewClaimInput) {
  const res = await apiClient.api.v1.scoring.admin.claims[':id'].review.$post(
    { param: { id: claimId }, json: input },
    { headers: { 'Idempotency-Key': createIdempotencyKey() } },
  );
  if (!res.ok) throw await parseApiError(res, 'Could not review claim');
  return res.json();
}

export async function logDirectPrivateEntry(input: DirectLedgerEntryInput) {
  const res = await apiClient.api.v1.scoring.admin.ledger.direct.$post(
    { json: input },
    { headers: { 'Idempotency-Key': createIdempotencyKey() } },
  );
  if (!res.ok) throw await parseApiError(res, 'Could not log entry');
  return res.json();
}

export async function reverseLedgerEntry(ledgerId: string, input: ReverseLedgerEntryInput) {
  const res = await apiClient.api.v1.scoring.admin.ledger[':id'].reverse.$post(
    { param: { id: ledgerId }, json: input },
    { headers: { 'Idempotency-Key': createIdempotencyKey() } },
  );
  if (!res.ok) throw await parseApiError(res, 'Could not reverse ledger entry');
  return res.json();
}

export async function awardStreakBonus(input: AwardStreakInput) {
  const res = await apiClient.api.v1.scoring.admin.streaks.award.$post(
    { json: input },
    { headers: { 'Idempotency-Key': createIdempotencyKey() } },
  );
  if (!res.ok) throw await parseApiError(res, 'Could not award streak bonus');
  return res.json();
}

export async function fetchRegistryMembers(): Promise<{ members: ScoringMemberView[] }> {
  const res = await apiClient.api.v1.scoring.admin.registry.members.$get();
  if (!res.ok) throw await parseApiError(res, 'Failed to load scoring registry');
  return (await res.json()) as { members: ScoringMemberView[] };
}

export async function importRegistryMembers(
  input: ImportMembersInput,
): Promise<ImportMembersResult> {
  const res = await apiClient.api.v1.scoring.admin.registry.import.$post({ json: input });
  if (!res.ok) throw await parseApiError(res, 'Could not import members');
  return (await res.json()) as ImportMembersResult;
}

export async function analyzeRegistryIngestionText(
  input: IngestAnalyzeJsonInput,
): Promise<IngestAnalyzeResponse> {
  const res = await fetch('/api/v1/scoring/admin/registry/ingest/analyze', {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw await parseApiError(res, 'Could not analyze member input');
  return (await res.json()) as IngestAnalyzeResponse;
}

export async function analyzeRegistryIngestionFile(
  file: File,
  defaultOrgUnitId?: string,
): Promise<IngestAnalyzeResponse> {
  const formData = new FormData();
  formData.append('file', file);
  const trimmedOrg = defaultOrgUnitId?.trim();
  if (trimmedOrg) {
    formData.append('defaultOrgUnitId', trimmedOrg.toUpperCase());
  }
  const res = await fetch('/api/v1/scoring/admin/registry/ingest/analyze', {
    method: 'POST',
    credentials: 'include',
    body: formData,
  });
  if (!res.ok) throw await parseApiError(res, 'Could not analyze uploaded file');
  return (await res.json()) as IngestAnalyzeResponse;
}

export async function commitRegistryIngestion(
  input: IngestCommitInput,
): Promise<IngestCommitResult> {
  const res = await fetch('/api/v1/scoring/admin/registry/ingest/commit', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'content-type': 'application/json',
      'Idempotency-Key': createIdempotencyKey(),
    },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw await parseApiError(res, 'Could not commit member ingestion');
  return (await res.json()) as IngestCommitResult;
}

export async function auditMissingRegistryAliases(): Promise<IngestAnalyzeResponse> {
  const res = await fetch('/api/v1/scoring/admin/registry/ingest/audit-aliases', {
    method: 'POST',
    credentials: 'include',
  });
  if (!res.ok) throw await parseApiError(res, 'Could not audit missing aliases');
  return (await res.json()) as IngestAnalyzeResponse;
}

export async function updateRegistryMember(
  memberId: string,
  input: UpdateScoringMemberInput,
): Promise<{ member: ScoringMemberView }> {
  const res = await apiClient.api.v1.scoring.admin.registry.members[':memberId'].$patch({
    param: { memberId },
    json: input,
  });
  if (!res.ok) throw await parseApiError(res, 'Could not update member');
  return (await res.json()) as { member: ScoringMemberView };
}

export async function reconcileScoringSummaries(period?: string): Promise<ReconcileSummariesResult> {
  const res = await fetch('/api/v1/scoring/admin/summaries/reconcile', {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ period }),
  });
  if (!res.ok) throw await parseApiError(res, 'Could not reconcile summaries');
  return (await res.json()) as ReconcileSummariesResult;
}

export async function fetchScoreAudit(query: ScoreAuditQuery): Promise<ScoreAuditResponse> {
  const res = await apiClient.api.v1.scoring.audit.$get({
    query: {
      memberId: query.memberId || undefined,
      period: query.period || undefined,
      operation: query.operation || undefined,
      from: query.from || undefined,
      to: query.to || undefined,
      cursor: query.cursor || undefined,
      limit: query.limit ? String(query.limit) : undefined,
    },
  });
  if (!res.ok) throw await parseApiError(res, 'Failed to load score history');
  return (await res.json()) as ScoreAuditResponse;
}

export async function fetchScoringExportPeriods(): Promise<ScoringExportPeriodsResponse> {
  const res = await fetch('/api/v1/scoring/admin/export/periods', {
    method: 'GET',
    credentials: 'include',
  });
  if (!res.ok) throw await parseApiError(res, 'Failed to load export periods');
  return (await res.json()) as ScoringExportPeriodsResponse;
}

function parseContentDispositionFilename(header: string | null): string | null {
  if (!header) return null;
  const match = /filename\*?=(?:UTF-8''|")?([^";\r\n]+)"?/i.exec(header);
  if (!match?.[1]) return null;
  try {
    return decodeURIComponent(match[1].trim());
  } catch {
    return match[1].trim();
  }
}

export async function downloadScoringExport(params: {
  scope: ScoringExportScope;
  format: ScoringExportFormat;
  period?: string;
  orgUnitId?: string;
  table?: ScoringExportTable;
}): Promise<{ filename: string }> {
  const qs = new URLSearchParams({
    scope: params.scope,
    format: params.format,
  });
  if (params.period) qs.set('period', params.period);
  if (params.orgUnitId) qs.set('orgUnitId', params.orgUnitId);
  if (params.table) qs.set('table', params.table);

  const res = await fetch(`/api/v1/scoring/admin/export?${qs.toString()}`, {
    method: 'GET',
    credentials: 'include',
  });
  if (!res.ok) throw await parseApiError(res, 'Export failed');

  const ext =
    params.format === 'xlsx'
      ? 'xlsx'
      : params.format === 'json'
        ? 'json'
        : params.scope === 'full' && params.table !== 'ledger'
          ? 'zip'
          : 'csv';
  const fallbackName =
    params.scope === 'full'
      ? `nvmsa-scoring-migration-${params.period ?? 'active'}.${ext}`
      : `nvmsa-leaderboard-${params.period ?? 'active'}.${ext}`;
  const filename =
    parseContentDispositionFilename(res.headers.get('content-disposition')) ?? fallbackName;

  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }

  return { filename };
}

export function getScoringExportUrl(type: 'leaderboard' | 'ledger', period?: string): string {
  const qs = new URLSearchParams({ type });
  if (period) qs.set('period', period);
  return `/api/v1/scoring/admin/export?${qs.toString()}`;
}
