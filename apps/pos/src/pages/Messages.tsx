import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, Copy, ExternalLink, Info, Loader2, MessageCircle, Plus, Search, Send } from 'lucide-react';
import { StationHeader } from '@/components/shared/StationHeader';
import { UnreadBadge } from '@/components/mobile/messaging/UnreadBadge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { idemKey } from '@/api/client';
import { membersApi } from '@/api/platform';
import {
  NAME_SEARCH_MIN,
  POS_MESSAGE_MAX,
  guestLastRefusal,
  guestsOf,
  insideLine,
  looksLikePhone,
  messageKindLabel,
  posMessagesApi,
  recipientChanged,
  sendFailure,
  stateLabel,
  type InsideFamily,
  type PosGuest,
  type PosMessage,
} from '@/api/posMessages';
import { useBranch } from '@/branch/BranchContext';
import { useOperator } from '@/auth/OperatorContext';
import { useInboxAttention } from '@/hooks/useInboxAttention';
import { openInbox } from '@/lib/openInbox';
import { formatDisplayPhone } from '@/lib/phoneUtils';
import { cn } from '@/lib/utils';

/**
 * SCRUM-733 — THE TILL'S MESSAGES TAB (prototype `pages/Messages.tsx`: one
 * list of guests, a thread per guest, a composer).
 *
 * Every message the till sent a family of this branch, read from the Inbox's
 * storage, newest first, with its honest state; search by name or number; a
 * guest's messages oldest to newest; a new text to a registered member, sent
 * by SMS only from the check-and-send window (who and what, then Send; Copy
 * copies). The full Unified Inbox stays one press away, with its unread count.
 *
 * SCRUM-1236 — on the iPad (`look="till"`) as the owner's design draws it: the
 * guests as cards in a column at the left, the open guest's messages in a card
 * beside it, light green bubbles; the New message window with its search and
 * the families inside as finger-high rows. The phone keeps its own look.
 */

/** SCRUM-1236 — the iPad's Inbox look; the phone (`MessagesEntry`) keeps its own. */
export type MessagesLook = 'till' | undefined;

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const phoneText = (phone: string | null) => (phone ? formatDisplayPhone(phone) : 'Number removed');

const STATE_TONE: Record<PosMessage['state'], string> = {
  delivered: 'text-emerald-500',
  sent: 'text-emerald-500',
  not_sent: 'text-red-500',
  no_report: 'text-muted-foreground',
};

/** The guest a new text goes to: a registered member, never a typed number. */
export interface Recipient {
  memberId: string;
  name: string;
  phone: string;
}

function StateLine({ m }: { m: PosMessage }) {
  return (
    <span className={`text-[11px] font-semibold ${STATE_TONE[m.state]}`}>
      {stateLabel(m)}
      {m.state === 'not_sent' && m.reason ? `: ${m.reason}` : ''}
    </span>
  );
}

function InboxButton({ unread, look }: { unread: number; look?: MessagesLook }) {
  return (
    <Button
      type="button"
      variant="outline"
      className={cn('gap-2 shrink-0', look === 'till' ? 'h-11 rounded-[10px] bg-card' : 'h-10')}
      aria-label="Open Inbox"
      onClick={() => void openInbox()}
    >
      <span className="relative">
        <MessageCircle className="w-4 h-4" />
        <UnreadBadge count={unread} />
      </span>
      <span className="hidden sm:inline">Open Inbox</span>
      <ExternalLink className="w-3.5 h-3.5 opacity-60" />
    </Button>
  );
}

function GuestRow({ guest, active, onSelect, look }: { guest: PosGuest; active: boolean; onSelect: () => void; look?: MessagesLook }) {
  const till = look === 'till';
  return (
    <button
      type="button"
      onClick={onSelect}
      className={
        till
          ? cn(
              'w-full shrink-0 text-left px-3.5 py-2.5 rounded-[12px] flex flex-col gap-0.5 transition-colors',
              active ? 'border-[1.5px] border-primary bg-primary/10' : 'border bg-card hover:bg-muted/50',
            )
          : `w-full text-left px-4 py-3 border-b flex flex-col gap-0.5 transition-colors ${active ? 'bg-primary/10' : 'hover:bg-muted/50'}`
      }
    >
      <span className="flex items-center justify-between gap-2">
        <span className={till ? 'text-sm font-bold truncate' : 'font-semibold truncate'}>{guest.name ?? 'Guest'}</span>
        <span className="text-[11px] text-muted-foreground shrink-0">{when(guest.last.createdAt)}</span>
      </span>
      <span className={till ? 'text-[11px] font-mono text-muted-foreground' : 'text-xs font-mono text-muted-foreground'}>{phoneText(guest.phone)}</span>
      <span className={till ? 'text-xs text-foreground truncate' : 'text-xs text-muted-foreground truncate'}>
        {messageKindLabel(guest.last)} · {guest.last.body ?? 'Removed'}
      </span>
      <StateLine m={guest.last} />
    </button>
  );
}

function Bubble({ m, look }: { m: PosMessage; look?: MessagesLook }) {
  const till = look === 'till';
  return (
    <div className="flex flex-col items-end">
      <div
        className={
          till
            ? 'max-w-[78%] rounded-2xl rounded-br-sm px-3.5 py-2.5 bg-emerald-500/15 text-emerald-950 dark:text-emerald-50 flex flex-col gap-1'
            : 'max-w-[85%] rounded-2xl rounded-br-sm px-3 py-2 text-sm bg-emerald-600 text-white'
        }
      >
        <p className={till ? 'text-[10px] font-bold uppercase tracking-[0.5px] text-emerald-700 dark:text-emerald-300' : 'text-[10px] font-semibold uppercase tracking-wide opacity-80'}>{messageKindLabel(m)}</p>
        <p className={till ? 'text-sm leading-relaxed whitespace-pre-wrap break-words' : 'whitespace-pre-wrap break-words'}>{m.body ?? 'This message was removed.'}</p>
        <p className={till ? 'text-[11px] text-emerald-700 dark:text-emerald-300 text-right' : 'mt-1 text-[10px] text-white/80 text-right'}>
          {when(m.createdAt)}
          {m.stationName ? ` · ${m.stationName}` : ''}
          {m.staffName ? ` · ${m.staffName}` : ''}
        </p>
      </div>
      <span className="px-1 pt-0.5">
        <StateLine m={m} />
      </span>
    </div>
  );
}

/**
 * The check-and-send window: who and what, then Send. Copy copies the words.
 * The Check-in board's pickup notice opens this same window with its own
 * send (`sendWith`) and its own re-read after a refusal (`reread`).
 */
export function CheckAndSend({
  recipient,
  text,
  open,
  onOpenChange,
  onSent,
  onRecipientChanged,
  sendWith,
  reread,
  numberNote,
}: {
  recipient: Recipient;
  text: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSent: (m: PosMessage) => void;
  /** The member's number changed: the window shows their present details instead. */
  onRecipientChanged: (r: Recipient | null) => void;
  /** A pickup notice's send, with this opening's key; the Messages tab's own text when absent. */
  sendWith?: (key: string) => Promise<{ message: PosMessage }>;
  /** Who it goes to now, after the platform refused a number or words that changed; the member's record when absent. */
  reread?: () => Promise<Recipient | null>;
  /** Which number this is, shown under it. */
  numberNote?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<PosMessage | null>(null);
  const [copied, setCopied] = useState(false);
  // One key per opening: a second press of Send while the first is on its way is the same send.
  const key = useRef(idemKey());
  useEffect(() => {
    if (!open) return;
    key.current = idemKey();
    setError('');
    setResult(null);
    setCopied(false);
  }, [open]);
  const send = async () => {
    setBusy(true);
    setError('');
    try {
      const { message } = sendWith
        ? await sendWith(key.current)
        : await posMessagesApi.send(recipient.memberId, text, recipient.phone, key.current);
      setResult(message);
      onSent(message);
    } catch (failure) {
      if (recipientChanged(failure) && reread) {
        // Nothing was sent. The window shows what the platform gives now; Send again is a new send.
        key.current = idemKey();
        try {
          const now = await reread();
          onRecipientChanged(now);
          setError(`Not sent: ${failure instanceof Error ? failure.message : 'it changed since the window opened.'}`);
        } catch {
          setError(sendFailure(failure));
        }
      } else if (recipientChanged(failure)) {
        // Nothing was sent. Show who the member is now; pressing Send again is a new send.
        key.current = idemKey();
        try {
          const { member } = await membersApi.get(recipient.memberId);
          if (member.phone) {
            onRecipientChanged({ memberId: member.id, name: member.nickname || member.name || 'Guest', phone: member.phone });
            setError('Not sent: this member’s number has changed. Check who the text goes to, then press Send.');
          } else {
            onRecipientChanged(null);
            setError('Not sent: this member no longer has a number a text can go to.');
          }
        } catch {
          setError(sendFailure(failure));
        }
      } else {
        setError(sendFailure(failure));
      }
    } finally {
      setBusy(false);
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setError('This till could not copy. Select the words and copy them instead.');
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Check and send</DialogTitle>
          <DialogDescription>Nothing goes out until you press Send.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <div>
            <p className="text-xs text-muted-foreground">To</p>
            <p className="font-semibold">{recipient.name}</p>
            <p className="font-mono text-xs">{formatDisplayPhone(recipient.phone)}</p>
            {numberNote && <p className="text-xs text-muted-foreground">{numberNote}</p>}
          </div>
          <div>
            <p className="text-xs text-muted-foreground">By text message (SMS)</p>
            <p className="rounded-lg bg-muted px-3 py-2 whitespace-pre-wrap break-words">{text}</p>
          </div>
          {result && (
            <p role="status" className={`font-semibold ${STATE_TONE[result.state]}`}>
              {stateLabel(result)}
              {result.state === 'not_sent' && result.reason ? `: ${result.reason}` : ''}
            </p>
          )}
          {error && (
            <p role="alert" className="text-red-500">
              {error}
            </p>
          )}
        </div>
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={() => void copy()} className="gap-2">
            <Copy className="w-4 h-4" />
            {copied ? 'Copied' : 'Copy'}
          </Button>
          {result ? (
            <Button type="button" onClick={() => onOpenChange(false)}>
              Done
            </Button>
          ) : (
            <Button type="button" onClick={() => void send()} disabled={busy || !text} className="gap-2">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              Send
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

/**
 * A new text: a registered member found by name or number, or picked from the
 * families inside the park now at this branch. Picking opens the composer;
 * nothing is sent from here (the check-and-send window, then Send). A number
 * is looked up exactly, as the counter does; a name goes through the member
 * register's search, so only staff allowed the register search by name. A
 * guardian who is no registered member is shown greyed with the reason.
 */
function FindGuest({
  open,
  onOpenChange,
  onFound,
  mayList,
  look,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onFound: (r: Recipient) => void;
  /** `pos:member:list`: the register's search, by name. */
  mayList: boolean;
  look?: MessagesLook;
}) {
  const till = look === 'till';
  /** A row to pick: a finger-high card on the iPad, a divided row on the phone. */
  const pickRow = till
    ? 'w-full min-h-14 text-left px-3.5 py-2 rounded-[12px] border bg-card hover:bg-muted/50 flex items-center justify-between gap-2.5'
    : 'w-full text-left px-3 py-2 hover:bg-muted/50';
  const rowList = till ? 'flex flex-col gap-1.5' : 'rounded-lg border divide-y';
  const [term, setTerm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [found, setFound] = useState<Recipient[] | null>(null);
  const [inside, setInside] = useState<InsideFamily[] | null>(null);
  const [insideError, setInsideError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!open) return;
    setTerm('');
    setError('');
    setFound(null);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    let current = true;
    setInside(null);
    setInsideError('');
    posMessagesApi
      .inside()
      .then((r) => {
        if (current) setInside(r.families);
      })
      .catch((failure) => {
        if (current) setInsideError(failure instanceof Error ? failure.message : 'The families inside could not be read.');
      });
    return () => {
      current = false;
    };
  }, [open, attempt]);
  const pick = (r: Recipient) => {
    onFound(r);
    onOpenChange(false);
  };
  const find = async () => {
    const t = term.trim();
    setBusy(true);
    setError('');
    setFound(null);
    try {
      if (looksLikePhone(t)) {
        const phone = t;
        const { member } = await membersApi.lookup(phone);
        if (!member) {
          setError('No registered member has this number. A message can only go to a registered member.');
          return;
        }
        setFound([{ memberId: member.id, name: member.nickname || member.name || 'Guest', phone: member.phone }]);
        return;
      }
      if (!mayList) {
        setError('Finding a member by name needs access to the member list. Type their full phone number, or pick a family inside the park below.');
        return;
      }
      if (t.length < NAME_SEARCH_MIN) {
        setError(`Type at least ${NAME_SEARCH_MIN} letters of the name.`);
        return;
      }
      const { members } = await posMessagesApi.members(t);
      if (members.length === 0) setError('No registered member matches this name.');
      setFound(members);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Try again in a moment.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={
          till
            ? 'max-w-[560px] max-h-[90dvh] flex flex-col gap-0 p-0 overflow-hidden rounded-[20px] bg-background'
            : 'max-w-md max-h-[90dvh] flex flex-col gap-3'
        }
      >
        <DialogHeader className={till ? 'shrink-0 bg-card border-b px-5 pt-4 pb-3 pr-14 text-left' : undefined}>
          <DialogTitle className={till ? 'flex items-center gap-2 text-xl font-extrabold' : undefined}>
            {till && <MessageCircle className="w-5 h-5 text-primary" />}
            New message
          </DialogTitle>
          <DialogDescription>Pick a registered member. Nothing goes out until you check and send.</DialogDescription>
        </DialogHeader>
        <div className={till ? 'flex-1 min-h-0 overflow-y-auto px-5 py-3.5 flex flex-col gap-3' : 'contents'}>
        <form
          className="flex gap-2 shrink-0"
          onSubmit={(e) => {
            e.preventDefault();
            void find();
          }}
        >
          <Input
            placeholder={mayList ? 'Name or phone number' : 'Phone number'}
            inputMode={mayList ? 'text' : 'tel'}
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            className={till ? 'h-11 rounded-[10px] bg-card text-sm' : undefined}
            autoFocus
          />
          <Button type="submit" className={cn('shrink-0 gap-2', till && 'h-11 rounded-[10px] px-4 font-bold')} disabled={busy || !term.trim()}>
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            Find
          </Button>
        </form>
        <div className={till ? 'space-y-3' : 'flex-1 min-h-0 overflow-y-auto space-y-3 -mx-1 px-1'}>
          {error && (
            <p role="alert" className="text-sm text-red-500">
              {error}
            </p>
          )}
          {found && found.length > 0 && (
            <div className={rowList}>
              {found.map((r) => (
                <button
                  key={r.memberId}
                  type="button"
                  className={cn(pickRow, 'flex items-center justify-between gap-2')}
                  onClick={() => pick(r)}
                >
                  <span className="font-semibold truncate">{r.name}</span>
                  <span className="flex items-center gap-2 shrink-0">
                    <span className="text-xs font-mono text-muted-foreground">{formatDisplayPhone(r.phone)}</span>
                    {till && <ChevronRight className="w-4 h-4 text-muted-foreground" aria-hidden />}
                  </span>
                </button>
              ))}
            </div>
          )}
          <section aria-label="Inside the park now" className="space-y-1">
            <p className={till ? 'text-[11px] font-bold text-muted-foreground uppercase tracking-[0.5px]' : 'text-xs font-semibold text-muted-foreground uppercase tracking-wide'}>Inside the park now</p>
            {insideError ? (
              <div className="text-sm space-y-2">
                <p role="alert">{insideError}</p>
                <Button type="button" variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>
                  Try again
                </Button>
              </div>
            ) : inside === null ? (
              <p role="status" className="text-sm text-muted-foreground">
                Loading…
              </p>
            ) : inside.length === 0 ? (
              <p className="text-sm text-muted-foreground">No family is inside the park now.</p>
            ) : (
              <div className={rowList}>
                {inside.map((f) =>
                  f.memberId && f.phone ? (
                    <button
                      key={f.key}
                      type="button"
                      className={pickRow}
                      onClick={() => pick({ memberId: f.memberId!, name: f.name, phone: f.phone! })}
                    >
                      <span className="min-w-0 flex-1 flex flex-col gap-0.5">
                        <span className="flex items-center justify-between gap-2">
                          <span className="font-semibold truncate">{f.name}</span>
                          <span className="text-xs font-mono text-muted-foreground shrink-0">{formatDisplayPhone(f.phone)}</span>
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {insideLine(f)} · since {clock(f.since)}
                        </span>
                      </span>
                      {till && <ChevronRight className="w-4 h-4 shrink-0 text-muted-foreground" aria-hidden />}
                    </button>
                  ) : (
                    <div
                      key={f.key}
                      aria-disabled="true"
                      className={cn('flex flex-col gap-0.5 opacity-50', till ? 'px-3.5 py-2 rounded-[12px] border bg-card' : 'px-3 py-2')}
                    >
                      <span className="font-semibold truncate">{f.name}</span>
                      <span className="text-xs text-muted-foreground">
                        {insideLine(f)} · since {clock(f.since)}
                      </span>
                      <span className="text-xs">{f.reason ?? 'The till cannot write to this guardian.'}</span>
                    </div>
                  ),
                )}
              </div>
            )}
          </section>
        </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function PosMessagesView({ look }: { look?: MessagesLook } = {}) {
  const { can } = useOperator();
  const { branch } = useBranch();
  const mayOpenInbox = can('app:inbox:access', branch.apiId ?? null);
  const unread = useInboxAttention();
  if (!can('pos:member:read', branch.apiId ?? null)) {
    return <section className="space-y-3 p-4"><h1 className="text-lg font-bold">Messages</h1>
      <p>Ask an administrator for access to the till’s messages at this park.</p>
      {mayOpenInbox && <InboxButton unread={unread} look={look} />}
    </section>;
  }
  return <MessageHistory key={branch.id} look={look} mayOpenInbox={mayOpenInbox} unread={unread} />;
}

function MessageHistory({ look, mayOpenInbox, unread }: { look?: MessagesLook; mayOpenInbox: boolean; unread: number }) {
  const till = look === 'till';
  const { can } = useOperator();
  const { branch } = useBranch();
  const maySend = can('pos:member:update', branch.apiId ?? null);
  const mayList = can('pos:member:list', branch.apiId ?? null);
  const [q, setQ] = useState('');
  const [list, setList] = useState<PosMessage[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  /** The open guest: a contact from the list, or a member found by phone. */
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [contactId, setContactId] = useState<string | null>(null);
  const [recipient, setRecipient] = useState<Recipient | null>(null);
  const [heading, setHeading] = useState<{ name: string; phone: string | null }>({ name: 'Guest', phone: null });
  const [thread, setThread] = useState<PosMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [checking, setChecking] = useState(false);
  const [finding, setFinding] = useState(false);

  const load = useCallback(async (term: string, more?: string) => {
    setLoading(true);
    setError('');
    try {
      const page = await posMessagesApi.list({ q: term, cursor: more });
      setList((prev) => (more ? [...prev, ...page.messages] : page.messages));
      setCursor(page.nextCursor);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The messages could not be read. Try again in a moment.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(q), q ? 300 : 0);
    return () => clearTimeout(t);
  }, [q, load]);

  const loadThread = useCallback(async (id: string | null) => {
    setThread([]);
    if (!id) return;
    try {
      setThread((await posMessagesApi.list({ contactId: id, limit: 100 })).messages);
    } catch {
      setThread([]);
    }
  }, []);

  const guests = useMemo(() => guestsOf(list), [list]);
  const refusal = useMemo(() => guestLastRefusal(thread), [thread]);

  const openGuest = (g: PosGuest) => {
    setOpenKey(g.key);
    setContactId(g.contactId);
    setHeading({ name: g.name ?? 'Guest', phone: g.phone });
    // A guest who is no registered member can be read, never written to.
    setRecipient(g.memberId && g.phone ? { memberId: g.memberId, name: g.name ?? 'Guest', phone: g.phone } : null);
    setDraft('');
    void loadThread(g.contactId);
  };

  const openMember = (r: Recipient) => {
    const known = guests.find((g) => g.memberId === r.memberId || g.phone === r.phone) ?? null;
    setOpenKey(known?.key ?? `member:${r.memberId}`);
    setContactId(known?.contactId ?? null);
    setHeading({ name: r.name, phone: r.phone });
    setRecipient(r);
    setDraft('');
    void loadThread(known?.contactId ?? null);
  };

  const onSent = (m: PosMessage) => {
    setDraft('');
    setThread((prev) => [...prev, m]);
    setList((prev) => [m, ...prev]);
    if (!contactId && m.contactId) {
      setContactId(m.contactId);
      setOpenKey(m.contactId);
    }
  };

  const closeGuest = () => {
    setOpenKey(null);
    setRecipient(null);
    setContactId(null);
  };

  const detailOpen = openKey !== null;

  return (
    <div className={cn('flex-1 min-h-0 flex flex-col overflow-hidden', till && 'px-5 pt-3.5 pb-4 gap-2.5')}>
      <div className={cn('shrink-0 flex items-center gap-2', till ? 'gap-2.5' : 'px-4 py-3 border-b')}>
        <span className="w-9 h-9 rounded-full bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0">
          <MessageCircle className="w-4 h-4" />
        </span>
        <div className="min-w-0 mr-auto">
          <h1 className={till ? 'font-extrabold text-lg leading-tight' : 'font-bold text-lg leading-tight'}>Messages</h1>
          <p className="text-xs text-muted-foreground truncate">What this till sent families, by text message</p>
        </div>
        {maySend && (
          <Button
            type="button"
            className={cn('gap-2 shrink-0', till ? 'h-11 rounded-[10px]' : 'h-10')}
            onClick={() => setFinding(true)}
            aria-label="New message"
          >
            <Plus className="w-4 h-4" />
            <span className="hidden sm:inline">New message</span>
          </Button>
        )}
        {mayOpenInbox ? <InboxButton unread={unread} look={look} />
          : <p className="text-xs text-muted-foreground">Ask an administrator for Inbox access at this park.</p>}
      </div>

      <div className={cn('flex-1 min-h-0 flex overflow-hidden', till && 'gap-3.5')}>
        <section
          className={cn(
            detailOpen ? 'hidden md:flex' : 'flex',
            'w-full shrink-0 flex-col min-h-0',
            till ? 'md:w-[330px] gap-2' : 'md:w-[360px] lg:w-[400px] border-r',
          )}
        >
          <div className={till ? 'shrink-0' : 'shrink-0 p-3 border-b'}>
            <label className="relative block">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                className={till ? 'pl-9 h-11 rounded-[12px] bg-card' : 'pl-9 h-10'}
                placeholder="Search by name or phone"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </label>
          </div>
          <div className={cn('flex-1 min-h-0 overflow-y-auto', till && 'flex flex-col gap-1.5')}>
            {error ? (
              <div className="p-6 text-sm space-y-3">
                <p role="alert">{error}</p>
                <Button variant="outline" onClick={() => void load(q)}>
                  Try again
                </Button>
              </div>
            ) : guests.length === 0 && !loading ? (
              <div className="flex flex-col items-center justify-center py-20 text-muted-foreground text-sm gap-2 px-8 text-center">
                <MessageCircle className="w-12 h-12 opacity-20" />
                <p>
                  {q
                    ? 'Nobody matches this search.'
                    : 'No messages yet. Drop-Off checks, booking confirmations and texts from this tab will appear here.'}
                </p>
              </div>
            ) : (
              <>
                {guests.map((g) => (
                  <GuestRow key={g.key} guest={g} active={g.key === openKey} onSelect={() => openGuest(g)} look={look} />
                ))}
                {loading && (
                  <p className="p-4 text-sm text-muted-foreground" role="status">
                    Loading…
                  </p>
                )}
                {cursor && !loading && (
                  <div className={till ? 'shrink-0' : 'p-3'}>
                    <Button variant="outline" className={till ? 'w-full h-11 bg-card' : 'w-full'} onClick={() => void load(q, cursor)}>
                      Show older
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>
        </section>

        <section
          className={cn(
            detailOpen ? 'flex' : 'hidden md:flex',
            'flex-1 min-w-0 flex-col min-h-0',
            till && 'rounded-2xl border bg-card px-4 py-3.5',
          )}
        >
          {!detailOpen ? (
            <div className="flex-1 flex items-center justify-center text-sm text-muted-foreground px-8 text-center">
              Choose a guest to see every message the till sent them.
            </div>
          ) : (
            <>
              <div className={cn('shrink-0 flex items-center gap-2 border-b', till ? 'pb-2.5' : 'px-4 py-3')}>
                <Button type="button" variant="ghost" size="icon" className="md:hidden shrink-0" aria-label="Back to the list" onClick={closeGuest}>
                  <ArrowLeft className="w-4 h-4" />
                </Button>
                <div className="min-w-0">
                  <p className={till ? 'text-base font-extrabold truncate' : 'font-semibold truncate'}>{heading.name}</p>
                  <p className="text-xs font-mono text-muted-foreground">{phoneText(heading.phone)}</p>
                </div>
              </div>
              <div className={cn('flex-1 min-h-0 overflow-y-auto flex flex-col', till ? 'py-3.5 gap-1.5' : 'px-4 py-4 gap-3')}>
                {thread.length === 0 ? (
                  <p className="text-center text-sm text-muted-foreground py-10">The till has not sent this guest a message yet.</p>
                ) : (
                  thread.map((m) => <Bubble key={m.id} m={m} look={look} />)
                )}
              </div>
              {recipient && maySend ? (
                <div className={cn('shrink-0 border-t space-y-2', till ? 'pt-2.5' : 'p-3')}>
                  {refusal && (
                    <p className="flex items-start gap-2 rounded-lg bg-amber-500/10 text-amber-700 dark:text-amber-300 px-3 py-2 text-xs">
                      <Info className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                      The last text to this guest was not sent: {refusal.reason ?? 'the provider refused it.'}
                    </p>
                  )}
                  <div className="flex items-end gap-2">
                    <Textarea
                      className={cn('resize-none min-h-[48px] max-h-32', till && 'rounded-[12px]')}
                      placeholder={`Text message to ${recipient.name}`}
                      value={draft}
                      maxLength={POS_MESSAGE_MAX}
                      onChange={(e) => setDraft(e.target.value)}
                    />
                    <Button type="button" className={cn('h-12 px-4 shrink-0 gap-2', till && 'rounded-[12px] font-bold')} disabled={!draft.trim()} onClick={() => setChecking(true)}>
                      <Send className="w-4 h-4" />
                      <span className="hidden sm:inline">Check and send</span>
                    </Button>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    By text message (SMS) only. {draft.length}/{POS_MESSAGE_MAX}
                  </p>
                  <CheckAndSend
                    recipient={recipient}
                    text={draft.trim()}
                    open={checking}
                    onOpenChange={setChecking}
                    onSent={onSent}
                    onRecipientChanged={(r) => {
                      setRecipient(r);
                      if (!r) setChecking(false);
                    }}
                  />
                </div>
              ) : (
                <p className={cn('shrink-0 border-t text-xs text-muted-foreground', till ? 'pt-2.5' : 'p-3')}>
                  {maySend
                    ? 'This guest is not a registered member, so the till cannot write to them.'
                    : 'You can read these messages but not send one.'}
                </p>
              )}
            </>
          )}
        </section>
      </div>
      <FindGuest open={finding} onOpenChange={setFinding} onFound={openMember} mayList={mayList} look={look} />
    </div>
  );
}

/** The phone layout's Messages tab (MobileShell): the same view inside its bars. */
export function MessagesEntry() {
  return (
    <div className="h-full min-h-0 flex flex-col">
      <PosMessagesView />
    </div>
  );
}

export default function Messages() {
  return (
    <div className="h-[100dvh] flex flex-col bg-background text-foreground overflow-hidden">
      <StationHeader active="messages" />
      <PosMessagesView look="till" />
    </div>
  );
}
