import { useRef, useState } from 'react';
import { Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { getBranches } from '@/store/catalogStore';
import { groupedBahtText } from '@/lib/bahtText';

export function ConfirmCloseDay({ branch, date, expected, disabled, className, recheck, close }: {
  branch: string; date: string; expected: number; disabled: boolean; className: string;
  recheck: () => Promise<boolean>; close: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [check, setCheck] = useState<'reading' | 'failed' | 'ready'>('reading');
  const request = useRef(0);
  const submitted = useRef(false);
  const refresh = async () => {
    const sequence = ++request.current;
    setCheck('reading');
    const ready = await recheck();
    if (sequence === request.current) setCheck(ready ? 'ready' : 'failed');
  };
  return <AlertDialog open={open} onOpenChange={next => {
    setOpen(next);
    if (next) { submitted.current = false; void refresh(); }
    else request.current++;
  }}>
    <AlertDialogTrigger asChild><Button size="lg" className={className} disabled={disabled}><Lock className="w-4 h-4" />Close Day</Button></AlertDialogTrigger>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>Close {getBranches().find(park => park.id === branch)?.name ?? branch} for {date}?</AlertDialogTitle>
        <AlertDialogDescription>Every counter at this park will be asked to stop selling. An offline counter can keep selling until it reconnects. The day can be signed after all counters confirm the stop.</AlertDialogDescription>
      </AlertDialogHeader>
      <p role="status">{check === 'reading' ? 'Checking the current totals…' : check === 'failed' ? 'Could not verify the current totals. Check the connection and try again.' : `Current expected total ฿${groupedBahtText(expected)}`}</p>
      <AlertDialogFooter>
        <AlertDialogCancel>Cancel</AlertDialogCancel>
        {check === 'failed' && <Button variant="outline" onClick={() => void refresh()}>Check again</Button>}
        <AlertDialogAction disabled={disabled || check !== 'ready'} onClick={() => {
          if (disabled || check !== 'ready' || submitted.current) return;
          submitted.current = true;
          void close();
        }}>Confirm and stop sales</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}
