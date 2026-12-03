import type { ApiResponse } from '@oto/api-types';
import { useEffect, useState } from 'react';
import { api, idemKey } from '@/api/client';
import { Button } from '@/components/ui/button';

export function FoodPickupHandoff({ saleId, waiting, onCollected }: { saleId: string; waiting?: boolean; onCollected?: () => void }) {
  const [state, setState] = useState<ApiResponse<'/sales/{id}/food-pickup', 'get'> | null>(waiting ? { available: true, collectedAt: null } : null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (waiting) return;
    let current = true;
    void api.get<ApiResponse<'/sales/{id}/food-pickup', 'get'>>(`/sales/${saleId}/food-pickup`)
      .then(answer => { if (current) setState(answer); })
      .catch(() => { if (current) setError('Pickup status could not be read. Reopen this receipt to retry.'); });
    return () => { current = false; };
  }, [saleId, waiting]);
  if (state?.collectedAt) return <span>Collected</span>;
  if (!state?.available) return error ? <span role="alert">{error}</span> : null;
  async function collect() {
    setBusy(true); setError('');
    try {
      const result = await api.post<ApiResponse<'/sales/{id}/food-pickup/collect', 'post'>>(`/sales/${saleId}/food-pickup/collect`, {}, { idempotencyKey: idemKey() });
      setState({ available: true, collectedAt: result.collectedAt });
      onCollected?.();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not record collection.');
    } finally { setBusy(false); }
  }
  return <div><Button variant="outline" disabled={busy} onClick={() => void collect()}>Mark collected</Button>
    {error && <p role="alert">{error}</p>}</div>;
}
