import { PartySendPreviewSchema, type PartySendPreview } from "@shared/partySendPreview";
import { log } from "./logger";
import { callPlatform, type PlatformRefusal } from "./partyDepositRequest";
import type { SuiteProvisionConfig } from "./suiteSignIn";

/**
 * SCRUM-1116 — the app's half of the previews: what a send to a family would
 * say and to whom, asked of the platform with this app's provisioning key
 * beside the sends themselves (server/lib/partyDepositRequest.ts). A preview is
 * a read: it carries no press and no Idempotency-Key, and asking again is
 * always safe.
 */

export type PartySendPreviewResult = { ok: true; preview: PartySendPreview } | PlatformRefusal;

const unreadable = (what: string): PlatformRefusal => ({
  ok: false,
  status: 502,
  code: "PLATFORM_UNREADABLE",
  message: `The till's answer could not be read, so ${what}.`,
});

async function ask(
  config: SuiteProvisionConfig,
  method: "GET" | "POST",
  path: string,
  body: unknown,
  requestId: string | undefined,
  what: string,
): Promise<PartySendPreviewResult> {
  const got = await callPlatform(config, method, path, { ...(body === undefined ? {} : { body }), requestId, what });
  if (!got.ok) return got;
  const parsed = PartySendPreviewSchema.safeParse(got.body);
  if (!parsed.success) {
    log().warn({ path, issues: parsed.error.issues.slice(0, 3) }, "the platform's preview of a send to a family could not be read");
    return unreadable(what);
  }
  return { ok: true, preview: parsed.data };
}

const partyPath = (eventId: string) => `/otoapp/parties/${encodeURIComponent(eventId)}`;
const WHAT = "the message could not be shown";

/** "Send the menu link": the line with the parent's link, as the send would post it. */
export const previewPartyMenuLink = (config: SuiteProvisionConfig, eventId: string, link: string, requestId?: string) =>
  ask(config, "POST", `${partyPath(eventId)}/menu-link/preview`, { link }, requestId, WHAT);

/** "Ask for the deposit by link": the request line for the amount, its link and end marked. */
export const previewPartyDepositRequest = (
  config: SuiteProvisionConfig,
  eventId: string,
  input: { amountSatang: number; conversationId: string | null },
  requestId?: string,
) =>
  ask(
    config,
    "POST",
    `${partyPath(eventId)}/deposit-request/preview`,
    { amountSatang: input.amountSatang, ...(input.conversationId ? { conversationId: input.conversationId } : {}) },
    requestId,
    WHAT,
  );

/** "Resend" and "Cancel request" on an open request. */
export const previewPartyDepositAction = (
  config: SuiteProvisionConfig,
  eventId: string,
  depositRequestId: string,
  action: "resend" | "cancel",
  requestId?: string,
) => ask(config, "GET", `${partyPath(eventId)}/deposit-request/${encodeURIComponent(depositRequestId)}/${action}/preview`, undefined, requestId, WHAT);
