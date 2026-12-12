import { reprintSale } from '@/api/history';
import { ToastAction } from '@/components/ui/toast';
import { toast } from '@/hooks/use-toast';

export function nannyBandReprintOffer(child: { saleId: string | null; bandId: string | null }) {
  const { saleId, bandId } = child;
  if (!saleId || !bandId) return undefined;
  const actionId = crypto.randomUUID();
  return <ToastAction altText="Reprint this child’s band" onClick={() => {
    void reprintSale(saleId, 'kids_bands', actionId, bandId).then(result => {
      toast({ title: result.notes.length ? 'Check band printing' : 'Band reprint queued',
        description: result.notes.join(' ') });
    }).catch((error: unknown) => {
      toast({ title: 'Band could not be reprinted', description: error instanceof Error ? error.message : 'Refresh the child’s details and try again.',
        variant: 'destructive' });
    });
  }}>Reprint band</ToastAction>;
}
