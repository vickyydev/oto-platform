// Minimal fetch wrapper for the platform API. Same-origin via the Vite /api
// proxy (session cookie flows automatically). Every mutating helper can carry
// an Idempotency-Key.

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

/**
 * Nothing answered at all — the request never reached a server.
 *
 * DELIBERATELY NOT AN `ApiError`. The two are different facts and the till
 * tells them apart in two places that matter: the offline banner counts a
 * no-answer as a miss and an ApiError as proof the platform is reachable
 * (`components/shared/StationLinkBanner.tsx`), and the lock screen shows an
 * error's message to somebody standing at the counter. `fetch` rejects with
 * "Failed to fetch", which is the browser's words for its own plumbing and
 * tells a person on reception nothing; this says what happened in theirs.
 *
 * It matters most on the one screen the service worker can serve with no
 * network at all: the shell comes up, the sign-in is typed, and the only
 * honest answer is that nothing is there to check it against.
 */
export class NetworkError extends Error {
  constructor(public readonly cause?: unknown) {
    super('No answer from the platform. This screen has no connection.');
    this.name = 'NetworkError';
  }
}

export interface ApiRequestOptions {
  idempotencyKey?: string;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  /**
   * SCRUM-1247 — how long this request may go unanswered before the till
   * stops waiting for it (`REQUEST_LIMITS`). Left out: a read gets
   * `REQUEST_LIMITS.read` and a write gets no limit of the till's own, as
   * before. `null`: no limit of the till's own, for a read that legitimately
   * waits (a card terminal, a report).
   */
  limitMs?: number | null;
}

/**
 * SCRUM-1247 — THE TILL'S OWN TIME LIMITS ON A REQUEST.
 *
 * A request that never answers never settled before, so whatever awaited it
 * waited for good: a poll that waits for one read before it asks again
 * stopped, and the display froze on a number the family had typed. Past its
 * limit a request is given up as one that reached nothing (`NetworkError`),
 * which every caller already handles as "no answer": the offline lane, the
 * retry under the same key, the line on screen. A limit only ends the wait;
 * nothing is sent again because of it.
 *
 *   - `quick`: the station's own short calls (the box's display lease, renew
 *     and publish, the link read, the heartbeat), answered in well under a
 *     second when anything is there.
 *   - `read`: every other read from the platform, unless it says otherwise.
 *
 * A write gets no limit of the till's own unless it asks for one: it may have
 * reached the platform, and only a write that copes with that (its own id or
 * key, or a read again) is given one.
 */
export const REQUEST_LIMITS = { quick: 10_000, read: 15_000 } as const;

/**
 * One request's limit, joined to the caller's own signal. The caller's abort
 * stays the caller's (`expired()` is false for it); only the limit running out
 * makes `expired()` true. `done()` must be called once the answer is read.
 */
export function requestDeadline(signal: AbortSignal | undefined, limitMs: number | null | undefined): {
  signal: AbortSignal | undefined;
  expired: () => boolean;
  done: () => void;
} {
  if (!limitMs || limitMs <= 0) return { signal, expired: () => false, done: () => undefined };
  const controller = new AbortController();
  let expired = false;
  const follow = () => controller.abort(signal?.reason);
  if (signal?.aborted) controller.abort(signal.reason);
  else signal?.addEventListener('abort', follow, { once: true });
  const timer = setTimeout(() => {
    if (controller.signal.aborted) return;
    expired = true;
    controller.abort();
  }, limitMs);
  return {
    signal: controller.signal,
    expired: () => expired,
    done: () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', follow);
    },
  };
}

/** What a request given up at its limit says: the same words as one that reached nothing. */
export const NO_ANSWER_IN_TIME = 'No answer in time';

/**
 * SCRUM-1247 — the platform refused an action for a permission this session
 * does not hold (`403 FORBIDDEN`): the till reads its permissions again, at
 * most once a minute (`OperatorContext`), so a role granted during the shift
 * takes effect without a reload.
 */
export const PERMISSION_REFUSED_EVENT = 'oto:permission-refused';

function tellPermissionRefused(status: number, code: string | undefined): void {
  if (status !== 403 || code !== 'FORBIDDEN' || typeof window === 'undefined') return;
  if (typeof window.dispatchEvent !== 'function') return;
  window.dispatchEvent(new CustomEvent(PERMISSION_REFUSED_EVENT));
}

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  opts: ApiRequestOptions = {},
): Promise<T> {
  let res: Response;
  const binary = body instanceof Blob;
  // SCRUM-878 — when it was sent: a refusal of a request sent before the
  // latest sign-in is about the session before it.
  const sentAt = Date.now();
  // SCRUM-1247 — a read is given up at its limit; a write only when it asks.
  const deadline = requestDeadline(opts.signal,
    opts.limitMs !== undefined ? opts.limitMs : method === 'GET' ? REQUEST_LIMITS.read : null);
  let data: { error?: { code: string; message: string; details?: unknown } } | null;
  try {
    try {
      res = await fetch(`/api${path}`, {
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
        signal: deadline.signal,
      });
    } catch (err) {
      throw new NetworkError(err);
    }
    if (res.status === 204) return undefined as T;
    data = (await res.json().catch(() => null)) as typeof data;
    // The limit ran out while the answer was still arriving: no answer.
    if (deadline.expired()) throw new NetworkError(new Error(NO_ANSWER_IN_TIME));
  } finally {
    deadline.done();
  }
  if (!res.ok) {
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
    tellPermissionRefused(res.status, err?.code);
    throw new ApiError(res.status, err?.code ?? 'UNKNOWN', err?.message ?? res.statusText, err?.details);
  }
  return data as T;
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
  let res: Response;
  const sentAt = Date.now();
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: body !== undefined ? { 'content-type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new NetworkError(err);
  }
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as
      | { error?: { code: string; message: string; details?: unknown } }
      | null;
    const err = data?.error;
    if (res.status === 401 && !path.startsWith('/auth') && !path.startsWith('/public')) {
      window.dispatchEvent(new CustomEvent('oto:unauthorized', { detail: { sentAt } }));
    }
    if (res.status === 423) {
      window.dispatchEvent(new CustomEvent('oto:session-locked'));
    }
    throw new ApiError(res.status, err?.code ?? 'UNKNOWN', err?.message ?? res.statusText, err?.details);
  }
  return {
    blob: await res.blob(),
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
