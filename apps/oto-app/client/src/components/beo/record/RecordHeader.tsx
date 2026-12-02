import { Fragment } from "react";
import * as DropdownMenuPrimitive from "@radix-ui/react-dropdown-menu";
import { MoreHorizontal, Printer, X } from "lucide-react";
import type { RecordHeaderWords } from "./recordModel";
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
            <StatusWords words={words} dirty={dirty} withKind />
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
export function StatusWords({ words, dirty, withKind }: { words: RecordHeaderWords; dirty: boolean; withKind: boolean }) {
  const kind = withKind ? words.kind : null;
  const before = !!kind || !!words.state || words.rest.length > 0;
  return (
    <>
      {kind}
      {kind && words.state ? " " : null}
      {words.state ? <Chip tone={words.state.tone} testId="beo-record-state">{words.state.words}</Chip> : null}
      {/* A chip that leads the line (a phone) parts itself from the words after it: no dot. */}
      {words.rest.length ? `${kind ? " · " : words.state ? " " : ""}${words.rest.join(" · ")}` : null}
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
