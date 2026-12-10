import { useState } from 'react';
import { Baby } from 'lucide-react';
import type { DisplayPhotoOffer } from '@/lib/displayPhoto';
import type { FoundChargeForm } from '@/lib/supervisionAddition';
import { Button } from '@/components/ui/button';
import { CameraCapture } from '@/components/shared/CameraCapture';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

/**
 * SCRUM-1204 — RESUME AN ADD DROP-OFF WHOSE FORM DID NOT SAVE WHOLE.
 *
 * A charge found again after a reload, whose Drop-Off form saved everything
 * but the child's photo, is resumed here: the same form for the same child
 * and visit, showing what it saved (who collects, and the contact number,
 * shown and never ticked for the family) and asking only the photo. The
 * photo is saved on that same form (`onSave`), and only then does the till
 * open the payment step on the SAME charge. Back closes this and leaves the
 * charge's card, with its Resume and Cancel.
 */
export function FoundDropOffForm({
  childName,
  bandShortCode,
  receiptNumber,
  form,
  displayPhoto,
  onSave,
  onClose,
}: {
  childName: string;
  bandShortCode: string;
  receiptNumber: string | null;
  form: FoundChargeForm;
  displayPhoto?: DisplayPhotoOffer;
  /** Saves the photo on the same form, then opens the payment step; answers why not, in plain words. */
  onSave: (photo: string) => Promise<string | null>;
  onClose: () => void;
}) {
  const [photo, setPhoto] = useState<string | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const save = async () => {
    if (!photo || saving) return;
    setSaving(true);
    setProblem(null);
    try {
      const why = await onSave(photo);
      if (why) setProblem(why);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto" data-testid="found-dropoff-form"
        onInteractOutside={(event) => event.preventDefault()} onEscapeKeyDown={(event) => event.preventDefault()}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Baby className="w-5 h-5 text-primary" />
            Add Drop-Off
          </DialogTitle>
          <DialogDescription>
            {childName} on wristband {bandShortCode}{receiptNumber ? ` (receipt ${receiptNumber})` : ''}. This Drop-Off was
            left unfinished: its form is saved, but {childName}'s photo is not. Take the photo, then take the payment.
          </DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[auto,1fr] gap-x-3 gap-y-1 rounded-lg bg-muted p-3 text-sm" data-testid="found-dropoff-form-saved">
          <dt className="text-muted-foreground">Who collects</dt>
          <dd className="font-medium">{form.guardianName?.trim() || 'Not given'}</dd>
          <dt className="text-muted-foreground">Contact number</dt>
          <dd className="font-medium tabular-nums">
            {form.guardianPhone?.trim() || 'Not given'}
            {form.guardianPhone && form.contactChannel ? ` (${channelLabel(form.contactChannel)})` : ''}
          </dd>
        </dl>
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">{childName}'s photo (with parent / guardian in the shot)</p>
          <CameraCapture
            display={displayPhoto ? { offer: displayPhoto, subject: 'child_with_guardian' } : undefined}
            value={photo}
            onCapture={(dataUrl) => { setPhoto(dataUrl); setProblem(null); }}
            onClear={() => setPhoto(undefined)}
            unavailableNote="The camera cannot be used here. Take the photo on the customer display, or Cancel this Drop-Off."
            preferBackCamera
          />
        </div>
        {problem && (
          <div role="alert" className="text-sm font-medium text-rose-700 dark:text-rose-300" data-testid="found-dropoff-form-problem">
            {problem}
          </div>
        )}
        <div className="flex gap-2">
          <Button variant="outline" className="flex-1" disabled={saving} onClick={onClose}>
            Back
          </Button>
          <Button className="flex-1" disabled={!photo || saving} onClick={() => void save()} data-testid="found-dropoff-form-save">
            {saving ? 'Saving the photo…' : 'Save and take the payment'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function channelLabel(channel: string): string {
  if (channel === 'whatsapp') return 'WhatsApp';
  if (channel === 'telegram') return 'Telegram';
  return channel.charAt(0).toUpperCase() + channel.slice(1);
}
