import { Fragment, useContext, useState, type ReactNode } from "react";
import * as DropdownMenuPrimitive from "@radix-ui/react-dropdown-menu";
import { MoreHorizontal, Printer, X } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import {
  GUEST_ORDERS_PAID_BY_QUESTION,
  GUEST_ORDERS_PAID_BY_VALUES,
  GUEST_ORDERS_PAID_BY_WORDS,
  guestOrdersPaidByLineOf,
  type GuestOrdersPaidBy,
} from "@shared/partyBookingLabel";
import type { RecordHeaderWords } from "./recordModel";
import { RecordContext } from "./RecordContext";
import { Chip } from "./Tone";

/** One item of the More menu; `group` splits them by a rule (MINIMAL_BRIEF.md 2.7). */
export interface MoreItem {
  id: string;
  label: string;
  group: number;
  onSelect: () => void;
}

/**
 * SCRUM-1094 (B2; BUILD_PLAN.md 4.2, MINIMAL_BRIEF.md 2.7): the record's header. Line 1: the
 * party's name (Prompt 600) and when it is; line 2: "Birthday party · Confirmed · Booked from
 * the inbox, 22 Nov · Saved 15:42". Right: Print (the Staff BEO), More, ×. No Save here: the
 * edit windows save.
 */
export function RecordHeader({
  words,
  dirty,
  moreItems,
  onPrint,
  onClose,
}: {
  words: RecordHeaderWords | null;
  /** A window's draft is not saved: the status line ends "Unsaved changes" after the accent dot. */
  dirty: boolean;
  moreItems: readonly MoreItem[];
  onPrint: (() => void) | null;
  onClose: () => void;
}) {
  return (
    <header className="br-header">
      <div className="br-header-text">
        {words ? (
          <div className="br-header-line1">
            <h1 className="br-title" data-testid="beo-record-title">{words.title}</h1>
            <span className="br-header-when" data-testid="beo-record-when">{words.when}</span>
          </div>
        ) : null}
        {words ? (
          <p className="br-status" data-testid="beo-record-status">
            <StatusWords words={words} dirty={dirty} withKind control={<GuestOrdersPaidByControl rest={words.rest} />} />
          </p>
        ) : null}
      </div>
      <div className="br-header-actions">
        {onPrint ? (
          <button type="button" className="br-qb" style={{ padding: "0 12px" }} onClick={onPrint} aria-label="Print the Staff BEO" data-testid="beo-record-print">
            <Printer size={20} strokeWidth={1.75} aria-hidden="true" className="br-icon" />
            <span className="br-print-words">Print</span>
          </button>
        ) : null}
        <MoreMenu items={moreItems} />
        <button type="button" className="br-ib" onClick={onClose} aria-label="Close the BEO and go back to the calendar" data-testid="beo-record-close">
          <X size={20} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}

/**
 * Line 2's words: the kind of party, the party's status as a chip in its tone beside it (SCRUM-1116:
 * "Birthday party [Confirmed] · Booked from the inbox, 22 Nov · Saved 15:42"), then the save
 * state. A phone leaves the kind out (C-Phone).
 */
export function StatusWords({
  words,
  dirty,
  withKind,
  control,
}: {
  words: RecordHeaderWords;
  dirty: boolean;
  withKind: boolean;
  /** SCRUM-1218: the guest-orders line drawn as a manager's control (GuestOrdersPaidByControl), in its place. */
  control?: ReactNode;
}) {
  const kind = withKind ? words.kind : null;
  const before = !!kind || !!words.state || words.rest.length > 0;
  const lead = kind ? " · " : words.state ? " " : "";
  const controlled = useGuestOrdersLineAt(words.rest, control);
  return (
    <>
      {kind}
      {kind && words.state ? " " : null}
      {words.state ? <Chip tone={words.state.tone} testId="beo-record-state">{words.state.words}</Chip> : null}
      {/* A chip that leads the line (a phone) parts itself from the words after it: no dot. */}
      {words.rest.length === 0 ? null : controlled < 0 ? (
        `${lead}${words.rest.join(" · ")}`
      ) : (
        <>
          {`${lead}${words.rest.slice(0, controlled).map((said) => `${said} · `).join("")}`}
          {control}
          {words.rest.slice(controlled + 1).map((said) => ` · ${said}`).join("")}
        </>
      )}
      {dirty ? (
        <>
          {before ? " · " : ""}
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontWeight: 600 }}>
            <span className="br-dot" aria-hidden="true" />
            Unsaved changes
          </span>
        </>
      ) : words.saved ? (
        <>
          {before ? " · " : ""}
          <span className="br-saved">{words.saved}</span>
        </>
      ) : null}
    </>
  );
}

/**
 * Where the guest-orders line stands in the status line when a manager may change it there; -1
 * draws the line as words (no control given, a person who does not change BEOs, the Party Details
 * page, a phone, or a party with no answer).
 */
function useGuestOrdersLineAt(rest: readonly string[], control: ReactNode): number {
  const record = useContext(RecordContext);
  if (!control || !record || !record.canEdit || record.mode === "details" || record.layout === "phone") return -1;
  const line = guestOrdersPaidByLineOf(typeof record.beo.guestOrdersPaidBy === "string" ? record.beo.guestOrdersPaidBy : null);
  return line ? rest.indexOf(line) : -1;
}

/**
 * SCRUM-1218 (owner ruling 10 Dec: the till no longer asks; a booking is stored "The host (on the
 * party bill)" until a manager changes it here): the status line's "Who pays for what guests order
 * during the party? …" as a manager's control. A tap asks the question with the POS's own two
 * answers; a new answer is saved through the Event part (PUT /api/events/:eventId/beo/parts/event:
 * managers only, the part's version, its logbook row). The POS reads the answer at each guest's order.
 */
function GuestOrdersPaidByControl({ rest }: { rest: readonly string[] }) {
  const record = useContext(RecordContext);
  const [saving, setSaving] = useState(false);
  const now = record && typeof record.beo.guestOrdersPaidBy === "string" ? record.beo.guestOrdersPaidBy : null;
  const line = guestOrdersPaidByLineOf(now);
  if (!record || !line || !rest.includes(line)) return null;
  const { eventId, beo, ask, refresh, toast } = record;
  const change = async () => {
    if (saving) return;
    const answer = await ask({
      title: GUEST_ORDERS_PAID_BY_QUESTION,
      words: `Now: ${GUEST_ORDERS_PAID_BY_WORDS[now as GuestOrdersPaidBy]}. The POS puts each guest's order on the bill chosen here, from the next order; orders already rung up stay where they are.`,
      answers: [
        { id: "cancel", label: "Cancel" },
        ...GUEST_ORDERS_PAID_BY_VALUES.map((value) => ({ id: value, label: GUEST_ORDERS_PAID_BY_WORDS[value], primary: value !== now })),
      ],
    });
    if (answer === null || answer === "cancel" || answer === now) return;
    setSaving(true);
    try {
      await apiRequest("PUT", `/api/events/${encodeURIComponent(eventId)}/beo/parts/event`, {
        version: beo.partVersions?.event,
        event: { guestOrdersPaidBy: answer },
      });
      await refresh();
      toast(`Saved. ${GUEST_ORDERS_PAID_BY_WORDS[answer as GuestOrdersPaidBy]}.`);
    } catch (err) {
      toast(err instanceof Error && err.message.trim() ? err.message.trim() : "Who pays for guests' orders was not saved. Try again.");
      await refresh();
    } finally {
      setSaving(false);
    }
  };
  return (
    <button
      type="button"
      onClick={() => void change()}
      disabled={saving}
      aria-label={`${line} Change who pays for guests' orders`}
      data-testid="beo-record-guest-orders"
      style={{ display: "inline", padding: 0, border: 0, background: "transparent", font: "inherit", color: "var(--br-accent-text)", textDecoration: "underline dotted", textUnderlineOffset: 3, cursor: "pointer" }}
    >
      {line}
    </button>
  );
}

/** The More menu (MINIMAL_BRIEF.md 2.7): its items in groups split by a rule; nothing when there are none. */
export function MoreMenu({ items }: { items: readonly MoreItem[] }) {
  if (items.length === 0) return null;
  const groups = [...new Set(items.map((item) => item.group))].sort((a, b) => a - b);
  return (
    <DropdownMenuPrimitive.Root modal={false}>
      <DropdownMenuPrimitive.Trigger asChild>
        <button type="button" className="br-ib" aria-label="More" data-testid="beo-record-more">
          <MoreHorizontal size={20} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </DropdownMenuPrimitive.Trigger>
      <DropdownMenuPrimitive.Portal>
        <DropdownMenuPrimitive.Content className="beo-rec-pop" align="end" sideOffset={8} aria-label="More" data-testid="beo-record-more-menu">
          {groups.map((group, index) => (
            <Fragment key={group}>
              {index > 0 ? <DropdownMenuPrimitive.Separator className="br-sep" /> : null}
              {items
                .filter((item) => item.group === group)
                .map((item) => (
                  <DropdownMenuPrimitive.Item key={item.id} className="br-mi" onSelect={item.onSelect} data-testid={`beo-record-more-${item.id}`}>
                    {item.label}
                  </DropdownMenuPrimitive.Item>
                ))}
            </Fragment>
          ))}
        </DropdownMenuPrimitive.Content>
      </DropdownMenuPrimitive.Portal>
    </DropdownMenuPrimitive.Root>
  );
}
