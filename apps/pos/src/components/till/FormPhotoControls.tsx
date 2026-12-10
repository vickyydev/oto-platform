import { Baby, Camera } from 'lucide-react';
import { CameraCapture } from '@/components/shared/CameraCapture';
import type { DisplayPhotoOffer } from '@/lib/displayPhoto';
import { slotPhotoState, type LastPhotoState } from '@/lib/returningFamily';
import { LastPhotoChoice, type SupervisedSlot } from './SupervisionGate';

/**
 * SCRUM-1230 — THE PHOTO CONTROLS STAND ON THE TILL'S FORM (the owner, 10
 * December: staff had to open Edit details to find the photo). While the till
 * follows the family's form on the paired display, each child who needs a
 * photo shows here, beside that form: the photo or "No photo yet", the camera
 * Edit details has (this tablet's camera, and the customer display where the
 * till offers it), and for a saved child with a kept earlier photo that photo
 * with "Still matches" / "Take a new one". The same components as Edit
 * details and the gate's cards; staff's own English. A photo staff reuse is
 * shown by its "Still matches" card alone, with "Take a new one".
 */
export function FormPhotoControls({ slots, needsPhoto, lastPhotos, onUpdateSlot, onPhotoChoice, displayPhoto, busy = false }: {
  slots: readonly SupervisedSlot[];
  /** The children a photo is needed for (in care). */
  needsPhoto: readonly string[];
  lastPhotos: Readonly<Record<string, LastPhotoState>>;
  onUpdateSlot: (id: string, patch: Partial<SupervisedSlot>) => void;
  onPhotoChoice: (slotId: string, choice: 'matches' | 'new') => void;
  displayPhoto?: DisplayPhotoOffer;
  /** The registration is being written: nothing here can be pressed meanwhile. */
  busy?: boolean;
}) {
  const shown = slots.filter((slot) => needsPhoto.includes(slot.id));
  if (shown.length === 0) return null;
  return <section className="space-y-4 rounded-xl border bg-card p-3" data-testid="form-photo-controls" inert={busy}
    aria-label="Children's photos">
    <h3 className="flex items-center gap-2 text-sm font-semibold"><Camera className="h-4 w-4 shrink-0" />Photos</h3>
    {shown.map((slot) => {
      const state = slotPhotoState(slot, lastPhotos);
      return <div key={slot.id} className="space-y-2" data-testid="form-photo-child">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Baby className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 truncate">{slot.name.trim() || 'This child'}</span>
        </div>
        {state !== 'reused' && <CameraCapture value={slot.childPhotoUrl}
          onCapture={(dataUrl) => onUpdateSlot(slot.id, { childPhotoUrl: dataUrl })}
          onClear={() => onUpdateSlot(slot.id, { childPhotoUrl: undefined })}
          display={displayPhoto ? { offer: displayPhoto, subject: 'child_with_guardian' } : undefined} preferBackCamera />}
        {slot.savedChildId && <LastPhotoChoice slot={slot} last={lastPhotos[slot.savedChildId]}
          onChoice={(choice) => onPhotoChoice(slot.id, choice)} />}
      </div>;
    })}
  </section>;
}
