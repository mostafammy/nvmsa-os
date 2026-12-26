import type { D1Database, Fetcher } from '@cloudflare/workers-types';
import type { SeatSessionUser } from '@shared/types';

export interface Env {
  DB: D1Database;
  ASSETS?: Fetcher;
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL: string;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  SUPER_ADMIN_EMAIL: string;
  APP_ENV?: 'development' | 'staging' | 'production';
  APP_TIMEZONE?: string;
  TEST_AUTH_SECRET?: string;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL_ID?: string;
  GEMINI_FAST_MODEL_ID?: string;
  AI_GATEWAY_BASE_URL?: string;
  MEMBER_RESOLVER_PROVIDER?: 'auto' | 'gemini' | 'groq' | 'off';
  GROQ_API_KEY?: string;
  GROQ_MODEL_ID?: string;
}

export interface AppVariables {
  user: SeatSessionUser | null;
  requestId: string;
  authOutcome: 'public' | 'authenticated' | 'seat_revoked' | 'auth_error';
  telemetryOutcome?: string;
  telemetryOrgUnitId?: string;
  d1RowsRead?: number;
  d1DurationMs?: number;
}

export type AppEnv = {
  Bindings: Env;
  Variables: AppVariables;
};
