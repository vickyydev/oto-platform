import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, CircleAlert, Minus, Plus, X } from "lucide-react";
import { queryClient } from "@/lib/queryClient";
import { ACTIVITY_PEOPLE_MAX, ACTIVITY_ROLE_COUNT_MAX, activityPersonWords } from "@shared/beoActivityPeople";
import { programmeReadKey, useRecord } from "../RecordContext";
import { RECORD_PART_INFO } from "../recordModel";
import { isProgramme, PROGRAMME_STATE_TONES, repeatWords } from "../programmeRead";
import { toneClass, type RecordTone } from "../recordTones";
import { NoteIcon, StrongTimes, ToneLine } from "../Tone";
import { PartWindow } from "./PartWindow";
import { useStepHost } from "../steps/StepHost";
import { StepHeadingView } from "../steps/StepWindowFrame";
import { usePartWindow } from "./usePartWindow";
import { typedClockOf } from "./eventWindowModel";
import { TimeField } from "./TimeField";
import {
  addMoment,
  addWordsToMoment,
  chosenSourceOf,
  hideQuestionOf,
  programmeBodyOf,
  programmeDraftOf,
  programmeRefusalOf,
  programmeRefusalOfAnswer,
  PROGRAMME_FIELD_WORDS,
  windowCountOf,
  windowRowsOf,
  withActivity,
  withActivityRemoved,
  withRowHidden,
  withRowTime,
  withRowTimeRemoved,
  withTypedRowRemoved,
  withWords,
  type PersonDraft,
  type ProgrammeAnswer,
  type ProgrammeDraft,
  type WindowRow,
} from "./programmeWindowModel";
import type { RecordWindowProps } from ".";

/**
 * SCRUM-1096 (BEO redesign story D, D4; BUILD_PLAN.md 4.5, 4.4, 2.2, D22 to D26, D28, R1, R10;
 * PART_ROUTES.md 13.6 and 16.14; boards/C-Programme "the Programme window: the list on the left, the
 * chosen moment on the right, one Save", C-Tablet, C-TabletUpright): THE PROGRAMME WINDOW.
 *
 * It opens on the ONE list (`GET …/beo/programme`, read afresh as it opens, with the part's version
 * and every part's version read before its rows) and saves through `PUT …/beo/programme` with one
 * Save (usePartWindow.ts, the frame every window shares):
 *
 *   - LEFT, the one list in time order. Grey rows come from the BEO's own times; a new time typed
 *     on one is a new time of its field (a new Drinks time is the new bar time, D23), sent with the
 *     Food & Drinks version; Guests arrive and Party ends keep the party's start and end (Event). An
 *     activity's time is its own. "Add to the programme": a time, what happens and who runs it; a
 *     new row takes an id made on the device the moment it begins to be typed, so a second press, a
 *     retry or a second Save store it once.
 *   - One moment, entered once (D3): a name like a row the BEO makes at its minute ("Birthday cake"
 *     at 16:00) offers "Add these words to "Cake moment"" (the default) or "Keep as its own
 *     activity"; the same activity at its minute is "Already in the plan". The server refuses the
 *     same, and its refusal is answered here the same way.
 *   - RIGHT, the chosen moment: an activity's name, who runs it (staff by name, or a role with a
 *     number, SCRUM-1032) and the "Outside company" mark (D28), its note; words on a row the BEO
 *     makes, key by key (a joined row: one box per member); hide (a row the BEO makes asks first:
 *     "Hide on the print only" or "Remove the time") and show again; remove an activity; an older
 *     typed row that looks like a repeat (D24): Keep both or Remove this one. A show on the POS bill
 *     keeps its name and its charge (D26 B); an activity added by hand is never charged.
 *   - SCRUM-1127: SCRUM-1116's light colours, as the model tones them (programmeWindowModel.ts):
 *     the marks as chips inside their line (no row grows), the same-moment offer and a likely
 *     repeat as amber note boxes with their answers, the frame's banners in the send windows'
 *     colours, times and counts in strong ink, the party's end plain.
 *
 * Not on a phone (D3: the programme is changed on a tablet or computer).
 */

const SAVED = "Saved. The print and the Day-of view use this programme now.";

/** The one list as the route answers it, read afresh (and kept under the record's key, so the part shows the same). */
async function readProgramme(eventId: string): Promise<ProgrammeAnswer | null> {
  const answer = await queryClient.fetchQuery({
    queryKey: programmeReadKey(eventId),
    queryFn: async () => {
      const res = await fetch(`/api/events/${encodeURIComponent(eventId)}/beo/programme`, { credentials: "include" });
      if (!res.ok) throw new Error("The programme could not be read");
      return res.json();
    },
    staleTime: 0,
  });
  const a = answer as Partial<ProgrammeAnswer> | null;
  return a && typeof a.version === "string" && a.partVersions && isProgramme(a.programme) ? (a as ProgrammeAnswer) : null;
}

/** The versions a Save of the Programme sends: its own, and Food & Drinks' for a new time of a row the BEO makes. */
const versionsOfAnswer = (a: ProgrammeAnswer) => ({ ...a.partVersions, programme: a.version });

/** A device-made id for a new row (PART_ROUTES.md 13.3: a row sent twice is stored once). */
function newRowId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  const b = new Uint8Array(16);
  c.getRandomValues(b);
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function ProgrammeWindow({ onClose }: RecordWindowProps) {
  const { eventId } = useRecord();
  const [answer, setAnswer] = useState<ProgrammeAnswer | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setFailed(false);
    readProgramme(eventId)
      .then((a) => {
        if (!live) return;
        if (a) setAnswer(a);
        else setFailed(true);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [eventId, attempt]);
  // The window opens on the read of this moment: the frame seeds its draft once, from it.
  if (!answer) return <ProgrammeWindowReading failed={failed} onRetry={() => setAttempt((n) => n + 1)} onClose={onClose} />;
  return <ProgrammeWindowBody answer={answer} onClose={onClose} />;
}

/** The window's frame while the list is read (or when it could not be). */
function ProgrammeWindowReading({ failed, onRetry, onClose }: { failed: boolean; onRetry: () => void; onClose: () => void }) {
  // SCRUM-1101 (story I): in a new party's steps, the step's place while the list is read.
  const step = useStepHost();
  if (step) {
    return (
      <section className="br-step" aria-label={`Step: ${step.heading.title}`} data-testid="beo-window-programme-reading">
        <div className="br-step-scroll">
          <div className="br-step-inner">
            <StepHeadingView host={step} />
            <p className="br-mu" role={failed ? "alert" : "status"}>{failed ? "The programme could not be read." : "Reading the programme…"}</p>
            {failed ? (
              <div className="br-actions">
                <button type="button" className="br-ob" onClick={onRetry}>Try again</button>
              </div>
            ) : null}
          </div>
        </div>
      </section>
    );
  }
  return (
    <DialogPrimitive.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="beo-rec-scrim br-win-scrim" />
        <DialogPrimitive.Content className="beo-rec br-win br-win-tall" style={{ "--br-win-w": "1088px" } as CSSProperties} aria-describedby={undefined} data-testid="beo-window-programme-reading">
          <div className="br-win-head">
            <span aria-hidden="true" className="br-part-dot" style={{ background: RECORD_PART_INFO.programme.dot ?? undefined }} />
            <DialogPrimitive.Title className="br-h2">Edit Programme</DialogPrimitive.Title>
            <button type="button" className="br-ib" onClick={onClose} aria-label="Cancel">
              <X size={20} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
          <div className="br-win-body">
            <p className="br-mu" role={failed ? "alert" : "status"}>{failed ? "The programme could not be read." : "Reading the programme…"}</p>
            {failed ? (
              <div className="br-actions">
                <button type="button" className="br-ob" onClick={onRetry}>Try again</button>
                <button type="button" className="br-qb" onClick={onClose}>Close</button>
              </div>
            ) : null}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

interface HostList {
  source?: "employee" | "user";
  items?: Array<{ id: string; fullName?: string | null; nickname?: string | null }>;
}
const personName = (p: { fullName?: string | null; nickname?: string | null }) => [p.nickname, p.fullName].filter((x) => x && x.trim()).join(" · ") || "Unnamed";
/** A person as an activity names them once stored (server/lib/beoTimelineRead.ts): the nickname, else the full name. */
const shortName = (p: { fullName?: string | null; nickname?: string | null }) => p.nickname?.trim() || p.fullName?.trim() || "Unnamed";

/**
 * A time typed in a row: kept as typed while the box has the focus, given to the draft when it is left (so the row
 * moves once). SCRUM-1136: or picked (the record's one time field, TimeField.tsx): a choice is typing that time and
 * leaving the box, so the row moves once too. "Clear" only where emptying is allowed (an activity's time).
 */
function TimeBox({ value, onCommit, label, testId, empty = "keep" }: { value: string; onCommit: (time: string) => void; label: string; testId: string; empty?: "keep" | "allow" }) {
  const [typed, setTyped] = useState(value);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setTyped(value);
  }, [value]);
  const commit = (text: string) => {
    const clock = typedClockOf(text);
    if (!text.trim() && empty === "keep") {
      // A row the BEO makes leaves the timeline through "Hide or remove…" (it asks first), never by emptying its box.
      setTyped(value);
      return;
    }
    const next = clock ?? text.trim();
    if (clock && clock !== text) setTyped(clock);
    if (next !== value) onCommit(next);
  };
  const wrong = !!typed.trim() && !typedClockOf(typed);
  return (
    <TimeField
      value={typed}
      onChange={setTyped}
      onLeave={(text) => {
        focused.current = false;
        commit(text);
      }}
      onFocus={() => { focused.current = true; }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          commit(e.currentTarget.value);
        }
      }}
      label={label}
      name={label}
      placeholder="15:00"
      wrong={wrong}
      invalid={wrong}
      clearable={empty === "allow"}
      testId={testId}
    />
  );
}

function Field({ label, htmlFor, children }: { label: string; htmlFor?: string; children: ReactNode }) {
  return (
    <div className="br-fld">
      <label className="br-lb" htmlFor={htmlFor}>{label}</label>
      {children}
    </div>
  );
}

/**
 * What appears in answer to a press is brought into the body's view (the window's body scrolls; on a
 * tablet the chosen moment and the Add row's answer sit below the list).
 */
function useShownWhenItAppears<T extends HTMLElement>(key: unknown) {
  const ref = useRef<T | null>(null);
  useEffect(() => {
    ref.current?.scrollIntoView?.({ block: "nearest" });
  }, [key]);
  return ref;
}

/**
 * A question in the window's body, on the subtle fill, with its answers. With a `tone` (SCRUM-1127: a
 * likely repeat, amber), a note box in that tone with its icon, the answers as they are.
 */
function Ask({ words, children, testId, role = "alertdialog", tone }: { words: ReactNode; children: ReactNode; testId: string; role?: string; tone?: RecordTone }) {
  const ref = useShownWhenItAppears<HTMLDivElement>(testId);
  return (
    <div ref={ref} className={`br-ask-box${tone ? ` ${toneClass(tone)}` : ""}`} role={role} data-testid={testId} data-tone={tone}>
      {tone ? (
        <span className="br-ask-q">
          <NoteIcon tone={tone} />
          <span>{words}</span>
        </span>
      ) : (
        <span className="br-ask-q">{words}</span>
      )}
      <div className="br-actions">{children}</div>
    </div>
  );
}

/**
 * The same moment, offered as words on that row (the default) or kept as its own activity (D3).
 * SCRUM-1127: an amber note box in the record's note style (a person answers), its two answers as they are.
 */
function SameMoment({ label, time, onWords, onKeep, testId }: { label: string; time: string; onWords: () => void; onKeep: () => void; testId: string }) {
  const ref = useShownWhenItAppears<HTMLDivElement>(`${label} ${time}`);
  const tone = PROGRAMME_STATE_TONES.sameMoment;
  return (
    <div ref={ref} className={`br-ask-box ${toneClass(tone)}`} role="alert" data-testid={testId} data-tone={tone}>
      <span className="br-ask-q br-pw-same">
        <NoteIcon tone={tone} />
        <span>{`This is already “${label}” at ${time}. Add your words to it?`}</span>
      </span>
      <div className="br-actions">
        <button type="button" className="br-tb" onClick={onWords} data-testid={`${testId}-words`}>{`Add these words to “${label}”`}</button>
        <button type="button" className="br-qb" onClick={onKeep} data-testid={`${testId}-keep`}>Keep as its own activity</button>
      </div>
    </div>
  );
}

function ProgrammeWindowBody({ answer, onClose }: { answer: ProgrammeAnswer; onClose: () => void }) {
  const { eventId, layout, reads, edit } = useRecord();
  const inSteps = useStepHost() !== null;
  const till = reads.till;
  // The list the window shows its rows from: the read it opened on, or the newest one "Load the newest" read.
  const [base, setBase] = useState(answer);
  const baseRef = useRef(base);
  baseRef.current = base;

  // The server's own refusal of a new activity at Save (PART_ROUTES.md 13.6), answered here.
  const [offer, setOffer] = useState<{ activityId: string; key: string; label: string; time: string; words: string } | null>(null);
  const [resend, setResend] = useState(0);
  const keyLabels = useRef<(key: string) => string>((key) => key);

  const c = usePartWindow<ProgrammeDraft>({
    part: "programme",
    seedOf: () => programmeDraftOf(answer),
    versionsOf: () => versionsOfAnswer(answer),
    loadNewestOf: async () => {
      const newest = await readProgramme(eventId).catch(() => null);
      if (!newest) return null;
      setBase(newest);
      return { seed: programmeDraftOf(newest), versions: versionsOfAnswer(newest) };
    },
    path: `/api/events/${encodeURIComponent(eventId)}/beo/programme`,
    refusalOf: (draft, seed) => programmeRefusalOf(draft, keyLabels.current, seed),
    bodyOf: programmeBodyOf,
    onRefused: (sent, status) => {
      const refusal = programmeRefusalOfAnswer(sent, status);
      if (!refusal) return false;
      if (refusal.kind === "same") {
        setOffer({ activityId: refusal.activityId, key: refusal.key, label: refusal.label, time: refusal.time, words: refusal.words });
      } else {
        // "Already in the plan": the new row goes; the plan already has it.
        controllerRef.current?.update((d) => withActivityRemoved(d, refusal.activityId, false));
        controllerRef.current?.setBanner({ kind: "error", words: refusal.error });
      }
      return true;
    },
    savedWords: SAVED,
    fieldWords: (key) => PROGRAMME_FIELD_WORDS[key] ?? key,
    onClose,
  });
  const controllerRef = useRef(c);
  controllerRef.current = c;
  const { draft, seed, update } = c;

  // An answer to the server's offer sends the Save again, once the draft holds it.
  useEffect(() => {
    if (resend > 0) void controllerRef.current.save();
  }, [resend]);

  const rows = useMemo(() => windowRowsOf(base, draft, till), [base, draft, till]);
  keyLabels.current = (key: string) => {
    for (const r of rows) {
      const m = r.members.find((x) => x.key === key);
      if (m) return m.label;
      if (r.keys.includes(key)) return r.label;
    }
    return key;
  };
  const storedActivity = (id: string) => !!seed.activities[id];

  // ─── Who may be named ───
  const hosts = useQuery<HostList>({ queryKey: ["/api/beo/party-hosts"], staleTime: 60_000 });
  const roles = useQuery<Array<{ id: string; name?: string | null }>>({ queryKey: ["/api/beo/roles"], staleTime: 60_000 });
  const staff = hosts.data?.items ?? [];
  const staffType = hosts.data?.source === "user" ? "user" : "employee";
  const roleList = roles.data ?? [];
  const nameOf = useCallback(
    (type: string, id: string): string | null =>
      type === "role" ? roleList.find((r) => r.id === id)?.name ?? null : (() => { const p = staff.find((s) => s.id === id); return p ? shortName(p) : null; })(),
    [roleList, staff],
  );

  // ─── The chosen moment ───
  const [sel, setSel] = useState<string | null>(null);
  const [asking, setAsking] = useState<null | "hide" | "remove" | "removeRow">(null);
  const [keptBoth, setKeptBoth] = useState<Record<string, boolean>>({});
  const chosen = rows.find((r) => r.key === sel) ?? null;
  const choose = (key: string) => {
    setSel(key);
    setAsking(null);
  };

  // ─── Add to the programme ───
  const [addTime, setAddTime] = useState("");
  const [addName, setAddName] = useState("");
  const [addWho, setAddWho] = useState("");
  const addId = useRef<string | null>(null);
  const [addMsg, setAddMsg] = useState<null | { kind: "error" | "already"; words: string } | { kind: "same"; key: string; label: string; time: string; words: string }>(null);
  /** The new row's id, made the moment it begins to be typed (kept until it is added). */
  const rowId = () => (addId.current ??= newRowId());
  const add = (keep = false) => {
    const id = rowId();
    const outcome = addMoment({ draft: controllerRef.current.draft, rows, id, time: addTime, name: addName, who: addWho, names: nameOf, keep });
    if (outcome.kind === "added") {
      update(() => outcome.draft);
      setAddTime("");
      setAddName("");
      setAddWho("");
      setAddMsg(null);
      addId.current = null;
      choose(`entertainment::${id}`);
      return;
    }
    setAddMsg(outcome);
  };
  const addWords = () => {
    if (!addMsg || addMsg.kind !== "same") return;
    update((d) => addWordsToMoment(d, addMsg.key, addMsg.words));
    const row = rows.find((r) => r.keys.includes(addMsg.key));
    setAddTime("");
    setAddName("");
    setAddWho("");
    setAddMsg(null);
    addId.current = null;
    if (row) choose(row.key);
  };

  // ─── The header: the count, and the whole plan moved from the Event window (D25) ───
  const moveWholePlan = () => {
    if (controllerRef.current.dirty) {
      c.setBanner({ kind: "error", words: "Save or cancel the programme first: the whole plan moves from the Event window, by changing the start.", tone: "amber" });
      return;
    }
    onClose();
    edit("event");
  };
  const header = (
    <>
      <span className="br-mu br-pw-count" data-testid="pw-count"><StrongTimes words={windowCountOf(rows)} counts /></span>
      <button type="button" className="br-tb" onClick={moveWholePlan} data-testid="pw-move-plan">Move the whole plan…</button>
    </>
  );
  const hint = layout === "wide" ? "Saving updates the Staff BEO's programme and the Day-of view." : "Every change is recorded with who made it.";

  return (
    <PartWindow controller={c} title="Edit Programme" hint={hint} width={1088} size="tall" headerActions={header}>
      {offer ? (
        <div className="br-pw-offer">
          <SameMoment
            label={offer.label}
            time={offer.time}
            testId="pw-save-same"
            onWords={() => {
              update((d) => addWordsToMoment(d, offer.key, offer.words, offer.activityId));
              setOffer(null);
              setResend((n) => n + 1);
            }}
            onKeep={() => {
              update((d) => withActivity(d, offer.activityId, { keepAsActivity: true }));
              setOffer(null);
              setResend((n) => n + 1);
            }}
          />
        </div>
      ) : null}
      <div className="br-pw" data-testid="beo-window-programme-fields">
        <div className="br-pw-list">
          <div aria-hidden="true" className="br-lb br-pw-head">
            <span className="br-pw-head-time">Time</span>
            <span className="br-pw-head-moment">Moment</span>
            <span className="br-pw-head-who">Who runs it</span>
          </div>
          <div role="list" aria-label="Programme, in time order" data-testid="pw-rows">
            {rows.map((r) => (
              <ListRow
                key={r.key}
                row={r}
                selected={sel === r.key}
                onChoose={() => choose(r.key)}
                onTime={(time) => update((d) => withRowTime(d, r, time))}
              />
            ))}
          </div>
          <h3 className="br-h3 br-pw-addh">Add to the programme</h3>
          <div className="br-pw-add">
            {/* SCRUM-1136: typed as before, or picked (a choice is typing it and leaving the box). A new moment needs its time: no Clear. */}
            <TimeField
              value={addTime}
              onChange={(typed) => {
                rowId();
                setAddTime(typed);
                setAddMsg(null);
              }}
              onLeave={(typed) => {
                const clock = typedClockOf(typed);
                if (clock && clock !== typed) setAddTime(clock);
              }}
              label="Time of the new moment"
              name="Time of the new moment"
              placeholder="15:00"
              testId="pw-add-time"
            />
            <input
              className="br-in br-pw-add-name"
              aria-label="What happens"
              placeholder="What happens"
              value={addName}
              onChange={(e) => {
                rowId();
                setAddName(e.target.value);
                setAddMsg(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  add();
                }
              }}
              data-testid="pw-add-name"
            />
            <span className="br-pick br-pw-add-who">
              <select
                className="br-in"
                aria-label="Who runs the new moment"
                value={addWho}
                onChange={(e) => {
                  setAddWho(e.target.value);
                  setAddMsg(null);
                }}
                data-testid="pw-add-who"
              >
                <option value="">Who runs it</option>
                {staff.length > 0 ? (
                  <optgroup label="Staff">
                    {staff.map((p) => <option key={p.id} value={`${staffType}:${p.id}`}>{personName(p)}</option>)}
                  </optgroup>
                ) : null}
                {roleList.length > 0 ? (
                  <optgroup label="A role (a number, names later)">
                    {roleList.map((r) => <option key={r.id} value={`role:${r.id}`}>{r.name ?? "Role"}</option>)}
                  </optgroup>
                ) : null}
                <option value="outside">Outside company</option>
              </select>
              <ChevronDown size={16} strokeWidth={1.75} aria-hidden="true" className="br-pick-icon" />
            </span>
            <button type="button" className="br-tb" onClick={() => add()} data-testid="pw-add">Add</button>
          </div>
          {addMsg?.kind === "same" ? (
            <SameMoment label={addMsg.label} time={addMsg.time} testId="pw-add-same" onWords={addWords} onKeep={() => add(true)} />
          ) : addMsg ? (
            <AddAlert words={addMsg.words} />
          ) : null}
        </div>

        <div className="br-pw-side">
          {chosen ? (
            <Chosen
              row={chosen}
              draft={draft}
              stored={chosen.activityId ? storedActivity(chosen.activityId) : true}
              asking={asking}
              setAsking={setAsking}
              keptBoth={!!keptBoth[chosen.key]}
              onKeepBoth={() => setKeptBoth((k) => ({ ...k, [chosen.key]: true }))}
              update={update}
              staff={staff}
              staffType={staffType}
              roles={roleList}
              afterGone={() => setSel(null)}
            />
          ) : (
            <p className="br-pw-none" data-testid="pw-none">
              {/* SCRUM-1101: in a new party's steps the list is above, not on the left. */}
              {inSteps ? "Choose a moment above to say who runs it, add a note, or hide it." : "Choose a moment on the left to say who runs it, add a note, or hide it."}
            </p>
          )}
          <div aria-hidden="true" className="br-rule br-pw-rule" />
          <div className="br-pw-notes">
            <p className="br-mu">Grey rows come from the BEO&apos;s own times. A new time here changes it there too: a new Drinks time is the new bar time.</p>
            <p className="br-mu">A show added here is not charged. To charge a show, add it in Event as an extra with its price.</p>
          </div>
        </div>
      </div>
    </PartWindow>
  );
}

/** The Add row's answer in words ("Type a time, for example 15:00.", "Already in the plan: …"). */
function AddAlert({ words }: { words: string }) {
  const ref = useShownWhenItAppears<HTMLDivElement>(words);
  return (
    <div ref={ref} role="alert" className="br-alert-line br-pw-add-alert" data-testid="pw-add-alert">
      <CircleAlert size={16} strokeWidth={1.75} aria-hidden="true" />
      <span>{words}</span>
    </div>
  );
}

function ListRow({ row: r, selected, onChoose, onTime }: { row: WindowRow; selected: boolean; onChoose: () => void; onTime: (time: string) => void }) {
  return (
    <div role="listitem" className={`br-pw-row${selected ? " br-on" : ""}${r.end ? " br-pw-end" : ""}`} data-testid="pw-row" data-key={r.key} data-hidden={r.hidden || undefined}>
      {r.timeEdit ? (
        <TimeBox value={r.time} onCommit={onTime} label={`Time of ${r.label}`} testId="pw-row-time" empty={r.activityId ? "allow" : "keep"} />
      ) : (
        <span className="br-pw-time" data-testid="pw-row-time-fixed">{typedClockOf(r.time) ?? (r.time || "–")}</span>
      )}
      <button
        type="button"
        className="br-pw-pick"
        aria-pressed={selected}
        aria-label={`Choose ${r.time || "no time"} ${r.label}${r.who ? `, run by ${r.who}` : ""}`}
        onClick={onChoose}
        data-testid="pw-row-pick"
      >
        <span className="br-pw-words">
          <span className={`br-pw-name${r.made ? " br-made" : ""}${r.hidden ? " br-hid" : ""}`}>{r.label}</span>
          {r.sub ? <span className="br-mu br-pw-sub"><ToneLine parts={r.subParts} /></span> : null}
        </span>
        <span className="br-pw-who">{r.who ? <StrongTimes words={r.who} counts /> : null}</span>
        <ChevronDown size={16} strokeWidth={1.75} aria-hidden="true" className="br-pw-chev" />
      </button>
    </div>
  );
}

/** The chosen moment: what may be changed on it, and how it is hidden or removed. */
function Chosen({
  row: r,
  draft,
  stored,
  asking,
  setAsking,
  keptBoth,
  onKeepBoth,
  update,
  staff,
  staffType,
  roles,
  afterGone,
}: {
  row: WindowRow;
  draft: ProgrammeDraft;
  stored: boolean;
  asking: null | "hide" | "remove" | "removeRow";
  setAsking: (a: null | "hide" | "remove" | "removeRow") => void;
  keptBoth: boolean;
  onKeepBoth: () => void;
  update: (change: (d: ProgrammeDraft) => ProgrammeDraft) => void;
  staff: ReadonlyArray<{ id: string; fullName?: string | null; nickname?: string | null }>;
  staffType: "employee" | "user";
  roles: ReadonlyArray<{ id: string; name?: string | null }>;
  afterGone: () => void;
}) {
  const a = r.activityId ? draft.activities[r.activityId] ?? null : null;
  const time = typedClockOf(r.time) ?? (r.time || "–");
  // SCRUM-1127: the line under the title as its row tones it (programmeWindowModel.ts `chosenSourceOf`).
  const source = chosenSourceOf(r, a);
  const lockText = r.locked === "start"
    ? "The party's start. Change it in Event, where moving the start offers to move the whole plan."
    : r.locked === "end"
      ? "The party's end. Change it in Event."
      : r.billed
        ? "Charged on the POS bill. Its charge is changed at the POS, so it is not removed here."
        : r.origin === "typed"
          ? "An older row typed on the timeline. A new moment is added on the left, or as words on a row the BEO makes."
          : r.made && !r.timeEdit
            ? "Its time is an older service block's, changed in the older BEO form."
            : null;
  const canHide = r.made ? !r.locked || r.hidden : !!a && stored;
  const hideLabel = r.hidden ? "Show on the print again" : r.made ? "Hide or remove…" : "Hide on the print";
  const canRemove = !!a && !r.billed;
  const typedId = r.typedRowId;

  const shown = useShownWhenItAppears<HTMLElement>(r.key);
  return (
    <section ref={shown} aria-label="The chosen moment" className="br-pw-chosen" data-testid="pw-chosen" data-key={r.key}>
      <div>
        <p className="br-lb" style={{ margin: 0 }}>Chosen moment</p>
        <h3 className="br-h3 br-num" style={{ marginTop: 8 }} data-testid="pw-chosen-title">{`${time} · ${r.label}`}</h3>
        <p className="br-mu" style={{ margin: 0 }} data-testid="pw-chosen-source"><ToneLine parts={source} /></p>
      </div>
      {a && !r.billed ? (
        <Field label="Name" htmlFor="pw-name">
          <input id="pw-name" className="br-in" value={a.name} onChange={(e) => update((d) => withActivity(d, a.id, { name: e.target.value }))} data-testid="pw-name" />
        </Field>
      ) : null}
      {a ? (
        <People
          person={a.people}
          onChange={(people) => update((d) => withActivity(d, a.id, { people }))}
          outside={a.outsideCompany}
          onOutside={r.billed ? null : (on) => update((d) => withActivity(d, a.id, { outsideCompany: on }))}
          staff={staff}
          staffType={staffType}
          roles={roles}
          name={r.label}
        />
      ) : null}
      {a ? (
        <Field label="Note for the hosts" htmlFor="pw-note">
          <input id="pw-note" className="br-in" value={a.note} placeholder="For example: needs one power socket" onChange={(e) => update((d) => withActivity(d, a.id, { note: e.target.value }))} data-testid="pw-note" />
        </Field>
      ) : null}
      {r.made
        ? r.members.map((m) => (
          <Field key={m.key} label={r.members.length > 1 ? `Words for “${m.label}”` : "Words for this moment"} htmlFor={`pw-words-${m.key}`}>
            <input
              id={`pw-words-${m.key}`}
              className="br-in"
              value={draft.words[m.key] ?? m.words}
              placeholder="For example: photos at the photo zone"
              onChange={(e) => update((d) => withWords(d, m.key, e.target.value))}
              data-testid="pw-words"
              data-key={m.key}
            />
          </Field>
        ))
        : null}
      {lockText ? <p className="br-mu" style={{ margin: 0 }} data-testid="pw-lock">{lockText}</p> : null}
      {r.repeatOf && typedId && !keptBoth ? (
        <Ask words={`${repeatWords(r.repeatOf)}. Both are printed until one is removed.`} testId="pw-repeat" role="group" tone={PROGRAMME_STATE_TONES.repeat}>
          <button type="button" className="br-qb" onClick={onKeepBoth} data-testid="pw-repeat-keep">Keep both</button>
          <button type="button" className="br-qb" onClick={() => { update((d) => withTypedRowRemoved(d, typedId)); afterGone(); }} data-testid="pw-repeat-remove">Remove this one</button>
        </Ask>
      ) : null}
      <div className="br-actions">
        {canHide ? (
          <button
            type="button"
            className="br-qb"
            onClick={() => {
              if (r.hidden) update((d) => withRowHidden(d, r, false));
              else if (r.made) setAsking("hide");
              else update((d) => withRowHidden(d, r, true));
            }}
            data-testid="pw-hide"
          >
            {hideLabel}
          </button>
        ) : null}
        {canRemove ? <button type="button" className="br-qb" onClick={() => setAsking("remove")} data-testid="pw-remove">Remove…</button> : null}
        {typedId && (!r.repeatOf || keptBoth) ? <button type="button" className="br-qb" onClick={() => setAsking("removeRow")} data-testid="pw-remove-row">Remove…</button> : null}
      </div>
      {asking === "hide" && r.made ? (
        <Ask words={hideQuestionOf(r)} testId="pw-hide-ask">
          <button type="button" className="br-tb" onClick={() => { update((d) => withRowHidden(d, r, true)); setAsking(null); }} data-testid="pw-hide-only">Hide on the print only</button>
          {r.timeEdit ? <button type="button" className="br-qb" onClick={() => { update((d) => withRowTimeRemoved(d, r)); setAsking(null); afterGone(); }} data-testid="pw-hide-time">Remove the time</button> : null}
          <button type="button" className="br-qb" onClick={() => setAsking(null)}>Cancel</button>
        </Ask>
      ) : null}
      {asking === "remove" && a ? (
        <Ask words={`Remove ${a.name.trim() || "this moment"} from the programme?`} testId="pw-remove-ask">
          <button type="button" className="br-qb" onClick={() => { update((d) => withActivityRemoved(d, a.id, stored)); setAsking(null); afterGone(); }} data-testid="pw-remove-yes">Remove</button>
          <button type="button" className="br-qb" onClick={() => setAsking(null)}>Cancel</button>
        </Ask>
      ) : null}
      {asking === "removeRow" && typedId ? (
        <Ask words="Remove this older row from the programme?" testId="pw-remove-row-ask">
          <button type="button" className="br-qb" onClick={() => { update((d) => withTypedRowRemoved(d, typedId)); setAsking(null); afterGone(); }} data-testid="pw-remove-row-yes">Remove</button>
          <button type="button" className="br-qb" onClick={() => setAsking(null)}>Cancel</button>
        </Ask>
      ) : null}
    </section>
  );
}

/** Who runs an activity (SCRUM-1032): staff by name, one or several, or a role with its number; and the outside company's mark (D28). */
function People({
  person: people,
  onChange,
  outside,
  onOutside,
  staff,
  staffType,
  roles,
  name,
}: {
  person: readonly PersonDraft[];
  onChange: (people: PersonDraft[]) => void;
  outside: boolean;
  onOutside: ((on: boolean) => void) | null;
  staff: ReadonlyArray<{ id: string; fullName?: string | null; nickname?: string | null }>;
  staffType: "employee" | "user";
  roles: ReadonlyArray<{ id: string; name?: string | null }>;
  name: string;
}) {
  const picked = new Set(people.map((p) => `${p.type}:${p.id}`));
  const full = people.length >= ACTIVITY_PEOPLE_MAX;
  const add = (value: string) => {
    const [type, id] = value.split(":");
    if (!id || (type !== "role" && type !== staffType)) return;
    const label = type === "role" ? roles.find((r) => r.id === id)?.name ?? "Role" : (() => { const p = staff.find((s) => s.id === id); return p ? shortName(p) : "Someone"; })();
    onChange([...people, { type: type as PersonDraft["type"], id, targetId: "", label, count: type === "role" ? 1 : null }]);
  };
  const step = (at: number, by: number) =>
    onChange(people.map((p, i) => (i === at ? { ...p, count: Math.min(ACTIVITY_ROLE_COUNT_MAX, Math.max(1, (p.count ?? 1) + by)), kept: false } : p)));
  return (
    <div className="br-fld" data-testid="pw-people">
      <span className="br-lb">Who runs it</span>
      {people.length > 0 ? (
        <div role="list" className="br-pw-chips">
          {people.map((p, at) => (
            <span role="listitem" key={`${p.type}:${p.id}:${at}`} className="br-pw-chip" data-testid="pw-person">
              <span className="br-pw-chip-words">{activityPersonWords(p)}</span>
              {p.type === "role" ? (
                <>
                  <button type="button" className="br-ib br-pw-step" onClick={() => step(at, -1)} disabled={(p.count ?? 1) <= 1} aria-label={`One ${p.label} fewer`} data-testid="pw-person-less">
                    <Minus size={16} strokeWidth={1.75} aria-hidden="true" />
                  </button>
                  <button type="button" className="br-ib br-pw-step" onClick={() => step(at, 1)} disabled={(p.count ?? 1) >= ACTIVITY_ROLE_COUNT_MAX} aria-label={`One ${p.label} more`} data-testid="pw-person-more">
                    <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
                  </button>
                </>
              ) : null}
              <button type="button" className="br-ib br-pw-step" onClick={() => onChange(people.filter((_, i) => i !== at))} aria-label={`Remove ${p.label} from ${name}`} data-testid="pw-person-remove">
                <X size={16} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
      ) : (
        <span className="br-mu">{outside ? "Run by an outside company" : "Nobody named yet"}</span>
      )}
      {!full ? (
        <span className="br-pick">
          <select className="br-in" aria-label={`Add staff or a role to ${name}`} value="" onChange={(e) => add(e.target.value)} data-testid="pw-person-add">
            <option value="">Add staff or a role…</option>
            {staff.some((p) => !picked.has(`${staffType}:${p.id}`)) ? (
              <optgroup label="Staff">
                {staff.filter((p) => !picked.has(`${staffType}:${p.id}`)).map((p) => <option key={p.id} value={`${staffType}:${p.id}`}>{personName(p)}</option>)}
              </optgroup>
            ) : null}
            {roles.some((r) => !picked.has(`role:${r.id}`)) ? (
              <optgroup label="A role (a number, names later)">
                {roles.filter((r) => !picked.has(`role:${r.id}`)).map((r) => <option key={r.id} value={`role:${r.id}`}>{r.name ?? "Role"}</option>)}
              </optgroup>
            ) : null}
          </select>
          <ChevronDown size={16} strokeWidth={1.75} aria-hidden="true" className="br-pick-icon" />
        </span>
      ) : null}
      {onOutside ? (
        <label className="br-check br-pw-outside">
          <input type="checkbox" checked={outside} onChange={(e) => onOutside(e.target.checked)} data-testid="pw-outside" />
          <span>Outside company · not on the POS bill</span>
        </label>
      ) : null}
    </div>
  );
}
