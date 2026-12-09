import { useState } from 'react';
import { CheckCircle2, QrCode, Ticket } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { vouchersApi } from '@/api/vouchers';
import { normaliseBoothCode } from '@oto/shared';
import { VOUCHER_NOT_GOLDEN } from '@/lib/tillVoucher';

/**
 * SCRUM-1203 — REDEEM A GOLDEN TICKET: WHICH TICKET IS THIS?
 *
 *   - "The ticket has a code": scanned or typed, and checked with the
 *     platform (the till's own words for a used, unknown, expired or switched
 *     off voucher). The sale then holds that code and uses it up when it
 *     closes, so the same ticket cannot admit twice.
 *   - "An older paper ticket with no code": the "Golden Ticket collected"
 *     tick, as before.
 *
 * Built like the entry's own option cards and the till's voucher field.
 */
export type GoldenTicketKind = 'code' | 'paper';

/** Whether a checked look-up answer is a Golden Ticket, or the words to say. */
export function goldenCodeAnswer(effectType: string): string | null {
  return effectType === 'gift_ticket' ? null : VOUCHER_NOT_GOLDEN;
}

export function GoldenTicketKindPicker({ kind, checkedCode, onKind, onChecked }: {
  kind: GoldenTicketKind | null;
  checkedCode: string | null;
  onKind: (kind: GoldenTicketKind) => void;
  onChecked: (code: string | null) => void;
}) {
  const [typed, setTyped] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const check = () => {
    const code = normaliseBoothCode(typed);
    if (!code || busy) return;
    setBusy(true);
    setNote(null);
    onChecked(null);
    vouchersApi
      .lookup(code)
      .then((answer) => {
        const refused = goldenCodeAnswer(answer.voucher.effect.type);
        if (refused) setNote(refused);
        else onChecked(answer.voucher.code);
      })
      .catch((err: unknown) => setNote(err instanceof Error ? err.message : 'The code could not be checked'))
      .finally(() => setBusy(false));
  };
  const card = (value: GoldenTicketKind, Icon: typeof Ticket, title: string, text: string) => {
    const active = kind === value;
    return (
      <Card role="button" tabIndex={0} onClick={() => onKind(value)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onKind(value); } }}
        className={`p-5 cursor-pointer flex items-center gap-4 ${active ? 'border-primary bg-primary/10 ring-1 ring-primary' : 'hover:border-primary/50'}`}
        data-testid={`golden-kind-${value}`}>
        <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${active ? 'bg-primary/20 text-primary' : 'bg-muted text-muted-foreground'}`}>
          <Icon className="w-6 h-6" />
        </div>
        <div className="min-w-0">
          <div className="font-bold text-lg leading-tight">{title}</div>
          <div className="text-xs text-muted-foreground">{text}</div>
        </div>
      </Card>
    );
  };
  return (
    <div className="flex flex-col gap-3" data-testid="golden-kind">
      <h3 className="text-xl font-semibold">Which ticket is this?</h3>
      <div className="grid grid-cols-2 gap-4">
        {card('code', QrCode, 'The ticket has a code', 'Scan or type the code on the ticket')}
        {card('paper', Ticket, 'An older paper ticket with no code', 'Tick it collected below')}
      </div>
      {kind === 'code' && (
        <div className="flex flex-col gap-2">
          <div className="flex gap-2">
            <input type="text" value={typed}
              onChange={(e) => { setTyped(e.target.value.toUpperCase()); setNote(null); onChecked(null); }}
              onKeyDown={(e) => { if (e.key === 'Enter') check(); }}
              placeholder="Golden Ticket code…" aria-label="Golden Ticket code" data-reads-scans autoComplete="off" spellCheck={false}
              className="flex-1 h-11 rounded-xl border bg-background px-3 text-base font-mono uppercase tracking-wide placeholder:normal-case placeholder:tracking-normal" />
            <Button size="lg" variant="outline" className="h-11" disabled={busy || !typed.trim()} onClick={check} data-testid="golden-code-check">
              {busy ? 'Checking…' : 'Check'}
            </Button>
          </div>
          {checkedCode && (
            <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400" role="status" data-testid="golden-code-ok">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Golden Ticket <span className="font-mono">{checkedCode}</span> is unused and will be used up by this sale</span>
            </div>
          )}
          {note && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-700 dark:text-rose-300" role="alert" data-testid="golden-code-refused">
              {note}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
