import { releaseDisplacedDisplay } from '@/lib/displaySession';
import { advanceStationGeneration, stationGeneration, displacementMessage, onDisplacement, preserveDisplacedSale, reportDisplacement, setPendingLeaseTakeover } from './occupancy';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  useRef,
  type ReactNode,
} from 'react';
import { ScannerMode, StationProfile } from '@/types';
import { useBranch } from '@/branch/BranchContext';
import { useOperator } from '@/auth/OperatorContext';
import { stationsApi, type ApiStation, type PickableStation } from '@/api/platform';
import { ApiError, NetworkError, isMissingRoute } from '@/api/client';
import { forgetStationDevices, rememberStation, toStationProfile } from '@/station/fleet';
import { forgetStaffToken, rememberStaffToken } from '@/auth/staffToken';
import { noteLaneFailure, setLaneStation } from '@/lib/lane';
import { holdBoxSession, setBridgeOrigin } from '@/api/bridge';
import { forgetOfflineStation, prepareOfflineStation } from '@/auth/offlinePreparation';
import { useStationHeartbeat } from '@/station/heartbeat';

interface StationContextValue {
  /** The station this till is working, or null while none has been picked. */
  station: StationProfile | null;
  /** The whole record behind it, for the screens that need the box as well. */
  active: ApiStation | null;
  /** What this account may pick at this branch; null while it is being read. */
  stations: PickableStation[] | null;
  /**
   * False when this deployment's API has no fleet routes yet, in which case the
   * POS keeps the prototype's own station setup and nothing is gated on a pick.
   */
  fleetAvailable: boolean;
  /**
   * False until the API has answered "which stations are this account's" for
   * the first time. Nothing should decide whether to ask for a station before
   * then, or a deployment that has no fleet at all shows the picker for the
   * half-second it takes to find that out.
   */
  resolved: boolean;
  loading: boolean;
  /** The platform could not be reached; the picker offers to try again. */
  error: string | null;
  /** Why the station this device remembered is not the one it is working. */
  notice: string | null;
  /** Take a station. Rejects when the API refuses it. */
  pick: (stationId: string, scannerMode?: ScannerMode, takeover?: { expectedSince: string }) => Promise<void>;
  /** Read the list again — after the wizard has changed it, or on a retry. */
  reload: () => Promise<void>;
  /** Save a station profile on this device only: the no-API path. */
  setStation: (profile: StationProfile) => void;
  /** Forget the station this device is working and return to the picker. */
  clearStation: () => void;
}

const StationContext = createContext<StationContextValue | null>(null);

/**
 * The station this device is working, kept in localStorage.
 *
 * This is the one thing the POS puts in browser storage, and it is deliberate:
 * a station is a fact about the iPad on a particular counter, not about the
 * person holding it or about the session, so it has to outlive both a reload
 * and a shift change. Everything else the till knows comes from the API on
 * purpose. Each new session re-asserts the remembered station against the API
 * before using it, so a device cannot hand somebody a station that is no longer
 * theirs to work.
 */
interface RememberedStation {
  id: string;
  name: string;
  bridgeOrigin?: string | null;
  virtualBox?: boolean;
  /**
   * Camera, or a scanner paired to this iPad. A scanner plugged into the box
   * belongs to the station and comes back from the API with it; these two are
   * facts about the device in somebody's hands, so they are kept here.
   */
  scannerMode?: ScannerMode;
}

const storeKey = (branchId: string) => `oto.pos.station.${branchId}`;

function readRemembered(branchId: string): RememberedStation | null {
  try {
    const raw = window.localStorage.getItem(storeKey(branchId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<RememberedStation>;
    return parsed.id && parsed.name
      ? { id: parsed.id, name: parsed.name, scannerMode: parsed.scannerMode,
        bridgeOrigin: typeof parsed.bridgeOrigin === 'string' ? parsed.bridgeOrigin : null, virtualBox: parsed.virtualBox !== false }
      : null;
  } catch {
    // Private browsing, blocked site data, or a value from an older shape:
    // forgetting the station only costs one extra tap at the picker.
    return null;
  }
}

function writeRemembered(branchId: string, value: RememberedStation): void {
  try {
    window.localStorage.setItem(storeKey(branchId), JSON.stringify(value));
  } catch {
    // As above — the station still works for this session, it is simply not
    // remembered for the next one.
  }
}

function forgetRemembered(branchId: string): void {
  try {
    window.localStorage.removeItem(storeKey(branchId));
  } catch {
    // Nothing to do: the next read will fail the same way and return null.
  }
}

/**
 * Keep the shift token the pick just handed back (S2-06).
 *
 * The one moment it can be obtained is this one — it is minted in the same
 * transaction as the pick — and the one moment it is spent is hours later at a
 * locked screen with no internet. Anything the API could not give us
 * (no signing key on this deployment) leaves the till working exactly as
 * before and unable to unlock offline, which the lock screen says when asked
 * rather than pretending now.
 */
function keepStaffToken(picked: {
  station: ApiStation;
  staffToken: { token: string; jti: string; expiresAt: string } | null;
}): void {
  if (!picked.staffToken) {
    forgetStaffToken();
    return;
  }
  rememberStaffToken({
    ...picked.staffToken,
    stationId: picked.station.id,
    stationName: picked.station.name,
  });
}

function reportTakeover(err: unknown, stationId: string): boolean {
  if (!(err instanceof ApiError) || err.code !== 'STATION_IN_USE') return false;
  const notice = (err.details as { displaced?: { stationId?: unknown; name?: unknown; since?: unknown } } | undefined)?.displaced;
  if (notice?.stationId !== stationId || typeof notice.name !== 'string' || typeof notice.since !== 'string') return false;
  reportDisplacement({ stationId, name: notice.name, since: notice.since });
  return true;
}

const failure = (err: unknown): string =>
  err instanceof Error ? err.message : 'Could not reach the platform';

/**
 * SCRUM-744 — the API's refusal of a LOCKED session (423 SESSION_LOCKED).
 *
 * It is not an answer about stations. The session is still signed in and may
 * do no business until the password is entered again, so a till reloaded at
 * its lock screen — which asks its station question while still locked — is
 * told nothing by it. Treating it as an answer is what put the till on the
 * picker after the unlock, with "No station here is yours to work" and the
 * lock's own sentence printed twice. The question is asked again at the unlock
 * instead (`askAfterUnlock` below).
 */
const refusedWhileLocked = (err: unknown): boolean =>
  err instanceof ApiError && err.status === 423 && err.code === 'SESSION_LOCKED';

export function StationProvider({ children }: { children: ReactNode }) {
  const { branch, switching } = useBranch();
  const { operator, mustChangePassword, offlinePreparation, locked, tillSeat, reseat } = useOperator();
  const scopeKey = `${branch.id}:${tillSeat ?? ''}:${operator?.id ?? ''}:${mustChangePassword}:${switching}`;
  const scope = useRef({ key: scopeKey, generation: 0 });
  if (scope.current.key !== scopeKey) scope.current = { key: scopeKey, generation: scope.current.generation + 1 };
  const generation = scope.current.generation;
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => () => { setBridgeOrigin(null); holdBoxSession(null); setLaneStation(null); }, []);

  const [stations, setStations] = useState<PickableStation[] | null>(null);
  const [active, setActive] = useState<ApiStation | null>(null);
  const [picked, setPicked] = useState<StationProfile | null>(null);
  const [fleetAvailable, setFleetAvailable] = useState(true);
  const [resolved, setResolved] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /**
   * A station question the lock refused, kept to be asked again at the unlock
   * (SCRUM-744): 'resolve' is the whole question a sign-in or reload asks (the
   * list, then the station this device remembers), 'list' a later re-read of
   * the list alone. A lock in the middle of a shift asks nothing and so holds
   * nothing: the station it already has stays, and so does the sale under it.
   */
  const [askAfterUnlock, setAskAfterUnlock] = useState<'resolve' | 'list' | null>(null);
  const [resumeAfterUnlock, setResumeAfterUnlock] = useState(0);
  /**
   * SCRUM-964 — the station a new session carrying on the screen asked for
   * again (`reseat` below), refused because the session was locked (423): it
   * is asked for again after the unlock, never assumed kept for the session.
   */
  const reseatAtUnlock = useRef(false);
  const [reseatAgain, setReseatAgain] = useState(0);
  const lockedBefore = useRef(locked);
  useEffect(() => {
    const unlocked = lockedBefore.current && !locked;
    lockedBefore.current = locked;
    if (unlocked && reseatAtUnlock.current) {
      reseatAtUnlock.current = false;
      setReseatAgain((n) => n + 1);
    }
  }, [locked]);

  // The prototype's own station profiles, keyed by branch, for a deployment
  // whose API has no fleet routes yet. In-memory by design, as before: they
  // describe mock devices, so surviving a reload would only mislead.
  const [localProfiles, setLocalProfiles] = useState<Record<string, StationProfile>>({});

  const pickedRef = useRef(picked);
  pickedRef.current = picked;
  const branchUuid = useRef(branch.apiId);
  branchUuid.current = branch.apiId;
  const leaving = useRef<Promise<unknown> | null>(null);
  const adopt = useCallback(
    (station: ApiStation, scannerMode?: ScannerMode, online = true) => {
      if (branchUuid.current && station.branchId !== branchUuid.current) {
        throw new ApiError(403, 'STATION_BRANCH_MISMATCH', 'This counter belongs to another park. Select a counter for the current park.');
      }
      const mode = scannerMode ?? readRemembered(branch.id)?.scannerMode;
      rememberStation(station);
      setBridgeOrigin(station.bridgeOrigin ?? null, station.virtualBox);
      if (pickedRef.current?.stationId !== station.id) holdBoxSession(null);
      setLaneStation(station.id);
      setActive(station);
      setPicked(toStationProfile(station, branch.id, mode));
      writeRemembered(branch.id, { id: station.id, name: station.name, scannerMode: mode, bridgeOrigin: station.bridgeOrigin ?? null, virtualBox: station.virtualBox !== false });
      if (online) prepareOfflineStation(station, branch.id, mode);
      setNotice(null);
    },
    [branch.id],
  );

  const pick = useCallback(
    async (stationId: string, scannerMode?: ScannerMode, takeover?: { expectedSince: string }) => {
      if (!mounted.current || switching || scope.current.generation !== generation) throw new Error('Wait for the park selection to finish, then pick a station.');
      if (leaving.current) await leaving.current;
      const picked = takeover ? await stationsApi.pick(stationId, takeover) : await stationsApi.pick(stationId);
      if (!mounted.current || scope.current.generation !== generation) return;
      advanceStationGeneration();
      setPendingLeaseTakeover(takeover ? stationId : null);
      adopt(picked.station, scannerMode);
      keepStaffToken(picked);
    },
    [adopt, generation, switching],
  );

  const readList = useCallback(async (): Promise<void> => {
    if (!mounted.current || switching || scope.current.generation !== generation) return;
    setLoading(true);
    setError(null);
    try {
      const { stations: list } = await stationsApi.mine();
      if (!mounted.current || scope.current.generation !== generation) return;
      setStations(list);
      setFleetAvailable(true);
    } catch (err) {
      if (!mounted.current || scope.current.generation !== generation) return;
      if (refusedWhileLocked(err)) {
        // Not an answer (SCRUM-744): the lock screen is already up, and the
        // list is read again at the unlock rather than left saying "locked".
        setAskAfterUnlock((held) => held ?? 'list');
      } else if (isMissingRoute(err)) {
        // The fleet routes are not deployed here yet. Rather than block the
        // till behind a picker that can never fill, the POS falls back to the
        // prototype's own station setup until they arrive.
        setFleetAvailable(false);
        setStations([]);
      } else {
        setStations([]);
        setError(failure(err));
      }
    } finally {
      if (mounted.current && scope.current.generation === generation) setLoading(false);
    }
  }, [generation, switching]);

  const listReader = useRef(readList);
  listReader.current = readList;

  // Read the list and re-assert the remembered station. Runs on sign-in and on
  // a branch change, which are the two moments the answer can differ — the
  // account id rather than the operator object, so a re-render of the same
  // shift does not go and ask again.
  //
  // And on the end of a temporary password (SCRUM-235). `GET /me/stations` is
  // one of the routes refused while one is held, so asking during it buys a
  // 403 and an audit row saying reception was denied something it is entitled
  // to. The account id does not change when the password does, so without
  // this the picker kept showing the refusal it got before the change — the
  // person fixed the thing they were told to fix and the screen did not move.
  //
  // And once more after an unlock, when the lock refused the first asking
  // (SCRUM-744, `resumeAfterUnlock`): a reload at the lock screen comes back
  // signed in but locked, and the API answers nothing about stations until
  // the password is entered again.
  //
  // SCRUM-878 — keyed on the selling screen (`tillSeat`) rather than on the
  // account: a new session that carries on the screen its ended session left
  // under the lock keeps the station, which is taken again for it below
  // (`reseat`), instead of starting the whole question over and unmounting
  // the till while it is asked.
  const accountId = operator?.id ?? null;
  const accountRef = useRef(accountId);
  accountRef.current = accountId;
  const seat = tillSeat ?? accountId;
  const lastScope = useRef<{ seat: string; branch: string } | null>(null);
  useEffect(() => {
    const same = seat && lastScope.current?.seat === seat && lastScope.current.branch === branch.id;
    const held = pickedRef.current;
    if (same && held && !mustChangePassword && !switching) {
      let cancelled = false;
      const requestGeneration = stationGeneration();
      void stationsApi.pick(held.stationId).then((answer) => {
        if (cancelled || requestGeneration !== stationGeneration() || pickedRef.current?.stationId !== held.stationId) return;
        adopt(answer.station, held.scannerMode);
        keepStaffToken(answer);
      }).catch((err: unknown) => {
        if (cancelled || requestGeneration !== stationGeneration() || pickedRef.current?.stationId !== held.stationId) return;
        if (reportTakeover(err, held.stationId)) return;
        if (refusedWhileLocked(err)) { setAskAfterUnlock('resolve'); return; }
        if (!(err instanceof ApiError) || !(err.status === 403 || err.status === 404
          || ['STATION_IN_USE', 'STATION_NOT_READY', 'STATION_HAS_NO_BOX'].includes(err.code))) return;
        forgetRemembered(branch.id);
        forgetStaffToken();
        forgetStationDevices();
        setLaneStation(null);
        setActive(null);
        setPicked(null);
        setNotice(failure(err));
        void listReader.current();
      });
      return () => { cancelled = true; };
    }
    advanceStationGeneration();
    lastScope.current = seat && !mustChangePassword && !switching ? { seat, branch: branch.id } : null;
    setPendingLeaseTakeover(null);
    setBridgeOrigin(null);
    holdBoxSession(null);
    setLaneStation(null);
    setAskAfterUnlock(null);
    if (!seat || mustChangePassword || switching) {
      setStations(null);
      setActive(null);
      setPicked(null);
      setNotice(null);
      setResolved(false);
      setLoading(switching);
      forgetStationDevices();
      return;
    }
    let cancelled = false;
    setActive(null);
    setPicked(null);
    setStations(null);
    setResolved(false);
    forgetStationDevices();

    if (offlinePreparation?.operator.id === accountRef.current && offlinePreparation.catalog.branch.code === branch.id) {
      adopt(offlinePreparation.station, offlinePreparation.scannerMode, false);
      noteLaneFailure(new NetworkError());
      setFleetAvailable(true);
      setStations([]);
      setLoading(false);
      setResolved(true);
      return;
    }

    void (async () => {
      setLoading(true);
      setError(null);
      let routesMissing = false;
      try {
        const { stations: list } = await stationsApi.mine();
        if (cancelled) return;
        setStations(list);
        setFleetAvailable(true);
      } catch (err) {
        if (cancelled) return;
        if (refusedWhileLocked(err)) {
          // Reloaded at the lock screen: nothing is settled, so the till stays
          // unresolved behind the lock and asks again at the unlock.
          setAskAfterUnlock('resolve');
          setLoading(false);
          return;
        }
        if (isMissingRoute(err)) {
          routesMissing = true;
          setFleetAvailable(false);
          setStations([]);
        } else {
          setStations([]);
          setError(failure(err));
        }
      }

      const remembered = routesMissing ? null : readRemembered(branch.id);
      if (remembered && !cancelled) {
        try {
          const picked = await stationsApi.pick(remembered.id);
          if (!cancelled) {
            adopt(picked.station, remembered.scannerMode);
            keepStaffToken(picked);
          }
        } catch (err) {
          if (cancelled) return;
          if (refusedWhileLocked(err)) {
            // Locked between the list and the pick: the remembered station is
            // still this device's, and is taken again at the unlock.
            setAskAfterUnlock('resolve');
            setLoading(false);
            return;
          }
          if (err instanceof ApiError && ['STATION_IN_USE', 'STATION_NOT_READY', 'STATION_HAS_NO_BOX'].includes(err.code)) {
            forgetRemembered(branch.id);
            forgetStaffToken();
            setNotice(err.message);
          } else if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
            // The API refused it: the station was archived, or it is now kept
            // for named staff this account is not among. Forget it and say so,
            // because a picker that has quietly lost a station is worse than
            // one sentence explaining where it went.
            forgetRemembered(branch.id);
            setNotice(`${remembered.name} is no longer yours to work. Pick another station.`);
          } else if (err instanceof NetworkError || (err instanceof ApiError
            && ((err.status === 502 && err.code === 'UPSTREAM_UNAVAILABLE')
              || (err.status === 503 && err.code === 'STATION_FORCED_OFFLINE')))) {
            // Not a refusal — the API did not answer at all. Keep working the
            // station this device remembers rather than stopping the counter
            // over a network that may already be back.
            setBridgeOrigin(remembered.bridgeOrigin ?? null, remembered.virtualBox);
            setLaneStation(remembered.id);
            setPicked({
              stationId: remembered.id,
              stationName: remembered.name,
              branchId: branch.id,
              scannerMode: remembered.scannerMode ?? 'camera',
            });
          } else {
            setNotice(failure(err));
          }
        }
      }
      if (!cancelled) {
        setLoading(false);
        setResolved(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [seat, mustChangePassword, branch.id, adopt, switching, offlinePreparation, resumeAfterUnlock]);

  /**
   * SCRUM-878 — a new session carries on the screen under the lock (the same
   * person signing in again after their session ended, or the next person
   * continuing the sale they were offered). The platform knows this session
   * at no station yet, so the station the till stands at is taken again for
   * it — the same one, never another. Refused (it is not this account's to
   * work, or no longer ready), the station is let go and the picker asks: the
   * kept screen never moves to another station. No answer at all keeps it, as
   * the first question does.
   */
  const fleetRef = useRef(fleetAvailable);
  fleetRef.current = fleetAvailable;
  // A temporary password: the platform refuses every station question until
  // it is replaced, and the main question above is asked again once it is.
  const mustChangeRef = useRef(mustChangePassword);
  mustChangeRef.current = mustChangePassword;
  useEffect(() => {
    const held = pickedRef.current;
    if (!reseat || !held || !fleetRef.current || mustChangeRef.current) return;
    let cancelled = false;
    void (async () => {
      try {
        const again = await stationsApi.pick(held.stationId);
        if (cancelled) return;
        adopt(again.station, held.scannerMode);
        keepStaffToken(again);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof NetworkError || (err instanceof ApiError
          && ((err.status === 502 && err.code === 'UPSTREAM_UNAVAILABLE')
            || (err.status === 503 && err.code === 'STATION_FORCED_OFFLINE')))) return;
        // Not an answer about the station either: the session owes a password
        // change (the whole question is asked again once it is replaced), or
        // is locked (SCRUM-744). The station stays this device's and nothing
        // is said, as for no answer at all above.
        // SCRUM-964 — locked: the same station is asked for again after the unlock.
        if (refusedWhileLocked(err)) {
          reseatAtUnlock.current = true;
          return;
        }
        if (err instanceof ApiError && err.status === 403 && err.code === 'MUST_CHANGE_PASSWORD') return;
        if (reportTakeover(err, held.stationId)) return;
        if (err instanceof ApiError && err.code === 'STATION_IN_USE') {
          forgetRemembered(branch.id);
          setNotice(err.message);
        } else if (err instanceof ApiError && (err.status === 403 || err.status === 404
          || ['STATION_NOT_READY', 'STATION_HAS_NO_BOX'].includes(err.code))) {
          forgetRemembered(branch.id);
          setNotice(`${held.stationName} is no longer yours to work. Pick another station.`);
        } else {
          return;
        }
        forgetStaffToken();
        forgetStationDevices();
        setLaneStation(null);
        setActive(null);
        setPicked(null);
      }
    })();
    return () => {
      cancelled = true;
    };
    // Only a new session that carries the screen on asks (and asks again after
    // an unlock its lock refused, SCRUM-964); the station is read from refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reseat, reseatAgain]);

  // The unlock itself (SCRUM-744): ask again whatever the lock refused.
  useEffect(() => {
    if (locked || !askAfterUnlock) return;
    setAskAfterUnlock(null);
    if (askAfterUnlock === 'resolve') setResumeAfterUnlock((count) => count + 1);
    else void readList();
  }, [locked, askAfterUnlock, readList]);

  const setStation = useCallback(
    (profile: StationProfile) => {
      setLocalProfiles((prev) => ({ ...prev, [branch.id]: { ...profile, branchId: branch.id } }));
    },
    [branch.id],
  );

  const clearStation = useCallback(() => {
    const held = pickedRef.current;
    advanceStationGeneration();
    if (held && fleetRef.current) leaving.current = stationsApi.leave(held.stationId).catch(() => undefined);
    setPendingLeaseTakeover(null);
    forgetStaffToken();
    forgetOfflineStation();
    setBridgeOrigin(null);
    holdBoxSession(null);
    setLaneStation(null);
    forgetRemembered(branch.id);
    forgetStationDevices();
    setActive(null);
    setPicked(null);
    setLocalProfiles((prev) => {
      const next = { ...prev };
      delete next[branch.id];
      return next;
    });
  }, [branch.id]);

  useEffect(() => onDisplacement((displaced) => {
    if (pickedRef.current?.stationId !== displaced.stationId) return;
    advanceStationGeneration();
    const message = displacementMessage(displaced);
    const saved = preserveDisplacedSale();
    releaseDisplacedDisplay(displaced.stationId);
    setBridgeOrigin(null);
    holdBoxSession(null);
    pickedRef.current = null;
    forgetRemembered(branch.id);
    forgetOfflineStation();
    forgetStaffToken();
    forgetStationDevices();
    setPendingLeaseTakeover(null);
    setLaneStation(null);
    setActive(null);
    setPicked(null);
    setNotice(message);
    setResolved(true);
    void saved.then((result) => {
      if (result && mounted.current) setNotice((current) => current === message ? `${message} ${result}` : current);
    });
    void readList();
  }), [branch.id, readList]);

  const station = fleetAvailable ? picked : localProfiles[branch.id] ?? null;

  /**
   * The lane arbiter follows the station this till is standing at (offline
   * plan OD-1): its box is the one the station bridge reaches. A prototype
   * profile from a deployment with no fleet routes has no box, so no lane.
   */
  const laneStationId = fleetAvailable ? (picked?.stationId ?? null) : null;
  useEffect(() => {
    setLaneStation(laneStationId);
  }, [laneStationId]);

  /**
   * SCRUM-771 — the platform hears this till's screen every minute while it
   * holds a platform station, through the lock as well. A prototype profile
   * on a deployment with no fleet routes has nothing to report against.
   */
  useStationHeartbeat(laneStationId);

  return (
    <StationContext.Provider
      value={{
        station,
        active,
        stations,
        fleetAvailable,
        resolved,
        loading,
        error,
        notice,
        pick,
        reload: readList,
        setStation,
        clearStation,
      }}
    >
      {children}
    </StationContext.Provider>
  );
}

export function useStation(): StationContextValue {
  const ctx = useContext(StationContext);
  if (!ctx) throw new Error('useStation must be used within a StationProvider');
  return ctx;
}
