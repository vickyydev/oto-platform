import { useLocation } from 'wouter';
import { BirthdayBookingFlow, type BirthdayBookingResult } from './BirthdayBookingFlow';

/**
 * SCRUM-1200 — the booking flow as the till's first screen opens it. "Take
 * deposit now" goes to the new party's page on its date, with its deposit
 * window open (the Events tab reads `party`, `date` and `deposit`).
 */
export default function BirthdaySaleHost({ onClose }: { onClose: () => void }) {
  const [, navigate] = useLocation();
  const finished = (result: BirthdayBookingResult) => {
    if (result.takeDeposit) {
      navigate(`/parties?party=${encodeURIComponent(result.eventId)}&date=${encodeURIComponent(result.eventDate)}&deposit=1`);
    }
  };
  return (
    <BirthdayBookingFlow
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      onFinished={finished}
    />
  );
}
