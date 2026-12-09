import { TicketType, SupervisionPolicy, ChildFoodProvision } from '@/types';
import {
  resolveGroupRequirements,
  resolveSupervisionOutcome,
  confirmationsSatisfied,
} from '@/lib/supervision';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { ChildDobPicker } from '@/components/shared/ChildDobPicker';
import { ageFromDob } from '@/lib/childDob';
import {
  ShieldAlert,
  ShieldCheck,
  Baby,
  UserCheck,
  ArrowLeft,
  Check,
  Camera,
} from 'lucide-react';
import { slotPhotoState, type LastPhotoState } from '@/lib/returningFamily';
import { supervisionIncluded } from '@/lib/campaigns';

// One anonymous kid pulled out of the cart for door-flow supervision. The whole
// draft (names, ages, waiver + consent fields) is LIFTED in Till so the staff
// gate and the customer consent screen read/write the same single state.
export interface SupervisedSlot {
  id: string;
  // The cart line this kid came from (so the conversion knows which ticket /
  // extras to preserve), plus the play ticket priced for the child's drop-off.
  sourceLineId: string;
  ticketType: TicketType;
  name: string;
  age: string; // derived/parsed age string; kept in sync with dateOfBirth when set
  // Real date of birth (ISO YYYY-MM-DD) captured via the low-tap picker. When
  // present it is the source of truth — `age` is re-derived from it so the
  // supervision band stays correct on the visit date (slotAge prefers this).
  dateOfBirth?: string;
  waived: boolean;
  // Consent fields (captured on the customer screen, mirrored here).
  allergiesMedical: string;
  /**
   * SCRUM-1020 fix round — a saved child's medical notes (the record's own
   * field beside the allergy line), for the family's display to show and
   * update. Set from the profile; written back only when the family changed it.
   */
  medicalNotes?: string;
  foodRestrictions: string;
  mayOrderFood: boolean;
  // Prepaid food provision chosen by the parent on the customer consent screen.
  // When present, mayOrderFood is derived from mode !== 'none'.
  foodProvision?: ChildFoodProvision;
  childPhotoUrl?: string;
  // Customer-chosen nanny billing start time ("HH:MM"). Online /book flow only —
  // the reception door flow ignores this (nanny timing is handled in-park there).
  nannyStartTime?: string;
  // Links this slot to a SavedChild on the member's profile when it was pre-filled
  // from a saved profile. On capture, a slot WITH this updates that saved child;
  // a slot WITHOUT it is added as a brand-new saved child. Never carries a photo.
  savedChildId?: string;
  // Staff/parent opt-in: register a 'none'-requirement (no-fee) child for the
  // identical supervised drop-off flow anyway (consent/photo/allergy/dietary/
  // credit/pickup), at ฿0. Only meaningful when the child's BASE requirement is
  // 'none' — see resolveSupervisionOutcome. Ignored/cleared once age makes
  // supervision mandatory; a waived-down mandatory child is unaffected.
  optIn?: boolean;
  /**
   * SCRUM-1018 — staff's answer on this saved child's photo from the last
   * visit: `matches` reuses that stored photo (`childPhotoUrl` then holds its
   * signed address, for the screens), `new` takes one today. Kept with the
   * child it was given for: a place that changes child drops it.
   */
  lastPhotoChoice?: { childId: string; fromCheckinId: string; choice: 'matches' | 'new' };
  /**
   * SCRUM-1020 — the saved child's allergy and medical notes in this place
   * were last changed by the family on the paired customer display (the
   * audit row of the write names it); a change on the till clears it.
   */
  careSource?: 'display';
  /** SCRUM-1020 — the family said plainly, on the display, that this child has no allergies or medical needs. */
  careNoneConfirmed?: boolean;
  /**
   * SCRUM-1054 — the parent's tick on the form: this child may order food
   * with the ticket's included credit (`lib/dropOffFoodCredit`). Read only
   * while the ticket includes credit and no extra food is chosen.
   */
  orderWithIncludedCredit?: boolean;
}

// Parse the raw age input to a non-negative integer, or null if not yet valid.
export function parseAge(raw: string): number | null {
  const n = Number(raw);
  if (!raw.trim() || !Number.isFinite(n) || n < 0) return null;
  return Math.floor(n);
}

// The slot's effective age: derived from the captured DOB against the visit date
// (`asOfDate`, default today) when one is present, else the stored numeric age.
// Use this (not parseAge) anywhere a supervision requirement or age display is
// computed so DOB records resolve for the correct visit and never go stale. Pass
// `asOfDate` for non-today visits (e.g. an online booking's scheduled date).
export function slotAge(
  slot: { dateOfBirth?: string; age: string },
  asOfDate?: Date,
): number | null {
  if (slot.dateOfBirth) return ageFromDob(slot.dateOfBirth, asOfDate);
  return parseAge(slot.age);
}

const REQUIREMENT_META = {
  nanny: { label: 'Nanny required', icon: UserCheck, badge: 'destructive' as const },
  drop_off: { label: 'Drop-off required', icon: ShieldAlert, badge: 'destructive' as const },
  none: { label: 'No supervision needed', icon: ShieldCheck, badge: 'secondary' as const },
};

interface SupervisionGateProps {
  guestForm?: React.ReactNode;
  slots: SupervisedSlot[];
  parentName: string;
  consentAck: boolean;
  policy: SupervisionPolicy;
  // Confirmations checklist ticked on the customer screen — required for ANY
  // unaccompanied registration, not just supervised ones (see ConsentCapture).
  acknowledgedConfirmationIds: string[];
  onUpdateSlot: (id: string, patch: Partial<SupervisedSlot>) => void;
  onToggleWaiver: (id: string) => void;
  onBack: () => void;
  onContinue: () => void;
  // True while Continue's work is in flight — the children are being saved to
  // the member's record (SCRUM-233), which is a round trip that can fail.
  busy?: boolean;
  /**
   * SCRUM-857 — the family's confirmation that the number on the form is the
   * one for the chosen channel, and whether the number can take messages at
   * all. Given by the counter till; a till that does not pass them (the
   * phone till) is gated as before.
   */
  contactConfirmed?: boolean;
  contactPhoneProblem?: 'empty' | 'invalid' | null;
  onEditContact?: () => void;
  /**
   * SCRUM-915 — the phone till has no customer screen beside this gate: its
   * Continue is how the family's form opens on the phone itself (handed to
   * the parent), so it can be pressed while the form still needs something,
   * and the till decides whether it opens the form or moves the sale on.
   */
  continueOpensForm?: boolean;
  /**
   * SCRUM-1018 — each saved child's photo from the last visit, by child, and
   * staff's answer on it: "Still matches" reuses it, "Take a new one" takes
   * one today as before. Given by the counter till; absent, nothing changes.
   */
  lastPhotos?: Readonly<Record<string, LastPhotoState>>;
  onPhotoChoice?: (slotId: string, choice: 'matches' | 'new') => void;
  /**
   * SCRUM-1204 — the form's own heading when it is not a sale of children
   * playing alone: Add Drop-Off for a child already inside, whose parent is
   * leaving. Absent, the heading is as it always was.
   */
  heading?: { title: string; subtitle: string };
}

const SHORT_DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/**
 * SCRUM-1018 — the last visit's photo of a returning child, on staff's card:
 * the photo staff compare with the child and guardian in front of them, and
 * the two answers. Staff's own English, like the rest of the gate.
 */
export function LastPhotoChoice({ slot, last, onChoice }: {
  slot: SupervisedSlot;
  last: LastPhotoState | undefined;
  onChoice: (choice: 'matches' | 'new') => void;
}) {
  const state = slotPhotoState(slot, last && slot.savedChildId ? { [slot.savedChildId]: last } : {});
  if (last?.status === 'loading' && state === 'awaits') {
    return <p className="mt-3 text-sm text-muted-foreground" data-testid="last-photo-loading">Looking for the photo from the last visit…</p>;
  }
  if (last?.status !== 'found') return null;
  const taken = SHORT_DATE.format(new Date(last.takenAt));
  // The owner's two answers only: once "Take a new one" is pressed the
  // photo is taken today, with no way back to the old one.
  if (state === 'today') {
    return (
      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-muted-foreground" data-testid="last-photo-new">
        <Camera className="h-4 w-4 shrink-0" />
        <span>A new photo is taken today.</span>
      </div>
    );
  }
  return (
    <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-background/40 p-3" data-testid="last-photo-choice">
      <img src={last.url} alt={`${slot.name.trim() || 'The child'} with the guardian, ${taken}`}
        className="h-24 w-24 shrink-0 rounded-lg object-cover" />
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-sm">
          {state === 'reused'
            ? `Using the photo from the last visit (${taken}).`
            : `Photo from the last visit (${taken}). Does it still match the child and the guardian here?`}
        </p>
        <div className="flex flex-wrap gap-2">
          {state === 'awaits' && (
            <Button size="sm" className="h-8 text-sm" onClick={() => onChoice('matches')}>
              <Check className="mr-1.5 h-3.5 w-3.5" /> Still matches
            </Button>
          )}
          <Button size="sm" variant="outline" className="h-8 text-sm" onClick={() => onChoice('new')}>
            <Camera className="mr-1.5 h-3.5 w-3.5" /> Take a new one
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * Door-flow supervision gate (staff side). Shown when a ticket sale is
 * unaccompanied (no adults + anonymous kids). Each child must be named + aged so
 * the configurable policy can resolve its requirement (nanny / drop-off / none).
 * Staff may waive a drop-off child that an older sibling covers (audited in
 * Till). Continue is blocked until every child is named + aged AND, for the
 * children who still need supervision, the customer screen has captured a photo
 * per child plus the parent's name and explicit consent.
 */
export function SupervisionGate({
  guestForm,
  slots,
  parentName,
  consentAck,
  policy,
  acknowledgedConfirmationIds,
  onUpdateSlot,
  onToggleWaiver,
  onBack,
  onContinue,
  busy = false,
  contactConfirmed,
  contactPhoneProblem,
  onEditContact,
  continueOpensForm = false,
  lastPhotos,
  onPhotoChoice,
  heading,
}: SupervisionGateProps) {
  // Only resolve children with a valid age — feeding a placeholder age for a
  // not-yet-typed child would trip the policy's "no band" warning on every
  // keystroke. An un-aged child shows no requirement until its age is entered.
  const resolved = resolveGroupRequirements(
    slots
      .filter((s) => slotAge(s) !== null)
      .map((s) => ({ id: s.id, age: slotAge(s)! })),
    policy,
  );
  const byId = new Map(resolved.map((r) => [r.id, r]));

  const rows = slots.map((slot) => {
    const r = byId.get(slot.id);
    const aged = slotAge(slot) !== null;
    const requirement = aged ? r?.requirement ?? 'none' : 'none';
    const waiverEligible = aged ? !!r?.waiverEligible : false;
    const outcome = aged
      ? resolveSupervisionOutcome(requirement, slot.waived, slot.optIn)
      : { effective: 'none' as const, needsConsent: false, service: null };
    return {
      slot,
      aged,
      requirement,
      waiverEligible,
      effective: outcome.effective,
      needsConsent: outcome.needsConsent,
      optedIn: outcome.service === 'none',
    };
  });

  const anyNeedsConsent = rows.some((r) => r.needsConsent);
  // Every supervised child must have a photo captured on the customer screen.
  const photosOk = rows.every((r) => !r.needsConsent || !!r.slot.childPhotoUrl);
  const consentOk =
    !anyNeedsConsent || (parentName.trim().length > 0 && consentAck && photosOk);
  const allIdentified = rows.every((r) => r.slot.name.trim().length > 0 && r.aged);
  // Confirmations must be ticked for ANY unaccompanied registration, even one
  // where every child ends up needing no service (e.g. an all-9+ group, each
  // registered at no fee). SCRUM-1052 — after a waiver too: the covering
  // sibling is registered at no fee, so the family agrees to the form.
  const confirmationsOk =
    slots.length === 0 || confirmationsSatisfied(policy, acknowledgedConfirmationIds);

  // Build a plain-language list of everything still blocking payment.
  const blockers: string[] = [];
  for (const r of rows) {
    const who = r.slot.name.trim() || 'This child';
    if (!r.slot.name.trim()) blockers.push('Every child needs a name.');
    else if (!r.aged) blockers.push(`${who} needs an age.`);
    // Walk 2, W15 — a Golden Ticket child left with us has the supervision included: said so, not asked for.
    else if (r.effective === 'nanny') blockers.push(supervisionIncluded(r.slot.ticketType)
      ? `${who} (age ${slotAge(r.slot)}) is looked after by a Nanny — included with the ticket.`
      : `${who} (age ${slotAge(r.slot)}) needs a nanny before payment.`);
    else if (r.effective === 'drop_off') blockers.push(supervisionIncluded(r.slot.ticketType)
      ? `${who} (age ${slotAge(r.slot)}) is in Drop-Off — included with the ticket.`
      : `${who} (age ${slotAge(r.slot)}) needs drop-off supervision.`);
    // Photo is independent of the requirement type — flag it separately.
    if (r.needsConsent && !r.slot.childPhotoUrl) blockers.push(`${who} needs a photo taken.`);
  }
  if (anyNeedsConsent && (parentName.trim().length === 0 || !consentAck)) {
    blockers.push('Parent must give their name and consent on the customer screen.');
  }
  if (!confirmationsOk) {
    blockers.push('Parent must accept every required confirmation on the customer screen.');
  }
  // SCRUM-857 — the number the child's messages go to must be one that can
  // take them, and the family must have confirmed it is the one for the
  // channel (the owner's ruling of 8 November). Only when the till passes
  // these, and only for a registration that will be written (consent needed).
  // SCRUM-1018 — neither till asks the confirmation any more (the number is
  // shown, not asked; on the phone till since c77cfa7a5): they pass the
  // number's problem alone, and the number must still be one that can take
  // messages. `contactConfirmed` stays for a caller that still asks it.
  const contactAsked = anyNeedsConsent && (contactConfirmed !== undefined || contactPhoneProblem !== undefined);
  const contactOk = !contactAsked || contactPhoneProblem == null && contactConfirmed !== false;
  const showContactWarning = contactAsked && !!contactPhoneProblem && !!onEditContact;
  if (!showContactWarning && contactAsked && contactPhoneProblem === 'empty') {
    blockers.push('Parent must give the number for messages about their child on the customer screen.');
  } else if (!showContactWarning && contactAsked && contactPhoneProblem === 'invalid') {
    blockers.push("The parent's number doesn't look like a mobile that can receive messages — check it with them.");
  } else if (contactAsked && !contactPhoneProblem && contactConfirmed === false) {
    blockers.push('Parent must confirm that the number is the one for their messaging channel on the customer screen.');
  }
  // De-dupe the generic "needs a name" line.
  const uniqueBlockers = Array.from(new Set(blockers));
  const canContinue = allIdentified && consentOk && confirmationsOk && contactOk;

  /*
   * SCRUM-963 — on a phone (under 520 pixels) the heading, the children's
   * cards and the "Before payment" list scroll as one part above Back and
   * Continue, so each card keeps its height where the list and the buttons
   * took the screen (a sliver at 360 by 740), and each child's name has its
   * own line, the age under it, so a name can be read as it is typed. The
   * part is `display: contents` from 520 pixels up: the counter till draws
   * the gate exactly as before.
   */
  return (
    <div className="flex h-full flex-col">
      {guestForm ? <div className="min-h-0 flex-1" data-testid="staff-guest-form">{guestForm}</div> : <div className="contents max-[520px]:flex max-[520px]:min-h-0 max-[520px]:flex-1 max-[520px]:flex-col max-[520px]:overflow-y-auto" data-testid="gate-scroll">
      <div className="mb-4 flex items-center gap-3">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-400">
          <ShieldAlert className="h-6 w-6" />
        </div>
        <div>
          <h2 className="text-2xl font-bold">{heading?.title ?? 'Children playing alone'}</h2>
          <p className="text-sm text-muted-foreground">
            {heading?.subtitle ?? 'No adult on this sale. Name each child and confirm their age so we know who needs supervision.'}
          </p>
        </div>
      </div>

      {/* On an iPad held sideways (768 to 1279 wide) the list was squeezed to
          nothing under the agreements and "Before payment" drew over the
          child's row: there the list keeps its own height and the till's
          step scrolls as one (`pages/Till.tsx`), Back and Continue at its foot. */}
      <div className="flex-1 space-y-3 overflow-y-auto pr-1 max-[520px]:overflow-visible md:max-xl:overflow-visible">
        {rows.map(({ slot, aged, requirement, waiverEligible, effective, optedIn, needsConsent }) => {
          const meta = REQUIREMENT_META[effective];
          const Icon = meta.icon;
          return (
            <div
              key={slot.id}
              className="rounded-2xl border border-border bg-card p-4"
            >
              <div className="flex items-center gap-3 max-[520px]:flex-wrap">
                <Baby className="h-5 w-5 shrink-0 text-muted-foreground" />
                {/* SCRUM-1060 — `md:` too: the plain Input drops to text-sm from
                    768px up, so a typed name was small inside the large box. */}
                <Input
                  value={slot.name}
                  onChange={(e) => onUpdateSlot(slot.id, { name: e.target.value })}
                  placeholder="Child's name"
                  className="h-12 flex-1 text-lg md:text-lg"
                />
                <div className="w-36 shrink-0 max-[520px]:w-full">
                  <ChildDobPicker
                    dateOfBirth={slot.dateOfBirth}
                    age={parseAge(slot.age)}
                    childName={slot.name}
                    onChange={({ dateOfBirth, age }) =>
                      onUpdateSlot(slot.id, { dateOfBirth, age: String(age) })
                    }
                  />
                </div>
              </div>

              {aged && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Badge variant={meta.badge} className="gap-1.5 px-2.5 py-1 text-sm">
                    <Icon className="h-4 w-4" />
                    {meta.label}
                  </Badge>
                  {slot.waived && (
                    <Badge variant="outline" className="gap-1.5 px-2.5 py-1 text-sm text-emerald-400">
                      <Check className="h-3.5 w-3.5" /> Waived — sibling covers
                    </Badge>
                  )}
                  {waiverEligible && (
                    <Button
                      size="sm"
                      variant={slot.waived ? 'secondary' : 'outline'}
                      className="h-8 text-sm"
                      onClick={() => onToggleWaiver(slot.id)}
                    >
                      {slot.waived
                        ? 'Undo waiver'
                        : `Waive — older sibling (${policy.siblingWaiver.guardianMinAge}+) covers`}
                    </Button>
                  )}
                  {effective === 'none' && requirement !== 'none' && !slot.waived && (
                    <span className="text-sm text-muted-foreground">No supervision required</span>
                  )}
                  {requirement === 'none' && optedIn && (
                    <Badge variant="outline" className="gap-1.5 px-2.5 py-1 text-sm text-emerald-400">
                      <Check className="h-3.5 w-3.5" /> Registered for drop-off — no fee
                    </Badge>
                  )}
                </div>
              )}
              {aged && needsConsent && slot.savedChildId && onPhotoChoice && (
                <LastPhotoChoice slot={slot} last={lastPhotos?.[slot.savedChildId]}
                  onChoice={(choice) => onPhotoChoice(slot.id, choice)} />
              )}
            </div>
          );
        })}
      </div>

      {uniqueBlockers.length > 0 && (
        <div className="mt-4 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4">
          <div className="mb-1 flex items-center gap-2 text-sm font-semibold text-amber-800 dark:text-amber-300">
            <ShieldAlert className="h-4 w-4" /> Before payment
          </div>
          <ul className="space-y-1 text-sm text-amber-900/90 dark:text-amber-200/90">
            {uniqueBlockers.map((b, i) => (
              <li key={i}>• {b}</li>
            ))}
          </ul>
        </div>
      )}
      </div>}

      {showContactWarning && (
        <div className="mt-2 shrink-0 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2" data-testid="payment-contact-warning">
          <p role="status" className="text-sm font-medium text-amber-900 dark:text-amber-200">
            {contactPhoneProblem === 'empty'
              ? 'Before payment, enter the guardian’s mobile number and country code.'
              : 'Payment is blocked. Check the guardian’s mobile number and country code.'}
          </p>
          <Button type="button" variant="link" disabled={busy} className="h-auto px-0 py-2" onClick={onEditContact}>Edit guardian contact</Button>
        </div>
      )}

      {/* SCRUM-954 — on a phone "Continue to payment" was wider than what the
          row left it and ran to the screen's edge: it may now take less than
          its words (`min-w-0`) and wrap them, with a phone's padding. Where
          the words fit, as on the counter till, nothing moves. */}
      <div className="mt-4 flex gap-3 md:max-xl:mt-1 md:max-xl:pt-3 md:max-xl:sticky md:max-xl:bottom-0 md:max-xl:z-10 md:max-xl:pb-1 md:max-xl:bg-background md:max-xl:bg-linear-to-b md:max-xl:from-card/30 md:max-xl:to-card/30">
        <Button
          variant="outline"
          size="lg"
          className="h-14 shrink-0 rounded-2xl px-6 text-lg max-[520px]:px-4"
          onClick={onBack}
        >
          <ArrowLeft className="mr-2 h-5 w-5" /> Back
        </Button>
        <Button
          size="lg"
          className="h-14 min-w-0 flex-1 whitespace-normal rounded-2xl text-lg font-bold max-[520px]:px-4 max-[520px]:leading-tight"
          disabled={!(canContinue || continueOpensForm) || busy}
          onClick={onContinue}
        >
          {busy ? 'Saving…' : 'Continue to payment'}
        </Button>
      </div>
    </div>
  );
}
