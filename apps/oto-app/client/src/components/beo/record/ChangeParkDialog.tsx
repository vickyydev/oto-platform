import { useEffect, useState } from "react";
import * as AlertDialogPrimitive from "@radix-ui/react-alert-dialog";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";

/**
 * SCRUM-1095 (BEO redesign story C; BUILD_PLAN.md R8, MINIMAL_BRIEF.md 2.7 "Change park · OTO
 * Central Floresta", PART_ROUTES.md 14.4): CHANGE PARK, from the record's More.
 *
 * Today's editor changes a party's park with its park picker, at once (`PATCH
 * /api/admin/events/:id` with `branchId`, `beo-event-editor.tsx`); the record does the same through
 * a small question: the parks the person may open (`GET /api/branches`, which answers a manager's
 * assigned parks only, SCRUM-1115), without the parks the platform has archived (SCRUM-749), and
 * one coral "Move the party". The server keeps its own rule (a park of the party's park group the
 * person may open, else refused in words). No part route writes the park (PART_ROUTES.md 4).
 */

interface ParkRead {
  id: string;
  name?: string | null;
  archived?: boolean | null;
}

export function ChangeParkDialog({
  open,
  eventId,
  branchId,
  onCancel,
  onMoved,
}: {
  open: boolean;
  eventId: string;
  /** The party's park now. */
  branchId: string | null;
  onCancel: () => void;
  /** The party moved: the park's name, for the words after. */
  onMoved: (parkName: string) => void;
}) {
  const parks = useQuery<ParkRead[]>({ queryKey: ["/api/branches"], enabled: open, staleTime: 60_000 });
  const [to, setTo] = useState(branchId ?? "");
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  useEffect(() => {
    if (open) {
      setTo(branchId ?? "");
      setRefused(null);
    }
  }, [open, branchId]);

  const choices = (parks.data ?? []).filter((p) => !p.archived || p.id === branchId);
  const others = choices.filter((p) => p.id !== branchId);
  const move = async () => {
    if (!to || to === branchId) return;
    setBusy(true);
    setRefused(null);
    try {
      await apiRequest("PATCH", `/api/admin/events/${encodeURIComponent(eventId)}`, { branchId: to });
      onMoved(choices.find((p) => p.id === to)?.name ?? "the park you chose");
    } catch (err) {
      setRefused(err instanceof Error && err.message.trim() ? err.message.trim() : "The party was not moved. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AlertDialogPrimitive.Root open={open} onOpenChange={(next) => { if (!next && !busy) onCancel(); }}>
      <AlertDialogPrimitive.Portal>
        <AlertDialogPrimitive.Overlay className="beo-rec-dialog-scrim" />
        <AlertDialogPrimitive.Content className="beo-rec br-ask" data-testid="beo-record-change-park">
          <AlertDialogPrimitive.Title className="br-h2" style={{ flex: "none" }}>Change park</AlertDialogPrimitive.Title>
          <AlertDialogPrimitive.Description className="br-body" style={{ margin: "8px 0 0", color: "var(--br-ink-2)" }}>
            The party moves to that park's calendar. Check its room after the move: each park has its own rooms.
          </AlertDialogPrimitive.Description>
          <div className="br-fld" style={{ marginTop: 24 }}>
            <label className="br-lb" htmlFor="beo-record-park">Park</label>
            {parks.isLoading ? (
              <p className="br-mu" style={{ margin: 0 }}>Reading the parks…</p>
            ) : others.length === 0 ? (
              <p className="br-mu" style={{ margin: 0 }} data-testid="beo-record-change-park-none">There is no other park you can move this party to.</p>
            ) : (
              <span className="br-pick">
                <select id="beo-record-park" className="br-in" value={to} onChange={(e) => setTo(e.target.value)} disabled={busy} data-testid="beo-record-change-park-pick">
                  {choices.map((p) => (
                    <option key={p.id} value={p.id}>{p.name ?? "Park"}{p.id === branchId ? " (now)" : ""}</option>
                  ))}
                </select>
                <ChevronDown size={16} strokeWidth={1.75} aria-hidden="true" className="br-pick-icon" />
              </span>
            )}
          </div>
          {refused ? <p role="alert" className="br-refused" data-testid="beo-record-change-park-refused">{refused}</p> : null}
          <div className="br-ask-actions">
            <AlertDialogPrimitive.Cancel asChild>
              <button type="button" className="br-qb" disabled={busy} data-testid="beo-record-change-park-cancel">Cancel</button>
            </AlertDialogPrimitive.Cancel>
            <button type="button" className="br-pb" onClick={() => void move()} disabled={busy || !to || to === branchId} data-testid="beo-record-change-park-move">
              {busy ? "Moving…" : "Move the party"}
            </button>
          </div>
        </AlertDialogPrimitive.Content>
      </AlertDialogPrimitive.Portal>
    </AlertDialogPrimitive.Root>
  );
}
