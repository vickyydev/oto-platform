import { useEffect, useRef, useState } from 'react';
import {
  FaceLivenessDetectorCore,
  type AwsTemporaryCredentials,
} from '@aws-amplify/ui-react-liveness';
import '@aws-amplify/ui-react-liveness/styles.css';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { timeClockSecret } from '@/lib/time-clock-tablet';

type Capture = {
  attemptId: string;
  sessionId: string;
  region: string;
  credentials: AwsTemporaryCredentials;
};
export type FacePunch = {
  eventTime: string;
  eventType: 'IN' | 'OUT';
  employee: { id: string; fullName: string };
};
type Props = {
  branchId: string;
  offer?: string;
  name?: string;
  onExit: () => void;
  onPhone: () => void;
  onPunch: (result: FacePunch) => void;
};
export default function FaceClockPilot({ branchId, offer, name, onExit, onPhone, onPunch }: Props) {
  const [capture, setCapture] = useState<Capture | null>(null);
  const [password, setPassword] = useState('');
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [enrolled, setEnrolled] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const mounted = useRef(true);
  const working = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const post = (path: string, body: object) =>
    fetch('/api/kiosk/face-clock/' + path, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'content-type': 'application/json',
        'x-kiosk-device-secret': timeClockSecret(branchId),
      },
      body: JSON.stringify(body),
    });
  const start = async () => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setMessage('');
    try {
      const r = await post('start', {
        purpose: offer ? 'enrol' : 'clock',
        ...(offer ? { offer, password, consent } : {}),
      });
      const body = await r.json();
      if (!mounted.current) return;
      if (!offer && body.emptyRoster) {
        onPhone();
        return;
      }
      if (r.ok && body.attemptId) {
        setCapture(body);
        setPassword('');
      } else
        setMessage(
          offer
            ? body.confirmAccount
              ? body.message
              : 'Your attendance is saved. If setup is unavailable, you can try again at your next normal punch.'
            : 'Face check unavailable. Use photo and phone.',
        );
    } catch {
      if (mounted.current)
        setMessage(
          offer
            ? 'Your attendance is saved. The camera service is unavailable.'
            : 'The camera service is unavailable.',
        );
    } finally {
      working.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const finish = async () => {
    if (!capture || working.current) return;
    working.current = true;
    setBusy(true);
    try {
      const r = await post('finish', { attemptId: capture.attemptId });
      const body = await r.json();
      if (!mounted.current) return;
      if (body.processing) throw new Error('pending');
      if (body.clocked) {
        onPunch(body);
        return;
      }
      setCapture(null);
      setUncertain(false);
      if (body.enrolled) {
        setEnrolled(true);
        setMessage('Your face is registered for next time.');
      } else if (body.shadow) {
        setMessage(
          'Face matched ' +
            body.employee.fullName +
            '. Use photo and phone to save attendance during the trial.',
        );
      } else
        setMessage(
          offer
            ? 'Face setup was unsuccessful. Your attendance is saved.'
            : 'A single clear match was unavailable. Use photo and phone.',
        );
    } catch {
      if (mounted.current) {
        setUncertain(true);
        setMessage('Check the result before starting another attendance entry.');
      }
    } finally {
      working.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  useEffect(() => {
    if (!offer && !capture && !message) return;
    const id = window.setTimeout(onExit, capture ? 180_000 : 60_000);
    return () => window.clearTimeout(id);
  }, [offer, capture, message, onExit]);
  const cancelCapture = async (notice: string) => {
    if (!capture || working.current) return;
    working.current = true;
    setBusy(true);
    try {
      await post('cancel', { attemptId: capture.attemptId });
    } finally {
      working.current = false;
      if (mounted.current) {
        setCapture(null);
        setBusy(false);
        setMessage(offer ? notice + ' Your attendance is saved.' : notice);
      }
    }
  };
  if (capture && !uncertain)
    return (
      <FaceLivenessDetectorCore
        region={capture.region}
        sessionId={capture.sessionId}
        config={{ credentialProvider: async () => capture.credentials }}
        onAnalysisComplete={finish}
        onUserCancel={() => {
          void cancelCapture('Camera check cancelled.').catch(() => undefined);
        }}
        onError={() => {
          void cancelCapture('Camera check unavailable.').catch(() => undefined);
        }}
      />
    );
  return (
    <Card>
      <CardHeader>
        <CardTitle>{offer ? 'Register your face' : 'Clock in / out by face'}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {offer && <p>{name}, your attendance is saved.</p>}
        {offer && !enrolled && !uncertain && (
          <>
            <p>
              Registration is optional. The park stores a face template in AWS Thailand for staff
              attendance. You can keep using photo and phone and ask HR to remove your registration.
            </p>
            <label className="flex min-h-11 items-center gap-3">
              <input
                className="h-5 w-5"
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />
              I agree to register my face for attendance.
            </label>
            <label className="block space-y-1">
              Confirm your HR password
              <Input
                type="password"
                data-private="true"
                autoComplete="off"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
          </>
        )}
        {message && <p role="status">{message}</p>}
        {uncertain ? (
          <Button size="lg" className="min-h-12" disabled={busy} onClick={finish}>
            Check result
          </Button>
        ) : (
          <div className="flex flex-wrap gap-3">
            {!enrolled && (
              <Button
                size="lg"
                className="min-h-12"
                disabled={busy || (!!offer && (!consent || !password))}
                onClick={start}
              >
                {busy ? 'Connecting…' : offer ? 'Register my face' : 'Start camera check'}
              </Button>
            )}
            {!offer && (
              <Button
                size="lg"
                className="min-h-12"
                variant="outline"
                disabled={busy}
                onClick={onPhone}
              >
                Use photo and phone
              </Button>
            )}
            <Button
              size="lg"
              className="min-h-12"
              variant="outline"
              disabled={busy}
              onClick={onExit}
            >
              {offer && !enrolled ? 'Finish without registering' : offer ? 'Finish' : 'Back'}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
