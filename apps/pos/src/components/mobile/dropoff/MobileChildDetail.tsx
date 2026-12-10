import { CheckIn, ContactChannel } from '@/types';
import { CHANNEL_LABEL, normalizeChannel } from '@/lib/contactChannel';
import { arrivalOverdue, childNames, familyCheckInActions, familyCheckInNames, remainingMinutes, dueState, formatRemaining } from '@/lib/dropoff';
import { deriveWaStatus, showWaActions, waNotSent } from '@/lib/waConnection';
import { bahtText } from '@/lib/bahtText';
import { WaChip } from '@/components/dropoff/WaChip';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  ArrowLeft,
  BadgeCheck,
  Baby,
  MessageCircle,
  UserPlus,
  LogIn,
  LogOut,
  Pencil,
  AlertTriangle,
  Clock,
  Users,
  CalendarClock,
  ShieldCheck,
  Wallet,
  Ban,
  BellRing,
} from 'lucide-react';
import { WaActionPanel } from '@/components/dropoff/WaActionPanel';
import { PickupNoticeLine, offersPickupNotice } from '@/components/dropoff/PickupNoticeLine';
import type { PickupNoticeStatus } from '@/api/posMessages';
import {
  bookedForLabel,
  boardBookingOf,
  boardCancelAloneOf,
  cancelAloneLabel,
  cancelBookingBlockedBy,
  type CancellableBooking,
} from '@/components/dropoff/CancelBookingDialog';

interface MobileChildDetailProps {
  family: CheckIn[];
  onBack: () => void;
  onMessage: (checkIn: CheckIn) => void;
  onAssignNanny: (checkIn: CheckIn) => void;
  onCheckIn: (checkIn: CheckIn) => void;
  onCheckOut: (checkIn: CheckIn) => void;
  onMarkArrived: (checkIn: CheckIn) => void;
  /** Paid online and not redeemed yet: the booking, never a charge (SCRUM-730). */
  onRedeemBooking: (paidOnlineChild: CheckIn) => void;
  onEdit: (checkIn: CheckIn) => void;
  onResend: (checkIn: CheckIn) => void;
  onSimulateConfirm: (checkIn: CheckIn) => void;
  onMarkFailed: (checkIn: CheckIn) => void;
  onSaveAndResend: (checkIn: CheckIn, newPhone: string, newChannel: ContactChannel) => void;
  /** Opens the AuthorizedPickupSheet for this family's registration. */
  onManagePickups: (checkIn: CheckIn) => void;
  /** SCRUM-886 — "Cancel booking" on a waiting, unpaid family: opens the shared confirm. */
  onCancelBooking?: (booking: CancellableBooking) => void;
  /** SCRUM-733 — each child's last pickup notice, by stay id. */
  pickupNotices?: ReadonlyMap<string, PickupNoticeStatus>;
  /** SCRUM-733 — "Send pickup notice" on a child in Drop-Off or Nanny care now; absent for staff who cannot send. */
  onPickupNotice?: (checkIn: CheckIn) => void;
}

const NO_SALE: ReadonlySet<string> = new Set();

/** SCRUM-956 — the body's scroll area, its content no wider than the phone. */
export const PHONE_BODY = 'flex-1 min-h-0 [&_[data-radix-scroll-area-viewport]>div]:block!';

const fmtTime = (iso?: string) =>
  iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '';

/** SCRUM-960 — a waiting child's arrival box: red once its time has passed (`arrivalOverdue`). */
const scheduledTone = (scheduledFor: string): string =>
  arrivalOverdue(scheduledFor)
    ? 'border-red-500/30 bg-red-500/10 text-red-400'
    : 'border-violet-500/30 bg-violet-500/10 text-violet-400';

function ChildSection({
  child,
  showStatusBlock,
  onEdit,
  onAssignNanny,
  pickupStatus,
  onPickupNotice,
}: {
  child: CheckIn;
  showStatusBlock: boolean;
  onEdit: (c: CheckIn) => void;
  onAssignNanny: (c: CheckIn) => void;
  /** SCRUM-733 — this child's last pickup notice, when one was sent. */
  pickupStatus?: PickupNoticeStatus;
  /** SCRUM-733 — opens the pickup notice's choice; absent for staff who cannot send. */
  onPickupNotice?: (c: CheckIn) => void;
}) {
  const isNanny = child.serviceType === 'nanny';
  const pickup = offersPickupNotice(child);
  const remaining = child.status === 'in_park' ? remainingMinutes(child) : null;
  const due = dueState(remaining);
  const timerBg =
    due === 'overdue'
      ? 'text-red-400 bg-red-500/10 border-red-500/30'
      : due === 'due_soon'
        ? 'text-amber-400 bg-amber-500/10 border-amber-500/30'
        : 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30';

  return (
    <div className="rounded-2xl bg-card/50 border border-border p-4 space-y-3">
      {/* Identity row */}
      <div className="flex items-start gap-3">
        <div className="w-14 h-14 rounded-2xl overflow-hidden bg-muted shrink-0 flex items-center justify-center">
          {child.childPhotoUrl ? (
            <img src={child.childPhotoUrl} alt={child.childName} className="w-full h-full object-cover" />
          ) : (
            <span className="text-2xl font-black text-muted-foreground">
              {child.childName.charAt(0).toUpperCase()}
            </span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            {/* SCRUM-956 — a long name wraps between its words, inside the phone. */}
            <h3 className="min-w-0 text-base font-black break-words">{child.childName}</h3>
            <span className="text-xs font-bold rounded-full px-2 py-0.5 bg-muted text-muted-foreground">
              {child.childAge} yrs
            </span>
            <span
              className={`text-xs font-bold uppercase tracking-wide rounded-full px-2 py-0.5 ${
                isNanny ? 'bg-sky-500/15 text-sky-400' : 'bg-muted text-muted-foreground'
              }`}
            >
              {isNanny ? 'Nanny' : 'Drop-Off'}
            </span>
          </div>

          {child.assignedNannyName && (
            <div className="flex items-center gap-1 mt-1 text-sky-400 text-xs font-semibold">
              <Baby className="w-3 h-3" />
              {child.assignedNannyName}
            </div>
          )}
        </div>

        {/* Per-child edit + assign nanny */}
        <div className="flex items-center gap-1 shrink-0">
          {isNanny && child.status !== 'out' && (
            <button
              type="button"
              onClick={() => onAssignNanny(child)}
              aria-label={`Assign nanny to ${child.childName}`}
              className="w-9 h-9 flex items-center justify-center rounded-md text-muted-foreground hover:text-sky-400 hover:bg-sky-500/10 transition-colors"
            >
              <UserPlus className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => onEdit(child)}
            aria-label={`Edit ${child.childName}`}
            className="w-9 h-9 flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground transition-colors"
          >
            <Pencil className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Allergy / medical */}
      {child.allergiesMedical && (
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-3 py-2 flex items-start gap-2 text-amber-300">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wide text-amber-400 mb-0.5">
              Staff only · Allergy / medical
            </div>
            <div className="text-sm font-semibold leading-snug">{child.allergiesMedical}</div>
          </div>
        </div>
      )}

      {/* Food */}
      <div className="rounded-xl bg-muted/50 border border-border px-3 py-2 text-sm flex items-center justify-between">
        <span className="text-muted-foreground font-semibold">May order food</span>
        <span className={`font-bold ${child.mayOrderFood ? 'text-emerald-400' : 'text-red-400'}`}>
          {child.mayOrderFood ? 'Yes' : 'No'}
        </span>
      </div>

      {child.foodRestrictions && (
        <div className="rounded-xl bg-muted/50 border border-border px-3 py-2 text-sm">
          <span className="font-semibold text-muted-foreground">Dietary note: </span>
          {child.foodRestrictions}
        </div>
      )}

      {/* Status (shown when children have different statuses) */}
      {showStatusBlock && (
        <>
          {child.status === 'in_park' && (
            <div className={`rounded-xl border px-3 py-2 flex items-center gap-2 font-bold tabular-nums text-sm ${timerBg}`}>
              {due === 'overdue' ? <AlertTriangle className="w-4 h-4 shrink-0" /> : <Clock className="w-4 h-4 shrink-0" />}
              {remaining != null ? formatRemaining(remaining) : 'In park'}
            </div>
          )}
          {/* SCRUM-960 — the desk's overdue rule (`arrivalOverdue`). */}
          {child.status === 'registered' && child.scheduledFor && (
            <div className={`rounded-xl border px-3 py-2 flex items-center gap-2 font-semibold text-sm ${scheduledTone(child.scheduledFor)}`}>
              {arrivalOverdue(child.scheduledFor) ? <AlertTriangle className="w-4 h-4" /> : <CalendarClock className="w-4 h-4" />}
              {arrivalOverdue(child.scheduledFor) ? 'Overdue' : 'Scheduled'} · {fmtTime(child.scheduledFor)}
            </div>
          )}
        </>
      )}

      {/* SCRUM-733 — a pickup notice to the guardian, through the check-and-send window. */}
      {pickup && (onPickupNotice || pickupStatus) && (
        <div className="space-y-1.5">
          {onPickupNotice && (
            <Button
              type="button"
              variant="outline"
              className="w-full h-11 gap-2"
              aria-label={`Send pickup notice about ${child.childName}`}
              onClick={() => onPickupNotice(child)}
            >
              <BellRing className="w-4 h-4" />
              Send pickup notice
            </Button>
          )}
          {pickupStatus && (
            <p>
              <PickupNoticeLine status={pickupStatus} />
            </p>
          )}
        </div>
      )}

      {/* Check-in sale summary */}
      {child.checkInSale && (
        <div className="rounded-xl bg-muted/50 border border-border px-3 py-2 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-muted-foreground uppercase tracking-wide">
            <ShieldCheck className="w-3.5 h-3.5" />
            Check-in summary
          </div>
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">{child.checkInSale.ticketName}</span>
            <span className="font-bold">฿{bahtText(child.checkInSale.ticketPriceTHB)}</span>
          </div>
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">Service fee</span>
            <span className="font-bold">฿{bahtText(child.checkInSale.serviceFeeTHB)}</span>
          </div>
          <div className="flex justify-between text-sm font-bold border-t border-border pt-2 mt-1">
            <span>Total paid</span>
            <span>฿{bahtText(child.checkInSale.totalTHB)}</span>
          </div>
        </div>
      )}

      {/* Out info */}
      {child.status === 'out' && child.checkedOutAt && (
        <div className="rounded-xl bg-muted/50 border border-border px-3 py-2 text-sm flex items-center gap-2 text-muted-foreground">
          <LogOut className="w-4 h-4 shrink-0" />
          Checked out at {fmtTime(child.checkedOutAt)}
        </div>
      )}
    </div>
  );
}

/**
 * Full-screen portrait family detail view. Shows all children in the registration,
 * each with their own info, per-child edit, and per-nanny-child assign-nanny.
 * Family-level actions (Check In, Check Out, Message, WA block) appear once.
 */
export function MobileChildDetail({
  family,
  onBack,
  onMessage,
  onAssignNanny,
  onCheckIn,
  onCheckOut,
  onMarkArrived,
  onRedeemBooking,
  onEdit,
  onResend,
  onSimulateConfirm,
  onMarkFailed,
  onSaveAndResend,
  onManagePickups,
  onCancelBooking,
  pickupNotices,
  onPickupNotice,
}: MobileChildDetailProps) {
  const rep = family[0];
  const isMulti = family.length > 1;

  const waStatus = deriveWaStatus(rep);
  const waActions = showWaActions(waStatus);

  const allSameStatus = family.every((c) => c.status === family[0].status);

  const { toRedeem, booked, walkUp } = familyCheckInActions(family);
  const anyRegistered = walkUp.length > 0;
  const anyScheduled = booked.length > 0;
  const anyInPark = family.some((c) => c.status === 'in_park');

  const registeredChild = walkUp[0] ?? rep;
  const scheduledChild = booked[0] ?? rep;
  const inParkChild = family.find((c) => c.status === 'in_park') ?? rep;

  // SCRUM-741 — a child paid online beside a sibling still to pay: two Check In
  // presses, each named for its children, and the paid label says who is which.
  const names = familyCheckInNames(family);
  const split = toRedeem.length > 0 ? names.split : null;
  const checkInLabel = (children: readonly CheckIn[]) =>
    split ? (
      <span className="min-w-0 whitespace-normal break-words text-center leading-tight">Check In {childNames(children)}</span>
    ) : (
      'Check In'
    );
  // SCRUM-901 — a Check In that names children grows with its label (at least
  // the 64px it was), so three long names stay inside the button; the plain
  // "Check In" keeps its button exactly as it was.
  const checkInClass = split ? 'w-full h-auto min-h-16 py-3 text-lg gap-2 rounded-2xl' : 'w-full h-16 text-lg gap-2 rounded-2xl';

  const allSameInPark = allSameStatus && rep.status === 'in_park';
  const remaining = allSameInPark ? remainingMinutes(rep) : null;
  const due = dueState(remaining);
  const timerBg =
    due === 'overdue'
      ? 'text-red-400 bg-red-500/10 border-red-500/30'
      : due === 'due_soon'
        ? 'text-amber-400 bg-amber-500/10 border-amber-500/30'
        : 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30';

  // SCRUM-886 — the picker's Cancel booking and its refusals, as on the desk board.
  const cancellable = onCancelBooking ? boardBookingOf(family) : null;
  const cancelBlock = cancellable ? cancelBookingBlockedBy(cancellable, NO_SALE) : null;
  // SCRUM-909 — a child who went home, cancelled on their own, as on the desk board.
  const alone = onCancelBooking ? boardCancelAloneOf(family) : null;
  const bookedFor = bookedForLabel(family);

  const headerTitle = isMulti
    ? `${rep.parentName} · ${family.length} kids`
    : family[0].childName;

  return (
    <div className="fixed inset-0 z-30 flex flex-col bg-background text-foreground animate-in slide-in-from-right duration-200">
      {/* Header bar */}
      <div className="shrink-0 flex items-center gap-3 px-4 h-14 border-b bg-card/30">
        <button
          type="button"
          onClick={onBack}
          className="w-9 h-9 flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <span className="font-bold flex-1 truncate">{headerTitle}</span>
      </div>

      {/* Scrollable body. SCRUM-956 — exactly as wide as the phone: the scroll
          area's own wrapper is a table that grew to the longest name on one
          line (a cut name kept its whole width), and "WhatsApp confirmed" and
          "May order food: No" were drawn past the right edge. It is a block
          here, and the names wrap between words. */}
      <ScrollArea className={PHONE_BODY}>
        <div className="px-4 py-4 space-y-4">
          {/* Family header: parent + phone + child count */}
          <div className="rounded-2xl bg-card/50 border border-border p-4 space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="min-w-0 text-lg font-black break-words">{rep.parentName}</span>
              {isMulti && (
                <span className="flex items-center gap-1 text-xs font-bold text-violet-300 bg-violet-500/10 rounded-full px-2 py-0.5">
                  <Users className="w-3.5 h-3.5" />
                  {family.length} children
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground font-mono">{rep.phone}</p>
            {bookedFor && (
              <p className="flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400">
                <CalendarClock className="w-3.5 h-3.5" />
                {bookedFor}
              </p>
            )}
          </div>

          {/* WA connection block */}
          {waStatus && (
            <div
              className={`rounded-2xl border px-4 py-3 space-y-3 ${
                waStatus === 'confirmed'
                  ? 'border-emerald-500/20 bg-emerald-500/5'
                  : waStatus === 'pending'
                    ? 'border-amber-500/20 bg-amber-500/5'
                    : 'border-red-500/20 bg-red-500/5'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                  {CHANNEL_LABEL[normalizeChannel(rep.contactMethod)]} connection
                </span>
                <WaChip status={waStatus} channel={rep.contactMethod} notSent={waNotSent(rep)} />
              </div>

              {waActions && waStatus && (
                <WaActionPanel
                  checkIn={rep}
                  waStatus={waStatus}
                  onResend={onResend}
                  onSimulateConfirm={onSimulateConfirm}
                  onMarkFailed={onMarkFailed}
                  onSaveAndResend={onSaveAndResend}
                  variant="full"
                />
              )}
            </div>
          )}

          {/* Shared in-park timer (all children same status = in_park) */}
          {allSameInPark && (
            <div
              className={`rounded-xl border px-4 py-3 flex items-center gap-2 font-bold tabular-nums ${timerBg}`}
            >
              {due === 'overdue' ? (
                <AlertTriangle className="w-5 h-5 shrink-0" />
              ) : (
                <Clock className="w-5 h-5 shrink-0" />
              )}
              <span className="text-base">
                {remaining != null ? formatRemaining(remaining) : 'In park'}
              </span>
            </div>
          )}

          {/* Shared scheduled badge (all children same status = scheduled) */}
          {allSameStatus && rep.status === 'registered' && rep.scheduledFor && (
            <div className={`rounded-xl border px-4 py-3 flex items-center gap-2 font-semibold ${scheduledTone(rep.scheduledFor)}`}>
              {arrivalOverdue(rep.scheduledFor) ? <AlertTriangle className="w-5 h-5" /> : <CalendarClock className="w-5 h-5" />}
              {arrivalOverdue(rep.scheduledFor) ? 'Overdue' : 'Scheduled'} · {fmtTime(rep.scheduledFor)}
            </div>
          )}

          {/* Per-child sections */}
          {family.map((child) => (
            <ChildSection
              key={child.id}
              child={child}
              showStatusBlock={!allSameStatus}
              onEdit={onEdit}
              onAssignNanny={onAssignNanny}
              pickupStatus={pickupNotices?.get(child.id)}
              onPickupNotice={onPickupNotice}
            />
          ))}
        </div>
      </ScrollArea>

      {/* Sticky action footer */}
      <div className="shrink-0 border-t bg-card/30 px-4 py-4 space-y-3">
        <div className="flex gap-2">
          <Button
            variant="outline"
            className="flex-1 h-12 gap-2"
            onClick={() => onMessage(rep)}
          >
            <MessageCircle className="w-4 h-4" />
            Message
          </Button>
          <Button
            variant="outline"
            className="h-12 px-3 gap-1.5 text-muted-foreground hover:text-primary"
            onClick={() => onManagePickups(rep)}
            title="Manage authorized pickups"
          >
            <ShieldCheck className="w-4 h-4" />
            Pickups
          </Button>
        </div>

        {toRedeem.length > 0 && (
          <>
            {split ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-400">
                  <BadgeCheck className="w-3.5 h-3.5 shrink-0" />
                  Booked &amp; paid · {childNames(split.paid)}
                </div>
                <div className="flex items-center gap-1.5 rounded-full bg-amber-500/15 px-2.5 py-1 text-xs font-semibold text-amber-600 dark:text-amber-400">
                  <Wallet className="w-3.5 h-3.5 shrink-0" />
                  To pay · {childNames(split.toPay)}
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-400">
                <BadgeCheck className="w-3.5 h-3.5" />
                Booked &amp; paid · no payment needed
              </div>
            )}
            <Button
              className={checkInClass}
              onClick={() => onRedeemBooking(toRedeem[0])}
            >
              <LogIn className="w-5 h-5" />
              {checkInLabel(names.redeem)}
            </Button>
          </>
        )}

        {anyScheduled && (
          <Button
            className="w-full h-16 text-lg gap-2 rounded-2xl"
            onClick={() => onMarkArrived(scheduledChild)}
          >
            <LogIn className="w-5 h-5" />
            Mark Arrived
          </Button>
        )}

        {anyRegistered && (
          <Button
            className={checkInClass}
            onClick={() => onCheckIn(registeredChild)}
          >
            <LogIn className="w-5 h-5" />
            {checkInLabel(walkUp)}
          </Button>
        )}

        {anyInPark && (
          <Button
            variant="destructive"
            className="w-full h-16 text-lg gap-2 rounded-2xl"
            onClick={() => onCheckOut(inParkChild)}
          >
            <LogOut className="w-5 h-5" />
            Check Out
          </Button>
        )}

        {cancellable && (
          <>
            <Button
              variant="outline"
              className="w-full h-12 gap-2"
              disabled={cancelBlock !== null}
              onClick={() => onCancelBooking?.(cancellable)}
            >
              <Ban className="w-4 h-4" />
              Cancel booking
            </Button>
            {cancelBlock && <p className="text-xs text-muted-foreground">{cancelBlock}</p>}
          </>
        )}

        {alone && (
          <Button variant="outline" className="w-full h-auto min-h-12 py-2 gap-2 whitespace-normal text-center" onClick={() => onCancelBooking?.(alone)}>
            <Ban className="w-4 h-4" />
            {cancelAloneLabel(alone)}
          </Button>
        )}
      </div>
    </div>
  );
}
