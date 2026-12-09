import { useEffect, useState } from 'react';
import { AlertTriangle, Check, Copy, Loader2, Send } from 'lucide-react';
import { newId, type PartyConfirmationPreview, type PartyConfirmationRecord, type PartySmsPreview } from '@oto/shared';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ApiError, NetworkError } from '@/api/client';
import { toast } from '@/hooks/use-toast';
import { partyConfirmationApi } from './confirmationApi';

export interface BookingConfirmationWindowProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  eventId: string;
  /** The platform branch id. */
  branchId: string;
  onSent?: (record: PartyConfirmationRecord) => void;
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(area);
      return ok;
    } catch {
      return false;
    }
  }
}

/**
 * SCRUM-1200 — THE BOOKING CONFIRMATION, CHECKED BEFORE IT GOES.
 *
 * Nothing is sent on one press: the window shows who it goes to (the
 * booking's phone number) and exactly what will be sent; Send sends those
 * words, Copy copies them instead. When the POS cannot reach the number (no
 * WhatsApp chat with the park yet, or past WhatsApp's 24-hour window) the
 * window says so in words and Copy is the way.
 *
 * SCRUM-1207 — SMS beside WhatsApp: one plain text with the booking's short
 * link, the default when guest texts are switched on. When they are not, the
 * window says "Not sent: text messages are not switched on" and Copy is the
 * way. "Sent" only when the text provider accepted it.
 */
type Channel = 'sms' | 'whatsapp';
export function BookingConfirmationWindow({ open, onOpenChange, eventId, branchId, onSent }: BookingConfirmationWindowProps) {
  const [waPreview, setWaPreview] = useState<PartyConfirmationPreview | null>(null);
  const [smsPreview, setSmsPreview] = useState<PartySmsPreview | null>(null);
  const [channel, setChannel] = useState<Channel>('whatsapp');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setWaPreview(null);
    setSmsPreview(null);
    setLoadError(null);
    setSendError(null);
    setCopied(false);
    const failed = (err: unknown) =>
      err instanceof NetworkError ? 'The POS could not reach the server. Try again.' : err instanceof Error ? err.message : 'The message could not be prepared.';
    void Promise.allSettled([partyConfirmationApi.preview(eventId, branchId), partyConfirmationApi.prepareSms(eventId, branchId, newId())]).then(
      ([wa, sms]) => {
        if (!live) return;
        if (wa.status === 'fulfilled') setWaPreview(wa.value);
        if (sms.status === 'fulfilled') setSmsPreview(sms.value);
        // SMS is the default when the park's guest texts are switched on.
        const smsReady = sms.status === 'fulfilled' && sms.value.cannotSend?.code !== 'SMS_NOT_SWITCHED_ON';
        setChannel((current) => (nonce > 0 ? current : smsReady || wa.status === 'rejected' ? 'sms' : 'whatsapp'));
        if (wa.status === 'rejected' && sms.status === 'rejected') setLoadError(failed(wa.reason));
      },
    );
    return () => {
      live = false;
    };
  }, [open, eventId, branchId, nonce]);

  const preview: PartyConfirmationPreview | PartySmsPreview | null = channel === 'sms' ? smsPreview : waPreview;

  const send = async () => {
    if (!preview) return;
    setSending(true);
    setSendError(null);
    try {
      if (channel === 'sms') {
        const answer = await partyConfirmationApi.sendSms(eventId, branchId, preview.fingerprint, newId());
        onSent?.(answer.record);
        if (answer.record.accepted) {
          toast({ title: 'Confirmation sent', description: `SMS to the number ending ${answer.record.phoneEnding ?? ''}.` });
          onOpenChange(false);
        } else {
          setSendError(`Not sent: the text message provider refused it (${answer.record.refusal ?? 'no reason given'}).`);
        }
        return;
      }
      const answer = await partyConfirmationApi.send(eventId, branchId, preview.fingerprint, newId());
      if (answer.record.accepted) {
        toast({ title: 'Confirmation sent', description: `WhatsApp to the number ending ${answer.record.phoneEnding ?? ''}.` });
      } else {
        toast({ title: 'Confirmation queued', description: 'WhatsApp has not taken it yet. The POS keeps trying.' });
      }
      onSent?.(answer.record);
      onOpenChange(false);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'PARTY_CONFIRMATION_CHANGED') {
        setSendError(err.message);
        setNonce((n) => n + 1);
      } else if (err instanceof NetworkError) {
        setSendError('The POS could not reach the server. Nothing was sent.');
      } else {
        setSendError(err instanceof Error ? err.message : 'The message was not sent.');
      }
    } finally {
      setSending(false);
    }
  };

  const copy = async () => {
    if (!preview) return;
    const ok = await copyText(preview.text);
    setCopied(ok);
    if (!ok) toast({ title: 'Could not copy', description: 'Select the message and copy it by hand.', variant: 'destructive' });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg" data-testid="booking-confirmation-window">
        <DialogHeader>
          <DialogTitle>Send booking confirmation</DialogTitle>
          <DialogDescription>Check who it goes to and what it says. Nothing is sent until you press Send.</DialogDescription>
        </DialogHeader>

        {!preview && !loadError && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground py-6 justify-center">
            <Loader2 className="w-4 h-4 animate-spin" /> Preparing the message…
          </div>
        )}
        {loadError && <p className="text-sm text-destructive">{loadError}</p>}

        {preview && (
          <div className="space-y-3">
            <div className="flex gap-2" role="group" aria-label="Send by">
              <Button
                size="sm"
                variant={channel === 'sms' ? 'default' : 'outline'}
                disabled={!smsPreview || sending}
                onClick={() => { setChannel('sms'); setSendError(null); setCopied(false); }}
                data-testid="booking-confirmation-channel-sms"
              >
                SMS
              </Button>
              <Button
                size="sm"
                variant={channel === 'whatsapp' ? 'default' : 'outline'}
                disabled={!waPreview || sending}
                onClick={() => { setChannel('whatsapp'); setSendError(null); setCopied(false); }}
                data-testid="booking-confirmation-channel-whatsapp"
              >
                WhatsApp
              </Button>
            </div>
            <div className="rounded-lg border px-3 py-2 text-sm">
              <span className="text-muted-foreground">To ({channel === 'sms' ? 'SMS' : 'WhatsApp'}): </span>
              <span className="font-semibold tabular-nums" data-testid="booking-confirmation-to">{preview.phone ?? 'No phone number'}</span>
            </div>
            <pre
              className="max-h-72 overflow-auto whitespace-pre-wrap rounded-lg bg-muted/50 px-3 py-2 text-sm font-sans"
              data-testid="booking-confirmation-text"
            >
              {preview.text}
            </pre>
            {preview.cannotSend && (
              <p className="flex items-start gap-2 rounded-lg bg-amber-500/10 px-3 py-2 text-sm" data-testid="booking-confirmation-cannot-send">
                <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-amber-500" />
                {preview.cannotSend.message}
              </p>
            )}
            {sendError && <p className="text-sm text-destructive">{sendError}</p>}
          </div>
        )}

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>Close</Button>
          <Button variant="outline" className="gap-2" disabled={!preview} onClick={() => void copy()}>
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            {copied ? 'Copied' : 'Copy'}
          </Button>
          <Button className="gap-2" disabled={!preview || !preview.canSend || sending} onClick={() => void send()}>
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            {sending ? 'Sending…' : 'Send'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
