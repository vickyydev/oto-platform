import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type TouchEvent } from "react";
import * as PopoverPrimitive from "@radix-ui/react-popover";
import { Clock } from "lucide-react";
import { useRecord } from "../RecordContext";
import { clockOfPick, PICKER_HOURS, PICKER_MINUTES, pickerStartOf, scrollTopFor, tidyOnLeave, twoDigits, type PickerStart } from "./timeFieldModel";

/**
 * SCRUM-1136: THE TIME FIELD of the record's edit windows and of a new party's steps (which draw the
 * same windows). One component, so the boxes cannot drift apart again: Food & Drinks' served times,
 * ready by, the cake, the slips time and a dish's own "Serve at"; the Event window's start and end; the
 * Programme window's row times and "Add to the programme". (The older BEO form keeps the browser's own
 * time box; it is not drawn from here.)
 *
 * TYPING STAYS AS IT WAS: the same input, its id, data-testid, aria-label and placeholder, typed and
 * read with `typedClockOf` ("1445", "14.45" read as 14:45) and each window's own rules, given to the
 * window as it is typed (`onChange`) and when the box is left (`onLeave`; without one, a typed time is
 * written as HH:MM, as Food & Drinks' boxes always did). The box never opens anything when it takes the
 * focus, so a person tabbing through and typing is never interrupted.
 *
 * THE PICKER: a small clock button inside the box at its right (the box keeps its 88 px) opens a panel
 * anchored to the box: a column of hours 00 to 23 and a column of minutes in 5-minute steps, always
 * 24-hour, whatever the device's language says. The value is marked and scrolled into view; a typed
 * minute that is no 5-minute step (14:47) is kept and shown, its hour marked and no minute. Choosing an
 * hour keeps the panel open; choosing a minute sets the time and closes it. "Clear" only where the field
 * may stay empty. Escape or a press outside closes it with no change. From the keyboard: the button opens
 * it, the arrows move, Enter chooses, Tab stays in the panel, and the focus comes back to the box. An empty
 * field opens at the party's start (or the hour its window names), else 12:00, setting nothing until a
 * choice is made.
 *
 * A CHOICE IS THE SAME EVENT AS TYPING THAT TIME AND LEAVING THE BOX: `onChange(time)` then
 * `onLeave(time)`, so every rule that listens to a time change runs once, exactly as for typing: the
 * Event window's "Move the whole plan by …?", the Programme window's move of a row and its same-moment
 * offer, the unsaved mark, the draft kept on the device, the refusal's "Load the newest".
 *
 * BY POINTER: a mouse or a pen on a computer opens it with the button only. On a touch screen a tap on
 * the box opens it too, without the on-screen keypad (which would cover it); a tap on the box while it
 * is open, or on a box already being typed in, types as before. After a choice made by touch the focus
 * goes to the clock button, never back into the box, so no keypad opens.
 *
 * WHERE IT IS DRAWN: inside the edit window (or, in the steps, inside the record), above the window's
 * scrolling body, its banners and its footer, inside its focus trap; it flips above the box when there
 * is no room below. Escape closes the panel first and the window only on a second press (one stack of
 * layers: the window's and the panel's). When the window's body scrolls, the panel follows its box while
 * the box shows and closes with no change once the box has left the body's view.
 */

export interface TimeFieldProps {
  /** What the box shows (the window's draft, or a box's own typing). */
  value: string;
  /** Each change typed, and a choice in the picker (before `onLeave`). */
  onChange: (text: string) => void;
  /** Leaving the box, and a choice in the picker (after `onChange`). Without it: a typed time is written as HH:MM. */
  onLeave?: (text: string) => void;
  /** The box's data-testid, as before; the clock button is `<testId>-pick`, the panel `<testId>-panel`. */
  testId: string;
  /** What the time is, for the clock button and the panel ("Kids' menu served at", "Start"). */
  name: string;
  id?: string;
  /** The box's aria-label, as before (none where a label names it). */
  label?: string;
  placeholder?: string;
  /** The window's mark of a typed value that is no time (`br-wrong`). */
  wrong?: boolean;
  /** aria-invalid, where the box said it before. */
  invalid?: boolean;
  /** "Clear" in the panel: only where the field may stay empty. */
  clearable?: boolean;
  /** The hour an empty box opens at; the party's start when not given. */
  opensAt?: string | null;
  onFocus?: () => void;
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void;
}

type Opener = "keyboard" | "mouse" | "touch";
type FocusAfter = "box" | "button" | "none";

export function TimeField({ value, onChange, onLeave, testId, name, id, label, placeholder, wrong = false, invalid = false, clearable = false, opensAt, onFocus, onKeyDown }: TimeFieldProps) {
  const { beo } = useRecord();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const [layer, setLayer] = useState<HTMLElement | null>(null);
  /** How the panel was opened, which decides where the focus goes when it closes. */
  const opener = useRef<Opener>("keyboard");
  const focusAfter = useRef<FocusAfter>("box");
  /** A touch on the box: where it began, and whether the panel was open or the box being typed in. */
  const touch = useRef<{ x: number; y: number; open: boolean; typing: boolean } | null>(null);
  const leave = onLeave ?? tidyOnLeave(onChange);

  const show = (by: Opener) => {
    opener.current = by;
    focusAfter.current = by === "touch" ? "button" : "box";
    // Drawn inside the window (or the record) that holds the box: above its body and footer, inside its focus trap.
    setLayer(inputRef.current?.closest<HTMLElement>('[role="dialog"]') ?? null);
    setOpen(true);
  };
  const hide = () => setOpen(false);
  /** A choice in the picker: typing that time and leaving the box. */
  const choose = (clock: string) => {
    onChange(clock);
    leave(clock);
    hide();
  };

  const onTouchStart = (e: TouchEvent<HTMLInputElement>) => {
    const t = e.touches[0];
    touch.current = t ? { x: t.clientX, y: t.clientY, open, typing: document.activeElement === inputRef.current } : null;
  };
  const onTouchEnd = (e: TouchEvent<HTMLInputElement>) => {
    const began = touch.current;
    touch.current = null;
    const t = e.changedTouches[0];
    // A scroll that began on the box, or a tap while the panel was open or the box was being typed in: as before.
    if (!began || !t || began.open || began.typing || Math.abs(t.clientX - began.x) > 10 || Math.abs(t.clientY - began.y) > 10) return;
    // A tap opens the picker in place of the keypad, which would cover it.
    e.preventDefault();
    show("touch");
  };

  // The window's body (or a step's) scrolled while the panel is open: the panel follows its box while the box
  // shows, and closes with no change once the box has left the body's view, so it never floats over the header
  // or the footer pointing at nothing. The panel's own columns scroll freely. The focus is not put back into a
  // box out of view.
  useEffect(() => {
    if (!open) return;
    const onScroll = (e: Event) => {
      const box = inputRef.current;
      const scroller = e.target;
      if (!box || !(scroller instanceof Node) || !scroller.contains(box)) return;
      const view = scroller instanceof Element ? scroller.getBoundingClientRect() : { top: 0, bottom: window.innerHeight, left: 0, right: window.innerWidth };
      const at = box.getBoundingClientRect();
      if (at.bottom <= view.top || at.top >= view.bottom || at.right <= view.left || at.left >= view.right) {
        focusAfter.current = "none";
        setOpen(false);
      }
    };
    document.addEventListener("scroll", onScroll, true);
    return () => document.removeEventListener("scroll", onScroll, true);
  }, [open]);

  const start = pickerStartOf(value, opensAt ?? (typeof beo.startTime === "string" ? beo.startTime : null));

  return (
    <PopoverPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        if (next) show(opener.current);
        else hide();
      }}
    >
      <PopoverPrimitive.Anchor asChild>
        <span className={`br-tf${open ? " br-open" : ""}`}>
          <input
            ref={inputRef}
            id={id}
            className={`br-in br-tm${wrong ? " br-wrong" : ""}`}
            inputMode="numeric"
            aria-label={label}
            aria-invalid={invalid || undefined}
            value={value}
            placeholder={placeholder}
            onFocus={onFocus}
            onChange={(e) => onChange(e.target.value)}
            onBlur={(e) => leave(e.target.value)}
            onKeyDown={onKeyDown}
            onTouchStart={onTouchStart}
            onTouchEnd={onTouchEnd}
            data-testid={testId}
          />
          <PopoverPrimitive.Trigger asChild>
            <button
              ref={buttonRef}
              type="button"
              className="br-tf-btn"
              aria-label={`Pick a time: ${name}`}
              onPointerDown={(e) => {
                opener.current = e.pointerType === "touch" || e.pointerType === "pen" ? "touch" : "mouse";
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") opener.current = "keyboard";
              }}
              data-testid={`${testId}-pick`}
            >
              <Clock size={16} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </PopoverPrimitive.Trigger>
        </span>
      </PopoverPrimitive.Anchor>
      <PopoverPrimitive.Portal container={layer ?? undefined}>
        <PopoverPrimitive.Content
          className="beo-rec br-tp"
          side="bottom"
          align="start"
          sideOffset={4}
          collisionPadding={8}
          collisionBoundary={layer ?? undefined}
          aria-label={`${name}: pick a time`}
          // The panel puts the focus on its marked hour itself (TimePanel), without scrolling the window.
          onOpenAutoFocus={(e) => e.preventDefault()}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            const to = focusAfter.current;
            focusAfter.current = "box";
            opener.current = "keyboard";
            if (to === "box") inputRef.current?.focus({ preventScroll: true });
            else if (to === "button") buttonRef.current?.focus({ preventScroll: true });
          }}
          // A press or the focus elsewhere closes it with no change, and the focus stays where the person put it
          // (the clock button is the panel's own: it closes it, and the focus comes back to the box).
          onInteractOutside={(e) => {
            if (!buttonRef.current?.contains(e.target as Node)) focusAfter.current = "none";
          }}
          data-testid={`${testId}-panel`}
        >
          <TimePanel start={start} clearable={clearable} onChoose={choose} />
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}

/** Scroll a column so its item shows (centred as the panel opens). */
function bringIntoColumn(list: HTMLElement | null, item: HTMLElement | null | undefined, centre: boolean) {
  if (!list || !item) return;
  list.scrollTop = scrollTopFor({ top: item.offsetTop, height: item.offsetHeight }, { scrollTop: list.scrollTop, height: list.clientHeight }, centre);
}

/** The panel: Hour and Minute, each a column; "Clear" where the field may stay empty. */
function TimePanel({ start, clearable, onChoose }: { start: PickerStart; clearable: boolean; onChoose: (clock: string) => void }) {
  /** The hour chosen in this opening; a minute completes it (else the value's hour, else the hour it opened on). */
  const [chosenHour, setChosenHour] = useState<number | null>(null);
  const hour = chosenHour ?? start.hour ?? start.openHour;
  const [focusHour, setFocusHour] = useState(hour);
  const [focusMinute, setFocusMinute] = useState(start.minute ?? start.openMinute);
  const hoursRef = useRef<HTMLDivElement | null>(null);
  const minutesRef = useRef<HTMLDivElement | null>(null);
  const hourEls = useRef(new Map<number, HTMLButtonElement>());
  const minuteEls = useRef(new Map<number, HTMLButtonElement>());

  // As it opens: the value (or the opening hour) scrolled into view and the hour taking the focus. Once more on
  // the next frame, after the panel took its place and its height (it may be shorter where the room is short).
  useLayoutEffect(() => {
    const showMarked = () => {
      bringIntoColumn(hoursRef.current, hourEls.current.get(hour), true);
      bringIntoColumn(minutesRef.current, minuteEls.current.get(start.minute ?? start.openMinute), true);
    };
    showMarked();
    hourEls.current.get(hour)?.focus({ preventScroll: true });
    const frame = window.requestAnimationFrame(showMarked);
    return () => window.cancelAnimationFrame(frame);
    // Once, as the panel opens (it is drawn afresh at each opening).
  }, []);

  const moveTo = (column: "hour" | "minute", to: number) => {
    const el = (column === "hour" ? hourEls : minuteEls).current.get(to);
    if (column === "hour") setFocusHour(to);
    else setFocusMinute(to);
    el?.focus({ preventScroll: true });
    bringIntoColumn(column === "hour" ? hoursRef.current : minutesRef.current, el, false);
  };
  const chooseHour = (h: number) => {
    setChosenHour(h);
    setFocusHour(h);
    // On to the minutes: the panel stays open until a minute is chosen.
    moveTo("minute", focusMinute);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const column = (e.target as HTMLElement).dataset?.col;
    if (column !== "hour" && column !== "minute") return;
    const list = column === "hour" ? PICKER_HOURS : PICKER_MINUTES;
    const at = list.indexOf(column === "hour" ? focusHour : focusMinute);
    let next: number | null = null;
    if (e.key === "ArrowDown") next = list[Math.min(list.length - 1, at + 1)]!;
    else if (e.key === "ArrowUp") next = list[Math.max(0, at - 1)]!;
    else if (e.key === "Home") next = list[0]!;
    else if (e.key === "End") next = list[list.length - 1]!;
    else if (e.key === "ArrowRight" && column === "hour") {
      e.preventDefault();
      moveTo("minute", focusMinute);
      return;
    } else if (e.key === "ArrowLeft" && column === "minute") {
      e.preventDefault();
      moveTo("hour", focusHour);
      return;
    }
    if (next === null) return;
    e.preventDefault();
    moveTo(column, next);
  };

  return (
    <div className="br-tp-in" onKeyDown={onKeyDown}>
      <div className="br-tp-cols">
        <div className="br-tp-col">
          <span className="br-lb br-tp-h" aria-hidden="true">Hour</span>
          <div ref={hoursRef} role="listbox" aria-label="Hour" className="br-tp-list" data-testid="tp-hours">
            {PICKER_HOURS.map((h) => (
              <button
                key={h}
                ref={(el) => {
                  if (el) hourEls.current.set(h, el);
                  else hourEls.current.delete(h);
                }}
                type="button"
                role="option"
                aria-selected={h === hour}
                tabIndex={h === focusHour ? 0 : -1}
                className="br-tp-opt"
                onClick={() => chooseHour(h)}
                data-col="hour"
                data-value={twoDigits(h)}
                data-testid="tp-hour"
              >
                {twoDigits(h)}
              </button>
            ))}
          </div>
        </div>
        <div className="br-tp-col">
          <span className="br-lb br-tp-h" aria-hidden="true">Minute</span>
          <div ref={minutesRef} role="listbox" aria-label="Minute" className="br-tp-list" data-testid="tp-minutes">
            {PICKER_MINUTES.map((m) => (
              <button
                key={m}
                ref={(el) => {
                  if (el) minuteEls.current.set(m, el);
                  else minuteEls.current.delete(m);
                }}
                type="button"
                role="option"
                aria-selected={m === start.minute}
                tabIndex={m === focusMinute ? 0 : -1}
                className="br-tp-opt"
                onClick={() => onChoose(clockOfPick(hour, m))}
                data-col="minute"
                data-value={twoDigits(m)}
                data-testid="tp-minute"
              >
                {twoDigits(m)}
              </button>
            ))}
          </div>
        </div>
      </div>
      {clearable ? (
        <div className="br-tp-foot">
          <button type="button" className="br-tb br-tp-clear" onClick={() => onChoose("")} data-testid="tp-clear">
            Clear
          </button>
        </div>
      ) : null}
    </div>
  );
}
