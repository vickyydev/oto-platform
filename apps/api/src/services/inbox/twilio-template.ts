import { TwilioWhatsAppChannel, type MessagingChannel } from '@oto/messaging';

export function permitsCareTemplate(channel: MessagingChannel, branchId: string | null, template: {
  key: string | null; branchId: string | null; channel: string | null; approvalStatus: string | null; providerTemplateName: string | null;
}): boolean {
  return channel instanceof TwilioWhatsAppChannel && branchId !== null && template.branchId === branchId
    && template.channel === 'whatsapp' && template.key === 'follow_up' && template.approvalStatus === 'approved'
    && channel.permitsChildCareFollowUp(template.providerTemplateName);
}
