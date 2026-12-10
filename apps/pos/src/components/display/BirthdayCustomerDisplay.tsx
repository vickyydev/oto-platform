import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Cake, CalendarDays, CheckCircle2, Clock, PartyPopper, Smartphone, Users } from 'lucide-react';
import { formatIsoDay, type BirthdayFormEntries, type DisplayBirthdayCart, type DisplayPayment } from '@oto/shared';
import { Input } from '@/components/ui/input';
import { PhoneInput } from '@/components/shared/PhoneInput';
import { LanguageSwitcher } from '@/components/shared/LanguageSwitcher';
import { PromptPayCustomerScreen } from '@/components/shared/PromptPayCustomerScreen';
import { ScreenKeyboard } from '@/components/till/ScreenKeyboard';
import { useLanguage } from '@/i18n/LanguageContext';
import { groupedSatangText as satangText } from '@/lib/bahtText';
import { kioskFlags } from '@/lib/kioskFlags';
import { cn } from '@/lib/utils';
import {
  BIRTHDAY_FIELD_MAX, BIRTHDAY_FORM_DEBOUNCE_MS, birthdaySendDue, bookingTimeText, entriesText, shownFieldValue, takenFields,
  type BirthdayDisplayView, type BirthdayFormField,
} from './birthdayDisplay';

/**
 * SCRUM-1200 — EVERY BIRTHDAY SCREEN ON THE CUSTOMER DISPLAY.
 *
 * While staff book a party at the till, the family watches it here: the date,
 * time, package and price as they are chosen, a form they fill themselves on
 * the host step (the parent's name, their phone number with this screen's own
 * keypad, and the birthday child's name; SCRUM-1218: who pays for what guests
 * order is no longer asked), the summary, the deposit with its QR, and the
 * booking number. Only this
 * booking: the till sends nothing else, and nothing of it stays here once the
 * till moves on (the page keys this component by the booking).
 */
export function BirthdayCustomerDisplay({ view, sequence, sending, sendEntries }: {
  view: BirthdayDisplayView;
  /** The document's sequence: entries refused on one copy go again on the next. */
  sequence: number;
  /** The display has an answer out: entries wait for it. */
  sending: boolean;
  /** Sends the family's entries for the open form; false when the display cannot send just now. */
  sendEntries: (requestId: string, entries: BirthdayFormEntries) => boolean;
}) {
  const { cart } = view;
  return <div className="h-full w-full bg-[image:var(--cd-gradient)] text-foreground flex flex-col relative" data-testid="display-birthday" data-step={cart.step}>
    <header className="shrink-0 flex items-center justify-between gap-4 px-8 py-4 border-b border-foreground/10">
      <BirthdayHeading />
      <LanguageSwitcher variant="dark" />
    </header>
    {cart.step === 'host' && view.form
      ? <HostForm key={view.form.requestId} cart={cart} requestId={view.form.requestId} answered={view.form.answered}
        sequence={sequence} sending={sending} sendEntries={sendEntries} />
      : cart.step === 'deposit' ? <DepositScreen cart={cart} payment={view.payment} />
        : cart.step === 'booked' ? <BookedScreen cart={cart} />
          : cart.step === 'summary' ? <SummaryScreen cart={cart} />
            : <ChoosingScreen cart={cart} />}
  </div>;
}

function BirthdayHeading() {
  const { t } = useLanguage();
  return <div className="inline-flex items-center gap-3 text-primary">
    <Cake className="w-7 h-7" />
    <span className="uppercase tracking-widest text-lg font-bold">{t('display.birthday.title')}</span>
  </div>;
}

function Row({ icon, label, value, testId }: { icon?: ReactNode; label: string; value: ReactNode; testId?: string }) {
  return <div className="flex items-center justify-between gap-6 py-3 border-b border-foreground/10 last:border-b-0" data-testid={testId}>
    <span className="flex items-center gap-3 text-xl text-foreground/60">{icon}{label}</span>
    <span className="text-2xl font-semibold text-right">{value}</span>
  </div>;
}

/** The booking as chosen so far: date, time, package, guests and price. */
function BookingCard({ cart, compact = false }: { cart: DisplayBirthdayCart; compact?: boolean }) {
  const { t } = useLanguage();
  const pending = <span className="text-foreground/40 font-normal">{t('display.birthday.notChosen')}</span>;
  const time = bookingTimeText(cart);
  const guests = cart.kids !== null || cart.adults !== null;
  return <div className={cn('rounded-3xl border border-foreground/10 bg-foreground/5 px-6', compact ? 'py-1' : 'py-3')} data-testid="birthday-booking-card">
    <Row icon={<CalendarDays className="w-5 h-5" />} label={t('display.birthday.date')} value={cart.date ? formatIsoDay(cart.date) : pending} />
    <Row icon={<Clock className="w-5 h-5" />} label={t('display.birthday.time')} value={time ?? pending} />
    <Row icon={<PartyPopper className="w-5 h-5" />} label={t('display.birthday.package')} value={cart.package?.name ?? pending} />
    {guests && <Row icon={<Users className="w-5 h-5" />} label={`${t('display.birthday.kids')} · ${t('display.birthday.adults')}`}
      value={`${cart.kids ?? '–'} · ${cart.adults ?? '–'}`} />}
    {!compact && cart.package && <Row label={cart.rateMode === 'weekend' ? t('display.birthday.weekendPrice')
      : cart.rateMode === 'weekday' ? t('display.birthday.weekdayPrice') : t('display.birthday.price')}
    value={<span className="text-3xl font-black tabular-nums" data-testid="birthday-price">฿{satangText(cart.package.priceSatang)}</span>} />}
  </div>;
}

/** Steps 1 and 2: the date, time and package as staff choose them with the family. */
function ChoosingScreen({ cart }: { cart: DisplayBirthdayCart }) {
  return <main className="flex-1 min-h-0 overflow-y-auto p-8 flex flex-col justify-center">
    <div className="mx-auto w-full max-w-2xl"><BookingCard cart={cart} /></div>
  </main>;
}

function Totals({ summary }: { summary: NonNullable<DisplayBirthdayCart['summary']> }) {
  const { t } = useLanguage();
  return <div className="space-y-2" data-testid="birthday-totals">
    <div className="flex items-center justify-between text-3xl font-black">
      <span>{t('display.birthday.total')}</span><span className="tabular-nums">฿{satangText(summary.totalSatang)}</span>
    </div>
    <div className="flex items-center justify-between text-xl text-foreground/70">
      <span>{t('display.birthday.paid')}</span><span className="tabular-nums">฿{satangText(summary.paidSatang)}</span>
    </div>
    <div className="flex items-center justify-between text-2xl font-bold">
      <span>{t('display.birthday.balance')}</span><span className="tabular-nums">฿{satangText(summary.balanceSatang)}</span>
    </div>
  </div>;
}

/** Step 4: every line with its price, then Total, Paid and Balance. */
function SummaryScreen({ cart }: { cart: DisplayBirthdayCart }) {
  const { t } = useLanguage();
  const summary = cart.summary;
  return <main className="flex-1 min-h-0 flex flex-col">
    <div className="flex-1 min-h-0 overflow-y-auto p-8 space-y-6">
      <h1 className="text-4xl font-black text-center">{t('display.birthday.summaryTitle')}</h1>
      <div className="mx-auto w-full max-w-2xl space-y-6">
        <BookingCard cart={cart} compact />
        {summary && summary.lines.length > 0 && <div className="rounded-3xl border border-foreground/10 bg-foreground/5 px-6 py-3" data-testid="birthday-lines">
          {summary.lines.map((line, index) => <Row key={`${index}-${line.label}`} label={line.label}
            value={<span className="tabular-nums">฿{satangText(line.amountSatang)}</span>} />)}
        </div>}
      </div>
    </div>
    {summary && <div className="shrink-0 p-8 border-t border-foreground/10"><div className="mx-auto w-full max-w-2xl"><Totals summary={summary} /></div></div>}
  </main>;
}

/** Step 5 while the deposit is taken: the amount, and the QR when QR is the method. */
function DepositScreen({ cart, payment }: { cart: DisplayBirthdayCart; payment: DisplayPayment | null }) {
  const { t } = useLanguage();
  const deposit = cart.deposit;
  if (!deposit) return <SummaryScreen cart={cart} />;
  if (deposit.status === 'received') {
    return <main className="flex-1 flex flex-col items-center justify-center gap-6 p-8 text-center" data-testid="birthday-deposit-received">
      <CheckCircle2 className="w-20 h-20 text-(--cd-success)" />
      <h1 className="text-5xl font-black">{t('display.birthday.depositReceived')}</h1>
      <p className="text-4xl font-bold tabular-nums">฿{satangText(deposit.amountSatang)}</p>
    </main>;
  }
  // The till publishes a payment only for a QR attempt; it is drawn the way a sale's QR is.
  const qr = deposit.status === 'collecting' && !!payment && (deposit.methodKind === 'qr' || !!payment.qrPayload || !!payment.qrImageUrl);
  if (qr && payment) {
    const waiting = payment.online && !payment.offline && payment.status === 'pending';
    const note = payment.status === 'paid' ? t('display.tender.confirmed')
      : payment.status === 'blocked' || payment.status === 'failed' || !payment.online || payment.offline
        ? t('display.idle.followStaff') : t('till.payment.waitingConfirmation');
    return <div className="flex-1 min-h-0" data-testid="birthday-deposit-qr">
      <PromptPayCustomerScreen amount={payment.amountSatang / 100}
        qrPayload={waiting ? payment.qrPayload : null} qrImageUrl={waiting ? payment.qrImageUrl : null}
        expiresAt={waiting ? payment.expiresAt : null} note={note} />
    </div>;
  }
  const how = deposit.status === 'choosing' || !deposit.methodKind ? t('display.birthday.depositChoosing')
    : deposit.methodKind === 'cash' ? t('display.birthday.payByCash')
      : deposit.methodKind === 'card' ? t('display.tender.payByCard')
        : deposit.methodLabel ? t('display.birthday.payWith', { method: deposit.methodLabel }) : t('display.birthday.payTheTeam');
  return <main className="flex-1 flex flex-col items-center justify-center gap-5 p-8 text-center" data-testid="birthday-deposit">
    <span className="uppercase tracking-widest text-lg font-bold text-foreground/60">{t('display.birthday.depositTitle')}</span>
    <p className="text-6xl font-black tabular-nums" data-testid="birthday-deposit-amount">฿{satangText(deposit.amountSatang)}</p>
    <p className="text-2xl">{how}</p>
    {cart.summary && <div className="mt-6 w-full max-w-xl"><Totals summary={cart.summary} /></div>}
  </main>;
}

/** Step 5 once booked: the booking number and a thank-you. */
function BookedScreen({ cart }: { cart: DisplayBirthdayCart }) {
  const { t } = useLanguage();
  const booked = cart.booked;
  return <main className="flex-1 min-h-0 overflow-y-auto flex flex-col items-center justify-center gap-6 p-8 text-center" data-testid="birthday-booked">
    <PartyPopper className="w-20 h-20 text-primary" />
    <h1 className="text-5xl font-black">{t('display.birthday.bookedTitle')}</h1>
    {booked?.bookingNumber && <div>
      <p className="text-xl text-foreground/60">{t('display.birthday.bookingNumber')}</p>
      <p className="text-5xl font-black tracking-wider tabular-nums" data-testid="birthday-booking-number">{booked.bookingNumber}</p>
    </div>}
    {booked?.label && <span className={cn('rounded-full px-5 py-2 text-lg font-semibold border',
      booked.label === 'confirmed' ? 'bg-emerald-500/15 border-emerald-500/30 text-(--cd-success)' : 'bg-amber-500/15 border-amber-500/30')}>
      {t(booked.label === 'confirmed' ? 'display.birthday.confirmed' : 'display.birthday.pendingDeposit')}
    </span>}
    <div className="w-full max-w-2xl text-left"><BookingCard cart={cart} compact /></div>
    <p className="text-2xl text-foreground/70">{t('display.birthday.thankYou')}</p>
  </main>;
}

const FIELD_INPUT = 'h-16 mt-2 text-2xl px-5 bg-foreground/5 border-foreground/10 text-foreground placeholder:text-foreground/30';

/**
 * A name on the form: the plain field, or on the counter's touch screen the
 * on-screen keyboard under it. SCRUM-1218 — the form holds which field the
 * keyboard is under (one at a time), so a touch on another field moves it there.
 */
function NameField({ value, onChange, onTouch, keyboardOpen, onHideKeyboard, autoFocus = false, placeholder, maxLength, testId }: {
  value: string; onChange: (next: string) => void; onTouch: () => void; keyboardOpen: boolean; onHideKeyboard: () => void;
  autoFocus?: boolean; placeholder: string; maxLength: number; testId: string;
}) {
  const { t } = useLanguage();
  const holder = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (keyboardOpen) holder.current?.scrollIntoView({ block: 'nearest' });
  }, [keyboardOpen]);
  const change = (next: string) => onChange(next.slice(0, maxLength));
  if (!kioskFlags.screenKeyboard) {
    return <Input value={value} onChange={(event) => change(event.target.value)} onFocus={onTouch} placeholder={placeholder}
      className={FIELD_INPUT} maxLength={maxLength} autoComplete="off" data-testid={testId} />;
  }
  return <div ref={holder}>
    <Input value={value} onChange={(event) => change(event.target.value)} onClick={onTouch} autoFocus={autoFocus}
      placeholder={placeholder} className={cn(FIELD_INPUT, 'md:text-2xl')} inputMode="none" autoComplete="off"
      spellCheck={false} maxLength={maxLength} data-testid={testId} />
    {keyboardOpen && <ScreenKeyboard value={value} onChange={change} onDone={onHideKeyboard} maxLength={maxLength}
      doneLabel={t('display.keyboard.hide')} spaceLabel={t('display.keyboard.space')} backspaceLabel={t('display.keyboard.backspace')} />}
  </div>;
}

/**
 * Step 3: the form the family fills. What they enter goes to the till as they
 * type (settled for a moment) and at once on a button; staff may type on the
 * till too, and the last entry of a field is what both screens hold. The form
 * never locks: the family keeps typing while the till takes the last entry.
 */
function HostForm({ cart, requestId, answered, sequence, sending, sendEntries }: {
  cart: DisplayBirthdayCart; requestId: string; answered: BirthdayFormEntries | null;
  sequence: number; sending: boolean; sendEntries: (requestId: string, entries: BirthdayFormEntries) => boolean;
}) {
  const { t } = useLanguage();
  const published = cart.form;
  const [entries, setEntries] = useState<BirthdayFormEntries>({});
  const [active, setActive] = useState<BirthdayFormField | null>(null);
  const [taken, setTaken] = useState<Partial<Record<BirthdayFormField, boolean>>>({});
  const [now, setNow] = useState(0);
  const delivered = useRef<string | null>(null);
  const lastTried = useRef<{ text: string; sequence: number } | null>(null);

  const answeredText = answered ? entriesText(answered) : null;
  const entriesNow = entriesText(entries);
  // What the station holds from this screen: once it holds these entries they are delivered.
  if (answeredText !== null && answeredText === entriesNow) delivered.current = entriesNow;
  useEffect(() => { setTaken(current => takenFields(published, entries, current)); }, [published, entries]);

  useEffect(() => {
    if (sending || !birthdaySendDue({ entries, delivered: delivered.current, lastTried: lastTried.current, sequence })) return;
    const timer = setTimeout(() => {
      if (sendEntries(requestId, entries)) lastTried.current = { text: entriesText(entries), sequence };
    }, now > 0 ? 0 : BIRTHDAY_FORM_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [entries, sequence, sending, answeredText, now, requestId, sendEntries]);

  const enter = <F extends BirthdayFormField>(field: F, value: NonNullable<BirthdayFormEntries[F]>, atOnce = false) => {
    setActive(field);
    setEntries(current => ({ ...current, [field]: value }));
    setTaken(current => ({ ...current, [field]: published[field] === value }));
    setNow(atOnce ? Date.now() : 0);
  };
  /**
   * SCRUM-1218 — a touch on a field. The form now stays the same form while the
   * till republishes it (it is no longer drawn afresh at every letter), so a
   * field the till took from here and staff changed since shows the till's
   * value when the family comes back to it: theirs was not the last entry.
   */
  const touch = (field: BirthdayFormField) => {
    setActive(field);
    if (taken[field] && entries[field] !== undefined && published[field] !== entries[field]) {
      setEntries(current => Object.fromEntries(Object.entries(current).filter(([key]) => key !== field)) as BirthdayFormEntries);
      setTaken(current => ({ ...current, [field]: false }));
    }
  };
  // SCRUM-1218 — on the counter's touch screen the keyboard opens by itself under the first field,
  // and moves to the name field the family touches (the phone has its own keypad).
  const [keyboardOn, setKeyboardOn] = useState<'hostName' | 'childName' | null>(kioskFlags.screenKeyboard ? 'hostName' : null);
  const touchName = (field: 'hostName' | 'childName') => {
    touch(field);
    setKeyboardOn(field);
  };
  const shown = <F extends BirthdayFormField>(field: F) => shownFieldValue(field, { published, entries, active, taken });

  return <main className="flex-1 min-h-0 overflow-y-auto p-8" data-testid="birthday-host-form">
    <div className="text-center mb-6">
      <div className="inline-flex items-center gap-2 text-primary mb-2">
        <Smartphone className="w-6 h-6" />
        <span className="uppercase tracking-widest text-sm font-bold">{t('till.input.yourTurn')}</span>
      </div>
      <h1 className="text-4xl font-black">{t('display.birthday.formTitle')}</h1>
      <p className="text-foreground/60 text-lg mt-1">{t('display.birthday.formSubtitle')}</p>
    </div>
    <div className="mx-auto w-full max-w-xl space-y-6">
      <BookingCard cart={cart} compact />
      <div>
        <label className="text-foreground/70 text-lg">{t('display.birthday.hostName')}</label>
        <NameField value={shown('hostName')} onChange={value => enter('hostName', value)} onTouch={() => touchName('hostName')}
          keyboardOpen={keyboardOn === 'hostName'} onHideKeyboard={() => setKeyboardOn(null)} autoFocus={kioskFlags.screenKeyboard}
          placeholder={t('display.birthday.hostNamePlaceholder')} maxLength={BIRTHDAY_FIELD_MAX.hostName} testId="birthday-host-name" />
      </div>
      <div onPointerDownCapture={() => { touch('phone'); setKeyboardOn(null); }} onFocusCapture={() => touch('phone')} data-testid="birthday-phone">
        <PhoneInput value={shown('phone')} onChange={value => enter('phone', value.slice(0, BIRTHDAY_FIELD_MAX.phone))} showKeypad translate />
      </div>
      <div>
        <label className="text-foreground/70 text-lg">
          {t('display.birthday.childName')}{' '}
          <span className="text-foreground/40 text-base">({t('till.identify.optional')})</span>
        </label>
        <NameField value={shown('childName')} onChange={value => enter('childName', value)} onTouch={() => touchName('childName')}
          keyboardOpen={keyboardOn === 'childName'} onHideKeyboard={() => setKeyboardOn(null)}
          placeholder={t('display.birthday.childNamePlaceholder')} maxLength={BIRTHDAY_FIELD_MAX.childName} testId="birthday-child-name" />
      </div>
      {/* SCRUM-1218 — who pays for what guests order is not asked here: every booking is stored as the host paying. */}
    </div>
  </main>;
}
