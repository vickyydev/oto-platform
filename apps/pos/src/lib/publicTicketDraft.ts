import { z } from 'zod';
import type { CartLine } from '@/types';

const KEY = 'oto.book.ticketChoices.v1';
const MAX_AGE = 30 * 60_000;
const quantity = z.number().int().min(0).max(50);
const draftSchema = z.object({
  park: z.string(), visitDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), savedAt: z.number(),
  lines: z.array(z.object({ ticketId: z.string().uuid(), kids: quantity, adults: quantity, socks: quantity,
    extras: z.array(z.object({ id: z.string().max(100), quantity })).max(50),
  })).min(1).max(100),
});

// Only catalogue IDs, counts and dates. Family identity, children, care notes,
// consent, prices and payment credentials are never part of this draft.
export function writePublicTicketDraft(park: string, visitDate: string, lines: CartLine[], now = Date.now()) {
  if (!lines.length) return clearPublicTicketDraft();
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ park, visitDate, savedAt: now,
      lines: lines.map(line => ({ ticketId: line.ticketType.id, kids: line.kids, adults: line.adults, socks: line.socks,
        extras: line.addOns.map(extra => ({ id: extra.id, quantity: extra.quantity })),
      })),
    }));
  } catch { /* The booking proceeds if storage is unavailable. */ }
}

export function readPublicTicketDraft(park: string, now = Date.now()) {
  try {
    const parsed = draftSchema.safeParse(JSON.parse(sessionStorage.getItem(KEY) ?? 'null'));
    if (parsed.success && parsed.data.park === park && parsed.data.savedAt <= now && parsed.data.savedAt > now - MAX_AGE) {
      return parsed.data;
    }
  } catch { /* A corrupt or unavailable draft cannot be resumed. */ }
  clearPublicTicketDraft();
  return null;
}

export function clearPublicTicketDraft() {
  try { sessionStorage.removeItem(KEY); } catch { /* The tab has no accessible storage. */ }
}
