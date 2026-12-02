import { z } from "zod";

/**
 * A PARTY'S DEPOSIT ASKED FROM THE BEO (SCRUM-825).
 *
 * The home is the BEO's Billing section. Staff type an amount and press
 * "Request deposit": this app's server asks the platform
 * (`POST /otoapp/parties/:eventId/deposit-request`, with the provisioning key:
 * server/lib/partyDeposit.ts), which mints the 2C2P payment link, has the
 * inbox assistant post it in the family's chat (the conversation Book Date
 * linked to the event) and watches the payment. When the family pays, the
 * platform moves the party's ONE deposit figure (SCRUM-813) and writes it back
 * to this app, so the Billing section, the Day-of view, the Quote PDF and the
 * till's "Deposit paid in advance" all read it at once; the assistant confirms
 * in the chat. Unpaid, the platform reminds once and then hands the thread to
 * the birthday manager. "Resend" posts the same link again; "Cancel request"
 * withdraws it. "Send the menu choice link" posts the parent's set-menu link
 * the same way, and the parent's choices are confirmed in the chat when they
 * land (server/party-deposit-routes.ts).
 *
 * This file is what the screens and the server share: the platform's answer
 * as far as this app reads it, the words for each state, and the amount rule.
 * Money arrives in SATANG; the field is typed in baht.
 */

const Int = z.number().int();

export const PARTY_DEPOSIT_STATES = ["requested", "paid", "expired", "cancelled"] as const;
export type PartyDepositState = (typeof PARTY_DEPOSIT_STATES)[number];

/** One request, as the platform holds it (its `PartyDepositRequestViewSchema`). */
export const PartyDepositRequestSchema = z.object({
  id: z.string(),
  eventId: z.string(),
  conversationId: z.string(),
  amountSatang: Int,
  currency: z.string(),
  provider: z.enum(["2c2p", "simulator"]).optional(),
  state: z.enum(PARTY_DEPOSIT_STATES),
  paymentLink: z.string().nullable(),
  linkExpiresAt: z.string().nullable(),
  invoiceNo: z.string(),
  requestedAt: z.string(),
  remindedAt: z.string().nullable(),
  handedOverAt: z.string().nullable(),
  paidAt: z.string().nullable(),
  closedAt: z.string().nullable(),
  closeReason: z.string().nullable(),
  depositBeforeSatang: Int.nullable(),
  depositAfterSatang: Int.nullable(),
  writeBack: z.object({ editId: z.string(), syncState: z.enum(["synced", "pending", "failed"]), syncError: z.string().nullable() }).nullable(),
  /**
   * Where the assistant's request line stands with the family's channel
   * (`PARTY_LINE_STATUSES` on the platform): `queued` until the channel took
   * it, `sent` / `delivered` / `read` once it did, `failed` or `withdrawn`
   * when it never left. Optional for a platform built before it.
   */
  requestLineStatus: z.enum(["queued", "sent", "delivered", "read", "failed", "withdrawn"]).nullable().optional(),
});
export type PartyDepositRequest = z.infer<typeof PartyDepositRequestSchema>;

/**
 * SCRUM-1100 (H1, D32 A) — a deposit taken at the POS in cash or by bank transfer (the platform's
 * `PartyPosDepositViewSchema`): part of the party's one deposit beside what was paid by link. The
 * money is counted where the cash is; the BEO only shows it ("at the POS").
 */
export const PartyPosDepositSchema = z.object({
  id: z.string(),
  amountSatang: Int,
  methodCode: z.string(),
  kind: z.string(),
  takenAt: z.string(),
  businessDate: z.string(),
  writeBack: z.object({ editId: z.string(), syncState: z.enum(["synced", "pending", "failed"]), syncError: z.string().nullable() }).nullable(),
});
export type PartyPosDeposit = z.infer<typeof PartyPosDepositSchema>;

/** `GET /otoapp/parties/:eventId/deposit-request`: the open request (else the newest), every one, and whether the party has a chat. */
export const PartyDepositAnswerSchema = z.object({
  eventId: z.string(),
  hasConversation: z.boolean(),
  current: PartyDepositRequestSchema.nullable(),
  history: z.array(PartyDepositRequestSchema),
  /** SCRUM-1100 (H1): the deposits taken at the POS, oldest first. A platform from before it answers none. */
  posDeposits: z.array(PartyPosDepositSchema).optional(),
});
export type PartyDepositAnswer = z.infer<typeof PartyDepositAnswerSchema>;

/** SCRUM-1100 (H1): what was taken at the POS as the party's deposit, in satang. */
export function posDepositSatangOf(answer: Pick<PartyDepositAnswer, "posDeposits">): number {
  return (answer.posDeposits ?? []).reduce((sum, d) => sum + d.amountSatang, 0);
}

/** A press answered: the request as it stands, and whether the press had been made before. */
export const PartyDepositActionAnswerSchema = z.object({ request: PartyDepositRequestSchema, replayed: z.boolean() });
export type PartyDepositActionAnswer = z.infer<typeof PartyDepositActionAnswerSchema>;

/** A party line posted: where it went and whether this press had posted it before. */
export const PartyMessageAnswerSchema = z.object({
  conversationId: z.string(),
  messageId: z.string(),
  language: z.string(),
  replayed: z.boolean(),
});
export type PartyMessageAnswer = z.infer<typeof PartyMessageAnswerSchema>;

/**
 * What `GET /api/events/:eventId/beo/deposit-request` answers the browser: the
 * platform's answer, or why there is none — the same reasons as the till's
 * money (shared/tillBilling.ts): the platform not answering, the park not
 * linked, this deployment without the key, an event the till never settles.
 */
export type PartyDepositReading =
  | { status: "ok"; answer: PartyDepositAnswer; readAt: string }
  | { status: "not_reachable" | "not_linked" | "unconfigured" | "not_a_party"; message: string };

/** The largest deposit the platform takes: ฿1,000,000. */
export const PARTY_DEPOSIT_MAX_BAHT = 1_000_000;

/** The amount as typed, in baht; null when the field is empty. */
export function depositAmountOf(field: string): number | null {
  const t = field.trim();
  if (!t) return null;
  const n = Number(t.replace(/,/g, ""));
  return Number.isFinite(n) ? n : Number.NaN;
}

/** Why the amount typed cannot be asked; null when it can. Whole baht, ฿1 to ฿1,000,000. */
export function depositRequestProblem(amountBaht: number | null): string | null {
  if (amountBaht === null) return "Type the deposit to ask for, in baht.";
  if (!Number.isFinite(amountBaht) || !Number.isInteger(amountBaht)) return "The deposit is whole baht.";
  if (amountBaht < 1) return "The deposit is at least ฿1.";
  if (amountBaht > PARTY_DEPOSIT_MAX_BAHT) return `The deposit is at most ฿${PARTY_DEPOSIT_MAX_BAHT.toLocaleString("en-GB")}.`;
  return null;
}

/** Whole baht to satang. */
export const satangOfWholeBaht = (baht: number): number => Math.round(baht) * 100;

/** Satang in baht, as the till writes money: "฿3,000". */
export function bahtOfSatang(satang: number): string {
  const sign = satang < 0 ? "-" : "";
  const abs = Math.abs(Math.round(satang));
  const whole = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const cents = abs % 100;
  return `${sign}฿${whole}${cents ? `.${cents.toString().padStart(2, "0")}` : ""}`;
}

/** A moment in the park's clock: "14 Nov, 15:02". */
export function depositClockOf(iso: string | null): string | null {
  if (!iso) return null;
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return null;
  return at.toLocaleString("en-GB", { timeZone: "Asia/Bangkok", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

/** The request's state in words for the Billing section, and the colour it reads in. */
export interface DepositStateWords {
  headline: string;
  detail: string;
  tone: "open" | "overdue" | "paid" | "closed";
}

/**
 * SCRUM-1127: the older editor's button that asks the family for a deposit by
 * payment link (the BEO's Billing section, beo-till-billing.tsx). The button
 * and the hint of a closed request both read this, so they cannot drift.
 */
export const REQUEST_DEPOSIT_BUTTON = "Request deposit";

/**
 * "Deposit requested ฿3,000 · in the family's chat" while the link can be
 * paid — or on its way, or NOT sent, as the line's delivery state says;
 * "Deposit overdue" once the thread went to a person; "Deposit paid" when the
 * money landed (and whether the app has it yet); "Link expired", "Request
 * cancelled" or "Request not made" (the payment page would not open) when it
 * closed unpaid.
 *
 * SCRUM-1127: a closed request tells the person which button asks again, by
 * the name the screen it is shown on gives that button (`button`, as it is
 * to be written in the sentence): the older editor's "Request deposit" when
 * none is named; the BEO record names its own (paneModel.ts).
 */
export function depositStateWordsOf(r: PartyDepositRequest, button: string = REQUEST_DEPOSIT_BUTTON): DepositStateWords {
  const amount = bahtOfSatang(r.amountSatang);
  switch (r.state) {
    case "requested": {
      const until = depositClockOf(r.linkExpiresAt);
      if (r.handedOverAt) {
        return { headline: `Deposit overdue · ${amount}`, detail: "Unpaid after the reminder: the chat is with the birthday manager.", tone: "overdue" };
      }
      const reminded = r.remindedAt ? "Reminded once. " : "";
      const validity = until ? `, valid until ${until}` : "";
      if (r.requestLineStatus === "failed" || r.requestLineStatus === "withdrawn") {
        return {
          headline: `Deposit requested · ${amount}`,
          detail: `${reminded}The payment link could not be sent to the family's chat: press Resend, or send it another way${validity}.`,
          tone: "overdue",
        };
      }
      if (r.requestLineStatus === "queued") {
        return { headline: `Deposit requested · ${amount}`, detail: `${reminded}The payment link is on its way to the family's chat${validity}.`, tone: "open" };
      }
      return {
        headline: `Deposit requested · ${amount}`,
        detail: `${reminded}The payment link is in the family's chat${validity}.`,
        tone: "open",
      };
    }
    case "paid": {
      const wb = r.writeBack;
      const landed = wb?.syncState === "synced" ? "The deposit figure is updated here and at the till." : wb?.syncState === "failed" ? "The deposit figure is still on its way to this app: refresh from the till." : wb ? "The deposit figure is on its way to this app." : "Check the saved deposit amount below.";
      return { headline: `Deposit paid · ${amount}`, detail: `Paid ${depositClockOf(r.paidAt) ?? ""} through the chat. ${landed}`.replace("  ", " "), tone: "paid" };
    }
    case "expired":
      return { headline: `Link expired · ${amount}`, detail: `The payment link ran out unpaid. Press ${button} to send a fresh one.`, tone: "closed" };
    default:
      if (r.closeReason === "gateway_refused") {
        return { headline: `Request not made · ${amount}`, detail: `The payment page could not be opened, so nothing was sent to the family. Press ${button} to try again.`, tone: "closed" };
      }
      if (r.closeReason === "party_removed") {
        return { headline: `Request closed · ${amount}`, detail: "This party was removed in the Events module, so the payment link was closed. Nothing was said to the family.", tone: "closed" };
      }
      return { headline: `Request cancelled · ${amount}`, detail: `Withdrawn from the BEO. Press ${button} to ask again.`, tone: "closed" };
  }
}

/** Why there is no reading, in words a screen shows; null when there is one. */
export function depositProblemOf(reading: PartyDepositReading | null | undefined): { headline: string; detail: string } | null {
  if (!reading || reading.status === "ok") return null;
  if (reading.status === "not_a_party") return { headline: "Not settled at the till", detail: reading.message };
  return { headline: "Till not reachable", detail: reading.message };
}

/** The words when the party has no chat the assistant can post in. */
export const NO_CONVERSATION_WORDS = "This party is not linked to an inbox chat, so the assistant has nowhere to post. Book the date from the family's chat, or link the chat first.";

// --- A Save that did not write the deposit it carried (SCRUM-840) --------------------------

/** The party's one deposit (SCRUM-813) as a read hands it to a form: whole baht (0 for none) and its day. */
export interface OneDeposit {
  amountThb: number;
  date: string | null;
}

/**
 * Why a Save left the party's deposit as it was stored:
 *   - `moved`: the stored deposit is not the one the form was opened with (the
 *     family paid through the chat, or another screen changed it, meanwhile);
 *   - `unconfirmed`: the Save would lower the deposit and did not say which
 *     deposit its form was opened with (a page from before this rule);
 *   - `gateway`: the Save would lower the deposit below what the family paid
 *     through the chat;
 *   - `unchecked`: the Save would lower the deposit and the till could not be
 *     asked what was paid through the chat;
 *   - `pos`: SCRUM-1100 (H5) — a party's deposit is paid by link or taken at
 *     the POS; no screen of this app changes it, so the Save kept it.
 */
export type DepositSaveReason = "moved" | "unconfirmed" | "gateway" | "unchecked" | "pos";

/** What a Save answers when the deposit it carried was not written: the deposit as it stays, and the words for the person. */
export interface DepositSaveNote extends OneDeposit {
  kept: true;
  reason: DepositSaveReason;
  message: string;
}

/** Whole baht as the screens write a deposit: "฿3,000"; "none" for 0. */
export const depositWordsOf = (amountThb: number): string => (amountThb > 0 ? bahtOfSatang(Math.round(amountThb) * 100) : "none");

/**
 * The words when the party's deposit moved while a form was open (the family
 * paid through the chat, or another screen changed it): said by the Save that
 * kept the stored deposit (`saved`), and by the BEO when it reads the deposit
 * again on its own.
 */
export const depositMovedWords = (amountThb: number, screen: "BEO" | "event" = "BEO", saved = false): string =>
  `The deposit changed while this ${screen} was open (now ${depositWordsOf(amountThb)}).${saved ? " Your other changes were saved." : ""}`;

// --- An approval that did not write the deposit it carried (SCRUM-843) ---------------------

/**
 * Why the AI Fill's "Approve and create" left the party's deposit as it was
 * stored, in the words its result reads after "Not written: the deposit — ".
 * The approval follows the Save's rule (server/lib/depositSaveGuard.ts): a
 * deposit that moved since the review was read stays, and so does one the
 * approval would lower below what the family paid through the chat
 * (`paidThroughChatThb`), or lower with nobody to ask.
 */
export function depositNotApprovedWords(reason: DepositSaveReason, staysThb: number, paidThroughChatThb = 0): string {
  const stays = depositWordsOf(staysThb);
  switch (reason) {
    case "moved":
      return `it changed while this review was open (now ${stays})`;
    case "unconfirmed":
      return `it was not lowered (it stays ${stays}): this page is out of date. Reload it, then run AI Fill again`;
    case "gateway":
      return `${depositWordsOf(paidThroughChatThb)} of it was paid through the chat, so the approval does not lower it below that (it stays ${stays}). A paid deposit is corrected in the BEO's Billing section (Deposit Paid)`;
    case "pos":
      return `a deposit is paid by payment link or taken at the POS, so the approval does not change it (it stays ${stays})`;
    default:
      return `it was not lowered (it stays ${stays}): the till could not be asked whether it was paid through the chat. Try again in a moment`;
  }
}
