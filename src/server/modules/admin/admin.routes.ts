import type { D1Database } from '@cloudflare/workers-types';
import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { z } from 'zod';
import {
  AdminMembersQuerySchema,
  AuditLogQuerySchema,
  PatchOrgUnitInputSchema,
  UpdateLcConfigInputSchema,
  UpdateMemberOverrideInputSchema,
  UpdateMemberRoleInputSchema,
  UpdateSeatInputSchema,
  UpdateSeatOverrideInputSchema,
  UpdateSeatScopeInputSchema,
  UpdateTierPolicyInputSchema,
  UpsertOrgUnitInputSchema,
} from '@shared/schemas';
import type { AppEnv } from '../../core/config/env';
import { createDb } from '../../core/db/client';
import { requireCapability } from '../../core/middleware/require-role';
import { requireSameOrigin } from '../../core/middleware/security-headers';
import { D1AdminRepository } from './admin.repository';
import { AdminService } from './admin.service';

function createAdminService(d1: D1Database): AdminService {
  const db = createDb(d1);
  return new AdminService(new D1AdminRepository(db));
}

const optionalReasonBodySchema = z
  .object({
    reason: z.string().trim().max(280).optional(),
  })
  .optional();

export const adminRoutes = new Hono<AppEnv>()
  .get('/seats', requireCapability('canManageSeats'), async (c) => {
    const service = createAdminService(c.env.DB);
    const seats = await service.listSeats(c.get('user'));
    return c.json({ seats });
  })
  .patch(
    '/seats/:seatCode',
    requireCapability('canManageSeats'),
    requireSameOrigin(),
    zValidator('json', UpdateSeatInputSchema),
    async (c) => {
      const seatCode = decodeURIComponent(c.req.param('seatCode'));
      const input = c.req.valid('json');
      const service = createAdminService(c.env.DB);
      const seat = await service.updateSeat(seatCode, input, c.get('user'), c.get('requestId'));
      c.set('telemetryOutcome', 'committed');
      return c.json({ seat });
    },
  )
  .put(
    '/seats/:seatCode/units',
    requireCapability('canManageSeats'),
    requireSameOrigin(),
    zValidator('json', UpdateSeatScopeInputSchema),
    async (c) => {
      const seatCode = decodeURIComponent(c.req.param('seatCode'));
      const input = c.req.valid('json');
      const service = createAdminService(c.env.DB);
      const seat = await service.updateSeatScope(
        seatCode,
        input,
        c.get('user'),
        c.get('requestId'),
      );
      c.set('telemetryOutcome', 'committed');
      return c.json({ seat });
    },
  )
  .get('/org-units', requireCapability('canManageOrgUnits'), async (c) => {
    const service = createAdminService(c.env.DB);
    const orgUnits = await service.listOrgUnits(c.get('user'));
    return c.json({ orgUnits });
  })
  .post(
    '/org-units',
    requireCapability('canManageOrgUnits'),
    requireSameOrigin(),
    zValidator('json', UpsertOrgUnitInputSchema),
    async (c) => {
      const input = c.req.valid('json');
      const service = createAdminService(c.env.DB);
      const orgUnit = await service.createOrgUnit(input, c.get('user'), c.get('requestId'));
      c.set('telemetryOutcome', 'committed');
      c.set('telemetryOrgUnitId', orgUnit.id);
      return c.json({ orgUnit }, 201);
    },
  )
  .patch(
    '/org-units/:id',
    requireCapability('canManageOrgUnits'),
    requireSameOrigin(),
    zValidator('json', PatchOrgUnitInputSchema),
    async (c) => {
      const id = decodeURIComponent(c.req.param('id'));
      const input = c.req.valid('json');
      const service = createAdminService(c.env.DB);
      const orgUnit = await service.updateOrgUnit(id, input, c.get('user'), c.get('requestId'));
      c.set('telemetryOutcome', 'committed');
      c.set('telemetryOrgUnitId', orgUnit.id);
      return c.json({ orgUnit });
    },
  )
  .get('/config', requireCapability('canManageConfig'), async (c) => {
    const service = createAdminService(c.env.DB);
    const config = await service.getLcConfig(c.get('user'));
    return c.json({ config });
  })
  .patch(
    '/config',
    requireCapability('canManageConfig'),
    requireSameOrigin(),
    zValidator('json', UpdateLcConfigInputSchema),
    async (c) => {
      const input = c.req.valid('json');
      const service = createAdminService(c.env.DB);
      const config = await service.updateLcConfig(input, c.get('user'), c.get('requestId'));
      c.set('telemetryOutcome', 'committed');
      return c.json({ config });
    },
  )
  .get('/permissions', requireCapability('canManagePermissions'), async (c) => {
    const service = createAdminService(c.env.DB);
    const overview = await service.getPermissionsOverview(c.get('user'));
    return c.json(overview);
  })
  .patch(
    '/permissions/tiers/:tier',
    requireCapability('canManagePermissions'),
    requireSameOrigin(),
    zValidator('json', UpdateTierPolicyInputSchema),
    async (c) => {
      const tier = decodeURIComponent(c.req.param('tier'));
      const input = c.req.valid('json');
      const service = createAdminService(c.env.DB);
      const policy = await service.updateTierPolicy(
        tier,
        input,
        c.get('user'),
        c.get('requestId'),
      );
      c.set('telemetryOutcome', 'committed');
      return c.json({ policy });
    },
  )
  .patch(
    '/permissions/seats/:seatCode',
    requireCapability('canManagePermissions'),
    requireSameOrigin(),
    zValidator('json', UpdateSeatOverrideInputSchema),
    async (c) => {
      const seatCode = decodeURIComponent(c.req.param('seatCode'));
      const input = c.req.valid('json');
      const service = createAdminService(c.env.DB);
      const seat = await service.updateSeatOverride(
        seatCode,
        input,
        c.get('user'),
        c.get('requestId'),
      );
      c.set('telemetryOutcome', 'committed');
      return c.json({ seat });
    },
  )
  .delete(
    '/permissions/seats/:seatCode',
    requireCapability('canManagePermissions'),
    requireSameOrigin(),
    async (c) => {
      const seatCode = decodeURIComponent(c.req.param('seatCode'));
      const rawBody = await c.req.json().catch(() => undefined);
      const parsed = optionalReasonBodySchema.safeParse(rawBody);
      const reason = parsed.success ? parsed.data?.reason : undefined;
      const service = createAdminService(c.env.DB);
      await service.resetSeatOverride(seatCode, reason, c.get('user'), c.get('requestId'));
      c.set('telemetryOutcome', 'committed');
      return c.json({ reset: true, seatCode });
    },
  )
  .get(
    '/members',
    requireCapability('canManagePermissions'),
    zValidator('query', AdminMembersQuerySchema),
    async (c) => {
      const query = c.req.valid('query');
      const service = createAdminService(c.env.DB);
      const members = await service.listMembersAccess(query, c.get('user'));
      return c.json({ members });
    },
  )
  .patch(
    '/members/:memberId/role',
    requireCapability('canManagePermissions'),
    requireSameOrigin(),
    zValidator('json', UpdateMemberRoleInputSchema),
    async (c) => {
      const memberId = decodeURIComponent(c.req.param('memberId'));
      const input = c.req.valid('json');
      const service = createAdminService(c.env.DB);
      const member = await service.updateMemberRole(
        memberId,
        input,
        c.get('user'),
        c.get('requestId'),
      );
      c.set('telemetryOutcome', 'committed');
      return c.json({ member });
    },
  )
  .patch(
    '/permissions/members/:memberId',
    requireCapability('canManagePermissions'),
    requireSameOrigin(),
    zValidator('json', UpdateMemberOverrideInputSchema),
    async (c) => {
      const memberId = decodeURIComponent(c.req.param('memberId'));
      const input = c.req.valid('json');
      const service = createAdminService(c.env.DB);
      const member = await service.updateMemberOverride(
        memberId,
        input,
        c.get('user'),
        c.get('requestId'),
      );
      c.set('telemetryOutcome', 'committed');
      return c.json({ member });
    },
  )
  .delete(
    '/permissions/members/:memberId',
    requireCapability('canManagePermissions'),
    requireSameOrigin(),
    async (c) => {
      const memberId = decodeURIComponent(c.req.param('memberId'));
      const rawBody = await c.req.json().catch(() => undefined);
      const parsed = optionalReasonBodySchema.safeParse(rawBody);
      const reason = parsed.success ? parsed.data?.reason : undefined;
      const service = createAdminService(c.env.DB);
      await service.resetMemberOverride(memberId, reason, c.get('user'), c.get('requestId'));
      c.set('telemetryOutcome', 'committed');
      return c.json({ reset: true, memberId });
    },
  )
  .get(
    '/audit-logs',
    requireCapability('canManageConfig'),
    zValidator('query', AuditLogQuerySchema),
    async (c) => {
      const query = c.req.valid('query');
      const service = createAdminService(c.env.DB);
      const logs = await service.listAuditLogs(query, c.get('user'));
      return c.json({ logs });
    },
  );
