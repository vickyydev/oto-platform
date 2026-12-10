import { createElement as h, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { api } from '@/api/client';
import { FamilyCheckInCard } from '@/components/dropoff/FamilyCheckInCard';
import { PickupNoticeDialog } from '@/components/dropoff/PickupNoticeDialog';
import type { PickupNoticePreview, PickupNoticeStatus } from '@/api/posMessages';
import type { CheckIn } from '@/types';
import '@/fonts.css';
import '@/index.css';

/**
 * SCRUM-733 — the Check-in board's "Send pickup notice" drawn with the till's
 * own components (no API: the preview is answered here), so a test can read
 * what the browser laid out at the iPad mini's sizes: `screen=card` (two
 * families side by side, as the board's grid draws them) and `screen=dialog`
 * (the choice of texts; the test presses one to open the check-and-send window).
 */

declare global {
  interface Window {
    __pickupReady?: boolean;
  }
}

const params = new URLSearchParams(location.search);
const screen = params.get('screen') ?? 'card';

const preview: PickupNoticePreview = {
  checkinId: 'c-733-a',
  childName: 'Mia',
  guardianName: 'ZZ TEST Guardian with a rather long family name',
  recipient: { phone: '+66800000741', source: 'confirmed_on_form' },
  endsAt: '2026-12-10T09:05:00.000Z',
  options: [
    { notice: 'please_collect', label: 'Please collect', body: 'Hi ZZ TEST Guardian with a rather long family name, Mia is ready for pickup at reception.' },
    {
      notice: 'time_almost_up',
      label: 'Time almost up',
      body: "Hi ZZ TEST Guardian with a rather long family name, Mia's session ends at 16:05. Please head back to reception.",
    },
  ],
  reason: null,
};
// The preview is answered here; nothing is ever sent from this page.
(api as unknown as { get: (path: string) => Promise<unknown> }).get = async () => preview;

const base = {
  registrationId: 'zz-test-733',
  parentName: 'ZZ TEST Guardian with a rather long family name',
  contactMethod: 'whatsapp' as const,
  phone: '+66800000741',
  mayOrderFood: false,
  confirmationsAccepted: true,
  registeredAt: '2026-12-10T02:00:00.000Z',
  waConnection: { status: 'confirmed' as const },
};
const kid = (id: string, childName: string, over: Partial<CheckIn> = {}): CheckIn => ({
  ...base,
  id,
  childName,
  childAge: 5,
  serviceType: 'drop_off',
  status: 'in_park',
  checkedInAt: '2026-12-10T07:05:00.000Z',
  bookedDurationMinutes: 120,
  allergiesMedical: 'ZZ TEST peanuts',
  ...over,
});
const family = [kid('c-733-a', 'Mia ZZ TEST'), kid('c-733-b', 'Noa ZZ TEST', { serviceType: 'nanny', assignedNannyName: 'ZZ TEST Nanny' })];
const notices = new Map<string, PickupNoticeStatus>([
  ['c-733-a', { checkinId: 'c-733-a', notice: 'please_collect', createdAt: '2026-12-10T07:30:00.000Z', state: 'not_sent', reason: 'The sender name is not registered for Thailand yet.' }],
  ['c-733-b', { checkinId: 'c-733-b', notice: 'time_almost_up', createdAt: '2026-12-10T07:31:00.000Z', state: 'sent', reason: null }],
]);
const noop = () => undefined;
const handlers = {
  onMessage: noop, onAssignNanny: noop, onCheckIn: noop, onCheckOut: noop, onCheckInBooked: noop,
  onRedeemBooking: noop, onEdit: noop, onResend: noop, onSimulateConfirm: noop, onMarkFailed: noop,
  onSaveAndResend: noop, onManagePickups: noop,
};

function Page() {
  useEffect(() => {
    window.__pickupReady = true;
  }, []);
  const card = (key: string) =>
    h(FamilyCheckInCard, { key, family, ...handlers, pickupNotices: notices, onPickupNotice: noop });
  return h(
    'div',
    { className: 'h-[100dvh] flex flex-col bg-background text-foreground overflow-hidden p-4' },
    h('div', { className: 'grid grid-cols-1 lg:grid-cols-2 gap-3 pb-2', 'data-testid': 'board' }, card('one'), card('two')),
    screen === 'dialog' ? h(PickupNoticeDialog, { checkIn: family[0]!, onClose: noop, onSent: noop }) : null,
  );
}

document.documentElement.classList.add('dark');
createRoot(document.getElementById('root')!).render(h(Page));
