import { createPortal } from 'react-dom';
import { BellRing } from 'lucide-react';
import { Button } from '@/components/ui/button';

/**
 * SCRUM-1220 — THE TILL CANNOT MISS THE FAMILY'S DONE (the owner, 10
 * December: he saw no sign on the till that the family had finished the
 * drop-off form on the display).
 *
 * Once the family presses Done, a notice stands over whatever the till shows,
 * a dialog included ("Edit details", the staff checks), until staff press OK,
 * the sale moves on, or the form opens for the family again. It says what is
 * left for staff: the photo still to take, a number to correct, then Continue.
 * The line under the till's copy of the form says the same, smaller; the lock
 * screen says it while the till is locked (`lib/lockedFamilyForm`). Staff's
 * own English, as every till line.
 */
export interface FamilyFormNoticeText {
  kind: 'finished' | 'finishing' | 'not_saved';
  title: string;
  detail: string;
}

export function familyFormNotice(input: {
  /** The family's Done is being saved: the sale moves on by itself. */
  finishing: boolean;
  /** Why the family's last Done could not be saved, if it could not. */
  notSaved: string | null;
  /** The family finished the form on the display and it waits for staff. */
  finished: boolean;
  photoStillNeeded: boolean;
  numberToCorrect: boolean;
}): FamilyFormNoticeText | null {
  if (input.finishing) {
    return { kind: 'finishing', title: 'The family pressed Done on the display.',
      detail: 'The children are being registered; the sale then moves on by itself.' };
  }
  if (input.notSaved) {
    return { kind: 'not_saved', title: 'The family pressed Done, but it could not be saved.',
      detail: `${input.notSaved} Check it with them; they press Done again, or press Continue here.` };
  }
  if (!input.finished) return null;
  const left = [
    ...(input.photoStillNeeded ? ["take each child's photo"] : []),
    ...(input.numberToCorrect ? ["correct the parent's number in Edit details"] : []),
  ];
  return { kind: 'finished', title: 'The family has finished the form on the display.',
    detail: left.length > 0
      ? `It is with you now: ${left.join(', ')}, then press Continue.`
      : 'It is with you now: check the details, then press Continue. Edit details still changes anything.' };
}

export function FamilyFormNotice({ notice, onClose }: { notice: FamilyFormNoticeText | null; onClose: () => void }) {
  if (!notice || typeof document === 'undefined') return null;
  // Over an open dialog too: it takes its own presses (a modal dialog turns the
  // rest of the page off), and a press here does not close the dialog under it.
  return createPortal(
    <div role="alert" data-testid="family-form-notice" data-kind={notice.kind} style={{ pointerEvents: 'auto' }}
      onPointerDown={(event) => event.stopPropagation()}
      className="fixed inset-x-0 top-3 z-[200] mx-auto flex w-[min(42rem,94vw)] items-start gap-3 rounded-xl border-2 border-primary bg-primary px-5 py-4 text-primary-foreground shadow-2xl">
      <BellRing className="mt-0.5 h-6 w-6 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-lg font-bold">{notice.title}</p>
        <p className="mt-1 text-base">{notice.detail}</p>
      </div>
      <Button variant="secondary" className="min-h-11 shrink-0" data-testid="family-form-notice-ok" onClick={onClose}>OK</Button>
    </div>,
    document.body,
  );
}
