import { useCallback, useEffect, useRef, useState } from "react";
import { beoEventIdFrom, withBeoParam, withoutBeoParam } from "@/lib/beo-deep-link";

/**
 * SCRUM-1094 (B1; BUILD_PLAN.md 4.1): THE RECORD'S ADDRESS AND HISTORY.
 *
 *   - `?beo=<id>` stays in the address while the record is open, so a reload opens the same
 *     party again (the Events page reads it on arrival);
 *   - opening from the page (a card, the calendar preview, Edit Event's "Edit BEO") adds ONE
 *     history entry; the browser's Back then closes the record, as × and Esc do;
 *   - closing takes that entry back (`history.back()`), or, for a record the page found in the
 *     address on arrival, takes the parameter off in place, so Back never reopens it;
 *   - while a window holds unsaved changes (story C), Back puts the address back and the record
 *     asks the leave question (`setGuard`).
 */
export interface BeoRecordRoute {
  /** The party whose record is open, or null. */
  eventId: string | null;
  /** Open a party's record from the page: one history entry with `?beo=<id>`. */
  open: (eventId: string) => void;
  /** Open the record the address already names (arrival, a reload, Forward): no new entry. */
  adopt: (eventId: string) => void;
  /** Close it: the entry it added is taken back, else the parameter taken off in place. */
  close: () => void;
  /**
   * The record's guard for the browser's Back: true when it may close now; false when it holds
   * unsaved changes (it then asks the leave question, and the address is put back).
   */
  setGuard: (guard: (() => boolean) | null) => void;
}

export function useBeoRecordRoute({ onAddressNames }: { onAddressNames?: (eventId: string) => void } = {}): BeoRecordRoute {
  const [eventId, setEventId] = useState<string | null>(null);
  const current = useRef<string | null>(null);
  current.current = eventId;
  /** Whether the open record added the history entry it stands on. */
  const pushed = useRef(false);
  const guard = useRef<(() => boolean) | null>(null);
  const arrive = useRef(onAddressNames);
  arrive.current = onAddressNames;

  const open = useCallback((id: string) => {
    const { pathname, search } = window.location;
    if (beoEventIdFrom(search) === id) {
      pushed.current = false;
    } else {
      window.history.pushState(window.history.state, "", withBeoParam(pathname, search, id));
      pushed.current = true;
    }
    current.current = id;
    setEventId(id);
  }, []);

  const adopt = useCallback((id: string) => {
    pushed.current = false;
    current.current = id;
    setEventId(id);
  }, []);

  const close = useCallback(() => {
    if (!current.current) return;
    current.current = null;
    setEventId(null);
    if (pushed.current) {
      pushed.current = false;
      window.history.back();
      return;
    }
    const { pathname, search } = window.location;
    if (beoEventIdFrom(search)) window.history.replaceState(window.history.state, "", withoutBeoParam(pathname, search));
  }, []);

  const setGuard = useCallback((next: (() => boolean) | null) => {
    guard.current = next;
  }, []);

  useEffect(() => {
    const onPop = () => {
      const open = current.current;
      const named = beoEventIdFrom(window.location.search);
      if (open) {
        if (named === open) return;
        if (guard.current && !guard.current()) {
          // Unsaved changes: the address names the party again; the record asks first.
          window.history.pushState(window.history.state, "", withBeoParam(window.location.pathname, window.location.search, open));
          pushed.current = true;
          return;
        }
        pushed.current = false;
        current.current = null;
        setEventId(null);
        if (named) arrive.current?.(named);
        return;
      }
      // Forward (or a link pressed in history) to an address that names a party: arrive at it.
      if (named) arrive.current?.(named);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  return { eventId, open, adopt, close, setGuard };
}
