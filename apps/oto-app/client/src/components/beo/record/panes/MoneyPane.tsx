import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { FileText, RefreshCw } from "lucide-react";
import { BEO_DEPOSIT_AT_THE_POS, BEO_DEPOSIT_AT_THE_POS_HEADING, BEO_DEPOSIT_AT_THE_POS_SHORT } from "@shared/beoDepositManager";
import { NO_CONVERSATION_WORDS, depositAmountOf, depositRequestProblem } from "@shared/partyDeposit";
import { bahtOfSatang } from "@shared/tillBilling";
import { depositRequestKey, tillBillingKey, usePressId } from "../../beo-till-billing";
import { PartHeading } from "../PartHeading";
import { useRecord } from "../RecordContext";
import { SendToFamilyWindow, type SendAsk, type SendOutcome } from "../SendToFamilyWindow";
import { moneyPaneOf, type MoneyPane as MoneyPaneWords, type PaneRead } from "../paneModel";
import { Chip, Note } from "../Tone";
import { Rule } from "./parts";

/**
 * SCRUM-1094 (B5; BUILD_PLAN.md 2.6, D31, D33, R4, boards/C-Money): the Money part, from the POS
 * and read-only. The HR app adds nothing up: the Deposit and Still to pay rows are the POS's
 * figures, the same the summary bar's two cells and the POS's party page show; the POS's own
 * breakdown folds open in place (D35: no "open it elsewhere"); the Quote PDF before the party is
 * settled; Refresh reads the POS again. The POS not answering is said, never ฿0.
 *
 * One action stays here, as today's routes take it: the payment link (SCRUM-825): its state in one
 * line, Resend and Cancel while it is open, and "Ask for another payment by link" (D33) for a
 * manager, once per press (the press's own id).
 *
 * SCRUM-1100 (H5; R4, D32 A): the managers' typed deposit (SCRUM-1034) was kept as ONE action until
 * the POS took a party's deposit. It does now ("Take a deposit" on the POS's party page, into the
 * cash drawer and End of Day), so the part says the board's words in its place and types nothing.
 * A deposit typed before stays the party's one deposit: the Deposit row still names it ("recorded in
 * the BEO", `depositSourceWordsOf`) and the POS still counts it in Still to pay.
 * The app's own invoice rows show read-only, only on a party that has them, "not the bill" (D31).
 *
 * On a phone money is not changed (D3, boards/C-Phone): the payment link stays (asking for a
 * payment is not changing the bill), and the deposit's words are the board's short ones. On the
 * read-only Party Details page (B7) the part shows the POS's figures and the link's state only: no
 * action.
 *
 * SCRUM-1116: each row's figure is a chip in the row's tone (paid green, owed amber; with no
 * figure a short state, "Asked ฿3,000", "Link expired"; with no figure at all the words, grey), the
 * POS's reason for no figure whole in a note box, the payment link's state a chip in its tone.
 */
export function MoneyPane() {
  const { eventId, beo, reads, canEdit, layout, mode } = useRecord();
  const phone = mode === "record" && layout === "phone";
  const details = mode === "details";
  const pane = moneyPaneOf(beo as PaneRead, reads.till, reads.deposit, reads.now);
  const [open, setOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const queryClient = useQueryClient();

  const readAgain = async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: tillBillingKey(eventId) }),
        queryClient.invalidateQueries({ queryKey: depositRequestKey(eventId) }),
      ]);
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <>
      <PartHeading part="money" aside="from the POS · read-only" />
      {phone ? (
        <p className="br-pane-sub" style={{ marginBottom: 8 }}>From the POS, read-only</p>
      ) : (
        <p className="br-intro">The POS holds the bill. These are its figures: nothing here is typed in or added up in the BEO.</p>
      )}
      <div className="br-block" data-testid="beo-record-money-rows">
        {pane.rows.map((r) => (
          <div key={r.id} className="br-rr3" data-testid={`beo-record-money-${r.id}`} data-tone={r.tone}>
            <span className="br-rl">{r.label}</span>
            <span className="br-dn">{r.amount || r.state ? r.words : <Chip tone={r.tone} wrap>{r.words}</Chip>}</span>
            <span className="br-dc" data-testid={`beo-record-money-${r.id}-amount`}>
              {r.amount ? <Chip tone={r.tone} amount>{r.amount}</Chip> : r.state ? <Chip tone={r.tone}>{r.state}</Chip> : ""}
            </span>
          </div>
        ))}
      </div>
      {pane.problem ? <Note tone="grey" testId="beo-record-money-problem">{pane.problem.detail}</Note> : null}
      <div className="br-actions">
        {pane.breakdown ? (
          <button type="button" className="br-tb" aria-expanded={open} onClick={() => setOpen((was) => !was)} data-testid="beo-record-money-breakdown-toggle">
            {open ? "Hide the POS breakdown" : "See the POS breakdown"}
          </button>
        ) : null}
        <button type="button" className="br-tb" onClick={() => void readAgain()} disabled={refreshing} data-testid="beo-record-money-refresh">
          <RefreshCw size={16} strokeWidth={1.75} aria-hidden="true" />
          <span>{refreshing ? "Reading the POS…" : "Refresh"}</span>
        </button>
        {pane.quotePdf ? (
          <a className="br-tb" href={`/api/events/${encodeURIComponent(eventId)}/beo/quote.pdf`} target="_blank" rel="noopener noreferrer" data-testid="beo-record-money-quote-pdf">
            <FileText size={16} strokeWidth={1.75} aria-hidden="true" />
            <span>Quote PDF</span>
          </a>
        ) : null}
      </div>
      {open && pane.breakdown ? <Breakdown pane={pane} /> : null}
      {pane.additional.length > 0 ? (
        <div className="br-block" data-testid="beo-record-money-additional">
          {pane.additional.map((bill) => (
            <div key={bill.id} className="br-rr3" data-testid="beo-record-money-additional-bill" data-state={bill.state}>
              <span className="br-rl">{bill.title}</span>
              <span style={{ minWidth: 0 }}>
                <span className="br-dn"><Chip tone={bill.chipTone}>{bill.words}</Chip></span>
                {bill.items ? <span className="br-mu" style={{ display: "block" }}>{bill.items}</span> : null}
              </span>
              <span className="br-dc">{bill.amount}</span>
            </div>
          ))}
        </div>
      ) : null}

      <Rule />
      <PaymentLink pane={pane} canEdit={canEdit && !details} eventId={eventId} onMoved={() => void readAgain()} />

      {details ? null : <Rule />}
      {/* SCRUM-1100 (H5, D32 A): a cash or bank deposit is taken at the POS; the BEO only shows it. */}
      {details ? null : (
        <div data-testid="beo-record-money-at-the-pos">
          <p className="br-lb" style={{ margin: 0 }}>{BEO_DEPOSIT_AT_THE_POS_HEADING}</p>
          <p className="br-said" data-testid="beo-record-money-at-the-pos-words">{phone ? BEO_DEPOSIT_AT_THE_POS_SHORT : BEO_DEPOSIT_AT_THE_POS}</p>
        </div>
      )}

      {pane.olderRows.length > 0 ? (
        <>
          <Rule />
          <div data-testid="beo-record-money-older-rows">
            <p className="br-lb" style={{ margin: 0 }}>Older invoice rows · not the bill</p>
            <p className="br-said">Kept from the app's own billing. What the party pays is the POS's, above.</p>
            <div role="list" className="br-bd">
              {pane.olderRows.map((r) => (
                <div key={r.id} role="listitem" className="br-bd-row" data-testid="beo-record-money-older-row">
                  <span className="br-bd-label">
                    {r.name} {r.count}
                    {r.price ? <span className="br-dish-note">{` · ${r.price}`}</span> : null}
                  </span>
                  <span />
                </div>
              ))}
            </div>
          </div>
        </>
      ) : null}
    </>
  );
}

/** The POS's breakdown, folded open in place: its lines, the bill, the deposit, what is still to pay. */
function Breakdown({ pane }: { pane: MoneyPaneWords }) {
  return (
    <div role="list" aria-label="The POS breakdown" className="br-bd" data-testid="beo-record-money-breakdown">
      {pane.receipt ? <p className="br-said" style={{ marginTop: 0 }} data-testid="beo-record-money-receipt">{pane.receipt}</p> : null}
      {(pane.breakdown ?? []).map((r) => (
        <div key={r.id} role="listitem" className={`br-bd-row${r.rule ? " br-rule-top" : ""}${r.strong ? " br-strong" : ""}`} data-testid="beo-record-money-breakdown-row">
          <span className="br-bd-label">
            {r.label}
            {r.note ? <span className="br-dish-note" style={{ fontWeight: 400 }}>{` · ${r.note}`}</span> : null}
          </span>
          <span className="br-bd-amount">{r.amount}</span>
        </div>
      ))}
    </div>
  );
}

/**
 * The payment link (SCRUM-825, D33): its state in today's words; a manager resends or cancels an
 * open one, or asks for a payment by link when none is open. Each press carries its own id, kept
 * while the answer may have been lost, so a retry is the same press and is never made twice.
 *
 * SCRUM-1116: nothing is sent on one click. The amount is typed first, as before, and Continue
 * opens the window that shows who receives it and the exact words (the link marked, since it is
 * made on Send); Resend opens it with the words as they go again; Cancel the request asks
 * "Cancel the request for ฿3,000? The link stops working." with what the family is told. Only the
 * window's Send makes the press (`SendToFamilyWindow`).
 */
function PaymentLink({ pane, canEdit, eventId, onMoved }: { pane: MoneyPaneWords; canEdit: boolean; eventId: string; onMoved: () => void }) {
  // C4: a link the family is sent works from the saved BEO ("Save first?" while a window holds changes).
  const { beforeOutside } = useRecord();
  const press = usePressId();
  const [sending, setSending] = useState<{ what: "ask" | "resend" | "cancel"; ask: SendAsk } | null>(null);
  const busy = sending?.what ?? null;
  const [asking, setAsking] = useState(false);
  const [amount, setAmount] = useState("");
  const [refused, setRefused] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);

  const base = `/api/events/${encodeURIComponent(eventId)}/beo/deposit-request`;
  // "Save first?" is asked before the window opens; Cancel the request sends no link and is not asked.
  const open = async (what: "ask" | "resend" | "cancel", ask: SendAsk) => {
    if (what !== "cancel" && !(await beforeOutside({ kind: "send", what: "The payment link" }))) return;
    setRefused(null);
    setSaid(null);
    setSending({ what, ask });
  };
  const answered = (what: "ask" | "resend" | "cancel", outcome: SendOutcome) => {
    if (outcome.ok) {
      setSaid(what === "ask" ? "The payment link is in the family's chat." : what === "resend" ? "The link was posted again in the family's chat." : "The request was cancelled.");
      setAsking(false);
    } else {
      setRefused(outcome.words);
    }
    // A refusal can mean the request moved on the platform (paid, closed, its party removed): read it again.
    onMoved();
  };
  const ask = () => {
    const baht = depositAmountOf(amount);
    const problem = depositRequestProblem(baht);
    if (problem || baht === null) {
      setRefused(problem ?? "Type the deposit to ask for, in baht.");
      return;
    }
    void open("ask", { previewPath: `${base}/preview?amount=${baht}`, sendPath: base, body: { amount: baht }, fallback: "The payment link was not asked for." });
  };

  const link = pane.link;
  return (
    <div data-testid="beo-record-money-link">
      <p className="br-lb" style={{ margin: 0 }}>Payment by link</p>
      {pane.linkProblem ? (
        <p className="br-said">{pane.linkProblem.headline}: {pane.linkProblem.detail}</p>
      ) : link ? (
        <div className="br-block" style={{ marginTop: 8 }} data-testid="beo-record-money-link-state" data-tone={link.tone}>
          <div className="br-val"><Chip tone={link.chipTone} wrap>{link.headline}</Chip></div>
          <div className="br-mu">{link.detail}</div>
          {link.simulator ? <div className="br-mu">Simulator test deposit: no real bank money has been received.</div> : null}
        </div>
      ) : (
        <p className="br-said">No payment link asked for yet.</p>
      )}
      {pane.asked && !link?.open ? <Note tone="amber">The BEO asks a <strong>{bahtOfSatang(pane.asked * 100)}</strong> deposit. No payment link has been sent for it yet.</Note> : null}
      {pane.noChat ? <p className="br-said" data-testid="beo-record-money-no-chat">{NO_CONVERSATION_WORDS}</p> : null}
      {canEdit && !pane.linkProblem ? (
        link?.open ? (
          <div className="br-actions">
            <button
              type="button"
              className="br-tb"
              disabled={busy !== null}
              onClick={() => void open("resend", { previewPath: `${base}/${link.id}/resend/preview`, sendPath: `${base}/${link.id}/resend`, fallback: "The link was not resent." })}
              data-testid="beo-record-money-link-resend"
            >
              Resend
            </button>
            <button
              type="button"
              className="br-tb"
              disabled={busy !== null}
              onClick={() => void open("cancel", { previewPath: `${base}/${link.id}/cancel/preview`, sendPath: `${base}/${link.id}/cancel`, fallback: "The request was not cancelled." })}
              data-testid="beo-record-money-link-cancel"
            >
              Cancel the request
            </button>
          </div>
        ) : asking ? (
          <div className="br-inline" data-testid="beo-record-money-ask-form">
            <label className="br-lb" htmlFor="beo-record-ask-amount">Amount ฿</label>
            <input
              id="beo-record-ask-amount"
              className="br-in br-money-in"
              inputMode="numeric"
              value={amount}
              placeholder={pane.asked ? String(pane.asked) : "3000"}
              onChange={(e) => setAmount(e.target.value)}
              disabled={busy !== null}
              data-testid="beo-record-money-ask-amount"
            />
            <button type="button" className="br-ob" onClick={ask} disabled={busy !== null || pane.noChat} data-testid="beo-record-money-ask-send">
              Continue
            </button>
            <button type="button" className="br-qb" onClick={() => { setAsking(false); setRefused(null); }} disabled={busy !== null}>Cancel</button>
          </div>
        ) : (
          <div className="br-actions">
            <button
              type="button"
              className="br-tb"
              disabled={pane.noChat}
              onClick={() => { setAsking(true); setAmount(pane.asked ? String(pane.asked) : ""); setRefused(null); setSaid(null); }}
              data-testid="beo-record-money-ask"
            >
              {pane.askLabel}
            </button>
            <span className="br-mu">Managers only. The assistant posts the link in the family's chat.</span>
          </div>
        )
      ) : null}
      {refused ? <p role="alert" className="br-refused" data-testid="beo-record-money-link-refused">{refused}</p> : null}
      {said && !refused ? <p className="br-said" data-testid="beo-record-money-link-said">{said}</p> : null}
      <SendToFamilyWindow
        ask={sending?.ask ?? null}
        press={press}
        onClose={() => setSending(null)}
        onAnswered={(outcome) => { if (sending) answered(sending.what, outcome); }}
      />
    </div>
  );
}
