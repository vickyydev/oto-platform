import { BirthdayCustomerDisplay } from '@/components/display/BirthdayCustomerDisplay';
import type { BirthdayDisplayView } from '@/components/display/birthdayDisplay';
import { birthdayDisplayCartOf } from './birthdayDisplayCart';
import { applyDisplayEntries, birthdaySale, type BirthdaySaleState } from './birthdaySaleStore';
import { chosenPackageOf, rateModeOfSale } from './useBirthdayDisplay';

/**
 * SCRUM-1200 — THE CUSTOMER HALF OF THE TILL WHILE A BIRTHDAY IS BOOKED. With
 * no separate display linked, the till shows the customer's side beside its
 * own; while a booking is open that side is the booking, exactly as a linked
 * display draws it (`BirthdayCustomerDisplay`), never the hidden ticket sale's
 * phone screen: a number typed here fills the host's form, and identifies no
 * member on a ticket sale. The family's entries reach the booking the way a
 * linked display's answer does (`useBirthdayDisplay`).
 */
export function BirthdayInlineDisplay({ sale }: { sale: BirthdaySaleState }) {
  const publication = birthdayDisplayCartOf(sale, chosenPackageOf(sale), rateModeOfSale(sale));
  if (!publication) return null;
  const { cart, payment } = publication;
  const view: BirthdayDisplayView = {
    cart,
    payment,
    form: cart.step === 'host' ? { requestId: `inline:${cart.bookingKey}`, answered: null } : null,
  };
  return (
    <BirthdayCustomerDisplay key={cart.bookingKey} view={view} sequence={0} sending={false}
      sendEntries={(_requestId, entries) => {
        birthdaySale.update((s) => (s.draft.id === cart.bookingKey && s.step === 'host' ? applyDisplayEntries(s, entries) : s));
        return true;
      }} />
  );
}
