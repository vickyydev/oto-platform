import { OfflineSignInBanner } from '@/components/auth/OfflineSignInBanner';
import { ClosedDayNotice } from '@/components/eod/ClosedDayNotice';
import { Switch, Route, Redirect, Router as WouterRouter, useLocation } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";
import Till from "@/pages/Till";
import OrderStation from "@/pages/OrderStation";
import MerchStation from "@/pages/MerchStation";
import History from "@/pages/History";
import Today from "@/pages/Today";
import Events from "@/pages/Events";
import DropOff from "@/pages/DropOff";
import Messages from "@/pages/Messages";
import Book from "@/pages/Book";
import StationSetup from "@/pages/StationSetup";
import Display from "@/pages/Display";
import Kiosk from "@/pages/Kiosk";
import Admin from "@/pages/Admin";
import { MobileStock } from "@/components/mobile/stock/MobileStock";
import { OperatorProvider, useOperator } from "@/auth/OperatorContext";
import { StationProvider, useStation } from "@/station/StationContext";
import { StationPicker } from "@/components/station/StationPicker";
import { CatalogStoreProvider } from "@/store/CatalogStoreContext";
import { BranchProvider } from "@/branch/BranchContext";
import { LockScreen } from "@/components/auth/LockScreen";
import { ChangePasswordScreen } from "@/components/auth/ChangePasswordScreen";
import { InactivityWarning } from "@/components/auth/InactivityWarning";
import { ImpersonationBanner } from "@/components/auth/ImpersonationBanner";
import { MobileShell } from "@/components/mobile/MobileShell";
import { useTillChoice } from "@/lib/tillChoice";
import { isFnbStation } from "@/lib/fnbStation";
import { staffThemeController } from "@/lib/themePref";
import { LanguageProvider } from "@/i18n/LanguageContext";
import { ServiceWorkerUpdater } from "@/pwa/ServiceWorkerUpdater";
import { DisplayUpdater } from "@/pwa/DisplayUpdater";
import { usePageScanShell } from "@/lib/pageScan";
import { Loader2 } from "lucide-react";
import { useEffect } from "react";

const queryClient = new QueryClient();

function Router() {
  return (
    <Switch>
      <Route path="/" component={Till} />
      <Route path="/order-station" component={OrderStation} />
      <Route path="/merch-station" component={MerchStation} />
      <Route path="/history" component={History} />
      <Route path="/today" component={() => <Today />} />
      {/* Legacy route kept so old links land on the End of Day tab. */}
      <Route path="/end-of-day" component={() => <Today initialTab="eod" />} />
      <Route path="/parties" component={Events} />
      <Route path="/drop-off" component={DropOff} />
      <Route path="/messages" component={Messages} />
      <Route path="/stock" component={MobileStock} />
      <Route path="/station-setup" component={StationSetup} />
      {/* The wizard and the settings have addresses of their own so that
          opening one without the permission is a refusal somebody can be shown
          and can screenshot, not a button that was simply never drawn. */}
      <Route path="/station-setup/new" component={StationSetup} />
      <Route path="/station-setup/settings" component={StationSetup} />
      <Route component={NotFound} />
    </Switch>
  );
}

// Gate the entire POS behind an operator session: phone + password here, or a
// hand-off from the suite launcher (S2-02).
// On narrow phone viewports (< 768 px) the MobileShell is rendered in place of
// the standard iPad Router — same provider tree, additive only. SCRUM-977 — a
// phone on its side stays the phone till, and a resize or a turn never swaps
// the till showing while something is open on it (`lib/tillChoice.ts`).
function AuthGate() {
  const { operator, locked, sessionResolved, mustChangePassword, tillSeat } = useOperator();
  const { station, fleetAvailable, resolved: stationResolved } = useStation();
  const [location] = useLocation();
  const isMobile = useTillChoice() === 'phone';
  // SCRUM-1239 — an F&B station never opens the Tickets screen: "/" lands on F&B.
  const fnbHome = !isMobile && location === "/" && isFnbStation(station);
  const ticketTill = (!isMobile && location === "/" && !fnbHome) || location === "/history/childcare";
  const guestOrderStation = !isMobile && location === '/order-station';
  const guestMerchStation = !isMobile && location === '/merch-station';
  const retainedStation = ticketTill || guestOrderStation || guestMerchStation;
  // SCRUM-371 — the phone's ticket till keeps its sale through a lock too: the
  // shell stays mounted under the lock screen with its till drawing nothing.
  const phoneTicketTill = isMobile && location === "/";
  const phoneMerchStation = isMobile && location === '/merch-station';
  // SCRUM-964 — and the phone's F&B, so an order a session's end keeps is still there.
  const phoneOrderStation = isMobile && location === '/order-station';
  // Until the resume (and any launcher hand-off) has answered, the till knows
  // nothing: showing the sign-in form here would prompt an operator who has
  // just signed in next door, and flash it on every reload.
  if (!sessionResolved) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-background text-foreground/50">
        <Loader2 className="w-6 h-6 animate-spin" />
      </div>
    );
  }
  // Desktop selling stations and the phone's ticket till and shop retain their
  // visitor through a same-session lock. Its hooks pause while locked and its
  // staff subtree renders nothing.
  if (!operator || (locked && (!(retainedStation || phoneTicketTill || phoneMerchStation || phoneOrderStation) || mustChangePassword || !stationResolved
    || (fleetAvailable && !station)))) return <LockScreen />;
  // A temporary password opens the door and nothing else: the API refuses the
  // station list and everything behind it until it is replaced (SCRUM-235).
  // The form goes BEFORE the station question, because the station question is
  // one of the things being refused.
  if (mustChangePassword) return <ChangePasswordScreen />;
  // The same wait again for the station question: a till that showed the
  // picker and then took it away half a second later, because this deployment
  // turns out to have no fleet, would be worse than a moment of nothing.
  if (!stationResolved) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-background text-foreground/50">
        <Loader2 className="w-6 h-6 animate-spin" />
      </div>
    );
  }
  // The shift starts by picking a station (R-14): it is what decides which
  // printers, scanner and card machine this screen drives, so no selling
  // surface opens without one. The station screens themselves are let through,
  // because that is where an administrator goes to set one up. Deployments
  // whose API has no fleet routes yet are not gated at all.
  if (fleetAvailable && !station && !location.startsWith('/station-setup')) {
    return <StationPicker />;
  }
  // SCRUM-878 — the selling screen is keyed by its seat, not by who is signed
  // in: a session that ended keeps it under the lock, and the next sign-in that
  // carries it on (the same person, or one who chose to continue the sale)
  // finds it as it was. Any other sign-in has a new seat, so a fresh screen.
  const seat = tillSeat ?? operator.id;
  if (fnbHome) return <Redirect to="/order-station" replace />;
  if (retainedStation) {
    return <>
      <div className="contents" hidden={locked} inert={locked} aria-hidden={locked}
        style={locked ? { display: 'none' } : undefined}>
        {ticketTill ? <Till key={`${seat}:${station?.branchId ?? ''}:${station?.stationId ?? 'legacy'}`} />
          : guestOrderStation ? <OrderStation key={`${seat}:${station?.branchId ?? ''}:${station?.stationId ?? 'legacy'}`} />
            : <MerchStation key={`${seat}:${station?.branchId ?? ''}:${station?.stationId ?? 'legacy'}`} />}
      </div>
      {locked ? <LockScreen /> : <InactivityWarning />}
    </>;
  }
  if (isMobile) {
    // One shape locked or not, so locking does not remount the shell and the
    // sale inside it. Only the ticket tab gets here while locked (above).
    return (
      <>
        <div key={seat} className="contents" hidden={locked} inert={locked} aria-hidden={locked}
          style={locked ? { display: 'none' } : undefined}>
          <MobileShell />
        </div>
        {locked ? <LockScreen /> : <InactivityWarning />}
      </>
    );
  }
  return (
    <>
      <Router />
      <InactivityWarning />
    </>
  );
}

/**
 * SCRUM-766 — the till's one scanner listener. Renders nothing; the screen on
 * show says what it takes (`usePageScanRoute`), and a screen that takes nothing
 * hears nothing.
 */
function PageScanShell() {
  usePageScanShell();
  return null;
}

function StaffToaster() {
  const { operator, locked } = useOperator();
  return operator && !locked ? <><Toaster /><ClosedDayNotice key={operator.id} /></> : null;
}

function StaffApp() {
  // The staff theme drives the document root so every staff surface AND every
  // portaled overlay (dialogs, popovers, toasts attach to <body>) follows it.
  // The customer display(s) override locally with their own .dark/.light wrapper.
  // The controller paints the account's choice (SCRUM-653) and follows the
  // device while it is 'system'.
  useEffect(() => staffThemeController.start(), []);

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <CatalogStoreProvider>
          <BranchProvider>
          <LanguageProvider>
          <OperatorProvider>
            <StationProvider>
                <Switch>
                  {/* Public, self-driven customer booking engine — no operator login. */}
                  <Route path="/book" component={Book} />
                  {/* Old bookmarks open Admin through the current person's sign-on;
                      this entry stays independent of choosing a POS station. */}
                  <Route path="/admin" component={Admin} />
                  <Route>
                    <AuthGate />
                  </Route>
                </Switch>
              <StaffToaster />
              <PageScanShell />
              {/* SCRUM-648: a support administrator's view-as window, named over every staff screen. */}
              <ImpersonationBanner />
              <OfflineSignInBanner />
              {/* Renders nothing. Registers the service worker that makes the
                  shell load with no internet, and applies a waiting build only
                  at the lock screen with no open sale (S2-06). */}
              <ServiceWorkerUpdater />
            </StationProvider>
          </OperatorProvider>
          </LanguageProvider>
          </BranchProvider>
        </CatalogStoreProvider>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

function App() {
  return <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
    <Switch>
      <Route path="/display">
        <TooltipProvider><LanguageProvider storageKey="oto.display.language"><Display /></LanguageProvider></TooltipProvider>
        {/* SCRUM-975 — takes a new web build by itself, only on its idle welcome screen. */}
        <DisplayUpdater />
      </Route>
      {/* S2-20 K2 — the self-service kiosk: a paired device, no staff session, a
          guest's own language that goes back to the default for the next guest. */}
      <Route path="/kiosk">
        <TooltipProvider><LanguageProvider><Kiosk /></LanguageProvider></TooltipProvider>
      </Route>
      <Route component={StaffApp} />
    </Switch>
  </WouterRouter>;
}

export default App;
