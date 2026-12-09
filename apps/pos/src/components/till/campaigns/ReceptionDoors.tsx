import type { ReactNode } from 'react';
import { Cake, Megaphone, Ticket, type LucideIcon } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';
import { BirthdaySaleDoor } from '@/components/parties/booking/BirthdaySaleDoor';

/** SCRUM-1203 — the three doors of the reception start screen. */
export type ReceptionDoor = 'start' | 'admission' | 'campaigns';

interface ReceptionDoorsProps {
  onParkAdmission: () => void;
  onCampaigns: () => void;
  /** How many campaigns are on sale today; none still opens the door, which says so. */
  campaignCount: number;
  /** S2-20 K2 — families a kiosk sent to this desk, drawn first as on the phone step. */
  kioskDesk?: ReactNode;
}

function DoorCard({ icon: Icon, title, text, onClick, testId }: {
  icon: LucideIcon;
  title: string;
  text: string;
  onClick: () => void;
  testId: string;
}) {
  return (
    <Card
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } }}
      className="p-6 flex items-center gap-5 text-left cursor-pointer transition-all active:scale-[0.98] hover:border-primary/50"
      data-testid={testId}
    >
      <div className="w-16 h-16 rounded-2xl bg-primary/10 flex items-center justify-center text-primary shrink-0">
        <Icon className="w-8 h-8" />
      </div>
      <div className="min-w-0">
        <div className="text-2xl font-bold leading-tight">{title}</div>
        <div className="text-muted-foreground mt-1">{text}</div>
      </div>
    </Card>
  );
}

/**
 * SCRUM-1203 — THE RECEPTION START SCREEN: Park Admission (the phone step and
 * everything after it, as before), Campaigns (sold without a phone number) and
 * Birthday Sale (the booking flow). Nothing is asked of the family here, so the
 * customer display shows its welcome until a door is chosen.
 */
export function ReceptionDoors({ onParkAdmission, onCampaigns, campaignCount, kioskDesk }: ReceptionDoorsProps) {
  return (
    <div className="flex flex-col h-full animate-in fade-in slide-in-from-bottom-4 duration-300" data-testid="reception-doors">
      <div className="mb-6 shrink-0">
        <h2 className="text-3xl font-bold tracking-tight">New Sale</h2>
        <p className="text-muted-foreground mt-2 text-lg">Choose what the guest is here for.</p>
      </div>
      <ScrollArea className="flex-1 min-h-0 -mx-2 px-2">
        {kioskDesk}
        <div className="grid gap-4 w-full max-w-2xl">
          <DoorCard
            icon={Ticket}
            title="Park Admission"
            text="Tickets, drop-off, event passes and bookings. The guest enters their phone number."
            onClick={onParkAdmission}
            testId="door-park-admission"
          />
          <DoorCard
            icon={Megaphone}
            title="Campaigns"
            text={campaignCount > 0
              ? `${campaignCount} campaign${campaignCount === 1 ? '' : 's'} on sale today. No phone number needed.`
              : 'No campaign is on sale today.'}
            onClick={onCampaigns}
            testId="door-campaigns"
          />
          <BirthdaySaleDoor
            trigger={(open) => (
              <DoorCard
                icon={Cake}
                title="Birthday Sale"
                text="Book a birthday party. The phone number is asked inside, before saving."
                onClick={open}
                testId="door-birthday-sale"
              />
            )}
          />
        </div>
      </ScrollArea>
    </div>
  );
}
