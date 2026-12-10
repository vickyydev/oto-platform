import { useContext, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ShieldQuestion } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { AuthContext } from "@/hooks/use-auth";
import { apiRequest, queryClient } from "@/lib/queryClient";

/**
 * SCRUM-1200 — a manager's approval asked from the POS, decided here
 * (contract `docs/progress/plans/birthday-pos-booking/CONTRACT.md` 4.5).
 *
 * Mounted beside the bell (inside `NotificationPanel`, which every layout
 * mounts), for managers only. It reads the pending requests at the manager's
 * branches on the bell's own interval and opens for the oldest one not put
 * aside in this browser session: what is asked, the reason, who asked, and
 * Approve or Refuse with an optional note. "Later" puts it aside; the bell
 * row opens it again. When another manager decides first, the request leaves
 * the pending list and the popup closes on the next look.
 */

export interface ApprovalRequestItem {
  id: string;
  coreBranchId: string | null;
  requestType: string;
  reason: string;
  subject: { type: string; id: string | null; label: string };
  payload: Record<string, unknown>;
  status: "pending" | "approved" | "refused";
  requestedByName: string;
  decidedByName: string | null;
  decisionNote: string | null;
  decidedAt: string | null;
  createdAt: string;
}

const PENDING_KEY = ["/api/approval-requests/pending"] as const;
const MANAGER_ROLES = new Set(["global_admin", "operator_admin", "admin", "manager"]);
const DISMISSED_STORE = "oto.approvalRequests.later";

const TYPE_WORDS: Record<string, string> = {
  party_fourth_at_time: "A fourth party at the same time",
  party_cancel_deposit: "A cancelled booking's deposit",
};

function readDismissed(): string[] {
  try {
    const raw = window.sessionStorage.getItem(DISMISSED_STORE);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

function writeDismissed(ids: string[]) {
  try {
    window.sessionStorage.setItem(DISMISSED_STORE, JSON.stringify(ids.slice(-100)));
  } catch {
    /* A private window keeps it for this page only. */
  }
}

/** Whether the signed-in person decides approval requests: a manager or an admin with full access. */
export function useIsApprovalManager(): boolean {
  const auth = useContext(AuthContext);
  const user = auth?.user as { role?: string; isActive?: boolean; accessMode?: string } | null | undefined;
  return !!user && user.isActive !== false && (user.accessMode ?? "full") === "full" && MANAGER_ROLES.has(user.role ?? "");
}

export function ApprovalRequestPopup({
  requestedId,
  onRequestedHandled,
}: {
  /** A request the bell asked to open, or null. */
  requestedId: string | null;
  onRequestedHandled: () => void;
}) {
  const isManager = useIsApprovalManager();
  const { data } = useQuery<{ requests: ApprovalRequestItem[] }>({
    queryKey: PENDING_KEY,
    enabled: isManager,
    refetchInterval: 30000,
  });
  const [dismissed, setDismissed] = useState<string[]>(() => readDismissed());
  const [note, setNote] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  const pending = data?.requests ?? [];
  const asked = requestedId ? pending.find((r) => r.id === requestedId) ?? null : null;
  // The list is newest first: the oldest one waiting is the last not put aside.
  const next = useMemo(() => [...pending].reverse().find((r) => !dismissed.includes(r.id)) ?? null, [pending, dismissed]);
  const shown = asked ?? (requestedId ? null : next);

  // A bell row for a request no longer waiting: say so once, then let the bell go.
  useEffect(() => {
    if (!requestedId || !data) return;
    if (!pending.some((r) => r.id === requestedId)) {
      setNotice("This request is no longer waiting: a manager has already decided it.");
      onRequestedHandled();
    }
  }, [requestedId, data, pending, onRequestedHandled]);

  /** A decided request leaves this browser's list at once, before the next look confirms it. */
  const dropFromPending = (id: string) =>
    queryClient.setQueryData<{ requests: ApprovalRequestItem[] }>(PENDING_KEY, (old) =>
      old ? { requests: old.requests.filter((r) => r.id !== id) } : old,
    );

  const decide = useMutation({
    mutationFn: async ({ id, decision }: { id: string; decision: "approve" | "refuse" }) => {
      const trimmed = note.trim();
      const res = await apiRequest("POST", `/api/approval-requests/${id}/decision`, {
        decision,
        ...(trimmed ? { note: trimmed } : {}),
      });
      return (await res.json()) as { request: ApprovalRequestItem };
    },
    onSuccess: (_answer, { id }) => {
      dropFromPending(id);
      if (requestedId) onRequestedHandled();
      void queryClient.invalidateQueries({ queryKey: PENDING_KEY });
      void queryClient.invalidateQueries({
        predicate: (q) => typeof q.queryKey[0] === "string" && (q.queryKey[0] as string).startsWith("/api/notifications"),
      });
    },
    onError: (error: Error & { status?: number }, { id }) => {
      if (error.status === 409 || error.status === 404) {
        dropFromPending(id);
        setNotice(error.message || "Another manager has already decided this request.");
        if (requestedId) onRequestedHandled();
        void queryClient.invalidateQueries({ queryKey: PENDING_KEY });
      }
    },
  });

  useEffect(() => {
    setNote("");
    decide.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a fresh form for each request shown.
  }, [shown?.id]);

  function later() {
    if (!shown) return;
    const ids = dismissed.includes(shown.id) ? dismissed : [...dismissed, shown.id];
    setDismissed(ids);
    writeDismissed(ids);
    if (requestedId) onRequestedHandled();
  }

  if (!isManager) return null;

  if (notice && !shown) {
    return (
      <Dialog open onOpenChange={(open) => !open && setNotice(null)}>
        <DialogContent className="sm:max-w-md" data-testid="approval-request-notice">
          <DialogHeader>
            <DialogTitle>Approval request</DialogTitle>
            <DialogDescription>{notice}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button onClick={() => setNotice(null)}>OK</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }
  if (!shown) return null;

  const words = TYPE_WORDS[shown.requestType] ?? "Approval needed";
  return (
    <Dialog open onOpenChange={(open) => !open && !decide.isPending && later()}>
      <DialogContent className="sm:max-w-md" data-testid="approval-request-popup">
        <DialogHeader>
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-full bg-amber-100 dark:bg-amber-500/20 flex items-center justify-center">
              <ShieldQuestion className="h-4 w-4 text-amber-600 dark:text-amber-400" />
            </div>
            <DialogTitle>Approval needed</DialogTitle>
          </div>
          <DialogDescription>{words}. The till is waiting for your answer.</DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 text-sm">
          <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 dark:border-amber-500/30 dark:bg-amber-500/10">
            <p className="font-medium" data-testid="approval-request-subject">{shown.subject.label}</p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Reason</p>
            <p className="mt-0.5 whitespace-pre-wrap break-words" data-testid="approval-request-reason">{shown.reason}</p>
          </div>
          <p className="text-xs text-muted-foreground">
            Asked by <span className="font-medium text-foreground">{shown.requestedByName}</span>{" "}
            {formatDistanceToNow(new Date(shown.createdAt), { addSuffix: true })}
          </p>
          <label className="grid gap-1">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Note for the till (optional)</span>
            <Textarea
              value={note}
              maxLength={1000}
              rows={2}
              onChange={(e) => setNote(e.target.value)}
              data-testid="approval-request-note"
            />
          </label>
          {decide.error && (
            <p role="alert" className="text-sm text-destructive">{decide.error.message}</p>
          )}
          {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="ghost" disabled={decide.isPending} onClick={later} data-testid="approval-request-later">
            Later
          </Button>
          <Button
            variant="outline"
            className="border-red-200 text-red-700 hover:bg-red-50 dark:border-red-500/40 dark:text-red-400"
            disabled={decide.isPending}
            onClick={() => decide.mutate({ id: shown.id, decision: "refuse" })}
            data-testid="approval-request-refuse"
          >
            Refuse
          </Button>
          <Button
            className="bg-emerald-600 text-white hover:bg-emerald-700"
            disabled={decide.isPending}
            onClick={() => decide.mutate({ id: shown.id, decision: "approve" })}
            data-testid="approval-request-approve"
          >
            Approve
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
