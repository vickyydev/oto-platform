import { BandScanAnswerSchema, type BandScanAnswer } from "@shared/bandScan";
import { log } from "./logger";
import type { SuiteProvisionConfig } from "./suiteSignIn";

/**
 * SCRUM-1221 — a scanned wristband, from the till: the app's half of the read.
 * Asked as the BEO's billing is (`tillBilling.ts`): to `PLATFORM_API_URL` with
 * this app's provisioning key, never a person's session and never from a
 * browser. A read: asking again is always safe.
 */

const BAND_SCAN_TIMEOUT_MS = 10_000;

export type BandScanResult = { ok: true; answer: BandScanAnswer } | { ok: false; message: string };

export async function readBandScan(
  config: SuiteProvisionConfig,
  coreBranchId: string,
  band: string,
  requestId?: string,
): Promise<BandScanResult> {
  let res: globalThis.Response;
  const query = new URLSearchParams({ branchId: coreBranchId, band });
  try {
    res = await fetch(`${config.apiUrl}/otoapp/bands/scan?${query}`, {
      method: "GET",
      headers: { authorization: `Bearer ${config.key}`, ...(requestId ? { "x-request-id": requestId } : {}) },
      signal: AbortSignal.timeout(BAND_SCAN_TIMEOUT_MS),
    });
  } catch (err) {
    log().warn({ err: err instanceof Error ? err.message : String(err) }, "could not reach the platform to read a wristband");
    return { ok: false, message: "The till did not answer. Check the connection and scan again." };
  }
  const answer = (await res.json().catch(() => null)) as unknown;
  if (!res.ok) {
    log().warn({ status: res.status }, "the platform refused a wristband read");
    if (res.status === 401) return { ok: false, message: "The till does not accept this app's key. Ask a manager to check the app's link to the till." };
    if (res.status === 404) return { ok: false, message: "The till does not know this park. Ask a manager to check the park's link to the till." };
    return { ok: false, message: "The till did not answer with this wristband. Scan again." };
  }
  const parsed = BandScanAnswerSchema.safeParse(answer);
  if (!parsed.success) {
    log().warn({ issues: parsed.error.issues.slice(0, 3) }, "the platform's answer for a wristband could not be read");
    return { ok: false, message: "The till's answer could not be read. Scan again." };
  }
  return { ok: true, answer: parsed.data };
}
