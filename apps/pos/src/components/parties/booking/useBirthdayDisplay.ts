import { useEffect, useMemo } from 'react';
import { BirthdayFormEntriesSchema, type PartyBookingPackage } from '@oto/shared';
import type { StationDisplayHandoff, StationDisplayState } from '@/lib/displaySession';
import { birthdayDisplayCartOf, type BirthdayDisplayPublication } from './birthdayDisplayCart';
import { applyDisplayEntries, birthdaySale, type BirthdaySaleState } from './birthdaySaleStore';

/** The package chosen, priced for the booking's date, once the packages for that date are read. */
export function chosenPackageOf(s: BirthdaySaleState): PartyBookingPackage | null {
  if (!s.packages || s.packagesFor !== s.draft.date) return null;
  return s.packages.packages.find((p) => p.templateId === s.draft.packageTemplateId) ?? null;
}

export function rateModeOfSale(s: BirthdaySaleState): 'weekday' | 'weekend' | null {
  return s.packages && s.packagesFor === s.draft.date ? s.packages.rateMode : null;
}

/**
 * SCRUM-1200 — THE BOOKING ON THE TILL'S CUSTOMER DISPLAY (INFLOW_CONTRACT
 * §2): while a booking is being made, the till hands its display over to it
 * through the page's one publisher (`useTicketDisplay`'s `handover`), as Add
 * Drop-Off does, and takes it back when the booking ends. Called by the till
 * page above its lock, so a lock keeps the hand-over and the draft.
 *
 * On the Host step the display asks the family for the host's name, the phone
 * number, the birthday child's name and who pays for what guests order; what
 * they enter comes back as `display.birthday_form` and is laid over the draft
 * field by field, the last entry winning (`applyDisplayEntries`).
 */
export function useBirthdayDisplay(handover: StationDisplayHandoff | undefined, sale: BirthdaySaleState | null) {
  const publication = sale ? birthdayDisplayCartOf(sale, chosenPackageOf(sale), rateModeOfSale(sale)) : null;
  const encoded = publication ? JSON.stringify(publication) : null;
  const state = useMemo<StationDisplayState | null>(() => {
    if (!encoded) return null;
    const { stage, cart, payment } = JSON.parse(encoded) as BirthdayDisplayPublication;
    return {
      key: `birthday:${cart.bookingKey}:${cart.step}:${JSON.stringify(cart)}${payment ? `:${JSON.stringify(payment)}` : ''}`,
      supported: true,
      presentation: (requestId) => ({
        stage,
        step: null,
        cart,
        member: null,
        totals: null,
        // The deposit's QR while it waits for the gateway (deposit step only).
        payment,
        prompt: cart.step === 'host' ? { kind: 'birthday_form', requestId: requestId || 'pending' } : null,
      }),
      onAnswer: (answer) => {
        if (answer.type !== 'birthday_form') return true;
        const entries = BirthdayFormEntriesSchema.safeParse(answer.payload.entries);
        if (!entries.success) return true;
        birthdaySale.update((s) => (s.draft.id === cart.bookingKey && s.step === 'host' ? applyDisplayEntries(s, entries.data) : s));
        return true;
      },
    };
  }, [encoded]);
  useEffect(() => (state ? handover?.(state) : undefined), [handover, state]);
}
