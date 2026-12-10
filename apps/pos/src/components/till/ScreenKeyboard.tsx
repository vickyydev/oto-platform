import { useState, type ReactNode } from 'react';
import { ArrowBigUp, Delete, KeyboardOff } from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageContext';
import { LANGUAGES, type SupportedLang } from '@/i18n/types';
import { cn } from '@/lib/utils';

const LETTER_ROWS = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'] as const;

/**
 * NumberKeypad's key, at the size a row of ten can hold. SCRUM-894 — a little
 * shorter on a short screen (below 700 pixels of height), so the box being
 * typed in and its keys fit above the form's bottom bar.
 */
const SHORT = '[@media(max-height:700px)]:h-10';
const KEY =
  `h-12 ${SHORT} min-w-0 flex-1 rounded-xl bg-foreground/5 border border-foreground/10 text-xl font-bold text-foreground transition-transform active:scale-95 hover:bg-foreground/10`;

/**
 * SCRUM-1219 — WHICH LETTERS THE KEYS OPEN IN.
 *
 * - `latin-only`: English letters and no switch key — the keys as they always
 *   were, and the default, so a caller that says nothing is unchanged. A
 *   person's name is typed in English letters whatever language the customer
 *   chose (the owner, 10 Dec), so every name field asks for this.
 * - `language-first`: the letters of the customer's language (Cyrillic for
 *   Russian, Thai for Thai), with one key to English and back. A search: the
 *   country picker finds a country by its name in that language.
 * - `latin-first`: English letters, with one key to the customer's language and
 *   back. Free text such as allergies and notes.
 *
 * A language with no letters of its own here (English, Chinese, French) gets
 * the English letters and no switch key in every mode.
 */
export type KeyboardLayoutMode = 'latin-only' | 'language-first' | 'latin-first';

export type KeyboardScript = 'latin' | 'cyrillic' | 'thai';

const SCRIPT_OF_LANG: Partial<Record<SupportedLang, KeyboardScript>> = { ru: 'cyrillic', th: 'thai' };

/** The layout the keys open in, and the one the switch key reaches (none: no switch key). */
export function keyboardScripts(
  lang: SupportedLang | undefined,
  mode: KeyboardLayoutMode,
): { first: KeyboardScript; other: KeyboardScript | null } {
  const own = lang ? SCRIPT_OF_LANG[lang] : undefined;
  if (mode === 'latin-only' || !own) return { first: 'latin', other: null };
  return mode === 'language-first' ? { first: own, other: 'latin' } : { first: 'latin', other: own };
}

/**
 * The letter rows of each layout. The last row is the one backspace closes.
 *
 * Cyrillic is ЙЦУКЕН, the Russian standard, with Ё beside Ю so all 33 letters
 * are on one layer. Thai is Kedmanee as a tablet draws it (four rows of the
 * desk keyboard's keys, the second layer behind Shift); the two letters no
 * longer written (ฃ ฅ) and the `_ %` key are left out, so no row is wider than
 * twelve keys.
 */
export const KEYBOARD_ROWS: Record<KeyboardScript, readonly (readonly string[])[]> = {
  latin: LETTER_ROWS.map((row) => Array.from(row)),
  cyrillic: [Array.from('ЙЦУКЕНГШЩЗХЪ'), Array.from('ФЫВАПРОЛДЖЭ'), Array.from('ЯЧСМИТЬБЮЁ')],
  thai: [
    ['ๅ', '/', '-', 'ภ', 'ถ', 'ุ', 'ึ', 'ค', 'ต', 'จ', 'ข', 'ช'],
    ['ๆ', 'ไ', 'ำ', 'พ', 'ะ', 'ั', 'ี', 'ร', 'น', 'ย', 'บ', 'ล'],
    ['ฟ', 'ห', 'ก', 'ด', 'เ', '้', '่', 'า', 'ส', 'ว', 'ง'],
    ['ผ', 'ป', 'แ', 'อ', 'ิ', 'ื', 'ท', 'ม', 'ใ', 'ฝ'],
  ],
};

/** Kedmanee's second layer, key for key under the rows above. */
export const THAI_SHIFT_ROWS: readonly (readonly string[])[] = [
  ['+', '๑', '๒', '๓', '๔', 'ู', '฿', '๕', '๖', '๗', '๘', '๙'],
  ['๐', '"', 'ฎ', 'ฑ', 'ธ', 'ํ', '๊', 'ณ', 'ฯ', 'ญ', 'ฐ', ','],
  ['ฤ', 'ฆ', 'ฏ', 'โ', 'ฌ', '็', '๋', 'ษ', 'ศ', 'ซ', '.'],
  ['(', ')', 'ฉ', 'ฮ', 'ฺ', '์', '?', 'ฒ', 'ฬ', 'ฦ'],
];

/** What the switch key shows: a few letters of the layout it goes to, and that language's own name. */
const SWITCH_LABEL: Record<KeyboardScript, { keys: string; name: string }> = {
  latin: { keys: 'ABC', name: 'English' },
  cyrillic: { keys: 'АБВ', name: LANGUAGES.find((l) => l.code === 'ru')?.nativeLabel ?? 'Русский' },
  thai: { keys: 'กขค', name: LANGUAGES.find((l) => l.code === 'th')?.nativeLabel ?? 'ไทย' },
};

/** A Thai vowel or tone mark drawn alone sits on a dotted circle, as on a printed keyboard. */
const MARK = /^\p{M}$/u;

interface ScreenKeyboardProps {
  value: string;
  onChange: (next: string) => void;
  /** The keys' own button: puts the keys away. */
  onDone: () => void;
  /** Its word; the form and the first screen pass `display.keyboard.hide` (SCRUM-954). */
  doneLabel: string;
  digits?: boolean;
  spaceLabel?: string;
  backspaceLabel?: string;
  /** The same bound the display's intent accepts for a nickname. */
  maxLength?: number;
  /** SCRUM-1219 — which letters the keys open in; left out, English only as before. */
  layout?: KeyboardLayoutMode;
}

interface DrawOptions extends ScreenKeyboardProps {
  script: KeyboardScript;
  shifted?: boolean;
  onShift?: () => void;
  shiftLabel?: string;
  /** After a letter is typed: Thai's Shift is let go, as a tablet's is. */
  afterLetter?: () => void;
  switchTo?: KeyboardScript | null;
  onSwitch?: () => void;
}

/**
 * The keys themselves. A plain function, not a component: the English keys are
 * drawn straight into ScreenKeyboard's own tree, as they always were.
 */
function drawKeys({ value, onChange, onDone, doneLabel, digits = false, spaceLabel = 'Space', backspaceLabel = 'Backspace',
  maxLength = 100, script, shifted = false, onShift, shiftLabel = 'Shift', afterLetter, switchTo = null, onSwitch }: DrawOptions) {
  const add = (text: string) => {
    if (value.length + text.length > maxLength) return;
    onChange(value + text);
  };
  const letter = (key: string) => {
    add(value === '' || value.endsWith(' ') ? key : key.toLowerCase());
    afterLetter?.();
  };
  // By whole characters: the till may have handed this field a name with an emoji in it.
  const backspace = () => onChange(Array.from(value).slice(0, -1).join(''));

  const letterKey = (key: string) => (
    <button key={key} type="button" onClick={() => letter(key)} className={KEY} data-key={key}>
      {MARK.test(key) ? `◌${key}` : key}
    </button>
  );
  // Wide beside English's seven letters and Russian's ten; beside Thai's ten and
  // its Shift a little narrower, so that row's letters keep their width.
  const backspaceKey = (
    <button
      type="button"
      onClick={backspace}
      aria-label={backspaceLabel}
      className={cn(KEY, script === 'thai' ? 'flex-[1.5]' : 'flex-[2]', 'flex items-center justify-center text-foreground/70')}
    >
      <Delete className="w-6 h-6" />
    </button>
  );

  let letters: ReactNode;
  if (script === 'latin') {
    letters = (
      <>
        <div className="flex gap-1.5">{Array.from(LETTER_ROWS[0], letterKey)}</div>
        <div className="flex gap-1.5 px-[5%]">{Array.from(LETTER_ROWS[1], letterKey)}</div>
        <div className="flex gap-1.5 px-[5%]">
          {Array.from(LETTER_ROWS[2], letterKey)}
          {backspaceKey}
        </div>
      </>
    );
  } else {
    // Twelve keys to a row: a little less space between them than the English
    // rows' ten, so each key keeps as much of its width as it can.
    const rows = script === 'thai' && shifted ? THAI_SHIFT_ROWS : KEYBOARD_ROWS[script];
    const last = rows.length - 1;
    letters = rows.map((row, index) => (
      <div key={index} className={cn('flex gap-1', row.length < 12 && index !== last && 'px-[4%]')}>
        {index === last && script === 'thai' && (
          <button
            type="button"
            onClick={onShift}
            aria-label={shiftLabel}
            aria-pressed={shifted}
            data-testid="screen-keyboard-shift"
            className={cn(KEY, 'flex-[1.5] flex items-center justify-center text-foreground/70', shifted && 'bg-foreground/20 text-foreground')}
          >
            <ArrowBigUp className={cn('w-6 h-6', shifted && 'fill-current')} />
          </button>
        )}
        {row.map(letterKey)}
        {index === last && backspaceKey}
      </div>
    ));
  }

  return (
    // A press keeps the focus and the caret in the field it is typing into.
    <div
      className="mt-3 space-y-1.5 select-none"
      data-testid="screen-keyboard"
      data-layout={script}
      onMouseDown={(event) => event.preventDefault()}
    >
      {digits && <div className="flex gap-1.5">{Array.from('1234567890', letterKey)}</div>}
      {letters}
      <div className="flex gap-1.5">
        {switchTo && (
          <button
            type="button"
            onClick={onSwitch}
            aria-label={SWITCH_LABEL[switchTo].name}
            data-testid="screen-keyboard-switch"
            className={cn(KEY, 'text-lg font-semibold text-foreground/70')}
          >
            {SWITCH_LABEL[switchTo].keys}
          </button>
        )}
        <button
          type="button"
          onClick={() => add(' ')}
          aria-label={spaceLabel}
          className={cn(KEY, 'flex-[3] text-lg font-semibold text-foreground/70')}
        >
          {spaceLabel}
        </button>
        <button
          type="button"
          onClick={onDone}
          aria-label={doneLabel}
          data-testid="screen-keyboard-hide"
          className={cn(KEY, 'flex items-center justify-center gap-1.5 text-lg font-semibold text-foreground/70')}
        >
          <KeyboardOff className="w-5 h-5 shrink-0" />
          {doneLabel}
        </button>
      </div>
    </div>
  );
}

/**
 * The keys with a second layout behind a switch key (SCRUM-1219): the
 * customer's language read from the screen's own setting, the layout shown and
 * Thai's Shift held here. A switch made in one language is forgotten when the
 * customer picks another, so the keys open as the new language asks.
 */
export function SwitchingKeyboard(props: ScreenKeyboardProps & { layout: KeyboardLayoutMode }) {
  const { lang, t } = useLanguage();
  const [switchedIn, setSwitchedIn] = useState<SupportedLang | null>(null);
  const [shifted, setShifted] = useState(false);
  const { first, other } = keyboardScripts(lang, props.layout);
  const onOther = other !== null && switchedIn === lang;
  const script = onOther ? other : first;
  return drawKeys({
    ...props,
    script,
    shifted: script === 'thai' && shifted,
    onShift: () => setShifted((held) => !held),
    shiftLabel: t('display.keyboard.shift'),
    afterLetter: () => setShifted(false),
    switchTo: other === null ? null : onOther ? first : other,
    onSwitch: () => {
      setSwitchedIn(onOther ? null : lang);
      setShifted(false);
    },
  });
}

/**
 * The on-screen keyboard for a screen with no other (SCRUM-711): letters, space,
 * backspace, done. Names read as names, so a word starts with a capital and
 * carries on in lower case. The number keypad's companion, in its design
 * language.
 *
 * SCRUM-954 — the button that puts the keys away is a plain key like Space and
 * Backspace, not the blue primary button: on the counter display the form's
 * own Done in the bar below is the one way on, and two blue "Done" buttons on
 * one screen sent a family to the wrong one. It keeps its place and its job,
 * and reads "Hide" beside a closed-keyboard sign (`display.keyboard.hide`).
 *
 * SCRUM-1219 — `layout` adds the customer's own letters (Cyrillic, Thai) behind
 * a switch key; see KeyboardLayoutMode. Left out, the keys are English only.
 */
export function ScreenKeyboard(props: ScreenKeyboardProps) {
  const layout = props.layout ?? 'latin-only';
  if (layout !== 'latin-only') return <SwitchingKeyboard {...props} layout={layout} />;
  return drawKeys({ ...props, script: 'latin' });
}
