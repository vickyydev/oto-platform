import { Button } from '@/components/ui/button';

export function CustomerDisplayNotice({ error, disconnected, unavailable, numberStep, onEnterNumber }: {
  error?: string | null;
  disconnected: boolean;
  unavailable: boolean;
  numberStep?: boolean;
  onEnterNumber?: () => void;
}) {
  if (!error && !disconnected && !unavailable) return null;
  const state = error ?? (disconnected ? 'Customer display not connected.' : 'The customer display has not answered.');
  return (
    <p role="status" className="shrink-0 bg-amber-100 px-4 py-2 text-sm text-amber-950">
      {state} {numberStep ? 'Type the customer’s number on this till.' : 'The team can continue using this screen.'}
      {numberStep && onEnterNumber && <Button variant="link" onClick={onEnterNumber}>Enter number here</Button>}
    </p>
  );
}
