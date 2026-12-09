import { TicketCampaignSchema, type TicketCampaign } from '@oto/shared';

/**
 * SCRUM-1203 — a package's stored campaign as the till reads it: anything this
 * shape cannot read is a regular ticket. Its own module, with nothing else
 * imported, so the api mappers can read it without pulling the pricing in.
 */
export function readTicketCampaign(raw: unknown): TicketCampaign | null {
  if (raw === null || raw === undefined) return null;
  const parsed = TicketCampaignSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}
