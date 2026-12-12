import type { ConsentPrompt, ConsentFormStep } from '@oto/shared';
import type { SupervisedSlot } from '@/components/till/SupervisionGate';
import type { CartLine, ContactChannel, CustomerTier, Discount, ManualDiscount, Member } from '@/types';
import type { GuestLanguageChoice } from './guestLanguage';
import type { HeldWriteKey } from './gateChildren';

const KEY = 'oto.staff.supervision.reload.v1';
const MAX_AGE = 5 * 60_000;

export interface TicketGateDraft {
  scope: string;
  saleKey: ReturnType<typeof crypto.randomUUID>;
  visitorId: ReturnType<typeof crypto.randomUUID>;
  referenceDate: string;
  lines: CartLine[];
  tier: CustomerTier;
  discounts: Discount[];
  manualDiscounts: ManualDiscount[];
  phone: string;
  nickname: string;
  channel: ContactChannel;
  member: Member | null;
  visitId: string | null;
  tierClaim: string | null;
  guestLanguage: GuestLanguageChoice | null;
  slots: SupervisedSlot[];
  guestEdited?: ('name' | 'phone')[];
  parentName: string;
  parentPhone: string;
  guardianLineId?: string;
  parentChannel: ContactChannel;
  guardianFromProfile: boolean;
  visiting: string[] | null;
  confirmed: string[];
  familyView: ConsentPrompt['familyView'];
  familyStep: ConsentFormStep | null;
  consentAck: boolean;
  confirmations: string[];
  help: boolean;
  registration: string | null;
  startedOnline: boolean;
  stayIds: [string, string][];
  waiverIds: [string, string][];
  childIds: [string, string][];
  matched: [string, string][];
  writeKeys: [string, HeldWriteKey][];
  places: [string, { lineId: string; ordinal: number }][];
  displaySlots: string[];
  needsPhoto: boolean;
}

let displacedScope: string | null = null;

export function keepDisplacedTicketGateDraft(scope: string | null): boolean {
  displacedScope = scope;
  if (scope && readTicketGateDraft(scope)) return true;
  displacedScope = null;
  return false;
}

export function clearTicketGateDraft() {
  displacedScope = null;
  try { sessionStorage.removeItem(KEY); } catch { /* Storage can be unavailable. */ }
}

// Written only as this staff page leaves. A reload of the same signed-in seat
// consumes it on mount. A new visit, a new tab or a different seat starts empty.
export function readTicketGateDraft(scope: string | null, now = Date.now()): TicketGateDraft | null {
  try {
    if (!scope || (scope !== displacedScope && (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type !== 'reload')) return null;
    const entry = JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
    const draft = entry?.draft;
    if (entry?.at > now - MAX_AGE && entry.at <= now && draft?.scope === scope && typeof draft.visitorId === 'string'
        && typeof draft.saleKey === 'string' && draft.tier && Array.isArray(draft.lines) && draft.lines.length > 0
        && Array.isArray(draft.slots) && draft.slots.length > 0 && Array.isArray(draft.displaySlots)
        && ['places', 'writeKeys', 'stayIds', 'waiverIds', 'childIds', 'matched'].every(key =>
          Array.isArray(draft[key]) && draft[key].every((pair: unknown) => Array.isArray(pair) && pair.length === 2))
        && ['discounts', 'manualDiscounts', 'confirmed', 'confirmations'].every(key => Array.isArray(draft[key]))) return draft;
  } catch { /* A rejected or interrupted write cannot recover a usable visit. */ }
  return null;
}

export function writeTicketGateDraft(draft: TicketGateDraft, now = Date.now()) {
  try { sessionStorage.setItem(KEY, JSON.stringify({ at: now, draft })); } catch { clearTicketGateDraft(); }
}
