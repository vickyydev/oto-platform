import { lazy, type ComponentType } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useWorkAtStakeOtherThan } from '@/pwa/openSale';
import { applyServiceWorkerUpdate, getServiceWorkerState } from '@/pwa/register';

/**
 * A SCREEN THE TILL LOADS LAZILY, WHOSE FILE MAY BE GONE.
 *
 * A screen split into its own file is fetched the first time it opens. After a
 * new version goes out, the old version's files are no longer served, so a
 * till still running the old version gets "Failed to fetch dynamically
 * imported module" — and React, given nothing to draw, leaves the whole till
 * white. Every lazily loaded screen goes through here instead: a failed load
 * draws "A new version of the till is ready" with one Reload button.
 *
 * A SALE IN PROGRESS IS KEPT. The screen that failed to load holds nothing of
 * its own (it never drew), so only what a reload would really lose elsewhere
 * counts (`workAtStakeOtherThan`: a sale with something at stake, a booking
 * being built; never a connected customer display alone): then Reload waits,
 * "Back to the sale" leaves the screen for staff to finish or cancel that
 * sale first, and Reload enables itself once it is done.
 */

export const NEW_VERSION_READY = 'A new version of the till is ready';
export const NEW_VERSION_RELOAD = 'Reload to open this screen in the new version.';
export const NEW_VERSION_SALE_OPEN = 'Finish or cancel the sale in progress first: reloading now would lose it.';

/** Reload onto the new version: through the waiting service worker when there is one. */
export function reloadTill(): void {
  if (getServiceWorkerState().updateReady) applyServiceWorkerUpdate();
  else window.location.reload();
}

export function NewVersionReady({ surface, onBack }: { surface: string; onBack?: () => void }) {
  const saleElsewhere = useWorkAtStakeOtherThan(surface);
  return (
    <div className="h-full flex items-center justify-center p-6" role="alert" data-testid="new-version-ready">
      <div className="max-w-md text-center space-y-4">
        <RefreshCw className="w-10 h-10 mx-auto text-primary" />
        <h2 className="text-2xl font-bold">{NEW_VERSION_READY}</h2>
        <p className="text-muted-foreground">{saleElsewhere ? NEW_VERSION_SALE_OPEN : NEW_VERSION_RELOAD}</p>
        <div className="flex flex-wrap gap-3 justify-center">
          {saleElsewhere && onBack && (
            <Button variant="outline" size="lg" onClick={onBack} data-testid="new-version-back">
              Back to the sale
            </Button>
          )}
          <Button size="lg" onClick={reloadTill} disabled={saleElsewhere} data-testid="new-version-reload">
            Reload
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * `React.lazy` for a till screen: a load that fails draws `NewVersionReady`
 * in the screen's place instead of leaving the till blank. `surface` is the
 * name the screen holds its sale under (`setSaleOpen`); `onBack` leaves it.
 */
// `any` as in React.lazy's own signature: the screen's props are whatever its component takes.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyScreen = ComponentType<any>;

export function lazyScreen<C extends AnyScreen>(
  load: () => Promise<{ default: C }>,
  screen: { surface: string; onBack?: () => void },
) {
  return lazy(() => screenOrNewVersion(load, screen));
}

/** The screen's module, or one that draws `NewVersionReady` when it could not be fetched. */
export async function screenOrNewVersion<C extends AnyScreen>(
  load: () => Promise<{ default: C }>,
  screen: { surface: string; onBack?: () => void },
): Promise<{ default: C }> {
  try {
    return await load();
  } catch (err) {
    console.warn('[till] a screen could not be loaded; a new version is likely out', err);
    const Fallback = () => <NewVersionReady surface={screen.surface} onBack={screen.onBack} />;
    // The notice takes none of the screen's props; it stands in its place.
    return { default: Fallback as unknown as C };
  }
}
