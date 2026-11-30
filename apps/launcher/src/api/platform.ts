// The slice of the platform API the launcher speaks to. Shapes match
// apps/pos/src/api/platform.ts where the two call the same route, so a change
// to a response is felt in one place per app rather than being re-guessed.
import type { ApiBody, ApiResponse } from '@oto/api-types';
import type { UiPreferences } from '@oto/shared/ui-preferences';
import { api } from './client';
import type { SuiteAppKey } from '@/suite/apps';

export interface MeResponse {
  account: {
    id: string;
    phone: string;
    status: string;
    mustChangePassword: boolean;
    operatorId: string;
  };
  employee: { id: string; name: string; nickname: string | null } | null;
  branch: { id: string; name: string; code: string; timezone: string } | null;
  phoneVerificationReminder?: string | null;
  isPlatformAdmin: boolean;
  photoFileId: string | null;
  /** True when this session is locked on inactivity (S2-01a). */
  sessionLocked: boolean;
  /**
   * How every staff app looks for this person (SCRUM-653). Optional because an
   * api from before the column answers without it, and that reads as "keep
   * what is painted".
   */
  preferences?: UiPreferences;
  /**
   * SCRUM-648 — this session IS a support administrator's view-as window, or
   * the windows this session has open as the actor. Either draws the fixed
   * banner. Optional because an api from before them answers without them.
   */
  impersonation?: ImpersonationBanner | null;
  impersonating?: ImpersonationBanner[];
}

/** SCRUM-648: what the banner names — who is really there, as whom, where, until when. */
export type ImpersonationBanner = ApiResponse<'/me/', 'get'>['impersonating'][number];
/** SCRUM-648: one window anybody opened as this account, as the subject sees it. */
export type ImpersonationHistoryEntry = ApiResponse<'/me/impersonations', 'get'>['impersonations'][number];

export interface EffectivePermission {
  permission: string;
  scopeType: string;
  scopeId: string | null;
}

/** SCRUM-653 — the caller's own theme and language, either alone. */
export const preferencesApi = {
  put: (body: ApiBody<'/me/preferences', 'put'>, idempotencyKey: string) =>
    api.put<ApiResponse<'/me/preferences', 'put'>>('/me/preferences', body, { idempotencyKey }),
};

export const authApi = {
  requestPhoneVerification: () =>
    api.post<ApiResponse<'/auth/phone-verification/request', 'post'>>('/auth/phone-verification/request', {}),
  confirmPhoneVerification: (code: string) =>
    api.post<ApiResponse<'/auth/phone-verification/complete', 'post'>>('/auth/phone-verification/complete', { code }),
  signIn: (phone: string, password: string) =>
    api.post<{ accountId: string; mustChangePassword: boolean }>('/auth/sign-in', { phone, password }),
  signOut: () => api.post<{ ok: true }>('/auth/sign-out'),
  /**
   * The lock lives on the session row, so a till that locks on inactivity
   * locks this page too. The password re-opens the same session from either
   * side (S2-01a).
   */
  unlock: (password: string) => api.post<{ locked: false }>('/auth/unlock', { password }),
  /**
   * An account issued a temporary password may reach nothing else until this
   * succeeds — the API refuses every guarded route with MUST_CHANGE_PASSWORD —
   * so the front door is where it is asked for.
   */
  changePassword: (currentPassword: string, password: string) =>
    api.post<{ ok: true }>('/auth/change-password', { currentPassword, password }),
  me: () => api.get<MeResponse>('/me'),
  permissions: () => api.get<{ permissions: EffectivePermission[] }>('/me/permissions'),
  setupStart: (phone: string) => api.post<{ ok: true }>('/auth/setup/start', { phone }),
  setupComplete: (phone: string, code: string, password: string) =>
    api.post<{ ok: true }>('/auth/setup/complete', { phone, code, password }),
  resetRequest: (phone: string) => api.post<{ ok: true }>('/auth/password-reset/request', { phone }),
  resetComplete: (phone: string, code: string, password: string) =>
    api.post<{ ok: true }>('/auth/password-reset/complete', { phone, code, password }),
};

/**
 * Hand-off (S2-02). The suite is one session across several origins, and a
 * parent-domain cookie is impossible on `*.onrender.com` and would not reach
 * the booking site's own domain anyway. So the launcher asks the API for a
 * short-lived token naming the app it is about to open, and that app exchanges
 * the token at its own origin for its own cookie against the same session row.
 *
 * The token rides in the URL fragment, never the query string: a fragment is
 * not sent to any server and does not reach a Referer header, so it cannot end
 * up in an access log on the way.
 */
export interface IssuedHandoff {
  token: string;
  audience: SuiteAppKey;
  origin: string;
  /** Composed by the API from its own `HANDOFF_APP_ORIGINS` — the fragment is in it. */
  launchUrl: string;
  expiresAt: string;
}

export const handoffApi = {
  issue: (app: SuiteAppKey) => api.post<IssuedHandoff>('/auth/handoff', { app }),
};

/**
 * SCRUM-643 — the suite registry's state for this person's own apps: tile
 * state, order and any maintenance message. Read with the session alone; no
 * Console permission is involved.
 */
export const suiteApi = {
  apps: () => api.get<ApiResponse<'/suite/apps', 'get'>>('/suite/apps'),
};

/**
 * SCRUM-1089 — the person's Inbox unread count, for the Inbox tile's bubble:
 * the one count the till's Messages badge and the Inbox tab's title show.
 * 403 without Inbox reading anywhere, which the tile reads as nothing to show.
 */
export const inboxApi = {
  attention: () => api.get<ApiResponse<'/inbox/attention', 'get'>>('/inbox/attention'),
};

/** SCRUM-793 — a page of an account's sessions, each with its status now and whether it is this device. */
export type AccountSessionsPage = ApiResponse<'/accounts/{id}/sessions', 'get'>;
export type AccountSessionRow = AccountSessionsPage['sessions'][number];

export interface AuditEntry {
  id: string;
  action: string;
  entityType: string | null;
  entityId: string | null;
  actorAccountId: string | null;
  requestId: string | null;
  after: Record<string, unknown> | null;
  createdAt: string;
}

export const accountApi = {
  /** SCRUM-648 — every view-as window opened as this account, newest first. Needs only the session. */
  impersonations: () => api.get<ApiResponse<'/me/impersonations', 'get'>>('/me/impersonations'),
  /** SCRUM-793 — one page of the account's sessions, newest sign-in first, with the total. */
  sessions: (accountId: string, page: { limit: number; offset: number }) =>
    api.get<ApiResponse<'/accounts/{id}/sessions', 'get'>>(
      `/accounts/${accountId}/sessions?limit=${page.limit}&offset=${page.offset}`,
    ),
  /** Ends every session this account holds, on every app origin at once. */
  revokeSessions: (accountId: string) =>
    api.post<{ sessionsEnded: number }>(`/accounts/${accountId}/sessions/revoke`),
  /** Hand-offs the API refused for this account, newest first. */
  handoffRejections: (accountId: string, limit = 10) =>
    api.get<{ entries: AuditEntry[] }>(
      `/audit?action=auth.handoff_rejected&actorAccountId=${encodeURIComponent(accountId)}&limit=${limit}`,
    ),
};
