import { useLanguage } from '@/i18n/LanguageContext';

/** A refused collection or an uncertain outcome takes the pay prompt off the guest screen. */
export function GuestPaymentPause({ status }: { status: 'failed' | 'blocked' }) {
  const { t } = useLanguage();
  return <p role="status" className="text-3xl font-semibold" data-testid="guest-payment-pause">
    {t(status === 'failed' ? 'till.payment.waitForCashier' : 'till.payment.checking')}
  </p>;
}
