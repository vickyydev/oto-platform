import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

/** `label` and `waitingLabel` name the code on a customer's screen. Left out, English: the staff panel. */
export function PaymentQr({ payload, imageUrl, className, label = 'Payment QR', waitingLabel = 'Waiting for payment QR' }: { payload?: string | null; imageUrl?: string | null; className?: string; label?: string; waitingLabel?: string }) {
  const [encoded, setEncoded] = useState<{ payload: string; url: string } | null>(null);
  useEffect(() => {
    let current = true;
    if (payload) {
      void QRCode.toDataURL(payload, { margin: 2, width: 512, errorCorrectionLevel: 'M' })
        .then((url) => { if (current) setEncoded({ payload, url }); })
        .catch(() => { if (current) setEncoded(null); });
    }
    return () => { current = false; };
  }, [payload]);
  const src = payload ? encoded?.payload === payload ? encoded.url : null : imageUrl;
  return src ? <img src={src} alt={label} className={className} data-testid="payment-qr" />
    : <div className={className} role="status" aria-label={waitingLabel} data-testid="payment-qr-waiting" />;
}

/**
 * SCRUM-1236 — the QR's time left as a bar, for the till's payment step: the
 * share of the gateway's own expiry window (`expiryTimerMs`) still to run.
 * Nothing when the gateway gave no window.
 */
export function PaymentExpiryBar({ expiresAt, windowMs }: { expiresAt: string | null; windowMs: number | null }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!expiresAt || !windowMs) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [expiresAt, windowMs]);
  if (!expiresAt || !windowMs || windowMs <= 0) return null;
  const share = Math.min(1, Math.max(0, (Date.parse(expiresAt) - now) / windowMs));
  return <span aria-hidden="true" className="block h-1.5 overflow-hidden rounded-full bg-border">
    <span className="block h-full rounded-full bg-primary" style={{ width: `${Math.round(share * 100)}%` }} />
  </span>;
}

export function PaymentExpiry({ expiresAt }: { expiresAt: string | null }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!expiresAt) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [expiresAt]);
  if (!expiresAt) return null;
  const seconds = Math.max(0, Math.ceil((Date.parse(expiresAt) - now) / 1000));
  return <span data-testid="payment-qr-countdown">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span>;
}
