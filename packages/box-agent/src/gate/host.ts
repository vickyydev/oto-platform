/**
 * THE GATE BOX (S2-12 round 2; plan §2.4-2.5): the reader host, the
 * controller link, the decision and the journal, wired together for every
 * gate station in the box's bundle.
 *
 * Built by the agent ONLY when its bundle names a station of kind `gate`; a
 * till or booth box never constructs one. Everything it needs from the agent
 * comes in through `GateHostDeps`, so a test drives the whole path with a
 * scripted serial transport and a scripted reader call — no simulator, no
 * cloud.
 *
 * The path of one scan:
 *
 *   reader POST → match the reader to its lane → decide (decision.ts) →
 *   claim the side's one pending open (controller.ts) → open (opener.ts) →
 *   answer "1" — and later, the board's feedback on that side credits the
 *   passage, which commits anti-passback and journals entry / exit.
 *
 * A READER-ONLY lane (SCRUM-68: a reader, no controller board) has no board
 * to report a passage: the reader opens on our "1", and the passage is
 * credited at the granted scan instead (`creditAtScan`).
 *
 * Every refusal the box reaches about a band is journalled as a `denied`
 * band event; outcomes that name no band (a voucher at the reader, a beam
 * broken at rest, the gate held open) cannot be band events and are counted
 * into the heartbeat's fault reports instead.
 */

import type { QueuedFact } from '../store';
import type { SerialOpener, SerialTarget, TerminalTransport } from '../terminal/serial-channel';
import {
  directionFor,
  readGateStation,
  sideFor,
  type GateDirection,
  type GateStationConfig,
} from './config';
import {
  createGateController,
  creditingUnread,
  type ControllerOutcome,
  type CreditBlocker,
  type GateController,
  type GateFault,
} from './controller';
import {
  GATE_MESSAGES,
  commitPassage,
  decideGate,
  gateEventFact,
  journalReason,
  type BandDetails,
  type BandKind,
  type BandLookup,
  type GateDecision,
  type GateRefusal,
} from './decision';
import { gateScreenMessage, type GateScreenFacts } from './screen';
import { findSnapshotWallet, readWalletSnapshot } from '../wallet-lane';
import {
  WATCHED_SETTINGS,
  WATCHED_SETTING_KEYS,
  type GateSide,
  type WatchedSetting,
} from './ge-x2';
import { createGateLink, type GateLink } from './link';
import { createOpener, GateOpenerError, type GateOpener, type RelayDriver } from './opener';
import {
  createReaderHost,
  startReaderServer,
  type ReaderAnswer,
  type ReaderHost,
  type ReaderScan,
  type ReaderServer,
} from './reader-host';
import type { BoxConfigStation } from '../protocol';
import {
  composeGateScreen,
  composeGuestGateScreen,
  readGateMessagesWire,
  readGuestLanguage,
  type GateDenyReason,
  type GateMessageCase,
  type GateMessageTexts,
  type GuestLanguage,
} from '@oto/shared';

// --- The box's copy of the bands ------------------------------------------------

export interface BandCopy {
  lookup(bandId: string): BandLookup;
}

/**
 * The band copy from the two cached scopes: `bands` (active bands, with their
 * kind and Gate access) and `deny_list` (revoked bands, named explicitly with
 * their kind and Gate access). The deny list wins: a band on it is revoked
 * whatever an older `bands` copy says.
 *
 * `gateAccess` is read only when it is a boolean: a copy from a platform that
 * does not send it leaves the flag absent, and the kind rule alone decides.
 */
export function bandCopyFrom(
  bandItems: readonly unknown[],
  denyItems: readonly unknown[],
  firstEntryOf?: (id: string) => number | undefined,
): BandCopy {
  const flag = (value: unknown): { gateAccess?: boolean } =>
    typeof value === 'boolean' ? { gateAccess: value } : {};
  const active = new Map<
    string,
    { kind: BandKind; status: string; gateAccess?: boolean; details?: BandDetails }
  >();
  for (const row of bandItems) {
    const r = row as { id?: unknown; kind?: unknown; status?: unknown; gateAccess?: unknown };
    if (typeof r.id !== 'string') continue;
    if (r.kind !== 'kid' && r.kind !== 'adult') continue;
    const details = bandDetailsOf(row);
    const firstEntry = firstEntryOf?.(r.id.toLowerCase());
    if (details?.playMinutes && details.validUntil === undefined && Number.isFinite(firstEntry)) {
      details.validUntil = firstEntry! + details.playMinutes * 60_000;
    }
    active.set(r.id.toLowerCase(), {
      kind: r.kind,
      status: typeof r.status === 'string' ? r.status : 'active',
      ...flag(r.gateAccess),
      ...(details ? { details } : {}),
    });
  }
  const revoked = new Map<string, { kind: BandKind | null; gateAccess?: boolean }>();
  for (const item of denyItems) {
    const list = (item as { revokedBands?: unknown }).revokedBands;
    if (!Array.isArray(list)) continue;
    for (const entry of list) {
      const e = entry as { id?: unknown; kind?: unknown; gateAccess?: unknown };
      if (typeof e.id !== 'string') continue;
      revoked.set(e.id.toLowerCase(), {
        kind: e.kind === 'kid' || e.kind === 'adult' ? e.kind : null,
        ...flag(e.gateAccess),
      });
    }
  }
  return {
    lookup(bandId) {
      const id = bandId.toLowerCase();
      const stopped = revoked.get(id);
      const row = active.get(id);
      if (stopped) {
        const gateAccess = stopped.gateAccess ?? row?.gateAccess;
        return {
          state: 'revoked',
          kind: stopped.kind ?? row?.kind ?? null,
          ...(gateAccess === undefined ? {} : { gateAccess }),
        };
      }
      if (!row) return { state: 'unknown' };
      const gate = row.gateAccess === undefined ? {} : { gateAccess: row.gateAccess };
      if (row.status !== 'active') return { state: 'revoked', kind: row.kind, ...gate };
      return {
        state: 'active',
        kind: row.kind,
        ...gate,
        ...(row.details ? { details: row.details } : {}),
      };
    },
  };
}

/**
 * SCRUM-68 — the ticket, stay and end a `bands` row carries
 * (`BandGateDetails` in `@oto/shared`), read defensively: a field that is not
 * a usable value is left out. Undefined when the row carries none, as every
 * row from an older platform does. SCRUM-1077 — and the language its guest
 * chose at the till, only when it is one of the five.
 */
function bandDetailsOf(row: unknown): BandDetails | undefined {
  const r = row as { ticketLabel?: unknown; stayLabel?: unknown; playMinutes?: unknown; validUntil?: unknown; guestLanguage?: unknown; childEntryAllowed?: unknown; exitPassFrom?: unknown; exitPassUntil?: unknown };
  const text = (v: unknown): string | undefined =>
    typeof v === 'string' && v.trim() ? v.trim() : undefined;
  const ticketLabel = text(r.ticketLabel);
  const stayLabel = text(r.stayLabel);
  const at = typeof r.validUntil === 'string' ? Date.parse(r.validUntil) : Number.NaN;
  const guestLanguage = readGuestLanguage(r.guestLanguage);
  // SCRUM-1205 — a staff exit pass: both ends readable, or no pass at all.
  const passFrom = typeof r.exitPassFrom === 'string' ? Date.parse(r.exitPassFrom) : Number.NaN;
  const passUntil = typeof r.exitPassUntil === 'string' ? Date.parse(r.exitPassUntil) : Number.NaN;
  const pass = Number.isFinite(passFrom) && Number.isFinite(passUntil);
  const details: BandDetails = {
    ...(typeof r.playMinutes === 'number' && Number.isFinite(r.playMinutes) && r.playMinutes > 0 ? { playMinutes: r.playMinutes } : {}),
    ...(r.childEntryAllowed === true ? { childEntryAllowed: true } : {}),
    ...(ticketLabel ? { ticketLabel } : {}),
    ...(stayLabel ? { stayLabel } : {}),
    ...(Number.isFinite(at) ? { validUntil: at } : {}),
    ...(guestLanguage ? { guestLanguage } : {}),
    ...(pass ? { exitPassFrom: passFrom, exitPassUntil: passUntil } : {}),
  };
  return Object.keys(details).length ? details : undefined;
}

// --- Passage state ------------------------------------------------------------------

/** Where the box keeps who is inside: one runtime value, pruned as it is written. */
export interface GateStateStore {
  read(key: string): Promise<string | null>;
  write(key: string, value: string): Promise<void>;
}

export const GATE_PASSAGES_KEY = 'gate.passages';
/** A band admits for one visit; state older than this is dropped (the `bands` scope's window). */
const PASSAGE_RETAIN_MS = 36 * 60 * 60 * 1000;

interface PassageState {
  bands: Record<string, { inside: boolean; at: number; firstEntryAt?: number }>;
  count: number;
  /**
   * SCRUM-1205 — per band, the `exitPassFrom` of the staff exit pass this box
   * let it out on: one pass, one exit. Absent in state an older release wrote.
   */
  exitPasses?: Record<string, number>;
}

function parsePassages(raw: string | null): PassageState {
  if (!raw) return { bands: {}, count: 0 };
  try {
    const held = JSON.parse(raw) as Partial<PassageState>;
    return {
      bands: held.bands && typeof held.bands === 'object' ? held.bands : {},
      count: typeof held.count === 'number' && held.count >= 0 ? held.count : 0,
      ...(held.exitPasses && typeof held.exitPasses === 'object' ? { exitPasses: held.exitPasses } : {}),
    };
  } catch {
    return { bands: {}, count: 0 };
  }
}

/** A delayed print can already have a credited entry on this box, or one synced from another gate. */
export function firstEntryForBandPrint(bandId: string, passages: string | null, copy: unknown): string | null {
  const items = (copy as { items?: unknown } | null)?.items;
  const row = Array.isArray(items) ? items.find(item => item?.id === bandId) : undefined;
  if (typeof row?.entryStartedAt === 'string' && Number.isFinite(Date.parse(row.entryStartedAt))) {
    return row.entryStartedAt;
  }
  const local = parsePassages(passages).bands[bandId.toLowerCase()]?.firstEntryAt;
  return typeof local === 'number' && Number.isFinite(local) ? new Date(local).toISOString() : null;
}

/**
 * SCRUM-1206 — the groups a band belongs to in the `bands` copy: its sale and
 * its event check-in (a party arrival), as the platform's count groups them.
 * A band the copy does not hold is in no group.
 */
export interface BandGroup {
  kind: BandKind;
  groups: string[];
}

export function bandGroupsFrom(bandItems: readonly unknown[]): Map<string, BandGroup> {
  const out = new Map<string, BandGroup>();
  for (const row of bandItems) {
    const r = row as { id?: unknown; kind?: unknown; saleId?: unknown; eventCheckinId?: unknown };
    if (typeof r.id !== 'string' || (r.kind !== 'kid' && r.kind !== 'adult')) continue;
    const groups = [
      ...(typeof r.saleId === 'string' ? [`sale:${r.saleId.toLowerCase()}`] : []),
      ...(typeof r.eventCheckinId === 'string' ? [`checkin:${r.eventCheckinId.toLowerCase()}`] : []),
    ];
    out.set(r.id.toLowerCase(), { kind: r.kind, groups });
  }
  return out;
}

/**
 * SCRUM-1206 — A CHILD GOES OUT WITH THEIR ADULTS. A kids band is inside on
 * this box only by its own entrance (child entry), and it can never scan out.
 * So after an adult's committed exit that leaves none of its group's adults
 * inside, each kids band of that group still marked inside is marked outside:
 * the child left with them, and their own band may bring them back in, as the
 * platform's count reads it (`self_left`). The exit itself stays refused to a
 * kids band: nothing here opens anything or lets a child out alone.
 */
export function releaseChildrenWithAdults(
  bands: PassageState['bands'],
  adultId: string,
  groupsOf: ReadonlyMap<string, BandGroup>,
  at: number,
): void {
  const mine = groupsOf.get(adultId);
  if (mine?.kind !== 'adult' || mine.groups.length === 0) return;
  const shares = (a: readonly string[], b: readonly string[]) => a.some((g) => b.includes(g));
  for (const [id, entry] of Object.entries(bands)) {
    const kid = groupsOf.get(id);
    if (!entry.inside || kid?.kind !== 'kid' || !shares(kid.groups, mine.groups)) continue;
    const adultInside = Object.entries(bands).some(([other, e]) => {
      const g = groupsOf.get(other);
      return e.inside && g?.kind === 'adult' && shares(g.groups, kid.groups);
    });
    if (!adultInside) bands[id] = { ...entry, inside: false, at };
  }
}

// --- The host -------------------------------------------------------------------------

export type GateNote = (
  level: 'info' | 'warn' | 'error',
  message: string,
  detail?: Record<string, unknown>,
) => void;

export interface GateHostDeps {
  allowChildEntry?: boolean;
  boxId: string;
  stations: readonly BoxConfigStation[];
  /** The box's corrected clock, for the stamps facts carry. */
  now: () => number;
  /** Real time, for deadlines on the wire. Defaults to `Date.now`. */
  realNow?: () => number;
  bandKey: () => string | Uint8Array | null;
  /** The cached `bands` and `deny_list` items. */
  readCopy: () => Promise<{ bands: readonly unknown[]; deny: readonly unknown[] }>;
  /** Whether the platform can be asked right now. */
  isOnline: () => boolean;
  /** Pull the `bands` scope now. True when it landed. */
  refreshBands?: () => Promise<boolean>;
  journal: (fact: QueuedFact) => Promise<unknown>;
  state: GateStateStore;
  mintId: () => string;
  openSerial?: SerialOpener | null;
  relayDriver?: RelayDriver | null;
  /** Serve the reader's calls on this port; omitted, nothing listens (the virtual box). */
  listen?: { port: number; host?: string } | null;
  note?: GateNote;
  /** How often the board's door and infrared state are asked. */
  pollIntervalMs?: number;
  /** How long a scan may wait for a band refresh before answering on what is held. */
  refreshBudgetMs?: number;
  readerOfflineAfterMs?: number;
  replyTimeoutMs?: number;
  /** SCRUM-68 — the branch's zone, for the clock time on the screen. */
  timezone?: string | null;
  /** SCRUM-68 — the cached `wallets` scope's payload, for the credit on the screen. */
  readWallets?: () => Promise<unknown>;
  /** SCRUM-68 — how often the band copy is pulled while online. */
  bandsRefreshMs?: number;
  /**
   * SCRUM-1078 — the park's own wording for the reader, as its config bundle
   * carries it (`gateMessages`), read at every answer so a config pull is
   * used at the next scan. Absent or unreadable, the reader shows the
   * built-in wording exactly as before.
   */
  messages?: () => unknown;
}

/**
 * SCRUM-68 — how often a gate pulls its band copy while online, so a band's
 * ticket and end time (an Add time on the till included) reach the screen
 * without waiting for an unknown band. A band refused on time is asked about
 * at once instead (`decide`).
 */
export const GATE_BANDS_REFRESH_MS = 120_000;

export interface GateDeviceHealth {
  reachability: 'unknown' | 'reachable' | 'unreachable';
  lastError?: string;
}

interface Lane {
  config: GateStationConfig;
  controller: GateController;
  link: GateLink | null;
  linkError: string | null;
  opener: GateOpener;
  openerError: string | null;
  /**
   * The board answered after a silence: it booted late or came back, and the
   * settings are read again on the next tick, on real values.
   */
  settingsStale: boolean;
  /** Real time the watched settings were last asked for; 0 before the first read. */
  settingsReadAt: number;
}

export interface GateHost {
  start(): Promise<void>;
  stop(): Promise<void>;
  /** The reader contract, for a host that serves it itself (and for tests). */
  reader(): ReaderHost;
  /** Decide one scan as the reader would have sent it. */
  scan(scan: ReaderScan): Promise<ReaderAnswer>;
  /** Run the timers' work once: expire opens, poll the boards. */
  tick(): Promise<void>;
  /** Per device id, what the heartbeat should say. */
  deviceHealth(): Record<string, GateDeviceHealth>;
  /** Fingerprinted faults and counters for the heartbeat's `errors`. */
  errorReports(): Array<{ fingerprint: string; code: string; count: number }>;
  faults(stationId: string): GateFault[];
  /** The box's own count of adults inside. */
  occupancy(): Promise<number>;
  /** A stable signature of the config this host runs, to notice a change. */
  readonly signature: string;
  readonly server: ReaderServer | null;
}

export const GATE_POLL_INTERVAL_MS = 2_000;
/**
 * Where a gate box serves the reader's calls on the gate's LAN. The reader is
 * pointed at `http://<box>:8790` at installation; whether the reader speaks
 * plain HTTP or needs TLS is still open (OD-A15).
 */
export const GATE_READER_DEFAULT_PORT = 8790;
export const GATE_REFRESH_BUDGET_MS = 1_500;
/**
 * A crediting setting (L-9, L-34) a board that answers has still not
 * answered — one reply lost to line noise at startup — is asked again, no
 * more often than this. A board that comes back after a silence is re-read
 * at once instead (see `settingsStale`).
 */
export const GATE_SETTINGS_RETRY_MS = 30_000;

export function gateSignature(stations: readonly BoxConfigStation[]): string {
  return JSON.stringify(stations.map((s) => ({ id: s.id, v: s.configVersion, d: s.devices })));
}

export function createGateHost(deps: GateHostDeps): GateHost {
  const note: GateNote = deps.note ?? (() => {});
  const realNow = deps.realNow ?? Date.now;
  const lanes = new Map<string, Lane>();
  const counters = new Map<string, number>();
  let timer: ReturnType<typeof setInterval> | null = null;
  let server: ReaderServer | null = null;
  let polling = false;
  let stateChain: Promise<unknown> = Promise.resolve();
  /**
   * Real time this host last pulled the band copy. Starts at the host's
   * creation: the agent has just written a copy with its config.
   */
  let bandsRefreshedAt = realNow();
  let bandsRefreshing = false;

  function count(code: string): void {
    counters.set(code, (counters.get(code) ?? 0) + 1);
  }

  for (const station of deps.stations) {
    const config = readGateStation(station);
    const lane: Lane = {
      config,
      controller: createGateController({ now: realNow, mintId: deps.mintId }),
      link: null,
      linkError: null,
      opener: createOpener(config.opener, {
        wiring: config.relay,
        relay: deps.relayDriver ?? null,
        link: () => lane.link,
      }),
      openerError: null,
      settingsStale: false,
      settingsReadAt: 0,
    };
    lanes.set(station.id, lane);
    for (const p of config.problems) note('warn', `gate ${config.stationName}: ${p}`);
  }

  const reader = createReaderHost({
    onScan: (s) => scan(s),
    now: realNow,
    ...(deps.readerOfflineAfterMs ? { offlineAfterMs: deps.readerOfflineAfterMs } : {}),
    failMessage: GATE_MESSAGES.GATE_NOT_READY,
  });
  for (const lane of lanes.values()) {
    for (const r of lane.config.readers) {
      if (r.direction) reader.expect(r.serial, r.direction);
      else {
        reader.expect(r.serial, 'entry');
        reader.expect(r.serial, 'exit');
      }
    }
  }

  function laneFor(serial: string, direction: GateDirection): Lane | null {
    for (const lane of lanes.values()) {
      if (
        lane.config.readers.some(
          (r) => r.serial === serial && (r.direction === null || r.direction === direction),
        )
      ) {
        return lane;
      }
    }
    return null;
  }

  /** Read-modify-write of the passage state, one at a time. */
  function withPassages<T>(fn: (state: PassageState) => T): Promise<T> {
    const run = async (): Promise<T> => {
      const state = parsePassages(await deps.state.read(GATE_PASSAGES_KEY));
      const result = fn(state);
      const cutoff = deps.now() - PASSAGE_RETAIN_MS;
      for (const [id, entry] of Object.entries(state.bands)) {
        if (entry.at < cutoff) delete state.bands[id];
      }
      for (const [id, from] of Object.entries(state.exitPasses ?? {})) {
        if (!(from >= cutoff)) delete state.exitPasses![id];
      }
      await deps.state.write(GATE_PASSAGES_KEY, JSON.stringify(state));
      return result;
    };
    const next = stateChain.then(run, run);
    stateChain = next.catch(() => null);
    return next;
  }

  /** SCRUM-1206 — the copy's band groups, read for an exit's commit. */
  async function bandGroups(): Promise<Map<string, BandGroup>> {
    const held = await deps.readCopy().catch(() => ({ bands: [] as readonly unknown[] }));
    return bandGroupsFrom(held.bands);
  }

  async function readPassages(): Promise<PassageState> {
    await stateChain.catch(() => null);
    return parsePassages(await deps.state.read(GATE_PASSAGES_KEY));
  }

  /** SCRUM-1205 — the exit opened on a staff pass: that pass lets this band out no more. */
  async function spendExitPass(decision: Extract<GateDecision, { open: true }>): Promise<void> {
    if (decision.exitPassFrom === undefined) return;
    const from = decision.exitPassFrom;
    try {
      await withPassages((state) => {
        state.exitPasses = { ...(state.exitPasses ?? {}), [decision.bandId.toLowerCase()]: from };
      });
      note('info', 'a band was let out on a staff exit pass', { band: decision.bandId });
    } catch (err) {
      // The gate has opened; the pass still ends with its ten minutes.
      note('error', 'a staff exit pass could not be marked used', { err: String(err) });
    }
  }

  async function journal(fact: QueuedFact): Promise<void> {
    try {
      await deps.journal(fact);
    } catch (err) {
      // The gate has already answered the guest; a journal that cannot be
      // written is the box's fault to report, never a reason to un-answer.
      count('journal_failed');
      note('error', 'a gate event could not be queued', { err: String(err), type: fact.type });
    }
  }

  function stamp(): string {
    return new Date(deps.now()).toISOString();
  }

  async function journalDenied(
    lane: Lane,
    decision: Extract<GateDecision, { open: false }>,
    direction: GateDirection,
    offline: boolean,
  ): Promise<void> {
    if (!decision.bandId) {
      count(`denied.${decision.reason}`);
      return;
    }
    await journal(
      gateEventFact({
        eventId: deps.mintId(),
        bandId: decision.bandId,
        kind: 'denied',
        direction,
        side: sideFor(direction, lane.config.entrySide),
        stationId: lane.config.stationId,
        occurredAt: stamp(),
        reason: journalReason(decision.reason),
        offline,
      }),
    );
  }

  function denial(
    reason: GateDenyReason,
    bandId: string | null,
  ): Extract<GateDecision, { open: false }> {
    return { open: false, reason, bandId, message: GATE_MESSAGES[reason] };
  }

  /** A decision and the band copy it was taken on, for what the screen says. */
  interface Decided {
    decision: GateDecision;
    lookup: (bandId: string) => BandLookup;
  }

  /** Pull the band copy, bounded so the reader is answered in time. True when it landed. */
  async function refreshWithinBudget(): Promise<boolean> {
    if (!deps.refreshBands) return false;
    let budget: ReturnType<typeof setTimeout> | undefined;
    const refreshed = await Promise.race([
      deps.refreshBands().catch(() => false),
      new Promise<false>((resolve) => {
        budget = setTimeout(() => resolve(false), deps.refreshBudgetMs ?? GATE_REFRESH_BUDGET_MS);
      }),
    ]);
    clearTimeout(budget);
    if (refreshed) bandsRefreshedAt = realNow();
    return refreshed;
  }

  async function decide(code: string, direction: GateDirection, online: boolean): Promise<Decided> {
    const held = await deps.readCopy().catch(() => ({ bands: [], deny: [] }));
    const passages = await readPassages();
    const inside = (id: string): boolean => passages.bands[id.toLowerCase()]?.inside === true;
    const firstEntryOf = (id: string) => passages.bands[id]?.firstEntryAt;
    const exitPassUsed = (id: string) => passages.exitPasses?.[id.toLowerCase()];
    const firstCopy = bandCopyFrom(held.bands, held.deny, firstEntryOf);
    const first = decideGate({
      code,
      direction,
      key: deps.bandKey(),
      lookup: firstCopy.lookup,
      allowChildEntry: deps.allowChildEntry,
      inside,
      unknownMeans: 'offline',
      now: deps.now(),
      exitPassUsed,
    });
    // OD-A5: online, an unknown band is asked of the platform before anyone
    // is sent to reception. SCRUM-68: so is a band refused on time — the till
    // may have added time since the copy was pulled — before anyone is sent
    // to the cashier. SCRUM-1205: and a band refused at the exit after the
    // grace — the extra time may be paid, or staff may have allowed the exit.
    const askAgain =
      !first.open &&
      (first.reason === 'BAND_UNKNOWN_OFFLINE' || first.reason === 'OVER_TIME' || first.reason === 'OVER_TIME_EXIT');
    if (!askAgain || !online || !deps.refreshBands) return { decision: first, lookup: firstCopy.lookup };
    if (!(await refreshWithinBudget())) return { decision: first, lookup: firstCopy.lookup };
    const again = await deps.readCopy().catch(() => held);
    const copy = bandCopyFrom(again.bands, again.deny, firstEntryOf);
    return {
      decision: decideGate({
        code,
        direction,
        key: deps.bandKey(),
        lookup: copy.lookup,
        allowChildEntry: deps.allowChildEntry,
        inside,
        unknownMeans: 'not_found',
        now: deps.now(),
        exitPassUsed,
      }),
      lookup: copy.lookup,
    };
  }

  /** The credit the cached `wallets` scope holds for this scanned code, or undefined. */
  async function creditOf(code: string): Promise<number | undefined> {
    if (!deps.readWallets) return undefined;
    try {
      const snapshot = readWalletSnapshot(await deps.readWallets());
      if (!snapshot) return undefined;
      const match = findSnapshotWallet(snapshot, code);
      if (!match || !('found' in match) || match.found.status !== 'active') return undefined;
      return match.found.balanceSatang;
    } catch {
      return undefined;
    }
  }

  /** What the reader shows for one answer: the logged message, and the facts behind it. */
  interface Presented {
    message: string;
    facts?: GateScreenFacts;
    /** SCRUM-1077 — the language the band's guest chose at the till, when the copy carries one. */
    language?: GuestLanguage;
  }

  /**
   * SCRUM-68 — what the reader shows for this answer: the plain message when
   * the box knows nothing more, otherwise the message with the band's ticket,
   * its time and (on a grant) its credit (`screen.ts`). The facts are kept
   * beside it for the park's own wording (SCRUM-1078, `withScreen`).
   */
  async function present(code: string, decided: Decided, lead: string, direction: GateDirection): Promise<Presented> {
    const d = decided.decision;
    if (!d.bandId) return { message: lead };
    const known = decided.lookup(d.bandId);
    if (known.state === 'unknown') return { message: lead };
    const details = known.state === 'active' ? known.details : undefined;
    const language = details?.guestLanguage ? { language: details.guestLanguage } : {};
    const now = deps.now();
    const until = details?.validUntil ?? (d.open && direction === 'entry' && details?.playMinutes
      ? now + details.playMinutes * 60_000 : undefined);
    const facts: GateScreenFacts = {
      now,
      ...(known.kind ? { kind: known.kind } : {}),
      ...(details?.ticketLabel ? { ticketLabel: details.ticketLabel } : {}),
      ...(until !== undefined ? { validUntil: until } : {}),
      ...(deps.timezone ? { timezone: deps.timezone } : {}),
    };
    if (d.open) {
      const credit = await creditOf(code);
      const full = { ...facts, ...(credit === undefined ? {} : { creditSatang: credit }) };
      return { message: gateScreenMessage(lead, full, ['kind', 'ticket', 'time', 'credit']), facts: full, ...language };
    }
    if (d.reason === 'KID_BAND' || d.reason === 'OVER_TIME' || d.reason === 'OVER_TIME_EXIT')
      return { message: gateScreenMessage(lead, facts, ['ticket', 'time']), facts, ...language };
    return { message: lead, facts, ...language };
  }

  /** The wording last read, kept by the value it was read from. */
  let wording: { from: unknown; texts: GateMessageTexts | null } = { from: undefined, texts: null };

  function parkWording(): GateMessageTexts | null {
    let raw: unknown;
    try {
      raw = deps.messages?.();
    } catch {
      return null;
    }
    if (raw !== wording.from) {
      let texts: GateMessageTexts | null = null;
      try {
        texts = readGateMessagesWire(raw);
      } catch {
        texts = null;
      }
      wording = { from: raw, texts };
    }
    return wording.texts;
  }

  /**
   * SCRUM-1078 — the answer with the park's own wording laid out for the
   * reader (`composeGateScreen` in `@oto/shared`), when the box holds any.
   * The code and the logged message are never changed: wording decides
   * nothing. Without any, the answer is exactly as before and the wire lays
   * the message out itself (`readerScreen`).
   *
   * SCRUM-1077 — a band whose guest chose a language at the till is shown in
   * that language, with one English line under a refusal
   * (`composeGuestGateScreen`), from the park's wording or the built-in one.
   * With no text in that language for this case, and for every answer that
   * names no band of ours, the screen is the park's own list, as above.
   */
  function withScreen(
    answer: ReaderAnswer,
    key: GateMessageCase,
    facts?: GateScreenFacts,
    language?: GuestLanguage,
  ): ReaderAnswer {
    const texts = parkWording();
    if (language) {
      try {
        const screen = composeGuestGateScreen(texts, key, language, facts);
        if (screen !== null) return { ...answer, screen };
      } catch (err) {
        note('warn', 'the guest language could not be laid out; the park languages were shown', { err: String(err) });
      }
    }
    if (!texts) return answer;
    try {
      return { ...answer, screen: composeGateScreen(texts, key, facts) };
    } catch (err) {
      note('warn', 'the park wording could not be laid out; the built-in wording was shown', { err: String(err) });
      return answer;
    }
  }

  function refusalNote(lane: Lane, direction: GateDirection, reason: GateRefusal): void {
    if (reason !== 'OVER_TIME' && reason !== 'OVER_TIME_EXIT') return;
    const why = reason === 'OVER_TIME_EXIT' ? 'past the exit grace (sent to pay the extra time)' : '(sent to the cashier)';
    note('info', `gate ${lane.config.stationName}: ${direction} refused, play time ended ${why}`, {
      station: lane.config.stationId,
      direction,
      journalledAs: journalReason(reason),
    });
  }

  /**
   * Why this lane cannot report a passage right now, or null when it can: a
   * controller line that is open, and a board that answers, whose L-9 and
   * L-34 were READ and are sound, and whose opens do end in a report
   * (`controller.creditBlocker`). Unread is not sound: a board that was still
   * booting at the startup read is refused until it is read again.
   */
  function creditBlocker(lane: Lane): 'no_link' | CreditBlocker | null {
    if (!lane.link) return 'no_link';
    return lane.controller.creditBlocker();
  }

  async function pendingElsewhere(self: Lane, bandId: string): Promise<boolean> {
    const id = bandId.toLowerCase();
    for (const other of lanes.values()) {
      if (other === self) continue;
      // Expire first so a stale open elsewhere cannot hold the band forever.
      const expired = other.controller.expire();
      if (expired.length) await settle(other, expired);
      for (const side of ['left', 'right'] as const) {
        if (other.controller.pending(side)?.bandId.toLowerCase() === id) return true;
      }
    }
    return false;
  }

  async function scan(s: ReaderScan): Promise<ReaderAnswer> {
    const lane = laneFor(s.serial, s.direction);
    if (!lane) {
      count('reader_unknown');
      note('warn', 'a reader this box has no gate for called in', {
        serial: s.serial,
        direction: s.direction,
      });
      return withScreen({ code: '0', message: GATE_MESSAGES.GATE_NOT_READY }, 'GATE_NOT_READY');
    }
    const online = deps.isOnline();
    const decided = await decide(s.code, s.direction, online);
    const decision = decided.decision;
    if (!decision.open) {
      if (lane.config.readerOnly) readerOnlyNote(lane, s.direction, 'refused', decision.reason);
      refusalNote(lane, s.direction, decision.reason);
      await journalDenied(lane, decision, s.direction, !online);
      const refused = await present(s.code, decided, decision.message, s.direction);
      return withScreen({ code: '0', message: refused.message }, decision.reason, refused.facts, refused.language);
    }
    const granted = await present(s.code, decided, decision.message, s.direction);
    const greeting: GateMessageCase = s.direction === 'exit' ? 'goodbye' : 'welcome';
    const side = sideFor(s.direction, lane.config.entrySide);
    const ready = lane.opener.ready();
    if (!ready.ok) {
      lane.openerError = ready.reason;
      await journalDenied(lane, denial('GATE_NOT_READY', decision.bandId), s.direction, !online);
      return withScreen({ code: '0', message: GATE_MESSAGES.GATE_NOT_READY }, 'GATE_NOT_READY');
    }
    // Anti-passback is committed ONLY from the board's §2 passage report. An
    // entry opened on a lane that cannot report one would expire as a timeout
    // and let the same band in again a window later, so an entry waits for a
    // lane that can credit it. Exits stay open whatever the board says (OD-A4).
    // A reader-only lane (SCRUM-68) has no board to wait for: it credits at
    // the scan instead (`creditAtScan`), so this check is for lanes with one.
    if (s.direction === 'entry' && !lane.config.readerOnly) {
      const why = creditBlocker(lane);
      if (why) {
        count(`entry_uncreditable.${why}`);
        note('warn', 'an entry was refused: the gate cannot report its passage', {
          station: lane.config.stationId,
          why,
        });
        await journalDenied(lane, denial('GATE_NOT_READY', decision.bandId), s.direction, !online);
        return withScreen({ code: '0', message: GATE_MESSAGES.GATE_NOT_READY }, 'GATE_NOT_READY');
      }
    }
    // One band, one open in flight, box-wide: a second lane must not admit a
    // band whose first open has not yet been credited or expired.
    if (await pendingElsewhere(lane, decision.bandId)) {
      if (lane.config.readerOnly) readerOnlyNote(lane, s.direction, 'refused', 'GATE_BUSY');
      await journalDenied(lane, denial('GATE_BUSY', decision.bandId), s.direction, !online);
      return withScreen({ code: '0', message: GATE_MESSAGES.GATE_BUSY }, 'GATE_BUSY');
    }
    if (lane.config.readerOnly) return creditAtScan(lane, decision, s.direction, online, granted, greeting);
    const claim = lane.controller.claim({
      side,
      direction: s.direction,
      bandId: decision.bandId,
      offline: !online,
      revoked: decision.revoked,
      ...(decision.childEntry ? { childEntry: true } : {}),
    });
    // Opens the claim found past their window: journal their timeouts now.
    if (claim.expired.length) await settle(lane, claim.expired);
    if (!claim.ok) {
      await journalDenied(lane, denial(claim.reason, decision.bandId), s.direction, !online);
      return withScreen({ code: '0', message: GATE_MESSAGES[claim.reason] }, claim.reason);
    }
    try {
      await lane.opener.open(side);
      lane.openerError = null;
    } catch (err) {
      lane.controller.release(claim.pending.id);
      lane.openerError = err instanceof GateOpenerError ? err.message : String(err);
      note('error', 'the gate could not be opened', {
        station: lane.config.stationId,
        err: lane.openerError,
      });
      await journalDenied(lane, denial('GATE_NOT_READY', decision.bandId), s.direction, !online);
      return withScreen({ code: '0', message: GATE_MESSAGES.GATE_NOT_READY }, 'GATE_NOT_READY');
    }
    await spendExitPass(decision);
    return withScreen({ code: '1', message: granted.message }, greeting, granted.facts, granted.language);
  }

  /** One box-log line per decision on a reader-only lane, so the log explains the count. */
  function readerOnlyNote(
    lane: Lane,
    direction: GateDirection,
    outcome: 'credited' | 'refused',
    detail: GateRefusal | { inside: number; exitWithoutEntry: boolean },
  ): void {
    note(
      'info',
      outcome === 'credited'
        ? `reader-only gate ${lane.config.stationName}: ${direction} granted and credited at the scan (no controller board reports passages)`
        : `reader-only gate ${lane.config.stationName}: ${direction} refused`,
      {
        station: lane.config.stationId,
        direction,
        ...(typeof detail === 'string' ? { reason: detail } : detail),
      },
    );
  }

  /**
   * SCRUM-68 — the reader-only lane's grant. The reader opens the barrier on
   * our "1" and no board will ever report the passage, so it is CREDITED AT
   * THE SCAN: the box's inside-state moves now (anti-passback works from the
   * scan) and the entry or exit is journalled now, in the same fact a board's
   * report produces, marked `inferred` — the box inferred the passage, no
   * board reported it. No open is claimed, so none can time out later.
   *
   * Anti-passback is checked again inside the one-at-a-time state write: two
   * scans of one band in flight cannot both be credited as entries.
   */
  async function creditAtScan(
    lane: Lane,
    decision: Extract<GateDecision, { open: true }>,
    direction: GateDirection,
    online: boolean,
    granted: Presented,
    greeting: GateMessageCase,
  ): Promise<ReaderAnswer> {
    const groupsOf = direction === 'exit' ? await bandGroups() : null;
    const commit = await withPassages((state) => {
      const key = decision.bandId.toLowerCase();
      const wasInside = state.bands[key]?.inside === true;
      if (direction === 'entry' && wasInside) return null;
      const result = commitPassage(wasInside, direction, state.count, decision.childEntry);
      const at = deps.now();
      state.bands[key] = { inside: result.inside, at, firstEntryAt: state.bands[key]?.firstEntryAt ?? (direction === 'entry' ? at : undefined) };
      state.count = result.count;
      if (groupsOf) releaseChildrenWithAdults(state.bands, key, groupsOf, at);
      return result;
    });
    if (!commit) {
      readerOnlyNote(lane, direction, 'refused', 'ANTI_PASSBACK');
      await journalDenied(lane, denial('ANTI_PASSBACK', decision.bandId), direction, !online);
      return withScreen({ code: '0', message: GATE_MESSAGES.ANTI_PASSBACK }, 'ANTI_PASSBACK', undefined, granted.language);
    }
    readerOnlyNote(lane, direction, 'credited', {
      inside: commit.count,
      exitWithoutEntry: commit.exitWithoutEntry,
    });
    await spendExitPass(decision);
    await journal(
      gateEventFact({
        eventId: deps.mintId(),
        bandId: decision.bandId,
        kind: direction,
        direction,
        side: sideFor(direction, lane.config.entrySide),
        stationId: lane.config.stationId,
        occurredAt: stamp(),
        exitWithoutEntry: commit.exitWithoutEntry,
        revoked: decision.revoked,
        inferred: true,
        offline: !online,
      }),
    );
    return withScreen({ code: '1', message: granted.message }, greeting, granted.facts, granted.language);
  }

  async function settle(lane: Lane, outcomes: ControllerOutcome[]): Promise<void> {
    for (const o of outcomes) {
      const stationId = lane.config.stationId;
      switch (o.type) {
        case 'passed': {
          const p = o.pending;
          const groupsOf = p.direction === 'exit' ? await bandGroups() : null;
          const commit = await withPassages((state) => {
            const key = p.bandId.toLowerCase();
            const result = commitPassage(
              state.bands[key]?.inside === true,
              p.direction,
              state.count,
              p.childEntry,
            );
            const at = deps.now();
            state.bands[key] = { inside: result.inside, at, firstEntryAt: state.bands[key]?.firstEntryAt ?? (p.direction === 'entry' ? at : undefined) };
            state.count = result.count;
            if (groupsOf) releaseChildrenWithAdults(state.bands, key, groupsOf, at);
            return result;
          });
          await journal(
            gateEventFact({
              eventId: deps.mintId(),
              bandId: p.bandId,
              kind: p.direction,
              direction: p.direction,
              side: p.side,
              stationId,
              occurredAt: stamp(),
              exitWithoutEntry: commit.exitWithoutEntry,
              revoked: p.revoked,
              offline: p.offline,
            }),
          );
          break;
        }
        case 'timeout':
          await journal(
            gateEventFact({
              eventId: deps.mintId(),
              bandId: o.pending.bandId,
              kind: 'timeout',
              direction: o.pending.direction,
              side: o.pending.side,
              stationId,
              occurredAt: stamp(),
              inferred: o.inferred,
              personInLane: o.personInLane,
              offline: o.pending.offline,
            }),
          );
          break;
        case 'alarm':
          count(`alarm.${o.alarm}`);
          if (o.pending) {
            await journal(
              gateEventFact({
                eventId: deps.mintId(),
                bandId: o.pending.bandId,
                kind: 'alarm',
                alarm: o.alarm,
                direction: o.pending.direction,
                side: o.side,
                stationId,
                occurredAt: stamp(),
                offline: o.pending.offline,
              }),
            );
          } else {
            note('warn', `gate ${o.alarm} alarm with no open pending`, {
              station: stationId,
              direction: directionFor(o.side, lane.config.entrySide),
            });
          }
          break;
        case 'uncredited_passage':
          count(`uncredited.${o.why}`);
          note('warn', 'a passage the gate box can credit to nobody', {
            station: stationId,
            side: o.side,
            why: o.why,
          });
          break;
        case 'ir_blocked_standby':
          count('ir_blocked_standby');
          break;
      }
    }
  }

  async function openLink(lane: Lane): Promise<void> {
    const c = lane.config.controller;
    if (!c.path) return;
    if (!deps.openSerial) {
      lane.linkError = 'this box has no serial driver for the gate controller';
      return;
    }
    const target: SerialTarget = {
      path: c.path,
      baud: c.baud,
      dataBits: 8,
      parity: 'none',
      stopBits: 1,
    };
    let transport: TerminalTransport;
    try {
      transport = await deps.openSerial(target);
    } catch (err) {
      lane.linkError = `the gate controller line could not be opened: ${String(err)}`;
      note('error', 'gate controller line could not be opened', {
        station: lane.config.stationId,
        err: String(err),
      });
      return;
    }
    lane.linkError = null;
    lane.link = createGateLink({
      transport,
      machineId: c.machineId,
      now: realNow,
      ...(deps.replyTimeoutMs ? { replyTimeoutMs: deps.replyTimeoutMs } : {}),
      onFeedback: (feedback) => {
        void settle(lane, lane.controller.onFeedback(feedback)).catch((err) =>
          note('error', 'a gate feedback could not be settled', { err: String(err) }),
        );
      },
      onReply: () => {
        // A board answering after a silence booted late or came back: what
        // the last read saw — or missed — is read again on the next tick.
        if (lane.controller.noteReply()) lane.settingsStale = true;
      },
      onMissedReply: () => lane.controller.noteMissedReply(),
    });
    // Startup: is the machine on the line, and what does it hold? READ only.
    const machine = await lane.link.readMachine();
    if (machine === null)
      note('warn', 'the gate controller did not answer its machine number', {
        station: lane.config.stationId,
      });
    await readSettings(lane);
  }

  /** READ the watched settings and adopt the check. Never a write. */
  async function readSettings(lane: Lane): Promise<void> {
    const link = lane.link;
    if (!link) return;
    // Cleared before the reads: a board that comes up part-way through them
    // marks the lane stale again, and the next tick reads the rest.
    lane.settingsStale = false;
    lane.settingsReadAt = realNow();
    const read: Partial<Record<WatchedSetting, number | null>> = {};
    for (const key of WATCHED_SETTING_KEYS)
      read[key] = await link.readSetting(WATCHED_SETTINGS[key]);
    const check = lane.controller.applySettings(read, lane.config.expected);
    if (check.mismatches.length || check.notes.length || check.unread.length) {
      note('warn', 'gate controller settings need a look', {
        station: lane.config.stationId,
        mismatches: check.mismatches,
        unread: check.unread,
        notes: check.notes,
      });
    }
  }

  /**
   * Whether the settings are read again this tick, and why: the board came
   * back after a silence (at once), or it answers but a crediting setting is
   * still unread (spaced by `GATE_SETTINGS_RETRY_MS`). Null otherwise.
   */
  function settingsRereadDue(lane: Lane): 'recovered' | 'unread' | null {
    if (!lane.link) return null;
    if (lane.settingsStale) return 'recovered';
    if (!lane.controller.isAnswering()) return null;
    if (creditingUnread(lane.controller.settings()).length === 0) return null;
    if (realNow() - lane.settingsReadAt < GATE_SETTINGS_RETRY_MS) return null;
    return 'unread';
  }

  /**
   * SCRUM-68 — the band copy is pulled every `GATE_BANDS_REFRESH_MS` while
   * online, in the background, so the screen's ticket and time (an Add time
   * included) stay current. Never awaited by the tick: a slow platform must
   * not hold the board's polling.
   */
  function refreshBandsWhenDue(): void {
    if (!deps.refreshBands || bandsRefreshing || !deps.isOnline()) return;
    if (realNow() - bandsRefreshedAt < (deps.bandsRefreshMs ?? GATE_BANDS_REFRESH_MS)) return;
    bandsRefreshing = true;
    // Stamped at the attempt, so a failing platform is asked once a period, not every tick.
    bandsRefreshedAt = realNow();
    void deps
      .refreshBands()
      .catch((err) => note('warn', 'the gate band copy could not be refreshed', { err: String(err) }))
      .finally(() => {
        bandsRefreshing = false;
      });
  }

  async function tick(): Promise<void> {
    if (polling) return;
    polling = true;
    refreshBandsWhenDue();
    try {
      for (const lane of lanes.values()) {
        await settle(lane, lane.controller.expire());
        if (!lane.link) continue;
        const door = await lane.link.query('door');
        if (door) lane.controller.onDoorState(door);
        const infrared = await lane.link.query('infrared');
        if (infrared) lane.controller.onInfraredState(infrared);
        // A board that booted after the startup read, or came back after a
        // silence, is verified on what it holds now — not left refusing
        // entries on the values it never answered.
        const why = settingsRereadDue(lane);
        if (why) {
          note('info', 'gate controller settings read again', {
            station: lane.config.stationId,
            why,
          });
          await readSettings(lane);
        }
      }
    } finally {
      polling = false;
    }
  }

  function clip(text: string): string {
    return text.length > 200 ? `${text.slice(0, 197)}...` : text;
  }

  const signature = gateSignature(deps.stations);

  return {
    signature,
    get server() {
      return server;
    },
    reader: () => reader,
    scan,
    tick,

    async start() {
      for (const lane of lanes.values()) {
        if (lane.config.readerOnly) {
          note(
            'info',
            `gate ${lane.config.stationName}: reader-only lane (no controller board): the reader opens the barrier on the box's "1", and each entry and exit is credited at the scan`,
            {
              station: lane.config.stationId,
              readers: lane.config.readers.map((r) => ({
                serial: r.serial,
                direction: r.direction ?? 'both',
              })),
            },
          );
        }
        await openLink(lane);
      }
      if (deps.listen) {
        try {
          server = await startReaderServer(reader, deps.listen);
          note('info', 'gate reader endpoint listening', { port: server.port });
        } catch (err) {
          count('reader_listen_failed');
          note('error', 'the gate reader endpoint could not listen', { err: String(err) });
        }
      }
      timer = setInterval(() => {
        void tick().catch((err) => note('error', 'gate tick failed', { err: String(err) }));
      }, deps.pollIntervalMs ?? GATE_POLL_INTERVAL_MS);
      timer.unref?.();
    },

    async stop() {
      if (timer) clearInterval(timer);
      timer = null;
      if (server) await server.close().catch(() => undefined);
      server = null;
      for (const lane of lanes.values()) {
        await lane.link?.closeLink().catch(() => undefined);
        lane.link = null;
      }
    },

    deviceHealth() {
      const out: Record<string, GateDeviceHealth> = {};
      const states = reader.states();
      for (const lane of lanes.values()) {
        const c = lane.config;
        if (c.controller.deviceId) {
          const faults = lane.controller.faults();
          const words = [
            ...(lane.linkError ? [lane.linkError] : []),
            ...(lane.openerError ? [`opener: ${lane.openerError}`] : []),
            ...faults.map((f) => f.message),
            ...c.problems,
          ];
          const reachability: GateDeviceHealth['reachability'] = lane.link
            ? lane.controller.isAnswering()
              ? 'reachable'
              : 'unreachable'
            : lane.linkError
              ? 'unreachable'
              : 'unknown';
          out[c.controller.deviceId] = {
            reachability,
            ...(words.length ? { lastError: clip(words.join('; ')) } : {}),
          };
        }
        for (const r of c.readers) {
          const mine = states.filter(
            (s) => s.serial === r.serial && (r.direction === null || s.direction === r.direction),
          );
          // A standalone reader can have a single physical direction. Once it
          // identifies itself, watch every direction it has actually reported.
          const seen = mine.filter(s => s.lastSeenAt !== null);
          const expected = c.readerOnly && r.direction === null && seen.length ? seen : mine;
          const offline = expected.filter((s) => !s.online);
          out[r.deviceId] = offline.length
            ? {
                reachability: 'unreachable',
                lastError: `reader offline: no heartbeat (${offline.map((s) => s.direction).join(', ')})`,
              }
            : { reachability: mine.some((s) => s.lastSeenAt !== null) ? 'reachable' : 'unknown' };
        }
      }
      return out;
    },

    errorReports() {
      const reports: Array<{ fingerprint: string; code: string; count: number }> = [];
      for (const lane of lanes.values()) {
        for (const f of lane.controller.faults()) {
          reports.push({
            fingerprint: `gate.${f.code}`.slice(0, 32),
            code: `gate.${f.code}`,
            count: 1,
          });
        }
        if (lane.linkError)
          reports.push({ fingerprint: 'gate.link', code: 'gate.link_unavailable', count: 1 });
        if (lane.openerError)
          reports.push({ fingerprint: 'gate.opener', code: 'gate.opener_not_ready', count: 1 });
      }
      for (const [code, n] of counters) {
        reports.push({
          fingerprint: `gate.${code}`.slice(0, 32),
          code: `gate.${code}`.slice(0, 64),
          count: n,
        });
      }
      return reports.slice(0, 16);
    },

    faults(stationId) {
      return lanes.get(stationId)?.controller.faults() ?? [];
    },

    async occupancy() {
      return (await readPassages()).count;
    },
  };
}

/** Which side a lane uses for a direction — re-exported for callers of the host. */
export { sideFor, directionFor };
export type { GateSide };
