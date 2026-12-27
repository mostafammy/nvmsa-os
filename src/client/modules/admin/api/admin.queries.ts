import type { VisibleSeatTier } from '@shared/constants';
import type {
  AdminMemberAccessView,
  AdminMembersQuery,
  AuditLogQuery,
  LcConfig,
  OfficeSeatView,
  OrgUnit,
  PatchOrgUnitInput,
  PermissionsOverviewResponse,
  SeatGovernanceAuditEntry,
  SeatOverrideView,
  TierPolicyView,
  UpdateLcConfigInput,
  UpdateMemberOverrideInput,
  UpdateMemberRoleInput,
  UpdateSeatInput,
  UpdateSeatOverrideInput,
  UpdateSeatScopeInput,
  UpdateTierPolicyInput,
  UpsertOrgUnitInput,
} from '@shared/types';
import { createIdempotencyKey, parseApiError } from '../../../core/api/client';

export const adminKeys = {
  seats: ['admin', 'seats'] as const,
  orgUnits: ['admin', 'org-units'] as const,
  config: ['admin', 'config'] as const,
  permissions: ['admin', 'permissions'] as const,
  members: (query: AdminMembersQuery = {}) => ['admin', 'members', query] as const,
  auditLogs: (query: AuditLogQuery) => ['admin', 'audit-logs', query] as const,
};

async function fetchAdminJson<T>(url: string, fallbackError: string): Promise<T> {
  const res = await fetch(url, {
    method: 'GET',
    credentials: 'include',
  });
  if (!res.ok) {
    throw await parseApiError(res, fallbackError);
  }
  return (await res.json()) as T;
}

async function sendAdminMutation<T>(
  url: string,
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  payload: unknown,
  fallbackError: string,
): Promise<T> {
  const res = await fetch(url, {
    method,
    credentials: 'include',
    headers: {
      'content-type': 'application/json',
      'idempotency-key': createIdempotencyKey(),
    },
    ...(payload !== undefined ? { body: JSON.stringify(payload) } : {}),
  });
  if (!res.ok) {
    throw await parseApiError(res, fallbackError);
  }
  return (await res.json()) as T;
}

export async function fetchAdminSeats(): Promise<OfficeSeatView[]> {
  const body = await fetchAdminJson<{ seats: OfficeSeatView[] }>(
    '/api/v1/admin/seats',
    'Failed to load official seats',
  );
  return body.seats;
}

export async function fetchAdminOrgUnits(): Promise<OrgUnit[]> {
  const body = await fetchAdminJson<{ orgUnits: OrgUnit[] }>(
    '/api/v1/admin/org-units',
    'Failed to load organization units',
  );
  return body.orgUnits;
}

export async function updateAdminSeat(
  seatCode: string,
  input: UpdateSeatInput,
): Promise<OfficeSeatView> {
  const body = await sendAdminMutation<{ seat: OfficeSeatView }>(
    `/api/v1/admin/seats/${encodeURIComponent(seatCode)}`,
    'PATCH',
    input,
    'Could not update official seat',
  );
  return body.seat;
}

export async function updateAdminSeatScope(
  seatCode: string,
  input: UpdateSeatScopeInput,
): Promise<OfficeSeatView> {
  const body = await sendAdminMutation<{ seat: OfficeSeatView }>(
    `/api/v1/admin/seats/${encodeURIComponent(seatCode)}/units`,
    'PUT',
    input,
    'Could not update seat unit scopes',
  );
  return body.seat;
}

export async function createAdminOrgUnit(input: UpsertOrgUnitInput): Promise<OrgUnit> {
  const body = await sendAdminMutation<{ orgUnit: OrgUnit }>(
    '/api/v1/admin/org-units',
    'POST',
    input,
    'Could not create organization unit',
  );
  return body.orgUnit;
}

export async function updateAdminOrgUnit(
  id: string,
  input: PatchOrgUnitInput,
): Promise<OrgUnit> {
  const body = await sendAdminMutation<{ orgUnit: OrgUnit }>(
    `/api/v1/admin/org-units/${encodeURIComponent(id)}`,
    'PATCH',
    input,
    'Could not update organization unit',
  );
  return body.orgUnit;
}

export async function fetchAdminConfig(): Promise<LcConfig> {
  const body = await fetchAdminJson<{ config: LcConfig }>(
    '/api/v1/admin/config',
    'Failed to load LC configuration',
  );
  return body.config;
}

export async function updateAdminConfig(input: UpdateLcConfigInput): Promise<LcConfig> {
  const body = await sendAdminMutation<{ config: LcConfig }>(
    '/api/v1/admin/config',
    'PATCH',
    input,
    'Could not update LC configuration',
  );
  return body.config;
}

export async function fetchAdminPermissions(): Promise<PermissionsOverviewResponse> {
  return fetchAdminJson<PermissionsOverviewResponse>(
    '/api/v1/admin/permissions',
    'Failed to load permission matrix',
  );
}

export async function updateAdminTierPolicy(
  tier: VisibleSeatTier,
  input: UpdateTierPolicyInput,
): Promise<TierPolicyView> {
  const body = await sendAdminMutation<{ policy: TierPolicyView }>(
    `/api/v1/admin/permissions/tiers/${encodeURIComponent(tier)}`,
    'PATCH',
    input,
    'Could not update tier permissions',
  );
  return body.policy;
}

export async function updateAdminSeatOverride(
  seatCode: string,
  input: UpdateSeatOverrideInput,
): Promise<SeatOverrideView> {
  const body = await sendAdminMutation<{ seat: SeatOverrideView }>(
    `/api/v1/admin/permissions/seats/${encodeURIComponent(seatCode)}`,
    'PATCH',
    input,
    'Could not update seat permission overrides',
  );
  return body.seat;
}

export async function resetAdminSeatOverride(
  seatCode: string,
  reason?: string,
): Promise<void> {
  await sendAdminMutation<{ reset: boolean }>(
    `/api/v1/admin/permissions/seats/${encodeURIComponent(seatCode)}`,
    'DELETE',
    reason ? { reason } : undefined,
    'Could not reset seat permission overrides',
  );
}

export async function fetchAdminMembers(
  query: AdminMembersQuery = {},
): Promise<AdminMemberAccessView[]> {
  const params = new URLSearchParams();
  if (query.q) params.set('q', query.q);
  if (query.roleTier) params.set('roleTier', query.roleTier);
  if (query.customOnly !== undefined) {
    params.set('customOnly', query.customOnly ? 'true' : 'false');
  }
  if (query.limit) params.set('limit', String(query.limit));
  const qs = params.toString();
  const body = await fetchAdminJson<{ members: AdminMemberAccessView[] }>(
    `/api/v1/admin/members${qs ? `?${qs}` : ''}`,
    'Failed to load member access directory',
  );
  return body.members;
}

export async function updateAdminMemberRole(
  memberId: string,
  input: UpdateMemberRoleInput,
): Promise<AdminMemberAccessView> {
  const body = await sendAdminMutation<{ member: AdminMemberAccessView }>(
    `/api/v1/admin/members/${encodeURIComponent(memberId)}/role`,
    'PATCH',
    input,
    'Could not update member role tier',
  );
  return body.member;
}

export async function updateAdminMemberOverride(
  memberId: string,
  input: UpdateMemberOverrideInput,
): Promise<AdminMemberAccessView> {
  const body = await sendAdminMutation<{ member: AdminMemberAccessView }>(
    `/api/v1/admin/permissions/members/${encodeURIComponent(memberId)}`,
    'PATCH',
    input,
    'Could not update member permission overrides',
  );
  return body.member;
}

export async function resetAdminMemberOverride(
  memberId: string,
  reason?: string,
): Promise<void> {
  await sendAdminMutation<{ reset: boolean }>(
    `/api/v1/admin/permissions/members/${encodeURIComponent(memberId)}`,
    'DELETE',
    reason ? { reason } : undefined,
    'Could not reset member permission overrides',
  );
}

export async function fetchAdminAuditLogs(
  query: AuditLogQuery = {},
): Promise<SeatGovernanceAuditEntry[]> {
  const params = new URLSearchParams();
  if (query.targetType) params.set('targetType', query.targetType);
  if (query.targetId) params.set('targetId', query.targetId);
  if (query.limit) params.set('limit', String(query.limit));
  const qs = params.toString();
  const body = await fetchAdminJson<{ logs: SeatGovernanceAuditEntry[] }>(
    `/api/v1/admin/audit-logs${qs ? `?${qs}` : ''}`,
    'Failed to load governance audit logs',
  );
  return body.logs;
}
