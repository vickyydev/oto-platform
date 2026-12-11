// Minimal fetch wrapper for the platform API. Same-origin via the Vite /api
// proxy (session cookie flows automatically). Every mutating helper can carry
// an Idempotency-Key.

import { fetchWithDeadline, LONG_DEADLINE_MS, READ_DEADLINE_MS, readJson } from './deadline';

export { NetworkError } from './deadline';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
    if ((code === 'TRADING_DAY_CLOSED' || code === 'COUNTERS_STILL_TRADING') && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('oto:trading-day-closed', { detail: details }));
    }
  }
}

/**
 * True when the API simply does not have this route on this deployment.
 *
 * The admin screens ship ahead of parts of the API they read — the app
 * provisioning routes are being built alongside the Apps panel — and a screen
 * in that position should say "not on this deployment yet" rather than show an
 * error the reader cannot act on. A named-record 404 is different: "that account is not linked to this
 * app" and "no such account" are 404s with meanings of their own, and telling
 * someone the feature is undeployed when the real answer is "already unlinked"
 * sends them to the wrong person. So the code decides. The API names an
 * unrouted request `ROUTE_NOT_FOUND`; older deployments return Fastify's
 * unstructured 404, which arrives here as `UNKNOWN` during a rolling release.
 */
export function isMissingRoute(err: unknown): boolean {
  return err instanceof ApiError && err.status === 404 && (err.code === 'UNKNOWN' || err.code === 'ROUTE_NOT_FOUND');
}

export interface ApiRequestOptions {
  idempotencyKey?: string;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

function refuse(res: Response, body: unknown, path: string, sentAt: number): never {
  const data = body as { error?: { code: string; message: string; details?: unknown } } | null;
  const err = data?.error;
  // Session died mid-use (expiry, deactivation, reset elsewhere): tell the
  // shell so the POS returns to the lock screen instead of failing quietly.
  if (res.status === 401 && !path.startsWith('/auth') && !path.startsWith('/public')) {
    window.dispatchEvent(new CustomEvent('oto:unauthorized', { detail: { sentAt } }));
  }
  // 423: the session is alive but locked (another tab, or the box). Show
  // the lock screen rather than an error the operator cannot act on.
  if (res.status === 423) {
    window.dispatchEvent(new CustomEvent('oto:session-locked'));
  }
  if (res.status === 403 && err?.code === 'FORBIDDEN' && err.message?.startsWith('Missing permission ')) {
    window.dispatchEvent(new CustomEvent('oto:permission-denied', { detail: { sentAt } }));
  }
  throw new ApiError(res.status, err?.code ?? 'UNKNOWN', err?.message ?? res.statusText, err?.details);
}

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  opts: ApiRequestOptions = {},
): Promise<T> {
  const binary = body instanceof Blob;
  // SCRUM-878 — when it was sent: a refusal of a request sent before the
  // latest sign-in is about the session before it.
  const sentAt = Date.now();
  const [pathname = ''] = path.split('?');
  const ordinaryRead = (method === 'GET' && !pathname.startsWith('/analytics/') && !pathname.startsWith('/reports/'))
    || (method === 'POST' && pathname === '/sales/quote');
  const memberCreate = method === 'POST' && pathname === '/members' && !!opts.idempotencyKey;
  const stationOrLock = ['/me/station/heartbeat', '/me/session/station', '/auth/lock', '/auth/unlock'].includes(pathname);
  const timeoutMs = !binary && (ordinaryRead || memberCreate || stationOrLock) ? READ_DEADLINE_MS : LONG_DEADLINE_MS;
  const { res, body: answer } = await fetchWithDeadline(`/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: {
      ...(binary ? { 'content-type': body.type } : body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(opts.idempotencyKey ? { 'idempotency-key': opts.idempotencyKey } : {}),
      // Route-specific correlation headers — `x-oto-action-id` on a sale, so
      // one press of Pay carries one action id however many times the request
      // is retried.
      ...(opts.headers ?? {}),
    },
    body: binary ? body : body !== undefined ? JSON.stringify(body) : undefined,
    signal: opts.signal,
  }, timeoutMs, async res => ({
    res, body: res.status === 204 ? null : await readJson(res),
  }));
  if (res.status === 204) return undefined as T;
  if (!res.ok) refuse(res, answer, path, sentAt);
  return answer as T;
}

/**
 * The same request, for a route that answers with bytes rather than JSON.
 *
 * A rendered preview is a PNG, and it travels here rather than through an
 * `<img src>` for two reasons: the draft being previewed is a request body,
 * and this is the one place that knows every route lives behind `/api`. A
 * failure still arrives as an error envelope, so the JSON path below is the
 * same one `request` takes.
 */
async function requestFile(
  method: string,
  path: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<{ blob: Blob; filename: string | null; contentType: string | null }> {
  const sentAt = Date.now();
  const { res, blob, error } = await fetchWithDeadline(`/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: body !== undefined ? { 'content-type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal,
  }, LONG_DEADLINE_MS, async res => ({
    res, blob: res.ok ? await res.blob() : null, error: res.ok ? null : await readJson(res),
  }), true);
  if (!res.ok) refuse(res, error, path, sentAt);
  return {
    blob: blob!,
    filename: filenameFrom(res.headers.get('content-disposition')),
    contentType: res.headers.get('content-type'),
  };
}

function filenameFrom(disposition: string | null): string | null {
  if (!disposition) return null;
  const quoted = /filename="([^"]+)"/.exec(disposition);
  if (quoted?.[1]) return quoted[1];
  const bare = /filename=([^;]+)/.exec(disposition);
  return bare?.[1]?.trim() || null;
}

async function requestBlob(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<Blob> {
  return (await requestFile(method, path, body, signal)).blob;
}

export const api = {
  get: <T>(path: string, opts?: ApiRequestOptions) => request<T>('GET', path, undefined, opts),
  getBlob: (path: string, signal?: AbortSignal) => requestBlob('GET', path, undefined, signal),
  getFile: (path: string, signal?: AbortSignal) => requestFile('GET', path, undefined, signal),
  post: <T>(
    path: string,
    body?: unknown,
    opts?: ApiRequestOptions,
  ) => request<T>('POST', path, body, opts),
  postBlob: (path: string, body?: unknown, signal?: AbortSignal) =>
    requestBlob('POST', path, body, signal),
  put: <T>(path: string, body?: unknown, opts?: ApiRequestOptions) =>
    request<T>('PUT', path, body, opts),
  patch: <T>(path: string, body?: unknown, opts?: ApiRequestOptions) =>
    request<T>('PATCH', path, body, opts),
  /**
   * A DELETE may carry a body and an idempotency key, and one route needs
   * both: ending a member's verified tier (SCRUM-241) files the typed reason
   * with the revocation, and a free-text reason belongs in a body rather than
   * in a URL that every access log keeps a copy of. Both arguments are
   * optional, so every existing `api.delete(path)` call is unchanged.
   */
  delete: <T>(
    path: string,
    body?: unknown,
    opts?: ApiRequestOptions,
  ) => request<T>('DELETE', path, body, opts),
};

export const idemKey = (): string => crypto.randomUUID();
