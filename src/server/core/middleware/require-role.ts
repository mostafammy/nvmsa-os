import type { MiddlewareHandler } from 'hono';
import { isOfficialSeatTier, type SeatCapabilities } from '@shared/constants';
import type { AppEnv } from '../config/env';
import { ForbiddenError, UnauthorizedError } from '../errors/domain-errors';

function assertAuthenticatedUser(c: Parameters<MiddlewareHandler<AppEnv>>[0]) {
  if (c.get('authOutcome') === 'seat_revoked') {
    throw new ForbiddenError(
      'Your NVMSA official seat has been reassigned or deactivated. Please sign in with the active seat Google account.',
    );
  }

  const user = c.get('user');
  if (!user) {
    throw new UnauthorizedError('Sign in with an official NVMSA Google account to continue');
  }

  return user;
}

export function requireAuthenticated(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    assertAuthenticatedUser(c);
    await next();
  };
}

export function requireSeat(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const user = assertAuthenticatedUser(c);
    if (!isOfficialSeatTier(user.tier) && user.tier !== 'super_admin') {
      throw new ForbiddenError('Official NVMSA seat required for this action');
    }

    await next();
  };
}

export const requireOfficialSeat = requireSeat;

export function requireCapability(capability: keyof SeatCapabilities): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const user = assertAuthenticatedUser(c);
    if (!user.capabilities[capability]) {
      throw new ForbiddenError(`Missing required capability: ${capability}`);
    }

    await next();
  };
}
