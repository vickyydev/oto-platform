import { Camera, Loader2, Monitor, RotateCcw, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { displayPhotoFailureLine, type DisplayPhotoFailure, type DisplayPhotoOffer } from '@/lib/displayPhoto';

/**
 * SCRUM-1088 — THE TILL'S CHOICE: THE CUSTOMER DISPLAY'S CAMERA OR ITS OWN.
 *
 * Shown under a staff photo frame (`CameraCapture`) where the till can ask a
 * paired display for the photo (`useDisplayPhoto`). Staff English only, as the
 * rest of the till's staff screens: one button per connected display beside
 * "Use this tablet's camera", what the display is doing while it takes the
 * photo with a Cancel, and a plain line when it could not.
 */

export type DisplayPhotoPhase = 'idle' | 'asking' | 'started' | 'collecting';

const RUNNING_LINES: Record<Exclude<DisplayPhotoPhase, 'idle'>, string> = {
  asking: 'Asking the customer display…',
  // SCRUM-1230 — the display's camera waits for the family's own press.
  started: 'The camera is open on the customer display. The family presses “Take the photo” on their screen when they are ready.',
  collecting: 'Getting the photo from the customer display…',
};

export const DISPLAY_PHOTO_TAKEN_LINE = 'Taken on the customer display. Keep it, or take it again.';
export const DISPLAY_PHOTO_NOT_CONNECTED_LINE = 'The customer display is not connected.';

/** "Take it on the customer display", or by the display's name when the till has more than one. */
export function displayPhotoButtonLabel(name: string, single: boolean, again: boolean): string {
  return `Take it ${again ? 'again ' : ''}on ${single ? 'the customer display' : name}`;
}

export function tabletCameraLabel(device: 'tablet' | 'phone'): string {
  return `Use this ${device}'s camera`;
}

export function DisplayPhotoChoice({ offer, phase, taken, failure, tablet, onAsk, onCancel, onTablet }: {
  offer: DisplayPhotoOffer;
  phase: DisplayPhotoPhase;
  /** The picture in the frame came from the display. */
  taken: boolean;
  failure: DisplayPhotoFailure | null;
  /** Offer the till's own camera here (the frame is empty, or holds the display's picture). */
  tablet: boolean;
  onAsk: (displayId: string) => void;
  onCancel: () => void;
  onTablet: () => void;
}) {
  if (phase !== 'idle') {
    return <div className="mt-3 space-y-3" data-testid="display-photo-choice">
      <p role="status" className="flex items-center gap-2 text-sm text-foreground/80" data-testid="display-photo-status">
        <Loader2 className="h-4 w-4 shrink-0 animate-spin" />{RUNNING_LINES[phase]}</p>
      <Button size="lg" variant="outline" className="h-12 w-full rounded-2xl" onClick={onCancel}>
        <X className="mr-2 h-5 w-5" />Cancel
      </Button>
    </div>;
  }
  const line = failure ? displayPhotoFailureLine(failure, offer.device)
    : taken ? DISPLAY_PHOTO_TAKEN_LINE
      : offer.displays.length === 0 && offer.notConnected ? DISPLAY_PHOTO_NOT_CONNECTED_LINE : '';
  const single = offer.displays.length === 1;
  return <div className="mt-3 space-y-3" data-testid="display-photo-choice">
    {/* One under the other, the whole label on each: the photo column is narrow beside the care notes. */}
    {(offer.displays.length > 0 || tablet) && <div className="grid gap-2">
      {offer.displays.map((item) => (
        <Button key={item.id} size="lg" className="h-auto min-h-12 w-full whitespace-normal rounded-2xl py-2 text-base"
          onClick={() => onAsk(item.id)}>
          {taken ? <RotateCcw className="mr-2 h-5 w-5 shrink-0" /> : <Monitor className="mr-2 h-5 w-5 shrink-0" />}
          <span>{displayPhotoButtonLabel(item.name, single, taken)}</span>
        </Button>
      ))}
      {tablet && <Button size="lg" variant="outline"
        className="h-auto min-h-12 w-full whitespace-normal rounded-2xl border-foreground/20 bg-foreground/5 py-2 text-base text-foreground hover:bg-foreground/10"
        onClick={onTablet}>
        <Camera className="mr-2 h-5 w-5 shrink-0" /><span>{tabletCameraLabel(offer.device)}</span>
      </Button>}
    </div>}
    {line && <p role="status" className="text-sm text-foreground/80" data-testid="display-photo-line">{line}</p>}
  </div>;
}
