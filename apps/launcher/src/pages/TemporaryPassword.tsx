import { useEffect, useRef, useState } from 'react';
import type { ApiResponse } from '@oto/api-types';
import { api } from '@/api/client';
import { useSession } from '@/auth/SessionContext';
import { Backdrop } from '@/components/Backdrop';
import { Button } from '@/components/ui/button';

/** One row of the accounts this administrator may see, as the api answers it. */
type TargetAccount = ApiResponse<'/accounts/', 'get'>['accounts'][number];

export function TemporaryPassword({ accountId }: { accountId: string }) {
  const { me, locked, has } = useSession();
  const expectedActor = new URLSearchParams(window.location.search).get('actor');
  const allowed = !!expectedActor && me?.account.id === expectedActor && !locked
    && !me.account.mustChangePassword && !me.impersonation
    && has('admin:account:read') && has('admin:account:update');
  return allowed
    ? <IssuePassword key={accountId + expectedActor} accountId={accountId} />
    : <PasswordPage><p role="alert">Open this page from HR while signed in as the same authorized administrator.</p></PasswordPage>;
}

function PasswordPage({ children }: { children: React.ReactNode }) {
  return <main className="min-h-[100dvh] grid place-items-center px-5">
    <Backdrop />
    <section className="relative w-full max-w-md rounded-2xl border bg-card p-6 shadow-sm space-y-4">
      <h1 className="text-2xl font-bold">Replacement temporary password</h1>
      {children}
    </section>
  </main>;
}

function IssuePassword({ accountId }: { accountId: string }) {
  const [target, setTarget] = useState<TargetAccount | null>(null);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const live = useRef(false);

  useEffect(() => {
    let current = true;
    live.current = true;
    const clear = () => setPassword('');
    window.addEventListener('pagehide', clear);
    void api.get<ApiResponse<'/accounts/', 'get'>>('/accounts').then(({ accounts }) => {
      if (!current) return;
      const row = accounts.find(account => account.id === accountId && account.status === 'active');
      if (row) setTarget(row);
      else setError('This active account is unavailable to your administrator login.');
    }).catch(() => { if (current) setError('Could not load this account. Reopen it from HR.'); });
    return () => {
      current = false;
      live.current = false;
      window.removeEventListener('pagehide', clear);
    };
  }, [accountId]);

  async function issue() {
    if (!target || sending.current) return;
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      // The platform checks the caller's current branch and role authority again on this write.
      const answer = await api.post<ApiResponse<'/accounts/{id}/temp-password', 'post'>>(
        `/accounts/${encodeURIComponent(target.id)}/temp-password`,
      );
      if (live.current) setPassword(answer.temporaryPassword);
    } catch (e) {
      if (live.current) setError(e instanceof Error ? e.message : 'The temporary password could not be issued.');
    } finally {
      sending.current = false;
      if (live.current) setBusy(false);
    }
  }

  return <PasswordPage>
    {target && <p className="font-semibold">{target.employee?.name || target.phone}</p>}
    {error && <p role="alert">{error}</p>}
    {!target && !error && <p>Loading account...</p>}
    {password ? <>
      <p>Temporary password shown once</p>
      <p className="select-all font-mono text-2xl" data-testid="replacement-password">{password}</p>
      <p>Give this password to the account holder. They choose their own password at first sign-in.</p>
      <Button onClick={() => { setPassword(''); window.location.replace(import.meta.env.BASE_URL); }}>Done</Button>
    </> : target && <>
      <p>Issuing a password signs this person out on all devices. Their existing password will stop working.</p>
      <Button disabled={busy} onClick={() => void issue()}>{busy ? 'Issuing...' : 'Issue temporary password'}</Button>
    </>}
  </PasswordPage>;
}
