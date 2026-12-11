import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Loader2, Radar, Settings, Store } from 'lucide-react';
import { Backdrop } from '@/components/Backdrop';
import { BrandMark } from '@/components/BrandMark';
import { SignInPanel } from '@/components/SignInPanel';
import { LockedPanel } from '@/components/LockedPanel';
import { ChangePasswordPanel } from '@/components/ChangePasswordPanel';
import { SuiteHeader } from '@/components/SuiteHeader';
import { AppTile } from '@/components/AppTile';
import { SignOutNote } from '@/components/SignOutNote';
import { ThemeCycleButton } from '@/components/ThemeCycleButton';
import { launcherTiles, SUITE_APPS, type RegistryTile } from '@/suite/apps';
import { readHandoffTarget } from '@oto/shared/handoff-target';
import { openApp } from '@/suite/handoff';
import { ApiError } from '@/api/client';
import { suiteApi } from '@/api/platform';
import { useInboxAttention } from '@/suite/useInboxAttention';
import { useSession, displayName } from '@/auth/SessionContext';
import { greeting, inWords } from '@/lib/greeting';

function Splash() {
  return (
    <div className="min-h-[100dvh] flex flex-col items-center justify-center gap-4">
      <Backdrop />
      <BrandMark className="h-10 opacity-90" />
      <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
    </div>
  );
}

/** The signed-out, locked and password-change screens share this frame. */
function Centred({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-[100dvh] flex flex-col items-center justify-center px-4 sm:px-6 py-10">
      <Backdrop />
      {children}
    </div>
  );
}

const PROMISES = [
  { icon: Store, text: 'The till, the customer display and the check-in desk.' },
  { icon: Settings, text: 'People, access, branches and prices — set once, used everywhere.' },
  { icon: Radar, text: "The park's numbers, every branch, in one place." },
];

function SignedOut() {
  return (
    <div className="min-h-[100dvh] flex flex-col">
      <Backdrop />
      <div className="flex items-center justify-between px-4 sm:px-6 h-16 shrink-0">
        <BrandMark />
        <ThemeCycleButton />
      </div>

      <main className="flex-1 flex items-center justify-center px-4 sm:px-6 py-6">
        <div className="w-full max-w-5xl grid gap-10 lg:gap-16 lg:grid-cols-[1.05fr_1fr] items-center">
          <section className="text-center lg:text-left">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-primary">Oto Play Park</p>
            <h1 className="mt-3 text-4xl sm:text-5xl font-black tracking-tight leading-[1.05]">
              One door to
              <br className="hidden sm:block" /> every OTO app.
            </h1>
            <p className="mt-4 text-lg text-foreground/60 max-w-md mx-auto lg:mx-0">
              Sign in once with your phone number. The apps you work in open without asking again.
            </p>
            {/* Context for a first visit, and a scroll obstacle on a phone
                where the only thing wanted is the password field. */}
            <ul className="mt-8 hidden sm:flex flex-col gap-3 max-w-md mx-auto lg:mx-0 text-left">
              {PROMISES.map(({ icon: Icon, text }) => (
                <li key={text} className="flex items-start gap-3">
                  <span className="mt-0.5 w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4" />
                  </span>
                  <span className="text-sm text-foreground/70 leading-relaxed">{text}</span>
                </li>
              ))}
            </ul>
          </section>

          <SignInPanel />
        </div>
      </main>

      <footer className="shrink-0 px-6 py-6 text-center text-xs text-foreground/40">
        For the park's team. Every sign-in and every refusal is recorded.
      </footer>
    </div>
  );
}

/**
 * The registry's state for this person's apps (SCRUM-643). Null until it
 * answers, and null if it cannot: the tiles then stand exactly as they did
 * before the registry existed, rather than vanishing over a failed read.
 */
function useRegistry(): [RegistryTile[] | null, () => void] {
  const [registry, setRegistry] = useState<RegistryTile[] | null>(null);
  const load = useCallback(() => {
    suiteApi.apps().then((body) => setRegistry(body.apps), () => setRegistry(null));
  }, []);
  useEffect(load, [load]);
  return [registry, load];
}

function SignedIn() {
  const { me, has } = useSession();
  const [registry, reloadRegistry] = useRegistry();
  // SCRUM-1089: the Inbox tile's bubble, the one unread count the till and the Inbox tab show.
  const inboxWaiting = useInboxAttention();

  const open = launcherTiles(has, registry);
  // Apps the account simply has no grant for are named in a line underneath, so
  // a person knows the suite is larger than their tiles and who to ask. Apps
  // gated by a second permission — the demonstration booth — are not named at
  // all: they are not part of anyone's day and reading about them would only
  // raise a question with no answer.
  const withoutAccess = SUITE_APPS.filter((app) => !app.alsoRequires && !has(app.permission));

  return (
    <div className="min-h-[100dvh] flex flex-col">
      <Backdrop />
      <SuiteHeader />

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
        <SignOutNote />
        <h1 className="text-3xl sm:text-4xl font-black tracking-tight">
          {greeting(me?.branch?.timezone)}, {displayName(me)}
        </h1>
        <p className="mt-2 text-base text-foreground/60">
          {me?.branch ? `${me.branch.name} · ` : ''}Pick an app — you stay signed in across the suite.
        </p>

        {open.length > 0 ? (
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {open.map((tile) => (
              <AppTile
                key={tile.app.key}
                tile={tile}
                onStale={reloadRegistry}
                badge={tile.app.key === 'inbox' ? inboxWaiting : 0}
              />
            ))}
          </div>
        ) : (
          <div className="mt-8 rounded-2xl border border-dashed p-8 text-center text-foreground/60">
            <p className="font-semibold text-foreground">No apps on your access yet.</p>
            <p className="mt-1 text-sm">
              A manager grants access to an app from the console. Until then there is nothing here to
              open.
            </p>
          </div>
        )}

        {withoutAccess.length > 0 && (
          <p className="mt-6 text-sm text-foreground/45">
            Also in the suite, not on your access: {inWords(withoutAccess.map((a) => a.name))}. A
            manager can grant it.
          </p>
        )}
      </main>

      <footer className="shrink-0 px-6 py-6 text-center text-xs text-foreground/40">
        Signed in across the suite. Sign out here ends it everywhere.
      </footer>
    </div>
  );
}

function ResumeApp({ appKey }: { appKey: 'oto_app' | 'inbox' }) {
  const name = appKey === 'inbox' ? 'Inbox' : 'OTO App';
  const { has } = useSession();
  const started = useRef(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    async function resume() {
      const registry = await suiteApi.apps();
      const tile = launcherTiles(has, registry.apps).find(({ app }) => app.key === appKey);
      if (!tile || !tile.app.origin || tile.state !== 'open') {
        setMessage(tile?.maintenance?.message || `This account cannot open ${name} at this park. Ask an administrator for access.`);
        return;
      }
      const target = readHandoffTarget(window.location.hash);
      await openApp(tile.app, target, true);
    }
    void resume().catch((failure: unknown) => setMessage(failure instanceof ApiError && failure.status === 403
      ? `This account cannot open ${name} at this park. Ask an administrator for access.`
      : `Could not open the ${name}. Please try again.`));
  }, [has, appKey, name]);
  if (!message) return <Splash />;
  return <Centred><div role="alert" className="space-y-4 text-center">
    <p>{message}</p><a className="underline" href={window.location.pathname}>Back to the launcher</a>
  </div></Centred>;
}

export function Landing() {
  const { state, me, locked } = useSession();

  if (state === 'loading') return <Splash />;
  if (state === 'signed-out') return <SignedOut />;
  if (locked)
    return (
      <Centred>
        <LockedPanel />
      </Centred>
    );
  if (me?.account.mustChangePassword)
    return (
      <Centred>
        <ChangePasswordPanel />
      </Centred>
    );
  if (window.location.hash.split('&')[0] === '#resume=oto_app') return <ResumeApp appKey="oto_app" />;
  if (window.location.hash.split('&')[0] === '#resume=inbox') return <ResumeApp appKey="inbox" />;
  return <SignedIn />;
}
