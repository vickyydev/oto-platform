import { readFileSync } from 'node:fs';
import path from 'node:path';
import * as React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from './support/hooks';
import {
  KEYBOARD_ROWS,
  ScreenKeyboard,
  SwitchingKeyboard,
  THAI_SHIFT_ROWS,
  keyboardScripts,
  type KeyboardLayoutMode,
} from '@/components/till/ScreenKeyboard';
import { TouchText } from '@/components/till/TouchText';
import { filterCountries } from '@/data/countries';
import type { SupportedLang } from '@/i18n/types';

/**
 * SCRUM-1219 — THE CUSTOMER SCREEN'S KEYS IN THE CUSTOMER'S LETTERS.
 *
 * A Russian family searching for their country found English keys. The keys
 * now open in a layout chosen per field: a name always in English letters
 * (the owner's ruling), a search in the customer's language with a key to
 * English and back, other free text in English with a key to the customer's
 * language. Pinned here: the layout per language and mode, the switch key,
 * Thai's Shift, the country search by either alphabet, and the keys' widths.
 */
const seam = vi.hoisted(() => ({ lang: 'en' as SupportedLang, flags: { screenKeyboard: true } }));
vi.mock('react', async () => ({ ...await vi.importActual<typeof import('react')>('react'), ...await import('./support/hooks') }));
vi.mock('@/lib/kioskFlags', async () => ({
  ...await vi.importActual<typeof import('@/lib/kioskFlags')>('@/lib/kioskFlags'),
  kioskFlags: seam.flags,
}));
vi.mock('@/i18n/LanguageContext', () => ({
  useLanguage: () => ({ t: (key: string) => key, lang: seam.lang, setLang: () => undefined }),
}));

beforeEach(() => { seam.lang = 'en'; vi.stubGlobal('React', React); });

type Node = React.ReactElement<Record<string, unknown>>;

function nodes(tree: React.ReactNode): Node[] {
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (!React.isValidElement<Record<string, unknown>>(tree)) return [];
  return [tree, ...nodes(tree.props.children as React.ReactNode)];
}

const letterKeys = (tree: React.ReactNode) =>
  nodes(tree).filter((node) => node.type === 'button' && typeof node.props['data-key'] === 'string');
const letters = (tree: React.ReactNode) => letterKeys(tree).map((node) => node.props['data-key'] as string);
const byTestId = (tree: React.ReactNode, id: string) => nodes(tree).find((node) => node.props['data-testid'] === id);

function press(tree: React.ReactNode, finder: (node: Node) => boolean, what: string) {
  const found = nodes(tree).find((node) => node.type === 'button' && finder(node));
  if (typeof found?.props.onClick !== 'function') throw new Error(`no key ${what}`);
  (found.props.onClick as () => void)();
}

/**
 * The keys as a screen draws them: ScreenKeyboard, and the switching keys it
 * hands a layout to, run inside one hook render so their state is kept.
 */
function keyboard(layout?: KeyboardLayoutMode, options: { digits?: boolean } = {}) {
  const state = { value: '' };
  const view = renderHook(() => {
    const drawn = ScreenKeyboard({
      value: state.value, onChange: (next) => { state.value = next; }, onDone: () => undefined,
      doneLabel: 'Hide', layout, digits: options.digits,
    });
    return drawn.type === SwitchingKeyboard ? SwitchingKeyboard(drawn.props as Parameters<typeof SwitchingKeyboard>[0]) : drawn;
  });
  const tree = () => view.result.current;
  return {
    state,
    tree,
    view,
    type: (...keys: string[]) => {
      for (const key of keys) {
        press(tree(), (node) => node.props['data-key'] === key, key);
        view.rerender(undefined);
      }
    },
    switchKey: () => byTestId(tree(), 'screen-keyboard-switch'),
    pressSwitch: () => { press(tree(), (node) => node.props['data-testid'] === 'screen-keyboard-switch', 'switch'); view.rerender(undefined); },
    pressShift: () => { press(tree(), (node) => node.props['data-testid'] === 'screen-keyboard-shift', 'shift'); view.rerender(undefined); },
    layoutShown: () => byTestId(tree(), 'screen-keyboard')?.props['data-layout'],
  };
}

const ALL_LATIN = Array.from('QWERTYUIOPASDFGHJKLZXCVBNM');

describe('which layout the keys open in', () => {
  it('per language and mode', () => {
    for (const lang of ['en', 'zh', 'fr', 'ru', 'th'] as SupportedLang[]) {
      expect(keyboardScripts(lang, 'latin-only'), lang).toEqual({ first: 'latin', other: null });
    }
    expect(keyboardScripts('ru', 'language-first')).toEqual({ first: 'cyrillic', other: 'latin' });
    expect(keyboardScripts('th', 'language-first')).toEqual({ first: 'thai', other: 'latin' });
    expect(keyboardScripts('ru', 'latin-first')).toEqual({ first: 'latin', other: 'cyrillic' });
    expect(keyboardScripts('th', 'latin-first')).toEqual({ first: 'latin', other: 'thai' });
    for (const lang of ['en', 'zh', 'fr'] as SupportedLang[]) {
      for (const mode of ['language-first', 'latin-first'] as KeyboardLayoutMode[]) {
        expect(keyboardScripts(lang, mode), `${lang} ${mode}`).toEqual({ first: 'latin', other: null });
      }
    }
  });

  it('latin-only, the default: English letters and no switch key even for a Russian or Thai customer', () => {
    for (const lang of ['ru', 'th'] as SupportedLang[]) {
      seam.lang = lang;
      for (const layout of [undefined, 'latin-only'] as const) {
        const keys = keyboard(layout);
        expect(letters(keys.tree()).sort(), `${lang} ${layout}`).toEqual([...ALL_LATIN].sort());
        expect(keys.switchKey()).toBeUndefined();
        expect(byTestId(keys.tree(), 'screen-keyboard-shift')).toBeUndefined();
      }
    }
  });

  it('language-first for Russian: ЙЦУКЕН with all 33 letters, a key to English and back', () => {
    seam.lang = 'ru';
    const keys = keyboard('language-first');
    expect(keys.layoutShown()).toBe('cyrillic');
    expect(letters(keys.tree()).join('')).toBe('ЙЦУКЕНГШЩЗХЪФЫВАПРОЛДЖЭЯЧСМИТЬБЮЁ');
    expect(keys.switchKey()?.props.children).toBe('ABC');
    expect(keys.switchKey()?.props['aria-label']).toBe('English');

    keys.pressSwitch();
    expect(keys.layoutShown()).toBe('latin');
    expect(letters(keys.tree()).sort()).toEqual([...ALL_LATIN].sort());
    expect(keys.switchKey()?.props.children).toBe('АБВ');
    expect(keys.switchKey()?.props['aria-label']).toBe('Русский');

    keys.pressSwitch();
    expect(keys.layoutShown()).toBe('cyrillic');
  });

  it('a Cyrillic word is typed as a name is: a capital to start, lower case after', () => {
    seam.lang = 'ru';
    const keys = keyboard('language-first');
    keys.type('Р', 'О', 'С', 'С');
    expect(keys.state.value).toBe('Росс');
  });

  it('latin-first: English letters first, with a key to the customer’s own', () => {
    seam.lang = 'th';
    const keys = keyboard('latin-first');
    expect(keys.layoutShown()).toBe('latin');
    expect(keys.switchKey()?.props.children).toBe('กขค');
    expect(keys.switchKey()?.props['aria-label']).toBe('ไทย');
    keys.pressSwitch();
    expect(keys.layoutShown()).toBe('thai');
    expect(keys.switchKey()?.props.children).toBe('ABC');

    seam.lang = 'ru';
    const russian = keyboard('latin-first');
    expect(russian.layoutShown()).toBe('latin');
    expect(russian.switchKey()?.props.children).toBe('АБВ');
  });

  it('a language with no letters of its own here gets English and no switch key in every mode', () => {
    for (const lang of ['en', 'zh', 'fr'] as SupportedLang[]) {
      seam.lang = lang;
      for (const layout of ['language-first', 'latin-first'] as KeyboardLayoutMode[]) {
        const keys = keyboard(layout);
        expect(keys.layoutShown(), `${lang} ${layout}`).toBe('latin');
        expect(keys.switchKey(), `${lang} ${layout}`).toBeUndefined();
      }
    }
  });

  it('a switch made in one language is forgotten when the customer picks another', () => {
    seam.lang = 'ru';
    const keys = keyboard('language-first');
    keys.pressSwitch();
    expect(keys.layoutShown()).toBe('latin');
    seam.lang = 'th';
    keys.view.rerender(undefined);
    expect(keys.layoutShown()).toBe('thai');
  });

  it('digit entry keeps its row above the letters in every layout', () => {
    for (const [lang, layout] of [['en', undefined], ['ru', 'language-first'], ['th', 'language-first']] as const) {
      seam.lang = lang;
      const keys = keyboard(layout, { digits: true });
      expect(letters(keys.tree()).slice(0, 10).join(''), lang).toBe('1234567890');
      keys.type('6', '6');
      expect(keys.state.value).toBe('66');
    }
  });
});

describe('the Thai keys', () => {
  it('open on Kedmanee’s first layer, its marks drawn on a dotted circle', () => {
    seam.lang = 'th';
    const keys = keyboard('language-first');
    expect(keys.layoutShown()).toBe('thai');
    expect(letters(keys.tree())).toEqual(KEYBOARD_ROWS.thai.flat());
    const mark = letterKeys(keys.tree()).find((node) => node.props['data-key'] === 'ุ');
    expect(mark?.props.children).toBe('◌ุ');
    expect(letterKeys(keys.tree()).find((node) => node.props['data-key'] === 'ก')?.props.children).toBe('ก');
  });

  it('Shift shows the second layer for one letter, then lets go', () => {
    seam.lang = 'th';
    const keys = keyboard('language-first');
    keys.type('ส');
    keys.pressShift();
    expect(letters(keys.tree())).toEqual(THAI_SHIFT_ROWS.flat());
    expect(byTestId(keys.tree(), 'screen-keyboard-shift')?.props['aria-pressed']).toBe(true);
    keys.type('ศ');
    expect(keys.state.value).toBe('สศ');
    expect(letters(keys.tree())).toEqual(KEYBOARD_ROWS.thai.flat());
    expect(byTestId(keys.tree(), 'screen-keyboard-shift')?.props['aria-pressed']).toBe(false);
    // Pressed twice, Shift lets go without typing.
    keys.pressShift();
    keys.pressShift();
    expect(letters(keys.tree())).toEqual(KEYBOARD_ROWS.thai.flat());
  });

  it('the two layers carry every Thai consonant still written', () => {
    const consonants = Array.from('กขคฆงจฉชซฌญฎฏฐฑฒณดตถทธนบปผฝพฟภมยรลวศษสหฬอฮ');
    const both = new Set([...KEYBOARD_ROWS.thai.flat(), ...THAI_SHIFT_ROWS.flat()]);
    for (const consonant of consonants) expect(both.has(consonant), consonant).toBe(true);
    THAI_SHIFT_ROWS.forEach((row, index) => expect(row.length, `row ${index}`).toBe(KEYBOARD_ROWS.thai[index]!.length));
  });
});

describe('the keys keep a finger’s width on the counter’s upright screen', () => {
  /**
   * The narrowest box the keys open under is the first screen's column
   * (`max-w-md`, 448 pixels). A row's width is shared by its keys' flex
   * weights after its gaps and side padding: read here from the classes the
   * keys are drawn with, so a wider row or a fatter key fails this.
   */
  const COLUMN = 448;
  const GAP: Record<string, number> = { 'gap-1': 4, 'gap-1.5': 6 };
  const weight = (className: string) => {
    const match = /(?:^|\s)flex-(1|\[[\d.]+\])(?=\s|$)/.exec(className);
    if (!match) return 1;
    return match[1] === '1' ? 1 : Number(match[1]!.slice(1, -1));
  };
  function narrowestLetter(tree: React.ReactNode): number {
    let narrowest = Infinity;
    const rows = nodes(tree).filter((node) => node.type === 'div' && /(?:^|\s)flex(?=\s|$)/.test(String(node.props.className ?? '')));
    for (const row of rows) {
      const className = String(row.props.className);
      const keys = nodes(row.props.children as React.ReactNode).filter((node) => node.type === 'button');
      if (!keys.some((node) => typeof node.props['data-key'] === 'string')) continue;
      const gap = Object.entries(GAP).find(([name]) => new RegExp(`(?:^|\\s)${name.replace('.', '\\.')}(?=\\s|$)`).test(className))?.[1] ?? 0;
      const padding = /px-\[(\d+)%\]/.exec(className);
      const inner = COLUMN * (1 - (padding ? 2 * Number(padding[1]) / 100 : 0)) - gap * (keys.length - 1);
      const total = keys.reduce((sum, node) => sum + weight(String(node.props.className)), 0);
      for (const key of keys) {
        if (typeof key.props['data-key'] !== 'string') continue;
        narrowest = Math.min(narrowest, (inner * weight(String(key.props.className))) / total);
      }
    }
    return narrowest;
  }

  it('every layout’s letters are at least 30 pixels wide in the narrowest column', () => {
    const shapes: [SupportedLang, KeyboardLayoutMode | undefined, boolean][] = [
      ['en', undefined, false], ['ru', 'language-first', false], ['th', 'language-first', false], ['th', 'language-first', true],
    ];
    for (const [lang, layout, shifted] of shapes) {
      seam.lang = lang;
      const keys = keyboard(layout);
      if (shifted) keys.pressShift();
      expect(narrowestLetter(keys.tree()), `${lang}${shifted ? ' shifted' : ''}`).toBeGreaterThanOrEqual(30);
    }
  });
});

describe('the country search finds a country by what either layout types', () => {
  it('its name in the chosen language, its English name, or its dialling code', () => {
    const iso = (query: string, lang: SupportedLang) => filterCountries(query, lang).map((country) => country.iso2);
    expect(iso('Росс', 'ru')).toContain('RU');
    expect(iso('Russ', 'ru')).toContain('RU');
    expect(iso('Франц', 'ru')).toContain('FR');
    expect(iso('France', 'ru')).toContain('FR');
    expect(iso('+7', 'ru')).toContain('RU');
    expect(iso('ฝรั่งเศส', 'th')).toContain('FR');
    expect(iso('France', 'th')).toContain('FR');
  });

  it('typed on the keys themselves: Cyrillic first, then English after the switch', () => {
    seam.lang = 'ru';
    const cyrillic = keyboard('language-first');
    cyrillic.type('Р', 'О', 'С', 'С');
    expect(filterCountries(cyrillic.state.value, 'ru').map((country) => country.iso2)).toContain('RU');

    const english = keyboard('language-first');
    english.pressSwitch();
    english.type('R', 'U', 'S', 'S');
    expect(english.state.value).toBe('Russ');
    expect(filterCountries(english.state.value, 'ru').map((country) => country.iso2)).toContain('RU');
  });
});

describe('each field asks for its layout', () => {
  const src = (file: string) => readFileSync(path.join(import.meta.dirname, '..', 'src', file), 'utf8');

  it('the touch box hands its layout to the keys, and says nothing when it is told nothing', () => {
    const view = renderHook(() => TouchText({ value: '', onChange: () => undefined, initiallyOpen: true, keyboardLayout: 'language-first' }));
    expect(nodes(view.result.current).find((node) => node.type === ScreenKeyboard)?.props.layout).toBe('language-first');
    const plain = renderHook(() => TouchText({ value: '', onChange: () => undefined, initiallyOpen: true }));
    expect(nodes(plain.result.current).find((node) => node.type === ScreenKeyboard)?.props.layout).toBeUndefined();
  });

  it('the country search in the customer’s language; names in English; allergies, medical and dietary notes English first', () => {
    expect(src('components/shared/PhoneInput.tsx')).toContain('keyboardLayout="language-first" testId="country-search"');
    expect(src('components/till/CustomerDisplay.tsx')).toContain('layout="latin-only"');
    expect(src('components/shared/SavedChildrenReview.tsx')).toContain('keyboardLayout="latin-only"');
    const half = src('components/till/ConsentCapture.tsx');
    expect(half.match(/keyboardLayout="latin-only"/g)).toHaveLength(2);
    expect(half.match(/keyboardLayout="latin-first"/g)).toHaveLength(2);
    const display = src('components/till/PublicConsentCapture.tsx');
    const fields = display.match(/<FormText\b[\s\S]*?\/>/g) ?? [];
    for (const id of ['consent-child-name', 'consent-guardian']) {
      expect(fields.find(field => field.includes(`testId="${id}"`)), id).toContain('keyboardLayout="latin-only"');
    }
    for (const id of ['consent-allergies', 'consent-medical', 'consent-saved-allergies', 'consent-saved-medical']) {
      expect(fields.find(field => field.includes(`testId="${id}"`)), id).toContain('keyboardLayout="latin-first"');
    }
  });
});
