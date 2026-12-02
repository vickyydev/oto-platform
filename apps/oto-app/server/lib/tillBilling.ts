import { TILL_BATCH_DAYS, TILL_BATCH_READ_PARTIES, TillBillingBatchSchema, TillBillingSchema, type TillBilling, type TillBillingBatch } from "@shared/tillBilling";
import { log } from "./logger";
import type { SuiteProvisionConfig } from "./suiteSignIn";

/**
 * A PARTY'S MONEY, FROM THE TILL (SCRUM-822): the app's half of the read.
 *
 * The platform answers a party's figures from the code the till settles with
 * (`GET /otoapp/parties/:eventId/billing`): the quote before the party is
 * settled, the sale after it (shared/tillBilling.ts says what each holds).
 * Asked the way SCRUM-828's `partyMenuItem.ts` asks: to `PLATFORM_API_URL`
 * with this app's provisioning key as a Bearer (`OTOAPP_PROVISION_KEY`), never
 * a person's session and never from a browser; the platform takes the
 * operator from the key. A read: asking again is always safe.
 */

const TILL_BILLING_TIMEOUT_MS = 10_000;

export type TillBillingResult =
  | { ok: true; billing: TillBilling }
  | { ok: false; status: number; code: string; message: string };

interface PlatformError {
  error?: { code?: unknown; message?: unknown };
}

export async function readTillBilling(
  config: SuiteProvisionConfig,
  eventId: string,
  requestId?: string,
): Promise<TillBillingResult> {
  let res: globalThis.Response;
  try {
    res = await fetch(`${config.apiUrl}/otoapp/parties/${encodeURIComponent(eventId)}/billing`, {
      method: "GET",
      headers: {
        authorization: `Bearer ${config.key}`,
        ...(requestId ? { "x-request-id": requestId } : {}),
      },
      signal: AbortSignal.timeout(TILL_BILLING_TIMEOUT_MS),
    });
  } catch (err) {
    log().warn({ err: err instanceof Error ? err.message : String(err), eventId }, "could not reach the platform to read a party's money");
    return { ok: false, status: 502, code: "PLATFORM_UNREACHABLE", message: "The till did not answer. Press Refresh from the till to ask again." };
  }
  const answer = (await res.json().catch(() => null)) as unknown;
  if (!res.ok) {
    const e = (answer as PlatformError | null)?.error;
    const code = typeof e?.code === "string" ? e.code : "PLATFORM_REFUSED";
    log().warn({ status: res.status, code, eventId }, "the platform refused a party's money");
    // A 401 is this deployment's key, never the person's mistake.
    if (res.status === 401) {
      return {
        ok: false,
        status: 503,
        code,
        message: "The till does not accept this app's provisioning key. Check OTOAPP_PROVISION_KEY here and OTOAPP_PROVISION_KEYS on the platform.",
      };
    }
    if (res.status === 404) {
      return { ok: false, status: 404, code, message: "The till does not know this party: is it a birthday at a park linked to the till?" };
    }
    const said = typeof e?.message === "string" && e.message ? e.message : "The till did not answer with this party's money.";
    return { ok: false, status: 502, code, message: said };
  }
  const parsed = TillBillingSchema.safeParse(answer);
  if (!parsed.success) {
    log().warn({ eventId, issues: parsed.error.issues.slice(0, 3) }, "the platform's answer for a party's money could not be read");
    return { ok: false, status: 502, code: "PLATFORM_UNREADABLE", message: "The till's answer could not be read." };
  }
  return { ok: true, billing: parsed.data };
}

export type TillBillingBatchResult =
  | { ok: true; answer: TillBillingBatch }
  | { ok: false; status: number; code: string; message: string };

/**
 * SCRUM-1100 (H5; BUILD_PLAN.md 3.4, R5): several parties' figures in one read, for the Events
 * page (`GET /otoapp/parties/billing?eventIds=…`), asked as the single read is: the provisioning
 * key as a Bearer, never a person's session. The caller keeps each read within the platform's
 * limits (`TILL_BATCH_MAX` parties, `TILL_BATCH_DAYS` days); a refusal or no answer is said, and
 * the page shows those parties' figures as the app's own, marked.
 */
export async function readTillBillingBatch(
  config: SuiteProvisionConfig,
  eventIds: readonly string[],
  requestId?: string,
): Promise<TillBillingBatchResult> {
  let res: globalThis.Response;
  try {
    res = await fetch(`${config.apiUrl}/otoapp/parties/billing?eventIds=${eventIds.map(encodeURIComponent).join(",")}`, {
      method: "GET",
      headers: {
        authorization: `Bearer ${config.key}`,
        ...(requestId ? { "x-request-id": requestId } : {}),
      },
      signal: AbortSignal.timeout(TILL_BILLING_TIMEOUT_MS * 3),
    });
  } catch (err) {
    log().warn({ err: err instanceof Error ? err.message : String(err), parties: eventIds.length }, "could not reach the platform to read parties' money");
    return { ok: false, status: 502, code: "PLATFORM_UNREACHABLE", message: "The POS did not answer." };
  }
  const answer = (await res.json().catch(() => null)) as unknown;
  if (!res.ok) {
    const e = (answer as PlatformError | null)?.error;
    const code = typeof e?.code === "string" ? e.code : "PLATFORM_REFUSED";
    log().warn({ status: res.status, code, parties: eventIds.length }, "the platform refused parties' money");
    const said = typeof e?.message === "string" && e.message ? e.message : "The POS did not answer with these parties' money.";
    return { ok: false, status: res.status === 401 ? 503 : 502, code, message: said };
  }
  const parsed = TillBillingBatchSchema.safeParse(answer);
  if (!parsed.success) {
    log().warn({ parties: eventIds.length, issues: parsed.error.issues.slice(0, 3) }, "the platform's answer for parties' money could not be read");
    return { ok: false, status: 502, code: "PLATFORM_UNREADABLE", message: "The POS's answer could not be read." };
  }
  return { ok: true, answer: parsed.data };
}

const dayNumber = (day: string): number => {
  const t = Date.parse(`${day.slice(0, 10)}T00:00:00Z`);
  return Number.isFinite(t) ? Math.floor(t / 86_400_000) : Number.NaN;
};

/**
 * The reads the platform is asked in: by day, each at most `TILL_BATCH_READ_PARTIES` parties
 * (SCRUM-1100, H5: about a second of the platform's each, so a read answers within the 30 s wait)
 * and `TILL_BATCH_DAYS` days from its first party to its last. A party with no readable day is
 * read on its own.
 */
export function tillBatchesOf<T extends { id: string; eventDate: string }>(events: readonly T[]): T[][] {
  const sorted = [...events].sort((a, b) => (a.eventDate < b.eventDate ? -1 : a.eventDate > b.eventDate ? 1 : a.id < b.id ? -1 : 1));
  const batches: T[][] = [];
  let current: T[] = [];
  let first = Number.NaN;
  for (const e of sorted) {
    const day = dayNumber(e.eventDate);
    if (!Number.isFinite(day)) {
      batches.push([e]);
      continue;
    }
    if (current.length === 0 || current.length >= TILL_BATCH_READ_PARTIES || day - first > TILL_BATCH_DAYS) {
      if (current.length) batches.push(current);
      current = [];
      first = day;
    }
    current.push(e);
  }
  if (current.length) batches.push(current);
  return batches;
}
