import { useEffect, useSyncExternalStore } from "react";
import { usePressId } from "../beo-till-billing";
import { SendToFamilyWindow, type SendAsk, type SendOutcome } from "./SendToFamilyWindow";

/**
 * SCRUM-1116 — NOTHING REACHES A FAMILY ON ONE CLICK, from inside an edit window too: the record's
 * one send window for a press made in a window that may close before the family is asked (the Food
 * & Drinks window's "Send the menu link": with changes, "Save first?" saves and closes the window).
 * The window asks `openFamilySend`; the record keeps this host mounted (`BeoRecord.tsx`), so the
 * send window (who receives it, the exact words, Send and Cancel) stays when the edit window goes.
 * Only its Send makes the press, once.
 */

interface FamilySend {
  ask: SendAsk;
  onAnswered: (outcome: SendOutcome) => void;
}

let current: FamilySend | null = null;
const listeners = new Set<() => void>();
const changed = () => {
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Open the record's send window for this press; the answer comes back to `onAnswered`. */
export function openFamilySend(ask: SendAsk, onAnswered: (outcome: SendOutcome) => void): void {
  current = { ask, onAnswered };
  changed();
}

/** Mounted once by the record, beside its edit windows. */
export function FamilySendHost() {
  const send = useSyncExternalStore(subscribe, () => current, () => null);
  const press = usePressId();
  // A record closed with the window open leaves nothing behind for the next record.
  useEffect(
    () => () => {
      current = null;
    },
    [],
  );
  return (
    <SendToFamilyWindow
      ask={send?.ask ?? null}
      press={press}
      onClose={() => {
        current = null;
        changed();
      }}
      onAnswered={(outcome) => send?.onAnswered(outcome)}
    />
  );
}
