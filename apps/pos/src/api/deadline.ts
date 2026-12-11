// A deadline ends one wait. The server may already have accepted the request.
export const READ_DEADLINE_MS = 8_000;
export const LONG_DEADLINE_MS = 300_000;

export class NetworkError extends Error {
  constructor(public readonly cause?: unknown) {
    super('No answer from the platform. This screen has no connection.');
    this.name = 'NetworkError';
  }
}

/** Keep the deadline armed through the response body, even after headers arrive. */
export async function fetchWithDeadline<T>(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  read: (response: Response) => Promise<T>,
  preserveCallerAbort = false,
): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const caller = init.signal;
  caller?.addEventListener('abort', abort, { once: true });
  if (caller?.aborted) abort();
  const timer = setTimeout(abort, timeoutMs);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    return await read(response);
  } catch (error) {
    if (preserveCallerAbort && caller?.aborted) throw error;
    throw new NetworkError(error);
  } finally {
    clearTimeout(timer);
    caller?.removeEventListener('abort', abort);
  }
}

export async function readJson(response: Response): Promise<unknown> {
  try { return await response.json(); }
  catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}
