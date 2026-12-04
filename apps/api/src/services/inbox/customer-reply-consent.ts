import { and, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { auditLog, branch, channelAccount, contact, conversation, registration } from '@oto/db';
import { audit } from '../audit';
import { currentSupervisedStay } from '../checkin';
import type { Exec, Tx } from '../tx';
import type { ContactCtx } from './contacts';

type Thread = Pick<typeof conversation.$inferSelect, 'id' | 'operatorId' | 'branchId' | 'contactId' | 'channelAccountId'>;
const bindingAction = 'inbox.conversation.dropoff_consent';

/** The form consents to service messages about this stay. The caller separately verifies the approved child-care template. */
export async function twilioServiceConsent(tx: Exec, thread: Thread): Promise<boolean> {
  if (!thread.branchId) return false;
  const bindings = await tx.select({ id: registration.id }).from(auditLog)
    .innerJoin(registration, and(eq(registration.operatorId, auditLog.operatorId), eq(registration.branchId, auditLog.branchId),
      sql`${registration.id}::text = ${auditLog.after} ->> 'registrationId'`))
    .innerJoin(conversation, and(eq(conversation.id, thread.id), eq(conversation.operatorId, registration.operatorId),
      eq(conversation.branchId, registration.branchId), eq(conversation.contactId, thread.contactId),
      eq(conversation.channelAccountId, thread.channelAccountId), isNull(conversation.archivedAt)))
    .innerJoin(branch, and(eq(branch.id, registration.branchId), eq(branch.operatorId, registration.operatorId), isNull(branch.archivedAt)))
    .innerJoin(contact, and(eq(contact.id, conversation.contactId), eq(contact.operatorId, registration.operatorId),
      eq(contact.channel, 'whatsapp'), eq(contact.phone, registration.guardianPhone), eq(contact.externalHandle, registration.guardianPhone), isNull(contact.erasedAt)))
    .innerJoin(channelAccount, and(eq(channelAccount.id, conversation.channelAccountId), eq(channelAccount.operatorId, registration.operatorId),
      eq(channelAccount.branchId, registration.branchId), eq(channelAccount.channel, 'whatsapp'), eq(channelAccount.provider, 'twilio'),
      eq(channelAccount.status, 'active'), eq(channelAccount.canReply, true), isNull(channelAccount.archivedAt)))
    .where(and(eq(auditLog.operatorId, thread.operatorId), eq(auditLog.branchId, thread.branchId),
      eq(auditLog.entityType, 'inbox.conversation'), eq(auditLog.entityId, thread.id), eq(auditLog.action, bindingAction),
      sql`${auditLog.after} ->> 'contactId' = ${thread.contactId}`, sql`${auditLog.after} ->> 'channelAccountId' = ${thread.channelAccountId}`,
      eq(registration.contactChannel, 'whatsapp'), isNotNull(registration.contactConfirmedAt), inArray(registration.contactConfirmedBy, ['family','staff']),
      sql`date_trunc('milliseconds', ${registration.contactConfirmedAt}) = (${auditLog.after} ->> 'confirmedAt')::timestamptz`));
  for (const binding of bindings) {
    if (await currentSupervisedStay(tx, thread.operatorId, thread.branchId, binding.id)) return true;
  }
  return false;
}

export async function bindDropoffConsent(tx: Tx, ctx: ContactCtx, thread: Thread, registrationId: string, confirmed: Date) {
  const confirmedAt = confirmed.toISOString();
  const after = { registrationId, confirmedAt, contactId: thread.contactId, channelAccountId: thread.channelAccountId };
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${bindingAction + thread.id}, 0))`);
  const [previous] = await tx.select({ id: auditLog.id }).from(auditLog).where(and(
    eq(auditLog.action, bindingAction), eq(auditLog.entityType, 'inbox.conversation'), eq(auditLog.entityId, thread.id),
    eq(auditLog.operatorId, thread.operatorId), sql`${auditLog.after} = ${JSON.stringify(after)}::jsonb`)).limit(1);
  if (!previous) await audit.record(tx, { action: bindingAction, entityType: 'inbox.conversation', entityId: thread.id,
    operatorId: thread.operatorId, branchId: thread.branchId, actorAccountId: ctx.viewer.accountId, requestId: ctx.requestId, after });
}
