import { useEffect, useState } from 'react';
import { BellRing, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  PICKUP_PHONE_SOURCE_LABEL,
  posMessagesApi,
  type PickupNoticeOption,
  type PickupNoticePreview,
  type PickupNoticeStatus,
  type PosMessage,
} from '@/api/posMessages';
import { CheckAndSend, type Recipient } from '@/pages/Messages';
import type { CheckIn } from '@/types';

/**
 * SCRUM-733 — "SEND PICKUP NOTICE" ON THE CHECK-IN BOARD.
 *
 * The prototype's two Drop-Off texts ("Please collect", "Time almost up"),
 * composed by the platform for this stay: the guardian's name, the child's
 * first name, the end time on the branch's clock. Choosing one opens the
 * Messages tab's own check-and-send window (who, the number and which it is,
 * the exact words); only its Send sends. Nothing goes on one press, by
 * itself or on a timer.
 */

const asRecipient = (p: PickupNoticePreview): Recipient | null =>
  // The window's own member send is never used here (`sendWith`): no member id is needed.
  p.recipient ? { memberId: '', name: p.guardianName, phone: p.recipient.phone } : null;

export function PickupNoticeDialog({
  checkIn,
  onClose,
  onSent,
}: {
  /** The child the notice is about; null when closed. */
  checkIn: CheckIn | null;
  onClose: () => void;
  /** A notice was sent (or refused by the provider): the card shows it at once. */
  onSent: (status: PickupNoticeStatus) => void;
}) {
  const [preview, setPreview] = useState<PickupNoticePreview | null>(null);
  const [error, setError] = useState('');
  const [chosen, setChosen] = useState<PickupNoticeOption | null>(null);
  const [checking, setChecking] = useState(false);
  const [changed, setChanged] = useState('');
  const checkinId = checkIn?.id ?? null;

  useEffect(() => {
    setPreview(null);
    setError('');
    setChosen(null);
    setChecking(false);
    setChanged('');
    if (!checkinId) return;
    let current = true;
    posMessagesApi
      .pickupNotice(checkinId)
      .then((p) => {
        if (current) setPreview(p);
      })
      .catch((failure) => {
        if (current) setError(failure instanceof Error ? failure.message : 'The pickup notice could not be prepared. Try again in a moment.');
      });
    return () => {
      current = false;
    };
  }, [checkinId]);

  const recipient = preview ? asRecipient(preview) : null;

  const choose = (o: PickupNoticeOption) => {
    setChosen(o);
    setChanged('');
    setChecking(true);
  };

  const sent = (m: PosMessage) => {
    if (!checkinId || !chosen) return;
    onSent({ checkinId, notice: chosen.notice, createdAt: m.createdAt, state: m.state, reason: m.reason });
  };

  /** After a refusal for a number or words that changed: the stay as the platform gives it now. */
  const reread = async (): Promise<Recipient | null> => {
    if (!checkinId || !chosen) return null;
    const p = await posMessagesApi.pickupNotice(checkinId);
    setPreview(p);
    const same = p.options.find((o) => o.notice === chosen.notice) ?? null;
    if (!same || !p.recipient) return null;
    setChosen(same);
    return asRecipient(p);
  };

  return (
    <>
      <Dialog open={!!checkIn && !checking} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-w-md max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Send pickup notice</DialogTitle>
            <DialogDescription>
              {preview ? `To ${preview.guardianName}, about ${preview.childName}. ` : ''}Choose a text. You check it before anything is sent.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 text-sm">
            {changed && (
              <p role="alert" className="text-red-500">
                {changed}
              </p>
            )}
            {error ? (
              <p role="alert" className="text-red-500">
                {error}
              </p>
            ) : !preview ? (
              <p role="status" className="flex items-center gap-2 text-muted-foreground">
                <Loader2 className="w-4 h-4 animate-spin" />
                Loading…
              </p>
            ) : preview.options.length === 0 ? (
              <p>{preview.reason ?? 'There is no pickup notice to send for this child.'}</p>
            ) : (
              preview.options.map((o) => (
                <button
                  key={o.notice}
                  type="button"
                  onClick={() => choose(o)}
                  className="w-full text-left rounded-lg border px-3 py-2.5 hover:bg-muted/50 flex flex-col gap-1"
                >
                  <span className="flex items-center gap-1.5 font-semibold">
                    <BellRing className="w-3.5 h-3.5 shrink-0" />
                    {o.label}
                  </span>
                  <span className="text-xs text-muted-foreground break-words">{o.body}</span>
                </button>
              ))
            )}
          </div>
          <div className="flex justify-end">
            <Button type="button" variant="outline" onClick={onClose}>
              Close
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      {preview && recipient && chosen && (
        <CheckAndSend
          recipient={recipient}
          text={chosen.body}
          numberNote={preview.recipient ? PICKUP_PHONE_SOURCE_LABEL[preview.recipient.source] : undefined}
          open={checking}
          onOpenChange={(o) => {
            if (!o) onClose();
          }}
          onSent={sent}
          sendWith={(key) =>
            posMessagesApi.sendPickupNotice(
              { checkinId: preview.checkinId, notice: chosen.notice, expectedPhone: recipient.phone, expectedBody: chosen.body },
              key,
            )
          }
          reread={reread}
          onRecipientChanged={(r) => {
            if (r) return;
            // The text on offer is gone (time up, no number, child released): back to the choice, nothing sent.
            setChecking(false);
            setChanged('Not sent: the stay changed since the window opened. Check the texts below again.');
          }}
        />
      )}
    </>
  );
}
