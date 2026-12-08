import { partyExtrasOf, partyExtraWords } from "@shared/beoPartyExtras";
import { BEO_HOST_GROUPS, BEO_HOST_LABELS, beoHostKey } from "@shared/beoSupportingHosts";
import { SupportingHostsPicker } from "@/components/beo/SupportingHostsPicker";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, CircleAlert, Pencil, X } from "lucide-react";
import { ONE_OFF_EVENT_COLOR_OPTIONS } from "@/lib/event-types";
import { bahtOfSatang, tillFiguresOf } from "@shared/tillBilling";
import { useRecord } from "../RecordContext";
import { AttentionDot } from "../panes/parts";
import { PartWindow } from "./PartWindow";
import { TimeField } from "./TimeField";
import { usePartWindow } from "./usePartWindow";
import {
  addOnChangeOf,
  addOnRowsOf,
  eventBodyOf,
  eventDraftOf,
  eventRefusalOf,
  EVENT_FIELD_WORDS,
  guestsHintOf,
  packageLineWordsOf,
  satangOfBaht,
  shiftedClockOf,
  signedMinutes,
  startMoveOf,
  typedClockOf,
  type AddOnDraft,
  type AddOnRow,
  type EventDraft,
  type EventRead,
  type PackageLineRead,
  type PackageRead,
} from "./eventWindowModel";

/**
 * SCRUM-1095 (BEO redesign story C, C1; BUILD_PLAN.md 4.4; boards/C-Overview and C-Tablet,
 * "EVENT window"): THE EVENT WINDOW.
 *
 * The Event part's fields in the read pane's places, in two columns (one on an upright tablet):
 * the birthday child and age; the date, start and end, with D25's question when the start moves
 * ("The start moved from 14:00 to 15:00. Move the whole plan by +60 min?" · Move all · Only the
 * start); the room; the guests with what the package includes; the package, applied at Save
 * (another package asks first when one is applied; a package changed in Settings can be copied
 * again); the add-ons and extras, their count, price and billing (D11) and the "Other extra"
 * line's typed name and price (D10). Then the party host and the second host, the booking name
 * and the WhatsApp number (D4: two fields), what reception expects on arrival and the socks, and
 * a studio event's calendar colour.
 *
 * One Save (usePartWindow.ts): only the Event part, with its version and what changed
 * (eventWindowModel.ts `eventBodyOf`); the package, the add-ons and the move of the plan go in
 * that same Save, so the server writes them in one transaction.
 */

const NO_TEXT = "";

function Field({ label, attention, children, fit, htmlFor }: { label: string; attention?: boolean; children: ReactNode; fit?: boolean; htmlFor?: string }) {
  return (
    <div className={`br-fld${fit ? " br-fit" : ""}`}>
      <label className="br-lb" htmlFor={htmlFor}>
        <span>{label}</span>
        {attention ? <AttentionDot /> : null}
      </label>
      {children}
    </div>
  );
}

function Picker({ id, value, onChange, label, children, testId }: { id: string; value: string; onChange: (value: string) => void; label: string; children: ReactNode; testId: string }) {
  return (
    <span className="br-pick">
      <select id={id} className="br-in" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} data-testid={testId}>
        {children}
      </select>
      <ChevronDown size={16} strokeWidth={1.75} aria-hidden="true" className="br-pick-icon" />
    </span>
  );
}

interface HostList {
  source?: "employee" | "user";
  items?: Array<{ id: string; fullName?: string | null; nickname?: string | null }>;
}

export function EventWindow({ onClose }: { onClose: () => void }) {
  const { eventId, beo, layout, reads } = useRecord();
  // A party settled at the POS: its add-ons are on its sale already (D11's note, as today's editor kept them editable).
  const settled = tillFiguresOf(reads.till)?.kind === "sale";
  const read = beo as unknown as EventRead & { branchId?: string | null; partyHost?: Record<string, unknown> | null };
  const extras = partyExtrasOf(beo.billing?.addOns);
  const eventType = read.eventType ?? "birthday";
  const birthday = eventType === "birthday";

  // ─── What the window chooses from ───
  const packages = useQuery<PackageRead[]>({ queryKey: ["/api/beo/birthday-packages"], staleTime: 60_000 });
  const hosts = useQuery<HostList>({ queryKey: ["/api/beo/party-hosts"], staleTime: 60_000 });
  const roles = useQuery<Array<{ id: string; name?: string | null }>>({ queryKey: ["/api/beo/roles"], staleTime: 60_000 });
  const branchId = typeof read.branchId === "string" ? read.branchId : null;
  const rooms = useQuery<Array<{ id: string; name: string }>>({
    queryKey: ["/api/beo/locations", { branchId }],
    queryFn: async () => {
      const res = await fetch(`/api/beo/locations?branchId=${encodeURIComponent(branchId ?? "")}`, { credentials: "include" });
      if (!res.ok) throw new Error("The rooms could not be read");
      return res.json();
    },
    enabled: !!branchId,
    staleTime: 60_000,
  });

  // ─── The start's move (D25): asked once per move, answered before Save ───
  const pendingMove = useRef(false);
  const snapshotItems = useMemo(() => read.packageSnapshot?.items ?? [], [read.packageSnapshot]);
  const linesRef = useRef<{ rows: AddOnRow[]; base: AddOnRow[] }>({ rows: [], base: [] });

  const c = usePartWindow<EventDraft>({
    part: "event",
    seedOf: (b) => eventDraftOf(b as unknown as EventRead),
    path: `/api/events/${encodeURIComponent(eventId)}/beo/parts/event`,
    refusalOf: (draft) =>
      pendingMove.current ? "The start moved: choose Move all or Only the start first." : eventRefusalOf(draft, eventType, linesRef.current.rows),
    bodyOf: ({ draft, seed, versions }) => eventBodyOf({ draft, seed, versions, eventType, rows: linesRef.current.rows, baseRows: linesRef.current.base }),
    savedWords: "Saved.",
    fieldWords: (key) => EVENT_FIELD_WORDS[key as keyof EventDraft] ?? key,
    onClose,
  });
  const { draft, seed, update } = c;

  // The lines of the package the draft names (to start a package chosen here, and to know its "Other extra" line).
  const lines = useQuery<{ lineItems?: PackageLineRead[]; updatedAt?: string | null }>({ queryKey: ["/api/beo/birthday-packages", draft.pkg], enabled: !!draft.pkg, staleTime: 60_000 });
  const packageLines = lines.data?.lineItems ?? null;
  const rows = useMemo(() => addOnRowsOf({ draft, seed, snapshotItems, packageLines }), [draft, seed, snapshotItems, packageLines]);
  const baseRows = useMemo(() => addOnRowsOf({ draft: { ...draft, addOns: {} }, seed, snapshotItems, packageLines }), [draft, seed, snapshotItems, packageLines]);
  linesRef.current = { rows, base: baseRows };

  const [moveBase, setMoveBase] = useState(() => draft.start);
  const [moveSaid, setMoveSaid] = useState<string | null>(null);
  const delta = startMoveOf(moveBase, draft.start);
  pendingMove.current = delta !== null;
  const moveAll = () => {
    if (delta === null) return;
    const end = draft.end.trim() ? shiftedClockOf(draft.end, delta) : null;
    const total = startMoveOf(seed.start, draft.start);
    update({ ...(end ? { end } : {}), moveAll: total !== null });
    setMoveBase(draft.start);
    setMoveSaid(
      draft.end.trim() && !end
        ? `The whole plan moved by ${signedMinutes(delta)}, but the end would pass midnight: set it by hand. Save to keep it.`
        : `The whole plan moved by ${signedMinutes(delta)}. Save to keep it.`,
    );
  };
  const onlyStart = () => {
    update({ moveAll: false });
    setMoveBase(draft.start);
    setMoveSaid("Only the start moved. The other times stay as they were.");
  };
  // The window's starting point changes only by the person's own action: Restore (a draft of before, which
  // made its choice already) or Load the newest after a refusal (another person may have moved the start).
  const reseeding = useRef<{ restore: boolean; pending: boolean } | null>(null);
  const controller = useMemo(
    () => ({
      ...c,
      restore: () => {
        reseeding.current = { restore: true, pending: false };
        c.restore();
      },
      loadNewest: async () => {
        reseeding.current = { restore: false, pending: pendingMove.current };
        await c.loadNewest();
      },
    }),
    [c],
  );
  const seenSeed = useRef(seed);
  useEffect(() => {
    if (seenSeed.current === seed) return;
    seenSeed.current = seed;
    const how = reseeding.current;
    reseeding.current = null;
    if (!how || how.restore) {
      // A restored draft that chose Move all is not asked again (the choice is in it). One whose start moved
      // without it is asked again from its own starting start: whether the question was answered is not
      // kept on the device, and "Only the start" is never saved unasked (the review of the lane).
      setMoveBase(how?.restore && !draft.moveAll ? seed.start : draft.start);
      setMoveSaid(null);
      return;
    }
    // The newest loaded: a start the person kept as the newest has, or a question not yet answered, is asked
    // (again) from the newest start; a start the person moved and answered stays answered.
    if (typedClockOf(draft.start) === typedClockOf(seed.start) || how.pending) setMoveBase(seed.start);
    else setMoveBase(draft.start);
  }, [seed, draft.start]);

  // ─── The package (applied at Save) ───
  const [pkgAsk, setPkgAsk] = useState<string | null>(null);
  const activePackages = (packages.data ?? []).filter((p) => p.isActive !== false || p.id === seed.pkg || p.id === draft.pkg);
  const packageName = (id: string) => (id === seed.pkg && read.packageSnapshot?.packageName) || packages.data?.find((p) => p.id === id)?.name || "the package";
  const choosePackage = (to: string) => {
    if (to === draft.pkg) return;
    if (seed.pkg && to !== seed.pkg) {
      setPkgAsk(to);
      return;
    }
    update({ pkg: to, reapply: false, addOns: {} });
    setPkgAsk(null);
  };
  const chosenTemplate = packages.data?.find((p) => p.id === draft.pkg) ?? null;
  const fresh = draft.pkg !== seed.pkg || draft.reapply;
  const packageWords = draft.pkg ? packageLineWordsOf(fresh ? chosenTemplate : read.packageSnapshot) : null;
  const guestsHint = guestsHintOf(draft, draft.pkg ? (fresh ? chosenTemplate : read.packageSnapshot) : null);
  const templateNewer = !!seed.pkg && draft.pkg === seed.pkg && !!lines.data?.updatedAt && !!read.packageSnapshot?.templateUpdatedAtAtApply
    && new Date(lines.data.updatedAt).getTime() > new Date(read.packageSnapshot.templateUpdatedAtAtApply).getTime();

  // ─── Add-ons and extras ───
  const [priceOpen, setPriceOpen] = useState<string | null>(null);
  const [extraOn, setExtraOn] = useState(false);
  const [extraName, setExtraName] = useState("");
  const [extraPrice, setExtraPrice] = useState("");
  const [extraWrong, setExtraWrong] = useState<"name" | "price" | null>(null);
  // Only the fields the person changes are held (eventWindowModel.ts `addOnChangeOf`): the row's others stay as stored.
  const setRow = (row: AddOnRow, change: AddOnDraft) => update((d) => addOnChangeOf(d, row.key, change));
  const shownRows = rows.filter((row) => !(row.typed && row.unused));
  const typedFree = rows.find((row) => row.typed && row.unused) ?? null;
  const hasTypedLine = rows.some((row) => row.typed);
  const addExtra = () => {
    const name = extraName.trim();
    const satang = satangOfBaht(extraPrice);
    if (!name) return setExtraWrong("name");
    if (satang === null || !extraPrice.trim()) return setExtraWrong("price");
    if (!typedFree) return;
    setRow(typedFree, { label: name, price: bahtOfSatang(satang).replace("฿", ""), qty: "1", billable: true });
    setExtraOn(false);
    setExtraName(NO_TEXT);
    setExtraPrice(NO_TEXT);
    setExtraWrong(null);
  };

  // ─── Hosts ───
  const staff = hosts.data?.items ?? [];
  const staffType = hosts.data?.source === "user" ? "user" : "employee";
  const personName = (p: { fullName?: string | null; nickname?: string | null }) => [p.nickname, p.fullName].filter((x) => x && x.trim()).join(" · ") || "Unnamed";
  const heldHostName = typeof read.partyHost?.assignedEmployeeName === "string" ? read.partyHost.assignedEmployeeName : typeof read.partyHost?.resolvedUserName === "string" ? read.partyHost.resolvedUserName : typeof read.partyHost?.assignedRoleName === "string" ? read.partyHost.assignedRoleName : null;
  const heldBackupName = typeof read.partyHost?.backupEmployeeName === "string" ? read.partyHost.backupEmployeeName : null;
  const staffKeys = new Set(staff.map((p) => `${staffType}:${p.id}`));
  const roleKeys = new Set((roles.data ?? []).map((r) => `role:${r.id}`));
  const changeLead = (group: "birthday" | "program", value: string) => {
    const field = group === "birthday" ? "host" : "host2";
    const additional = draft.supportingHosts[group];
    update(additional?.some((person) => beoHostKey(person) === value)
      ? { [field]: value, supportingHosts: { ...draft.supportingHosts, [group]: additional.filter((person) => beoHostKey(person) !== value) } }
      : { [field]: value });
  };

  // ─── Rooms ───
  const roomList = rooms.data ?? [];
  const [roomTyped, setRoomTyped] = useState(() => !!draft.room && roomList.length > 0 && !roomList.some((r) => r.name === draft.room));
  const roomPicked = roomList.some((r) => r.name === draft.room);

  // Attention dots as the record marks them (4.2), from what the window holds.
  const blank = (v: string) => !v.trim();
  const ea = {
    child: birthday && blank(draft.child),
    turns: birthday && blank(draft.turns),
    date: blank(draft.date),
    start: blank(draft.start),
    room: blank(draft.room),
    kids: !(Number(draft.kids) > 0),
    booking: blank(draft.booking),
    host: blank(draft.host),
  };

  const hint = layout === "wide" ? "Choosing another package applies it at Save." : "Start and end move the POS, the calendar and the slips.";

  return (
    <PartWindow controller={controller} title="Edit Event" hint={hint} width={1088} size="full">
      <div className="br-win-cols" data-testid="beo-window-event-fields">
        <div className="br-win-col">
          {birthday ? (
            <div className="br-fld-row">
              <Field label="Birthday child" attention={ea.child} htmlFor="ew-child">
                <input id="ew-child" className="br-in" value={draft.child} onChange={(e) => update({ child: e.target.value })} data-testid="ew-child" />
              </Field>
              <Field label="Turns" attention={ea.turns} fit htmlFor="ew-turns">
                <input id="ew-turns" className="br-in br-ct" inputMode="numeric" value={draft.turns} onChange={(e) => update({ turns: e.target.value })} data-testid="ew-turns" />
              </Field>
            </div>
          ) : null}
          <div className="br-fld" style={{ gap: 16 }}>
            <div className="br-fld-row">
              <Field label="Date" attention={ea.date} htmlFor="ew-date">
                <input id="ew-date" type="date" className="br-in" value={draft.date} onChange={(e) => update({ date: e.target.value })} data-testid="ew-date" />
              </Field>
              {/* SCRUM-1136: typed as before, or picked (TimeField.tsx): a choice is typing that time and leaving the
                  box, so a start picked asks D25's question once, as a start typed does. The start is required: no Clear. */}
              <Field label="Start" attention={ea.start} fit htmlFor="ew-start">
                <TimeField
                  id="ew-start"
                  value={draft.start}
                  onChange={(typed) => {
                    update({ start: typed });
                    setMoveSaid(null);
                  }}
                  onLeave={(typed) => {
                    const clock = typedClockOf(typed);
                    if (clock && clock !== typed) update({ start: clock });
                  }}
                  name="Start"
                  opensAt={seed.start}
                  testId="ew-start"
                />
              </Field>
              <Field label="End" fit htmlFor="ew-end">
                <TimeField
                  id="ew-end"
                  value={draft.end}
                  onChange={(typed) => update({ end: typed })}
                  onLeave={(typed) => {
                    const clock = typedClockOf(typed);
                    if (clock && clock !== typed) update({ end: clock });
                  }}
                  name="End"
                  clearable
                  opensAt={draft.start}
                  testId="ew-end"
                />
              </Field>
            </div>
            {delta !== null && c.offer === null ? (
              <div className="br-ask-box" role="group" aria-label="Move the whole plan" data-testid="ew-move-question">
                <span className="br-ask-q">{`The start moved from ${typedClockOf(moveBase) ?? moveBase} to ${typedClockOf(draft.start) ?? draft.start}. Move the whole plan by ${signedMinutes(delta)}?`}</span>
                <span className="br-mu">Setup, both menus, the bar, the cake, the shows and the end move with it.</span>
                <div className="br-actions">
                  <button type="button" className="br-tb" onClick={moveAll} data-testid="ew-move-all">Move all</button>
                  <button type="button" className="br-qb" onClick={onlyStart} data-testid="ew-move-only-start">Only the start</button>
                </div>
              </div>
            ) : null}
            {moveSaid && delta === null ? <p role="status" className="br-mu" style={{ margin: 0 }} data-testid="ew-move-said">{moveSaid}</p> : null}
          </div>
          <Field label="Room" attention={ea.room} htmlFor="ew-room">
            {roomList.length > 0 && !roomTyped ? (
              <Picker
                id="ew-room"
                label="Room"
                value={roomPicked ? draft.room : draft.room ? "__held__" : ""}
                onChange={(value) => {
                  if (value === "__type__") {
                    setRoomTyped(true);
                    return;
                  }
                  if (value !== "__held__") update({ room: value });
                }}
                testId="ew-room"
              >
                <option value="">Not set</option>
                {draft.room && !roomPicked ? <option value="__held__">{draft.room}</option> : null}
                {roomList.map((r) => <option key={r.id} value={r.name}>{r.name}</option>)}
                <option value="__type__">Type another room…</option>
              </Picker>
            ) : (
              <input id="ew-room" className="br-in" value={draft.room} onChange={(e) => update({ room: e.target.value })} placeholder="For example: Party Room A" data-testid="ew-room-text" />
            )}
          </Field>
          <div className="br-fld">
            <div className="br-fld-row">
              <Field label="Kids" attention={ea.kids} fit htmlFor="ew-kids">
                <input id="ew-kids" className="br-in br-ct" inputMode="numeric" value={draft.kids} onChange={(e) => update({ kids: e.target.value })} data-testid="ew-kids" />
              </Field>
              <Field label="Adults" fit htmlFor="ew-adults">
                <input id="ew-adults" className="br-in br-ct" inputMode="numeric" value={draft.adults} onChange={(e) => update({ adults: e.target.value })} data-testid="ew-adults" />
              </Field>
            </div>
            {guestsHint ? <span className="br-mu" data-testid="ew-guests-hint">{guestsHint}</span> : null}
          </div>
          <div className="br-fld">
            <label className="br-lb" htmlFor="ew-package">Package</label>
            <Picker id="ew-package" label="Package" value={draft.pkg} onChange={choosePackage} testId="ew-package">
              <option value="">No package</option>
              {seed.pkg && !activePackages.some((p) => p.id === seed.pkg) ? <option value={seed.pkg}>{read.packageSnapshot?.packageName ?? "The party's package"}</option> : null}
              {activePackages.map((p) => <option key={p.id} value={p.id}>{p.name ?? "Package"}</option>)}
            </Picker>
            {pkgAsk !== null ? (
              <div className="br-ask-box" role="alert" data-testid="ew-package-ask">
                <span className="br-ask-q">
                  {pkgAsk
                    ? `Change the package to ${packageName(pkgAsk)} at Save? Its lines, prices and slips time are copied again, and the add-ons chosen for ${packageName(seed.pkg)} go.`
                    : `Remove the package at Save? Its add-ons go with it.`}
                </span>
                <div className="br-actions">
                  <button type="button" className="br-tb" onClick={() => { update({ pkg: pkgAsk, reapply: false, addOns: {} }); setPkgAsk(null); }} data-testid="ew-package-ask-yes">
                    {pkgAsk ? "Change at Save" : "Remove at Save"}
                  </button>
                  <button type="button" className="br-qb" onClick={() => setPkgAsk(null)} data-testid="ew-package-ask-no">{`Keep ${packageName(seed.pkg)}`}</button>
                </div>
              </div>
            ) : null}
            {packageWords ? <span className="br-mu" data-testid="ew-package-words">{packageWords}</span> : null}
            {draft.pkg !== seed.pkg ? (
              <span className="br-mu" data-testid="ew-package-at-save">{draft.pkg ? "Applied when you save." : "Removed when you save."}</span>
            ) : null}
            {templateNewer && !draft.reapply ? (
              <span className="br-mu" data-testid="ew-package-newer">
                The package changed in Settings since it was applied.{" "}
                <button type="button" className="br-tb" style={{ height: 32 }} onClick={() => update({ reapply: true, addOns: {} })} data-testid="ew-package-reapply">Copy it again at Save</button>
              </span>
            ) : null}
            {draft.reapply ? (
              <span className="br-mu" data-testid="ew-package-reapplied">
                Copied again when you save: its lines and prices as Settings has them now.{" "}
                <button type="button" className="br-tb" style={{ height: 32 }} onClick={() => update({ reapply: false, addOns: {} })}>Keep the party&apos;s copy</button>
              </span>
            ) : null}
          </div>
          <div className="br-fld" data-testid="ew-addons">
            <span className="br-lb">Add-ons and extras</span>
            {extras.map(line => <span className="br-val" key={line.id}>{partyExtraWords(line, bahtOfSatang)}</span>)}
            {!draft.pkg ? (
              <span className="br-val br-empty">No package add-ons.</span>
            ) : shownRows.length === 0 && !typedFree ? (
              <span className="br-val br-empty">None in this package. When a package has add-ons, their number and price are changed here and charged at the POS.</span>
            ) : null}
            {shownRows.length > 0 ? (
              <div role="list">
                {shownRows.map((row) => (
                  <div key={row.key} role="listitem" className="br-addon" data-testid="ew-addon" data-key={row.key}>
                    <span className="br-addon-name">
                      {row.typed ? (
                        <input className="br-in" aria-label="The extra's name" value={row.label} onChange={(e) => setRow(row, { label: e.target.value })} data-testid="ew-addon-label" />
                      ) : (
                        <span className="br-body">{row.label || "Add-on"}</span>
                      )}
                      <label className="br-check">
                        <input type="checkbox" checked={row.billable} onChange={(e) => setRow(row, { billable: e.target.checked })} data-testid="ew-addon-billable" />
                        <span>{row.billable ? "Billable · on the POS bill" : "Not billed"}</span>
                      </label>
                    </span>
                    {priceOpen === row.key ? (
                      <span className="br-addon-price">
                        <input className="br-in br-money-in" style={{ width: 112 }} inputMode="decimal" aria-label={`Price of ${row.label || "the add-on"} in baht`} value={row.price} onChange={(e) => setRow(row, { price: e.target.value })} data-testid="ew-addon-price" />
                        <button type="button" className="br-qb" onClick={() => setPriceOpen(null)}>Done</button>
                      </span>
                    ) : (
                      <span className="br-addon-price">
                        <span className="br-dc" data-testid="ew-addon-price-text">{satangOfBaht(row.price) === null ? row.price : bahtOfSatang(satangOfBaht(row.price)!)}</span>
                        <button type="button" className="br-ib" onClick={() => setPriceOpen(row.key)} aria-label={`Change the price of ${row.label || "the add-on"}`} data-testid="ew-addon-price-edit">
                          <Pencil size={16} strokeWidth={1.75} aria-hidden="true" />
                        </button>
                      </span>
                    )}
                    <input className="br-in br-ct" inputMode="numeric" aria-label={`How many ${row.label || "of the add-on"}`} value={row.qty} onChange={(e) => setRow(row, { qty: e.target.value })} data-testid="ew-addon-qty" />
                    <button type="button" className="br-ib" onClick={() => setRow(row, { qty: "0" })} aria-label={`Remove ${row.label || "the add-on"}`} data-testid="ew-addon-remove">
                      <X size={16} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
            {typedFree && !extraOn ? (
              <div>
                <button type="button" className="br-tb" style={{ marginLeft: -8 }} onClick={() => { setExtraOn(true); setExtraWrong(null); }} data-testid="ew-extra-on">+ Add an extra with its price</button>
              </div>
            ) : null}
            {typedFree && extraOn ? (
              <>
                <div className="br-fld-row">
                  <Field label="Extra" htmlFor="ew-extra-name">
                    <input id="ew-extra-name" className={`br-in${extraWrong === "name" ? " br-wrong" : ""}`} value={extraName} onChange={(e) => { setExtraName(e.target.value); setExtraWrong(null); }} placeholder="For example: outside face painter" data-testid="ew-extra-name" />
                  </Field>
                  <Field label="Price ฿" fit htmlFor="ew-extra-price">
                    <input id="ew-extra-price" className={`br-in br-money-in${extraWrong === "price" ? " br-wrong" : ""}`} style={{ width: 120 }} inputMode="decimal" value={extraPrice} onChange={(e) => { setExtraPrice(e.target.value); setExtraWrong(null); }} data-testid="ew-extra-price" />
                  </Field>
                </div>
                <span className="br-mu">The POS charges this price on the party&apos;s bill</span>
                {extraWrong ? (
                  <div role="alert" className="br-alert-line">
                    <CircleAlert size={16} strokeWidth={1.75} aria-hidden="true" />
                    <span>{extraWrong === "name" ? "Type the extra's name." : "Type its price in baht."}</span>
                  </div>
                ) : null}
                <div className="br-actions">
                  <button type="button" className="br-qb" onClick={addExtra} data-testid="ew-extra-add">Add</button>
                  <button type="button" className="br-qb" onClick={() => { setExtraOn(false); setExtraWrong(null); }}>Cancel</button>
                </div>
              </>
            ) : null}
            {draft.pkg && !hasTypedLine && (lines.isSuccess || !fresh) && packageLines !== null ? (
              <span className="br-mu" data-testid="ew-extra-none">This package has no &quot;Other extra&quot; line yet, so an extra with its own price is not added here.</span>
            ) : null}
            {draft.pkg && settled ? (
              <span className="br-mu" data-testid="ew-addons-settled">The party is settled at the POS: a change to the add-ons here is not charged or refunded there.</span>
            ) : null}
            {draft.pkg ? <span className="br-mu">An extra with its price is charged at the POS. A show picked in Programme is not charged yet.</span> : null}
          </div>
        </div>

        <div className="br-win-col">
          <Field label={birthday ? "Lead Birthday Host" : "Party host"} attention={ea.host} htmlFor="ew-host">
            <Picker id="ew-host" label={birthday ? "Lead Birthday Host" : "Party host"} value={draft.host} onChange={(value) => changeLead("birthday", value)} testId="ew-host">
              <option value="">Not set</option>
              {draft.host && !staffKeys.has(draft.host) && !roleKeys.has(draft.host) ? <option value={draft.host}>{heldHostName || "The party's host"}</option> : null}
              <optgroup label="Staff">
                {staff.map((p) => <option key={p.id} value={`${staffType}:${p.id}`}>{personName(p)}</option>)}
              </optgroup>
              {(roles.data ?? []).length > 0 ? (
                <optgroup label="A role">
                  {(roles.data ?? []).map((r) => <option key={r.id} value={`role:${r.id}`}>{r.name ?? "Role"}</option>)}
                </optgroup>
              ) : null}
            </Picker>
          </Field>
          <Field label={birthday ? "Lead Program Host" : "Second host"} htmlFor="ew-host2">
            <Picker id="ew-host2" label={birthday ? "Lead Program Host" : "Second host"} value={draft.host2} onChange={(value) => changeLead("program", value)} testId="ew-host2">
              <option value="">Not set</option>
              {draft.host2 && !staffKeys.has(draft.host2) ? <option value={draft.host2}>{heldBackupName || "The party's second host"}</option> : null}
              {staff.map((p) => <option key={p.id} value={`${staffType}:${p.id}`}>{personName(p)}</option>)}
            </Picker>
          </Field>
          {birthday && BEO_HOST_GROUPS.map((group) => (
            <SupportingHostsPicker
              key={group}
              label={group === "activity" ? BEO_HOST_LABELS[group] : `Additional ${BEO_HOST_LABELS[group]}s`}
              staff={staff}
              source={staffType}
              lead={group === "birthday" ? draft.host : group === "program" ? draft.host2 : undefined}
              value={draft.supportingHosts[group] ?? []}
              saved={read.partyHost?.supportingHosts?.[group]}
              names={read.partyHost?.supportingHostNames?.[group]}
              onChange={(people) => update({ supportingHosts: { ...draft.supportingHosts, [group]: people } })}
            />
          ))}
          <div className="br-fld">
            <div className="br-fld-row">
              <Field label="Booking name" attention={ea.booking} htmlFor="ew-booking">
                <input id="ew-booking" className="br-in" value={draft.booking} onChange={(e) => update({ booking: e.target.value })} data-testid="ew-booking" />
              </Field>
              <Field label="WhatsApp number" fit htmlFor="ew-phone">
                <input id="ew-phone" className="br-in br-num" style={{ width: 200 }} inputMode="tel" value={draft.phone} onChange={(e) => update({ phone: e.target.value })} data-testid="ew-phone" />
              </Field>
            </div>
            <span className="br-mu">From the chat contact</span>
          </div>
          <div className="br-fld" style={{ gap: 16 }}>
            <div>
              <h3 className="br-h3">On arrival at the POS</h3>
              <p className="br-mu" style={{ margin: 0 }}>Printed, not sent to the POS</p>
            </div>
            <div className="br-fld-row" style={{ gap: 24 }}>
              <Field label="Extra kids expected" fit htmlFor="ew-xkids">
                <input id="ew-xkids" className="br-in br-ct" inputMode="numeric" value={draft.xKids} onChange={(e) => update({ xKids: e.target.value })} data-testid="ew-xkids" />
              </Field>
              <Field label="Extra adults expected" fit htmlFor="ew-xadults">
                <input id="ew-xadults" className="br-in br-ct" inputMode="numeric" value={draft.xAdults} onChange={(e) => update({ xAdults: e.target.value })} data-testid="ew-xadults" />
              </Field>
            </div>
            <div className="br-fld">
              <span className="br-lb">Socks</span>
              <div role="group" aria-label="Socks" className="br-seg" data-testid="ew-socks">
                {([["birthday_parent", "Parent pays"], ["guests", "Guests pay at reception"], ["other", "Other"]] as const).map(([value, words]) => (
                  <button key={value} type="button" aria-pressed={draft.socks === value} onClick={() => update({ socks: draft.socks === value ? "" : value })}>
                    {words}
                  </button>
                ))}
              </div>
              {draft.socks === "other" ? (
                <input className="br-in" aria-label="Socks note" value={draft.socksNote} onChange={(e) => update({ socksNote: e.target.value })} placeholder="Say who pays for the socks" data-testid="ew-socks-note" />
              ) : null}
            </div>
          </div>
          {eventType === "studio_event" ? (
            <div className="br-fld">
              <span className="br-lb">Calendar colour</span>
              <div role="group" aria-label="Calendar colour" className="br-swatches" data-testid="ew-colour">
                {ONE_OFF_EVENT_COLOR_OPTIONS.map((option) => (
                  <button key={option.value} type="button" className="br-swatch-pick" aria-pressed={draft.colour === option.value} aria-label={option.label} onClick={() => update({ colour: option.value })}>
                    <span style={{ background: option.value }} />
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </PartWindow>
  );
}
