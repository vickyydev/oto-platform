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
 * SCRUM-1218 — the hand-over's key: the till's publisher asks the display
 * under a new request whenever it changes (`useStationDisplay`). On the host
 * step it is the booking and the step only: the cart there holds what the
 * family types, and a key made of it republished the form under a new request
 * at every letter the till took, so the screen drew the form afresh and its
 * keyboard closed. The same request keeps the family's answer at the box, so
 * the last entry still wins. Every other step asks nothing, as before.
 */
export function birthdayDisplayKeyOf(cart: BirthdayDisplayPublication['cart'], payment: BirthdayDisplayPublication['payment']): string {
  if (cart.step === 'host') return `birthday:${cart.bookingKey}:host:form`;
  return `birthday:${cart.bookingKey}:${cart.step}:${JSON.stringify(cart)}${payment ? `:${JSON.stringify(payment)}` : ''}`;
}

/**
 * SCRUM-1200 — THE BOOKING ON THE TILL'S CUSTOMER DISPLAY (INFLOW_CONTRACT
 * §2): while a booking is being made, the till hands its display over to it
 * through the page's one publisher (`useTicketDisplay`'s `handover`), as Add
 * Drop-Off does, and takes it back when the booking ends. Called by the till
 * page above its lock, so a lock keeps the hand-over and the draft.
 *
 * On the Host step the display asks the family for the host's name, the phone
 * number and the birthday child's name (SCRUM-1218: no longer who pays for
 * what guests order); what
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
      key: birthdayDisplayKeyOf(cart, payment),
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
