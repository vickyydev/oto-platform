import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { shortDayWords, thbWords } from '@oto/shared';
import type { App } from '../app';
import { ipLimited } from '../plugins/rate-limit';
import { partyBookingPageOf, partyLinkBaseOf, type PartyBookingPageFacts } from '../services/party-booking-sms';

/**
 * SCRUM-1207 — THE BOOKING PAGE A FAMILY'S SMS LINK OPENS.
 *
 *   GET /b/:code   always
 *   GET /:code     on the host of PARTY_LINK_BASE only, when that base has no
 *                  path, so a link such as https://party.example.org/K7Q2M9
 *                  opens it once that host points at this api
 *
 * Public on purpose: anyone holding the link opens it, with no sign-in and no
 * further step. So it shows the booking and nothing of the family: no phone
 * number and no names. Plain server-rendered HTML with no script, a policy
 * that lets it load nothing, `noindex` for search engines, and the address
 * limit every other public route has. An unknown or expired code answers a
 * plain "this link is no longer valid" page.
 */

const Params = z.object({ code: z.string().max(16) }).strict();

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function page(reply: FastifyReply, status: number, title: string, body: string): FastifyReply {
  reply.code(status);
  reply.header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'");
  reply.header('cache-control', 'no-store');
  reply.header('x-robots-tag', 'noindex, nofollow');
  reply.header('referrer-policy', 'no-referrer');
  reply.type('text/html; charset=utf-8');
  return reply.send(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${escapeHtml(title)}</title>
<style>
  body { font-family: system-ui, sans-serif; max-width: 28rem; margin: 2rem auto; padding: 0 1rem; color: #0f172a; background: #ffffff; }
  h1 { font-size: 1.5rem; margin: 0.25rem 0 1rem; }
  .park { font-weight: 600; color: #475569; margin: 0; }
  dl { display: grid; grid-template-columns: auto 1fr; gap: 0.5rem 1rem; margin: 0 0 1.25rem; }
  dt { color: #64748b; }
  dd { margin: 0; font-weight: 600; text-align: right; }
  .status { display: inline-block; padding: 0.25rem 0.75rem; border-radius: 999px; font-weight: 600; margin-bottom: 1rem; }
  .ok { background: #dcfce7; color: #166534; }
  .wait { background: #fef3c7; color: #92400e; }
  .muted { color: #64748b; font-size: 0.875rem; }
</style></head><body>${body}</body></html>`);
}

const time = (hhmm: string): string => (/^\d{2}:\d{2}/.test(hhmm) ? hhmm.slice(0, 5) : hhmm);

/** The page's body for a booking. Pure, so a test reads exactly what a family sees. */
export function partyBookingPageBody(f: PartyBookingPageFacts): string {
  const rows: Array<[string, string]> = [
    ...(f.bookingNumber ? ([['Booking number', f.bookingNumber]] as Array<[string, string]>) : []),
    ['Date', shortDayWords(f.eventDate)],
    ['Start time', time(f.startTime)],
    ...(f.packageName ? ([['Package', f.packageName]] as Array<[string, string]>) : []),
    ...(f.kids !== null ? ([['Kids', String(f.kids)]] as Array<[string, string]>) : []),
    ...(f.adults !== null ? ([['Adults', String(f.adults)]] as Array<[string, string]>) : []),
    ['Total', thbWords(f.totalSatang)],
    ['Paid', thbWords(f.paidSatang)],
    ['Balance', thbWords(f.balanceSatang)],
  ];
  return [
    `<p class="park">${escapeHtml(f.parkName)}</p>`,
    '<h1>Birthday booking</h1>',
    f.confirmed ? '<span class="status ok">Confirmed</span>' : '<span class="status wait">Pending deposit</span>',
    `<dl>${rows.map(([k, v]) => `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd>`).join('')}</dl>`,
    `<p>Questions about your booking? Reply to the message you received from ${escapeHtml(f.parkName)}, or ask at reception.</p>`,
    ...(f.parkAddress ? [`<p class="muted">${escapeHtml(f.parkAddress)}</p>`] : []),
  ].join('');
}

const NO_LONGER_VALID =
  '<h1>This link is no longer valid</h1><p>The booking it pointed to has passed or the link was mistyped. ' +
  'Please contact the park if you need your booking details.</p>';

export async function partyBookingPageRoutes(app: App): Promise<void> {
  const handler = async (req: FastifyRequest<{ Params: { code: string } }>, reply: FastifyReply) => {
    const facts = await partyBookingPageOf(app.db, req.params.code.trim().toUpperCase());
    if (!facts) return page(reply, 404, 'This link is no longer valid', NO_LONGER_VALID);
    return page(reply, 200, `Birthday booking - ${facts.parkName}`, partyBookingPageBody(facts));
  };

  app.get(
    '/b/:code',
    {
      config: { ...ipLimited, public: true },
      schema: {
        description:
          "SCRUM-1207 — a party's public booking page, opened from the family's SMS link with no sign-in: the park, " +
          'the booking number, date and start time, package, kids and adults, total, paid, balance and whether it is ' +
          'confirmed. No phone number and no names. Unknown or expired codes answer a plain "no longer valid" page.',
        params: Params,
      },
    },
    handler,
  );

  /**
   * The short form on the link's own host: https://<host>/<code>. Always
   * registered, so the route list is the same on every deployment; it answers
   * only on the host of PARTY_LINK_BASE when that base has no path, and on no
   * host at all otherwise (`.invalid` is a name that never resolves).
   */
  const base = partyLinkBaseOf(app.env.PARTY_LINK_BASE);
  const url = base ? new URL(base) : null;
  const linkHost = url && (url.pathname === '/' || url.pathname === '') ? url.host : 'party-link.invalid';
  app.get(
    '/:code',
    {
      constraints: { host: linkHost },
      config: { ...ipLimited, public: true },
      schema: {
        description: "SCRUM-1207 — the same booking page at the root of the link's own host (PARTY_LINK_BASE) only.",
        params: Params,
      },
    },
    handler,
  );
}
