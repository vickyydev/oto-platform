/**
 * The fleet's vocabulary, in the words a person at the park uses.
 *
 * The database speaks `band_printer`, `selected_staff`, `qr_terminal`; a
 * manager standing at a counter says "band printer", "only named staff", "the
 * QR terminal". Every mapping is in one place so the two never drift, and
 * anything unrecognised falls back to the raw value tidied up rather than to a
 * blank — a value this console has not heard of is still a fact about the
 * station in front of somebody.
 */
import type { Tone } from '@/components/Status';
import type {
  BoxRole,
  BoxStatus,
  CredentialKind,
  DeviceKind,
  DeviceTransport,
  StationAccessScope,
  StationCapability,
  StationDeviceRole,
  StationKind,
} from '@/api/fleet';

function tidy(value: string): string {
  return value.replace(/[_.]/g, ' ').replace(/^./, (c) => c.toUpperCase());
}

function word<T extends string>(map: Record<T, string>, value: string): string {
  return (map as Record<string, string>)[value] ?? tidy(value);
}

const BOX_ROLE_WORDS: Record<BoxRole, string> = {
  counter: 'Counter',
  gate: 'Gate',
  booth: 'Booth',
  kiosk: 'Kiosk',
  standby: 'Standby',
  virtual: 'Virtual',
};

export const boxRoleWord = (value: string): string => word(BOX_ROLE_WORDS, value);

const BOX_STATUS_WORDS: Record<BoxStatus, string> = {
  unclaimed: 'Waiting to be claimed',
  online: 'Online',
  offline: 'Offline',
  disabled: 'Out of service',
};

export const boxStatusWord = (value: string): string => word(BOX_STATUS_WORDS, value);

/**
 * `unclaimed` and `disabled` are grey rather than red. Neither is a fault:
 * one is a box nobody has plugged in yet, the other is a box somebody took out
 * of service on purpose, and painting either of them as broken would teach a
 * reader to ignore the colour that means a counter has actually gone dark.
 */
export function toneForBoxStatus(status: string): Tone {
  switch (status) {
    case 'online':
      return 'ok';
    case 'offline':
      return 'down';
    case 'unclaimed':
    case 'disabled':
      return 'idle';
    default:
      return 'idle';
  }
}

/**
 * A screen's presence (SCRUM-771): a customer display, or a till's own screen.
 * The box's words and colours, because it is the box's rule — online, or quiet
 * for longer than the boxes' threshold. A display on a Pi box the platform has
 * not heard lately reads "Via box", in no alarming colour: the box serves it
 * and does not report it yet.
 */
export const screenPresenceWord = (state: string): string =>
  state === 'online' ? 'Online' : state === 'offline' ? 'Offline' : state === 'via_box' ? 'Via box' : tidy(state);

export const toneForScreenPresence = (state: string): Tone =>
  state === 'online' ? 'ok' : state === 'offline' ? 'down' : 'idle';

const DEVICE_KIND_WORDS: Record<DeviceKind, string> = {
  receipt_printer: 'Receipt printer',
  band_printer: 'Band printer',
  kitchen_printer: 'Kitchen printer',
  bar_printer: 'Bar printer',
  scanner: 'Scanner',
  terminal: 'Payment terminal',
  gate: 'Gate',
  gate_reader: 'Gate reader',
  cash_drawer: 'Cash drawer',
};

export const deviceKindWord = (value: string): string => word(DEVICE_KIND_WORDS, value);

const TRANSPORT_WORDS: Record<DeviceTransport, string> = {
  lan: 'LAN',
  usb: 'USB',
  serial: 'Serial',
  bluetooth: 'Bluetooth',
  simulated: 'Simulated',
};

export const transportWord = (value: string): string => word(TRANSPORT_WORDS, value);

const STATION_KIND_WORDS: Record<StationKind, string> = {
  till: 'Till',
  kiosk: 'Kiosk',
  gate: 'Gate',
  display: 'Customer display',
  booth: 'Booth',
};

export const stationKindWord = (value: string): string => word(STATION_KIND_WORDS, value);

const CAPABILITY_WORDS: Record<StationCapability, string> = {
  tickets: 'Tickets',
  fnb: 'F&B',
  dropoff: 'Drop-off',
  parties: 'Parties',
};

export const capabilityWord = (value: string): string => word(CAPABILITY_WORDS, value);

const DEVICE_ROLE_WORDS: Record<StationDeviceRole, string> = {
  receipt: 'Receipt printer',
  kids_band: "Kids' band printer",
  adult_band: 'Adult band printer',
  dropoff_band: 'Drop-off band printer',
  kitchen: 'Kitchen printer',
  bar: 'Bar printer',
  order_check: 'Order check printer',
  scanner: 'Scanner',
  card_terminal: 'Card terminal',
  qr_terminal: 'QR terminal',
  gate: 'Gate',
  cash_drawer: 'Cash drawer',
};

export const deviceRoleWord = (value: string): string => word(DEVICE_ROLE_WORDS, value);

const CREDENTIAL_KIND_WORDS: Record<CredentialKind, string> = {
  display: 'Customer display',
  kiosk: 'Kiosk',
  booth: 'Booth',
  box: 'Box',
};

export const credentialKindWord = (value: string): string => word(CREDENTIAL_KIND_WORDS, value);

const COMMAND_WORDS: Record<string, string> = {
  test_print: 'Test print',
  config_apply: 'Apply config',
  clear_cache: 'Clear cache',
  collect_logs: 'Collect logs',
  restart: 'Restart agent',
  go_offline: 'Go offline',
  go_online: 'Go online',
  reset_store: 'Reset store',
};

export const commandWord = (value: string): string => COMMAND_WORDS[value] ?? tidy(value);

/**
 * A print kind (`PRINT_KINDS` in `@oto/shared`) as the object of a verb —
 * "Print receipt", "Reprint kids' wristband" — so lower-case, the way the
 * command words above put theirs ("Apply config", "Clear cache").
 */
const PRINT_KIND_WORDS: Record<string, string> = {
  receipt: 'receipt',
  kitchen_ticket: 'kitchen ticket',
  bar_ticket: 'bar ticket',
  kids_wristband: "kids' wristband",
  adult_wristband: 'adult wristband',
  credit_voucher: 'credit voucher',
  item_voucher: 'item voucher',
  booth_voucher: 'booth voucher',
  test_page: 'test page',
};

const printKindWord = (value: string): string =>
  PRINT_KIND_WORDS[value] ?? value.replace(/_/g, ' ');

/**
 * What one command in a box's history asked for (SCRUM-208, staging proof).
 *
 * `test_print` is the box's one print command, and it does not only print
 * test pages: a finalised sale's receipt, bands and prep tickets ride it too,
 * carrying `document: 'platform'` and the job's kind (`writeJob` in
 * `apps/api/src/services/sale-printing.ts`), and so does a reprint from
 * History (`reprintJob` in `services/print.ts`, which adds `reprintOf`).
 * Named by its kind alone, every one of those read "Test print" — a real
 * sale's receipt listed as a test page. A command carrying a platform document
 * is named for what it printed; a bare test print, which carries none and
 * prints the box's own sample, keeps its name.
 */
export function commandLabel(command: {
  kind: string;
  payload?: Record<string, unknown> | null;
}): string {
  const payload = command.payload;
  if (command.kind !== 'test_print' || payload?.document !== 'platform') {
    return commandWord(command.kind);
  }
  /**
   * SCRUM-952 — a test page carries the platform's document too now, the page
   * composed for the printer it runs on, and it is still the test print
   * somebody pressed: it keeps that name.
   */
  if (payload.kind === 'test_page' && !payload.reprintOf) return commandWord(command.kind);
  const verb = payload.reprintOf ? 'Reprint' : 'Print';
  return typeof payload.kind === 'string' ? `${verb} ${printKindWord(payload.kind)}` : verb;
}

/**
 * `ESC p m t1 t2` — the whole of a cash-drawer pulse is five bytes
 * (`drawerKick` in `packages/print/src/emit/escpos.ts`).
 */
const DRAWER_PULSE_BYTES = 5;

/**
 * Is this printout the cash-drawer pulse rather than paper (SCRUM-208,
 * staging proof)?
 *
 * A cash sale opens the drawer by sending `ESC p` down the receipt printer's
 * own socket (`pulseDrawer` in `packages/box-agent/src/printing/queue.ts`),
 * and the simulator records every session on that socket as a printout — so
 * the pulse arrived in the Printing panel as "576×0 dots · 5 bytes · cut off
 * mid-job" over a picture nothing was drawn in. It is not a failed printout:
 * it drew no rows because it had none to draw, and it has no cut because a
 * pulse never does.
 *
 * The simulator's own `job.printed` event says what the bytes held
 * (`drawerKicks`) and is read first. The events ride the same response as
 * the printouts but in a window of their own, so a printout whose event has
 * scrolled out is judged by its shape instead: no rows, and exactly the
 * pulse's five bytes.
 */
export function isDrawerPulse(
  printout: { seq: number; heightDots: number; jobBytes: number },
  events: ReadonlyArray<{ kind: string; detail: Record<string, unknown> }>,
): boolean {
  if (printout.heightDots !== 0) return false;
  const printed = events.find((e) => e.kind === 'job.printed' && e.detail.seq === printout.seq);
  if (printed) {
    const kicks = printed.detail.drawerKicks;
    return typeof kicks === 'number' && kicks > 0;
  }
  return printout.jobBytes === DRAWER_PULSE_BYTES;
}

/**
 * The line Health puts under an alert about a box that cannot use its store
 * (SCRUM-445): what the heading means for the booth, and where the way back
 * is written up — the Pi guide, section 7, "A damaged store".
 *
 * Keyed on the alert's category, which is the part of its key before the
 * colon (`box.needs_service:<box id>`), the same shape `BoothSummary` reads
 * the id out of. Null for every other alert, which keeps its one line.
 */
export function boxStoreAlertNote(alertKey: string): string | null {
  const colon = alertKey.indexOf(':');
  const category = colon === -1 ? alertKey : alertKey.slice(0, colon);
  switch (category) {
    case 'box.needs_service':
      return 'The booth is not running: the store on its memory card cannot be used, and the television says "This booth needs service". The box tries the card again every minute; if it does not come back, the Pi guide (PI_BOOTH.md), section 7, "A damaged store", has the way back — a new box under Devices, then sudo oto-box claim --force on the Pi.';
    case 'box.awaiting_reset':
      return 'The box was claimed again onto a new store, which would reuse numbers the platform already holds, so it records nothing until Reset the store — this box, under Devices — gives it a new journal epoch. Pi guide (PI_BOOTH.md), section 7, "A damaged store".';
    default:
      return null;
  }
}

/**
 * A command's state as a tone. `running` is amber rather than green: a command
 * the box took and has not reported on is not yet a success, and the gap
 * between the two is exactly what somebody watching a test print wants to see.
 */
export function toneForCommandState(state: string): Tone {
  switch (state) {
    case 'succeeded':
      return 'ok';
    case 'failed':
      return 'down';
    case 'running':
    case 'expired':
      return 'warn';
    default:
      return 'idle';
  }
}

export function toneForReachability(value: string | null | undefined): Tone {
  switch (value) {
    case 'reachable':
      return 'ok';
    case 'unreachable':
      return 'down';
    default:
      return 'idle';
  }
}

/** Paper, on a printer. `low` is amber because a band printer that runs out mid-queue stops a gate. */
export function toneForPaper(value: string | null | undefined): Tone {
  switch (value) {
    case 'ok':
      return 'ok';
    case 'low':
      return 'warn';
    case 'out':
      return 'down';
    default:
      return 'idle';
  }
}

/**
 * Which kinds of device can take each job.
 *
 * A kitchen ticket and a bar ticket both come off an 80 mm receipt printer at
 * the park (device inventory §2, rows 5 and 7), so those two roles accept a
 * plain receipt printer as well as a dedicated one. Everything else is exact:
 * a band comes off a band printer or it does not come off at all.
 */
const ROLE_ACCEPTS: Record<StationDeviceRole, DeviceKind[]> = {
  receipt: ['receipt_printer'],
  kids_band: ['band_printer'],
  adult_band: ['band_printer'],
  dropoff_band: ['band_printer'],
  kitchen: ['kitchen_printer', 'receipt_printer'],
  bar: ['bar_printer', 'receipt_printer'],
  // SCRUM-1246 — any slip printer can be the staff check printer.
  order_check: ['receipt_printer', 'kitchen_printer', 'bar_printer'],
  scanner: ['scanner'],
  card_terminal: ['terminal'],
  qr_terminal: ['terminal'],
  gate: ['gate', 'gate_reader'],
  cash_drawer: ['cash_drawer'],
};

export function roleAccepts(role: StationDeviceRole, kind: string): boolean {
  return (ROLE_ACCEPTS[role] as string[]).includes(kind);
}

/**
 * Which jobs a station of this kind has to fill, in the order the wizard asks
 * about them. A customer display drives nothing itself — it is a screen paired
 * to a till — so it has no device roles at all.
 */
const KIND_ROLES: Record<StationKind, StationDeviceRole[]> = {
  till: [
    'receipt',
    'kids_band',
    'adult_band',
    // SCRUM-861 — the printer loaded with drop-off band stock. Left unset, a
    // dropped-off child's band prints on the kids' band printer as before.
    'dropoff_band',
    'scanner',
    'card_terminal',
    'qr_terminal',
    'cash_drawer',
    'kitchen',
    'bar',
    // SCRUM-1246 — optional: where a copy of every kitchen and bar slip of
    // this till prints, so staff can tick orders off as they go out.
    'order_check',
  ],
  kiosk: ['receipt', 'kids_band', 'adult_band', 'scanner'],
  gate: ['gate', 'scanner'],
  booth: ['receipt', 'scanner'],
  display: [],
};

export function rolesForStationKind(kind: string): StationDeviceRole[] {
  return KIND_ROLES[kind as StationKind] ?? KIND_ROLES.till;
}

/**
 * Whether setting a station of this kind up asks how money reaches it (the
 * station drawer's payment step: cards, QR, cash, offline wallet cap).
 *
 * A till and a kiosk take money. **A booth does not** (SCRUM-434): the Lucky
 * Wheel is a free prize wheel, so a new booth station is not asked about cards
 * or cash it will never see. If a paid spin ever comes, this is where the step
 * returns — `booth` joins the list here, and the drawer asks again.
 */
export function stationTakesMoney(kind: string): boolean {
  return kind === 'till' || kind === 'kiosk';
}

/**
 * SCRUM-971 — whether a station of this kind mints codes, and so is asked for
 * a code prefix: a till and a kiosk number their receipts and their bands with
 * it (the api's `numbersReceipts`), and a booth starts every voucher code with
 * it. A gate and a customer display issue nothing, so the station drawer does
 * not show them the field (proof picture 03b: a display offered "T1").
 */
export function stationUsesCodePrefix(kind: string): boolean {
  return kind === 'till' || kind === 'kiosk' || kind === 'booth';
}

/** The kinds of screen that pair to a station. A box pairs by claim code instead. */
export const PAIRABLE_KINDS: CredentialKind[] = ['display', 'kiosk', 'booth'];

/**
 * Who sees this station — said as a consequence rather than as a setting,
 * because the setting is the part people get wrong.
 *
 * Access scope drives VISIBILITY, not merely permission. A station restricted
 * to named staff is absent from everybody else's picker: it does not sit there
 * refusing them, and nobody is left standing at a counter wondering why. The
 * refusal on a direct pick by id still exists behind this, because a list that
 * hides something is not a permission check — but no member of staff should
 * ever meet it.
 */
export function accessSentence(
  station: { accessScope?: StationAccessScope | string; staffCount?: number | null },
  branchLabel: string,
): string {
  if (station.accessScope !== 'selected_staff') {
    return `Open to all staff — it is in the picker of everybody signed in at ${branchLabel}, and they take it by pressing it.`;
  }
  const count = station.staffCount ?? 0;
  if (count === 0) {
    return 'Restricted, with nobody on its list — so nobody can see it. That is what a station being prepared looks like; add somebody and it appears in their picker.';
  }
  return `Restricted to ${count} named ${count === 1 ? 'person' : 'people'}. Everybody else at ${branchLabel} does not see it in their picker at all — not greyed out, simply not there.`;
}

/**
 * What the box drawer offers for retiring a box (SCRUM-378), and why not.
 *
 * The API has exactly two doors and this mirrors them, in the order a person
 * walks through them:
 *
 *   - `PATCH /boxes/:id { status: 'disabled' }` — out of service. Revokes the
 *     box's credential on the spot, so a Pi somebody walked off with is refused
 *     at its next request. Reversible: `{ status: 'offline' }` puts it back,
 *     and a box whose secret went with the disable comes back `unclaimed`, to
 *     be claimed again with a fresh code. Both need `admin:box:update`.
 *   - `DELETE /boxes/:id` — archived, and gone from the branch's list. Needs
 *     `admin:box:archive`, and is refused while live stations sit on the box.
 *
 * The drawer offers the second only to a box already out of service. The API
 * would archive a running box too; asking for the reversible step first means
 * nobody removes a box from the list that is still selling at a counter.
 */
export interface BoxRetirementOffer {
  /** "Take it out of service": a box that is not out of service already. */
  disable: boolean;
  /** "Put it back in service": a box that is out of service. */
  restore: boolean;
  /** "Remove it from the list": offered to a box that is out of service. */
  archive: boolean;
  /** Why the archive would be refused, in the API's words; null when it would not be. */
  archiveBlockedBy: string | null;
}

export function boxRetirementOffer(
  box: { status: string; archived?: boolean },
  liveStations: { name: string }[],
  can: { update: boolean; archive: boolean },
): BoxRetirementOffer {
  if (box.archived)
    return { disable: false, restore: false, archive: false, archiveBlockedBy: null };
  const out = box.status === 'disabled';
  return {
    disable: can.update && !out,
    restore: can.update && out,
    archive: can.archive && out,
    archiveBlockedBy:
      liveStations.length === 0
        ? null
        : `Move or archive this box’s stations first — ${liveStations.map((s) => s.name).join(', ')} still ${
            liveStations.length === 1 ? 'sits' : 'sit'
          } on it.`,
  };
}
