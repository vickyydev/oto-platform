import { and, eq, exists, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { branch, channelAccount, checkin, contact, conversation, message, registration } from '@oto/db';
import { isTwilioCustomerSender } from '@oto/messaging';
import { newId, normalizePhone } from '@oto/shared';
import { errors } from '../../lib/errors';
import { audit } from '../audit';
import { currentSupervisedStay } from '../checkin';
import { bindDropoffConsent } from './customer-reply-consent';
import { partyOf } from '../parties';
import type { Exec, Tx } from '../tx';
import { twilioWebhookPath, type InboxChannels } from './channels';
import { authorizeContactChange, createContact, type ContactCtx } from './contacts';

type Source = { branchId: string; recordId: string; kind: 'dropoff' | 'party' };
type Sender = typeof channelAccount.$inferSelect;
type SenderConfig = { channels: InboxChannels; env: Record<string, string | undefined> };

const senderMissing = () => errors.conflict('CUSTOMER_SENDER_UNAVAILABLE',
  'This park has no connected customer WhatsApp number. Ask an administrator to check Inbox settings.');
const senderAmbiguous = () => errors.conflict('CUSTOMER_SENDER_AMBIGUOUS',
  'More than one customer WhatsApp number matches. Ask an administrator to check the numbers for this park.');

function registeredSender(config: SenderConfig, row: Pick<Sender, 'credentialRef' | 'externalId'>) {
  return !!row.credentialRef && isTwilioCustomerSender(config.env, {
    credentialRef: row.credentialRef, senderExternalId: row.externalId,
  });
}

async function activePark(db: Exec, operatorId: string, branchId: string) {
  const [park] = await db.select({ id: branch.id }).from(branch)
    .where(and(eq(branch.id, branchId), eq(branch.operatorId, operatorId), isNull(branch.archivedAt)));
  if (!park) throw errors.notFound('Park not found');
}

async function recipientPhone(db: Exec, operatorId: string, source: Source) {
  if (source.kind === 'party') {
    const event = await partyOf(db, source.branchId, source.recordId);
    if (event.archived) throw errors.notFound('Party not found');
    return { phone: normalizePhone(event.parentPhone ?? ''), name: event.parentName, confirmed: null };
  }
  const [family] = await db.select({ phone: registration.guardianPhone, name: registration.guardianName, channel: registration.contactChannel,
    confirmed: registration.contactConfirmedAt })
    .from(registration).innerJoin(checkin, and(eq(checkin.registrationId, registration.id),
      eq(checkin.operatorId, registration.operatorId), eq(checkin.branchId, registration.branchId),
      inArray(checkin.service, ['drop_off', 'nanny'])))
    .where(and(eq(registration.operatorId, operatorId), eq(registration.branchId, source.branchId),
      eq(registration.id, source.recordId))).limit(1);
  if (!family) throw errors.notFound('Drop-off registration not found');
  if (family.channel !== 'whatsapp') throw errors.conflict('CONTACT_USES_ANOTHER_CHANNEL',
    'This guardian selected another contact method. Check their contact details on the drop-off record.');
  const confirmed = family.confirmed && await currentSupervisedStay(db, operatorId, source.branchId, source.recordId)
    ? family.confirmed : null;
  return { phone: normalizePhone(family.phone ?? ''), name: family.name, confirmed };
}

/** Resolve the current recipient on every opening. A party requires a prior customer message. */
export async function posConversation(db: Tx, ctx: ContactCtx, source: Source, config: SenderConfig) {
  const { operatorId } = ctx.viewer;
  await activePark(db, operatorId, source.branchId);
  const { phone, name, confirmed } = await recipientPhone(db, operatorId, source);
  if (!phone) throw errors.conflict('CONTACT_NUMBER_MISSING', 'Check the guardian’s WhatsApp number on this record first.');
  const accounts = await db.select().from(channelAccount).where(and(eq(channelAccount.operatorId, operatorId),
    eq(channelAccount.branchId, source.branchId), eq(channelAccount.provider, 'twilio'), eq(channelAccount.channel, 'whatsapp'),
    eq(channelAccount.status, 'active'), eq(channelAccount.canReply, true), isNull(channelAccount.archivedAt)));
  const senders = accounts.filter(row => registeredSender(config, row) && config.channels.forAccount(row).ok);
  if (!senders.length) throw senderMissing();

  const threads = await db.select({ id: conversation.id, event: conversation.eventOrderRef }).from(conversation)
    .innerJoin(contact, and(eq(contact.id, conversation.contactId), eq(contact.operatorId, conversation.operatorId)))
    .where(and(eq(conversation.operatorId, operatorId), eq(conversation.branchId, source.branchId),
      inArray(conversation.channelAccountId, senders.map(row => row.id)), isNull(conversation.archivedAt),
      eq(contact.channel, 'whatsapp'), eq(contact.externalHandle, phone), eq(contact.phone, phone), isNull(contact.erasedAt),
      exists(db.select({ id: message.id }).from(message).where(and(eq(message.operatorId, operatorId),
        eq(message.conversationId, conversation.id), eq(message.channelAccountId, conversation.channelAccountId),
        eq(message.direction, 'inbound'), eq(message.authorKind, 'customer'), eq(message.source, 'channel'),
        isNotNull(message.externalMessageId))))));
  const linked = source.kind === 'party' ? threads.filter(t => t.event === source.recordId) : [];
  const candidates = linked.length ? linked : threads;
  if (candidates.length > 1) throw senderAmbiguous();
  let conversationId = candidates[0]?.id;
  if (!conversationId) {
    if (!confirmed) throw errors.conflict('CUSTOMER_MESSAGE_REQUIRED',
      'Ask the guardian to message this park?s WhatsApp number first, then open their conversation here.');
    if (senders.length !== 1) throw senderAmbiguous();
    const created = await createContact(db, ctx, {
      channelAccountId: senders[0]!.id, identity: phone, displayName: name?.trim() || 'Guardian',
    }, true);
    conversationId = created.conversationId;
  }
  const thread = await authorizeContactChange(db, ctx, conversationId);
  if (confirmed) await bindDropoffConsent(db, ctx, thread, source.recordId, confirmed);
  return { conversationId };
}

export async function setUpCustomerSender(tx: Tx, config: SenderConfig,
  actor: { operatorId: string; accountId: string; requestId: string },
  input: { branchId: string; credentialRef: string; displayName: string }) {
  await activePark(tx, actor.operatorId, input.branchId);
  const { branchId, credentialRef, displayName } = input;
  const externalId = config.env[`INBOX_TWILIO_CUSTOMER_SENDER_${credentialRef}`];
  if (!externalId || !/^\+[1-9]\d{6,14}$/.test(externalId) || !registeredSender(config, { credentialRef, externalId })) {
    throw senderMissing();
  }
  // One configured provider number cannot be claimed by two parks, even under different operator accounts.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${'customer-whatsapp:' + externalId}, 0))`);
  const bindings = await tx.select().from(channelAccount).where(and(eq(channelAccount.provider, 'twilio'),
    eq(channelAccount.externalId, externalId), isNull(channelAccount.archivedAt)));
  const [existing] = bindings;
  if (bindings.length > 1 || (existing && (existing.operatorId !== actor.operatorId || existing.branchId !== branchId ||
    existing.channel !== 'whatsapp' || existing.credentialRef !== credentialRef || existing.status !== 'active' || !existing.canReply))) {
    throw errors.conflict('CUSTOMER_SENDER_ALREADY_ASSIGNED', 'This WhatsApp number already has a different binding. Review its existing setup.');
  }
  const id = existing?.id ?? newId();
  const row = { id, operatorId: actor.operatorId, branchId, credentialRef, externalId, displayName,
    channel: 'whatsapp' as const, provider: 'twilio' as const };
  if (!config.channels.forAccount(existing ?? row).ok) throw senderMissing();
  if (!existing) {
    await tx.insert(channelAccount).values(row);
    await audit.record(tx, { action: 'inbox.channel_account.create', entityType: 'inbox.channel_account', entityId: id,
      operatorId: actor.operatorId, actorAccountId: actor.accountId, requestId: actor.requestId, branchId,
      after: { provider: 'twilio', purpose: 'customer', credentialRef, displayName } });
  }
  return { id, branchId, webhookPath: twilioWebhookPath(id) };
}
