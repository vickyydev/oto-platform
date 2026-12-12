import { createRoot } from 'react-dom/client';
import { FnbPayment } from '@/components/fnb/FnbPayment';
import { LanguageProvider } from '@/i18n/LanguageContext';
import { useCreditBands } from '@/lib/creditBands';
import { usePaymentStage } from '@/lib/usePaymentStage';
import '@/index.css';

const unavailable = async (): Promise<never> => { throw new Error('This layout fixture cannot take payment'); };

function PaymentChoice() {
  const creditBands = useCreditBands('layout', null);
  const stage = usePaymentStage({ scope: 'layout', isCurrentScope: () => true, totalSatang: 12000,
    prepareSale: unavailable, finaliseSale: unavailable, onComplete: unavailable });
  return <FnbPayment total={120} wristband={null} pickupCode="" stage={stage} creditBands={creditBands} onBack={() => undefined} />;
}

createRoot(document.getElementById('root')!).render(<LanguageProvider><PaymentChoice /></LanguageProvider>);
