import { useEffect, useRef, useState } from 'react';
import { Check, Loader2, ShieldQuestion, X } from 'lucide-react';
import type { ApprovalRequest } from '@oto/shared';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { readApprovalRequest, sendApprovalRequest } from '@/api/approvals';

export interface ApprovalRequestDialogProps {
  open: boolean;
  branchId: string;
  requestType: 'party_fourth_at_time' | 'party_cancel_deposit';
  subject: { type: 'party_slot' | 'party'; id?: string | null; label: string };
  payload: Record<string, unknown>;
  /** What the staff member reads above the reason box. */
  explanation: string;
  /** SCRUM-1200 — the reason already typed for this request elsewhere, put in the box to start with. */
  initialReason?: string;
  onApproved: (requestId: string) => void;
  onRefused: (note: string | null) => void;
  onClose: () => void;
}

/** How often the dialog asks what came of a request while it waits. */
export const APPROVAL_POLL_MS = 5_000;

/**
 * One request's state on this till: the id minted when the dialog first opened
 * for it, the reason as sent, and the latest answer. Kept outside the dialog
 * (and in this tab's session storage) under the request's own key — branch,
 * kind, what is asked — so closing the dialog and opening it again for the same
 * thing picks the same request up instead of asking the managers twice.
 */
interface Kept {
  id: string;
  reason: string;
  sent: boolean;
  request: ApprovalRequest | null;
}

const STORE = 'oto.pos.approvalRequests';
const kept = new Map<string, Kept>();

function keyOf(p: Pick<ApprovalRequestDialogProps, 'branchId' | 'requestType' | 'subject' | 'payload'>): string {
  const payload = Object.keys(p.payload)
    .sort()
    .map((k) => [k, p.payload[k]]);
  return JSON.stringify([p.branchId, p.requestType, p.subject.type, p.subject.id ?? null, p.subject.label, payload]);
}

function load(key: string): Kept | null {
  const inMemory = kept.get(key);
  if (inMemory) return inMemory;
  try {
    const all = JSON.parse(window.sessionStorage.getItem(STORE) ?? '{}') as Record<string, Kept>;
    const found = all[key];
    if (found && typeof found.id === 'string') {
      kept.set(key, found);
      return found;
    }
  } catch {
    /* Storage unavailable: this page's memory still keeps it. */
  }
  return null;
}

function save(key: string, value: Kept | null) {
  if (value) kept.set(key, value);
  else kept.delete(key);
  try {
    const all = JSON.parse(window.sessionStorage.getItem(STORE) ?? '{}') as Record<string, Kept>;
    if (value) all[key] = value;
    else delete all[key];
    window.sessionStorage.setItem(STORE, JSON.stringify(all));
  } catch {
    /* Storage unavailable: this page's memory still keeps it. */
  }
}

/** Forget every request this tab keeps (a test's reset). */
export function forgetApprovalRequests() {
  kept.clear();
  try {
    window.sessionStorage.removeItem(STORE);
  } catch {
    /* nothing kept */
  }
}

/**
 * SCRUM-1200 — ASK A MANAGER (contract 4.4). Staff type the reason and send;
 * the OTO App tells every manager who can reach the branch, in the bell and a
 * popup. The dialog then asks what came of it every five seconds while it is
 * open and the request waits, and shows Approved or Refused with the manager's
 * note. Closing it keeps the request: opening it again for the same thing
 * shows the same request, never a second one.
 */
export function ApprovalRequestDialog(props: ApprovalRequestDialogProps) {
  const { open, branchId, requestType, subject, payload, explanation, onApproved, onRefused, onClose } = props;
  const key = keyOf(props);
  const [state, setState] = useState<Kept | null>(null);
  const [reasonText, setReasonText] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const keyRef = useRef(key);
  keyRef.current = key;

  // On open: the request already asked for this thing, or a fresh id for a new one.
  useEffect(() => {
    if (!open) return;
    const earlier = load(key);
    const next = earlier ?? { id: crypto.randomUUID(), reason: '', sent: false, request: null };
    if (!earlier) save(key, next);
    setState(next);
    setReasonText(next.reason || props.initialReason || '');
    setProblem(null);
    setBusy(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the starting reason is read once per open.
  }, [open, key]);

  const update = (patch: Partial<Kept>) => {
    setState((current) => {
      if (!current) return current;
      const next = { ...current, ...patch };
      save(keyRef.current, next);
      return next;
    });
  };

  const status = state?.request?.status ?? null;

  // While it waits: ask what came of it every few seconds.
  useEffect(() => {
    if (!open || !state?.sent || !state.request || status !== 'pending') return;
    let stopped = false;
    const id = state.id;
    const tick = async () => {
      const outcome = await readApprovalRequest(branchId, id);
      if (stopped) return;
      if (outcome.ok) {
        if (outcome.request.status !== 'pending') update({ request: outcome.request });
      }
    };
    // Once at once (a dialog opened again may have an answer waiting), then every few seconds.
    void tick();
    const timer = window.setInterval(() => void tick(), APPROVAL_POLL_MS);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one poll per open, waiting request.
  }, [open, state?.id, state?.sent, status, branchId]);

  const send = async () => {
    if (!state || busy) return;
    const reason = (state.sent ? state.reason : reasonText).trim();
    if (!reason) {
      setProblem('Type the reason for the manager.');
      return;
    }
    setBusy(true);
    setProblem(null);
    // From the first press the reason is fixed: an answer that never came may still have reached the managers.
    update({ reason, sent: true });
    const outcome = await sendApprovalRequest({
      id: state.id,
      branchId,
      requestType,
      reason,
      subject: { type: subject.type, id: subject.id ?? null, label: subject.label },
      payload,
    });
    setBusy(false);
    if (outcome.ok) {
      update({ request: outcome.request });
      return;
    }
    setProblem(outcome.message);
    // A definite refusal asked nobody: the reason may be changed and sent again under a new id.
    if (!outcome.retry) update({ id: crypto.randomUUID(), sent: false, request: null });
  };

  const askAgain = () => {
    const fresh = { id: crypto.randomUUID(), reason: '', sent: false, request: null };
    save(key, fresh);
    setState(fresh);
    setReasonText('');
    setProblem(null);
  };

  const finish = (outcome: 'approved' | 'refused') => {
    if (!state?.request) return;
    const request = state.request;
    save(key, null);
    if (outcome === 'approved') onApproved(request.id);
    else onRefused(request.decisionNote);
  };

  const waiting = !!state?.sent && (!state.request || status === 'pending');

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !busy) onClose(); }}>
      <DialogContent className="max-w-md" data-testid="approval-request-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldQuestion className="w-5 h-5 text-amber-500" />
            Ask a manager
          </DialogTitle>
          <DialogDescription>{explanation}</DialogDescription>
        </DialogHeader>

        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm font-medium" data-testid="approval-subject">
          {subject.label}
        </div>

        {state && !state.sent && (
          <div className="space-y-1.5">
            <Label htmlFor="approval-reason">Reason for the manager</Label>
            <Textarea
              id="approval-reason"
              autoFocus
              rows={3}
              maxLength={1000}
              value={reasonText}
              onChange={(e) => {
                setReasonText(e.target.value);
                setProblem(null);
              }}
              placeholder="Why this booking should go ahead"
              data-testid="approval-reason"
            />
          </div>
        )}

        {state?.sent && (
          <div className="space-y-3 text-sm">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Reason sent</p>
              <p className="mt-0.5 whitespace-pre-wrap break-words">{state.reason}</p>
            </div>
            {waiting && state.request && (
              <div className="flex items-center gap-3 rounded-lg border p-3" data-testid="approval-waiting">
                <Loader2 className="w-5 h-5 animate-spin text-amber-500" />
                <div>
                  <p className="font-semibold">Waiting for a manager</p>
                  <p className="text-xs text-muted-foreground">
                    Managers see it in the OTO App. You can close this and open it again; the request stays.
                  </p>
                </div>
              </div>
            )}
            {status === 'approved' && state.request && (
              <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3" data-testid="approval-approved">
                <p className="flex items-center gap-2 font-semibold text-emerald-600 dark:text-emerald-400">
                  <Check className="w-4 h-4" />
                  Approved{state.request.decidedByName ? ` by ${state.request.decidedByName}` : ''}
                </p>
                {state.request.decisionNote && <p className="mt-1 whitespace-pre-wrap break-words">{state.request.decisionNote}</p>}
              </div>
            )}
            {status === 'refused' && state.request && (
              <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-3" data-testid="approval-refused">
                <p className="flex items-center gap-2 font-semibold text-red-600 dark:text-red-400">
                  <X className="w-4 h-4" />
                  Refused{state.request.decidedByName ? ` by ${state.request.decidedByName}` : ''}
                </p>
                {state.request.decisionNote && <p className="mt-1 whitespace-pre-wrap break-words">{state.request.decisionNote}</p>}
              </div>
            )}
          </div>
        )}

        {problem && (
          <p role="alert" className="text-sm text-destructive">
            {problem}
          </p>
        )}

        <DialogFooter>
          {state && !state.sent && (
            <>
              <Button variant="outline" disabled={busy} onClick={onClose}>
                Cancel
              </Button>
              <Button disabled={busy || !reasonText.trim()} onClick={() => void send()} data-testid="approval-send">
                {busy ? 'Sending…' : 'Send to a manager'}
              </Button>
            </>
          )}
          {state?.sent && !state.request && (
            <>
              <Button variant="outline" disabled={busy} onClick={onClose}>
                Close
              </Button>
              <Button disabled={busy} onClick={() => void send()} data-testid="approval-send-again">
                {busy ? 'Sending…' : 'Send again'}
              </Button>
            </>
          )}
          {waiting && state?.request && (
            <Button variant="outline" onClick={onClose} data-testid="approval-close">
              Close and keep waiting
            </Button>
          )}
          {status === 'approved' && (
            <Button onClick={() => finish('approved')} data-testid="approval-continue">
              Continue
            </Button>
          )}
          {status === 'refused' && (
            <>
              <Button variant="outline" onClick={askAgain}>
                Ask again
              </Button>
              <Button onClick={() => finish('refused')} data-testid="approval-ok">
                OK
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
