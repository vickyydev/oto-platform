import { useEffect, useState } from 'react';
import { forgetPhotoUrl, photoUrlOf } from '@/api/checkin';
import { Button } from '@/components/ui/button';

export function DropOffPhoto({ fileId, name }: { fileId: string; name: string }) {
  const [url, setUrl] = useState<string | null>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    void photoUrlOf(fileId).then(next => { if (current) setUrl(next); });
    return () => { current = false; };
  }, [fileId, attempt]);
  if (url === undefined) return <p role="status">Loading drop-off photo...</p>;
  if (!url) return <div role="status">Drop-off photo could not be loaded. <Button variant="outline" size="sm"
    onClick={() => { setUrl(undefined); setAttempt(n => n + 1); }}>Retry photo</Button></div>;
  return <img src={url} alt={`Drop-off photo for ${name}`} referrerPolicy="no-referrer"
    className="mt-2 max-h-64 max-w-full rounded-md object-contain" onError={() => {
      forgetPhotoUrl(fileId, url);
      setUrl(null);
    }} />;
}
