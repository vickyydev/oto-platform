import type { ReactNode } from 'react';
import type { IdentifyProgress } from '@oto/shared';
import { IdentifyCoach } from './IdentifyCoach';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Member, OtoEvent } from '@/types';
import { resolveAutoTier, tierLabel } from '@/lib/membership';
import { formatStoredPhone } from '@/lib/phoneUtils';
import { EventPassCard } from '@/components/till/EventPassCard';
import { BirthdaySaleDoor } from '@/components/parties/booking/BirthdaySaleDoor';
import { Smartphone, User, Loader2, IdCard, QrCode, Ticket, BadgeCheck, Baby, Megaphone } from 'lucide-react';

interface StepIdentifyProps {
  progress?: IdentifyProgress | null;
  phone: string;
  nickname: string;
  /** Member resolved from the entered phone (null while unknown / no phone). */
  member?: Member | null;
  /*
   * SCRUM-762 — the phone number is required, so there is no Skip.
   * SCRUM-1236 — the step no longer draws its own "Show customer screen"
   * button (the owner's design): when no screen in front of the customer can
   * take the number, the top row's Customer screen button opens the till's
   * customer half, the same press it always was.
   */
  onRedeemBooking?: () => void;
  /** Active camp/event passes for today, sold at a flat entry price (no tier). */
  eventPasses?: OtoEvent[];
  onSellEventPass?: (event: OtoEvent) => void;
  /**
   * S2-20 K2 — the families a self-service kiosk sent to this desk
   * (`KioskDeskPanel`), drawn above everything else on the step a till rests
   * on, so a guest who walks over is met with their booking already on screen.
   */
  kioskDesk?: ReactNode;
  /**
   * SCRUM-1203 — the Campaigns list, opened beside Birthday Sale with no phone
   * number asked first; `campaignCount` is how many are on sale today.
   */
  onCampaigns?: () => void;
  campaignCount?: number;
}

/**
 * SCRUM-959 — the Phone and Nickname cards: the prototype's, tighter in the split view only.
 * SCRUM-1236 — drawn as the owner's design draws them: a soft tile, the icon in a round well.
 */
const IDENTIFY_CARD =
  'rounded-2xl bg-background shadow-none px-4 py-3.5 flex items-center gap-3.5 text-left md:@max-xl/identify:p-3 md:@max-xl/identify:gap-3 compact:rounded-[12px] compact:px-3 compact:py-2 compact:gap-2.5 md:@max-xl/identify:compact:px-3 md:@max-xl/identify:compact:py-2';
/** SCRUM-1236 — on a small screen (the owner's responsive note) the icon well is 36px. */
const IDENTIFY_ICON =
  'w-11 h-11 rounded-full border bg-card flex items-center justify-center text-foreground shrink-0 md:@max-xl/identify:w-10 md:@max-xl/identify:h-10 compact:w-9 compact:h-9 md:@max-xl/identify:compact:w-9 md:@max-xl/identify:compact:h-9';
/** The value under Phone and Nickname: 18px, 15px on a small screen. */
const IDENTIFY_VALUE = 'text-lg font-bold truncate compact:text-[15px]';

/**
 * SCRUM-1236 — the row of doors pinned to the foot of the step: three equal
 * outline buttons in the till's colour, side by side. The Birthday Sale door
 * is its own component (`BirthdaySaleDoor`); the row gives it the same look
 * from here. In the split view (the column under 36rem) they wrap, as before.
 */
const DOORS =
  'grid grid-flow-col auto-cols-fr gap-3 [&>button]:h-14 [&>button]:w-full [&>button]:min-w-0 [&>button]:px-3 [&>button]:justify-center [&>button]:rounded-[14px] [&>button]:border-[1.5px] [&>button]:border-primary [&>button]:bg-card [&>button]:text-[15px] [&>button]:font-semibold [&>button]:text-primary ' +
  // SCRUM-1236 — on a small screen (the owner's responsive note) the doors are 44px, still one row.
  'compact:[&>button]:h-11 compact:[&>button]:rounded-[12px] ' +
  'md:@max-xl/identify:flex md:@max-xl/identify:flex-wrap md:@max-xl/identify:[&>button]:w-auto md:@max-xl/identify:[&>button]:px-6';
const DOOR = 'flex items-center gap-2 hover:bg-primary/5 hover:text-primary';

export function StepIdentify({
  phone,
  nickname,
  member,
  onRedeemBooking,
  eventPasses = [],
  onSellEventPass,
  kioskDesk,
  progress,
  onCampaigns,
  campaignCount = 0,
}: StepIdentifyProps) {
  const savedChildren = member?.savedChildren ?? [];
  const autoTier = member ? resolveAutoTier(member) : null;

  return (
    <div className="@container/identify flex flex-col gap-(--gap) h-full animate-in fade-in slide-in-from-bottom-4 duration-300">
      {/* SCRUM-1236 — the owner's design draws no heading, description or
          child-safety sentence here: the waiting block stands at the top. The
          step keeps its name for a screen reader (and for the checks that wait
          for the till to be ready), drawn for nobody to see.
          On an iPad held sideways (a window under 760px tall: 744 inside
          Safari) the waiting block is drawn tighter, and on a small screen
          (the owner's responsive note: 1000px wide or less, or 700px tall or
          less, so 690 and 660 too) tighter still, as his 900x600 frame draws
          it, so it and the event passes fit above the row of doors without a
          scroll. */}
      <h2 className="sr-only" data-testid="identify-head">Membership Check</h2>

      <ScrollArea className="flex-1 min-h-0 -mx-2 px-2" data-testid="identify-scroll">
        <div className="flex flex-col gap-(--gap)">
          {progress && <IdentifyCoach progress={progress} />}
          {kioskDesk}
          {member ? (
            /* Recognised member — identity + tier + saved children shown in place. */
            <div className="flex flex-col items-center text-center py-6 compact:py-2">
              <div className="flex items-center gap-4 rounded-[12px] border bg-card p-4 w-full max-w-xl text-left">
                <div className="w-14 h-14 rounded-full bg-primary/15 flex items-center justify-center text-primary font-bold text-xl shrink-0">
                  {member.nickname.charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-lg truncate">{member.nickname}</span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 px-2.5 py-0.5 text-xs font-bold">
                      <BadgeCheck className="w-3.5 h-3.5" />
                      Member
                    </span>
                  </div>
                  <div className="text-sm text-muted-foreground truncate">{member.phone}</div>
                  {autoTier && (
                    <div className="text-sm text-muted-foreground mt-0.5">
                      {tierLabel(autoTier)} rate
                    </div>
                  )}
                </div>
              </div>

              {savedChildren.length > 0 && (
                <div className="mt-3 w-full max-w-xl text-left">
                  <div className="flex items-center gap-2 mb-2 text-muted-foreground">
                    <Baby className="w-4 h-4" />
                    <span className="text-xs font-bold uppercase tracking-wide">
                      Saved children
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {savedChildren.map((c) => (
                      <span
                        key={c.id}
                        className="rounded-full bg-muted px-3 py-1 text-sm font-medium"
                      >
                        {c.childName}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <p className="text-muted-foreground mt-4 text-sm">
                Recognised member — pick an event below to sell them a pass (the form pre-fills).
              </p>
            </div>
          ) : (
            /* SCRUM-1236 — the waiting block, in its own card at the top of the step. */
            <section
              aria-label="Membership lookup"
              className="rounded-[20px] border bg-card px-7 pt-8 pb-7 flex flex-col items-center gap-7 short:pt-5 short:pb-5 short:gap-4 md:@max-xl/identify:px-4 compact:rounded-2xl compact:px-[18px] compact:py-4 compact:gap-3"
            >
              <div className="flex flex-col items-center gap-3 text-center short:gap-2 compact:gap-1.5">
                <div className="w-24 h-24 rounded-full bg-primary/10 flex items-center justify-center text-primary mb-3 short:w-16 short:h-16 short:mb-1 compact:w-14 compact:h-14 compact:mb-0">
                  <Loader2 className="w-11 h-11 animate-spin short:w-8 short:h-8 compact:w-7 compact:h-7" />
                </div>
                <p className="text-2xl font-bold leading-tight compact:text-lg">Waiting for the customer…</p>
                <p className="text-muted-foreground text-base flex items-center gap-2 compact:text-[13px]">
                  <IdCard className="w-5 h-5 compact:w-4 compact:h-4" />
                  Enter phone to look up membership
                </p>
              </div>

              {/* SCRUM-959 — in the split view (this step's column under 36rem,
                  `@container/identify`) each card is 147px wide at 1440, and
                  "Nickname" ran 5px past its card (staging's 20b; the
                  prototype's own cards are the same): there the cards are 12px
                  deep and the icon tile 40px. Full width is as it was. */}
              <div className="grid grid-cols-2 gap-4 w-full compact:gap-3">
                <Card className={IDENTIFY_CARD}>
                  <div className={IDENTIFY_ICON}>
                    <Smartphone className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-muted-foreground">Phone</div>
                    <div className={IDENTIFY_VALUE}>
                      {formatStoredPhone(phone) || <span className="text-muted-foreground/50">—</span>}
                    </div>
                  </div>
                </Card>
                <Card className={IDENTIFY_CARD}>
                  <div className={IDENTIFY_ICON}>
                    <User className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-muted-foreground">Nickname</div>
                    <div className={IDENTIFY_VALUE}>
                      {nickname || <span className="text-muted-foreground/50">—</span>}
                    </div>
                  </div>
                </Card>
              </div>
            </section>
          )}

          {/* Event passes — flat-priced camp/event entry, no membership needed.
              The heading row and the action row below wrap rather than clip when
              the column is narrow — the test harness's customer display open
              beside the till at 1600 px (SCRUM-436); with room, as there always
              is with the display closed, they lay out exactly as before.
              SCRUM-1236 — compact, as the owner's design draws it; on a small
              screen the box keeps its own height (about 60px) and never
              grows, and where the window is shorter still its helper line is
              the first thing to go (the owner's responsive note). */}
          <div className="shrink-0">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 mb-2.5 compact:mb-2">
              <Ticket className="w-4 h-4 text-primary" />
              <h3 className="text-[13px] font-bold uppercase tracking-wider text-foreground">
                Event Passes
              </h3>
              <span className="text-[13px] text-muted-foreground">
                {member
                  ? `Pick an event to sell to ${member.nickname}`
                  : 'Flat day entry — no membership needed'}
              </span>
            </div>
            {eventPasses.length === 0 || !onSellEventPass ? (
              <Card className="px-4 py-5 rounded-2xl text-center bg-transparent shadow-none border-[1.5px] border-dashed compact:min-h-[60px] compact:px-3 compact:py-2.5 compact:rounded-[12px] compact:flex compact:flex-col compact:justify-center">
                <p className="text-[15px] font-semibold text-foreground">No active events</p>
                <p className="text-[13px] mt-1 text-muted-foreground compact:mt-0.5 [@media(max-height:540px)]:hidden">
                  Today's camp sessions and upcoming events appear here.
                </p>
              </Card>
            ) : (
              <div className="space-y-2">
                {eventPasses.map((ev) => (
                  <EventPassCard key={ev.id} event={ev} onSell={onSellEventPass} />
                ))}
              </div>
            )}
          </div>
        </div>
      </ScrollArea>

      {/* SCRUM-1236 — the doors, pinned to the foot of the step (`mt-auto`). */}
      <div className={`mt-auto shrink-0 ${DOORS}`} data-testid="identify-doors">
        {onRedeemBooking && (
          <Button
            variant="outline"
            size="lg"
            className={DOOR}
            onClick={onRedeemBooking}
          >
            <QrCode className="w-5 h-5" />
            Redeem Booking
          </Button>
        )}
        {/* SCRUM-1200 — book a birthday party; the phone is asked inside, before Save, not first. */}
        <BirthdaySaleDoor />
        {/* SCRUM-1203 — campaign tickets, sold without a phone number; the list says when none is on sale. */}
        {onCampaigns && (
          <Button
            variant="outline"
            size="lg"
            className={DOOR}
            onClick={onCampaigns}
            title={campaignCount > 0
              ? `${campaignCount} campaign${campaignCount === 1 ? '' : 's'} on sale today. No phone number needed.`
              : 'No campaign is on sale today.'}
            data-testid="campaigns-door"
          >
            <Megaphone className="w-5 h-5" />
            Campaigns
            {campaignCount > 0 && (
              <span className="min-w-[22px] rounded-full bg-primary/15 px-1.5 py-0.5 text-xs font-bold" data-testid="campaigns-count">
                {campaignCount}
              </span>
            )}
          </Button>
        )}
      </div>
    </div>
  );
}
