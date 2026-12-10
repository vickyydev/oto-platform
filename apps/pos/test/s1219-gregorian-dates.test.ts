import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import * as React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from './support/hooks';
import { DateField, formatDateLabel, monthCells, openingMonth, parseIsoDate, toIsoDate } from '@/components/shared/DateField';
import { GREGORIAN, gregorian } from '@/lib/gregorian';
import { formatVisitDate } from '@/lib/visitDate';

/**
 * SCRUM-1219 — THE TILL SHOWS GREGORIAN YEARS ON A BUDDHIST-CALENDAR iPAD.
 *
 * The counter's iPads are set to the Buddhist calendar: the tier window's
 * native date input read "December 2570 BE", and any date formatted with the
 * device's own locale or in Thai counts years the same way. Pinned here: the
 * till's own date field takes and gives `yyyy-mm-dd` with its bounds, the
 * staff screens use it in place of the native input, and every date the till
 * formats with no locale or a Thai one asks for the Gregorian calendar.
 */
vi.mock('react', async () => ({ ...await vi.importActual<typeof import('react')>('react'), ...await import('./support/hooks') }));

beforeEach(() => { vi.stubGlobal('React', React); });

type Node = React.ReactElement<Record<string, unknown>>;
function nodes(tree: React.ReactNode): Node[] {
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (!React.isValidElement<Record<string, unknown>>(tree)) return [];
  return [tree, ...nodes(tree.props.children as React.ReactNode)];
}
const textOf = (tree: React.ReactNode): string => {
  if (typeof tree === 'string' || typeof tree === 'number') return String(tree);
  if (Array.isArray(tree)) return tree.map(textOf).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(tree)) return textOf(tree.props.children);
  return '';
};

function field(start: string, bounds: { min?: string; max?: string; clearable?: boolean } = {}) {
  const state = { value: start, changes: [] as string[] };
  const view = renderHook(() => DateField({
    value: state.value,
    onChange: (next) => { state.value = next; state.changes.push(next); },
    ...bounds,
  }));
  const tree = () => view.result.current;
  const days = () => nodes(tree()).filter((node) => typeof node.props['data-date'] === 'string');
  const day = (iso: string) => days().find((node) => node.props['data-date'] === iso);
  const trigger = () => nodes(tree()).find((node) => node.type === 'button' && node.props['data-value'] !== undefined)!;
  const button = (label: string) => nodes(tree()).find((node) => node.type === 'button' && node.props['aria-label'] === label);
  const select = (label: string) => nodes(tree()).find((node) => node.type === 'select' && node.props['aria-label'] === label)!;
  const popover = () => nodes(tree())[0]!;
  return {
    state, view, tree, days, day, trigger, select,
    open: () => { (popover().props.onOpenChange as (open: boolean) => void)(true); },
    isOpen: () => popover().props.open as boolean,
    press: (iso: string) => { (day(iso)!.props.onClick as () => void)(); view.rerender(undefined); },
    nav: (label: 'Previous month' | 'Next month') => { (button(label)!.props.onClick as () => void)(); },
    navDisabled: (label: 'Previous month' | 'Next month') => button(label)!.props.disabled as boolean,
    choose: (label: 'Month' | 'Year', value: number) => {
      (select(label).props.onChange as (event: { target: { value: string } }) => void)({ target: { value: String(value) } });
    },
    clear: () => {
      const found = nodes(tree()).find((node) => node.type === 'button' && textOf(node.props.children as React.ReactNode) === 'Clear');
      (found!.props.onClick as () => void)();
    },
  };
}

describe('the till’s date field', () => {
  it('reads and writes yyyy-mm-dd, and turns away an impossible day', () => {
    for (const iso of ['2026-12-10', '2027-01-31', '2028-02-29', '2099-12-31', '2000-01-01']) {
      const day = parseIsoDate(iso);
      expect(day, iso).not.toBeNull();
      expect(toIsoDate(day!), iso).toBe(iso);
    }
    for (const bad of ['', '2026-13-01', '2027-02-29', '2026-12-32', '10/12/2026', '2569-12-10x']) {
      expect(parseIsoDate(bad), bad).toBeNull();
    }
    expect(formatDateLabel('2026-12-10')).toBe('10 Dec 2026');
    expect(formatDateLabel('2027-01-05')).toBe('5 Jan 2027');
  });

  it('a month is laid out from Sunday', () => {
    // 1 December 2026 is a Tuesday: two blanks, then 31 days.
    const cells = monthCells({ year: 2026, month: 12 });
    expect(cells.slice(0, 3)).toEqual([null, null, 1]);
    expect(cells.filter((cell) => cell !== null)).toHaveLength(31);
    expect(monthCells({ year: 2028, month: 2 }).filter((cell) => cell !== null)).toHaveLength(29);
  });

  it('shows the chosen day in Gregorian years and hands back the day pressed, as yyyy-mm-dd', () => {
    const date = field('2026-12-10');
    expect(textOf(date.trigger().props.children as React.ReactNode)).toContain('10 Dec 2026');
    expect(date.trigger().props['data-value']).toBe('2026-12-10');
    date.open();
    expect(date.isOpen()).toBe(true);
    expect(date.select('Year').props.value).toBe(2026);
    expect(date.select('Month').props.value).toBe(12);
    expect(date.day('2026-12-10')!.props['aria-pressed']).toBe(true);
    date.press('2026-12-24');
    expect(date.state.changes).toEqual(['2026-12-24']);
    expect(date.isOpen()).toBe(false);
    expect(date.trigger().props['data-value']).toBe('2026-12-24');
    expect(textOf(date.trigger().props.children as React.ReactNode)).toContain('24 Dec 2026');
  });

  it('round-trips across months and years: what is pressed is what is saved', () => {
    const date = field('2027-01-31');
    date.open();
    date.nav('Previous month');
    date.press('2026-12-01');
    expect(date.state.value).toBe('2026-12-01');
    date.open();
    date.choose('Year', 2030);
    date.choose('Month', 2);
    date.press('2030-02-28');
    expect(date.state.changes).toEqual(['2026-12-01', '2030-02-28']);
  });

  it('keeps to min and max as the native input did', () => {
    const date = field('', { min: '2026-12-10', max: '2027-02-15' });
    expect(openingMonth('', '2026-12-10', '2027-02-15').month).toBeGreaterThan(0);
    date.open();
    date.choose('Year', 2026);
    date.choose('Month', 12);
    expect(date.day('2026-12-09')!.props.disabled).toBe(true);
    expect(date.day('2026-12-10')!.props.disabled).toBe(false);
    expect(date.navDisabled('Previous month')).toBe(true);
    date.choose('Month', 11);
    // A month before min is not shown: the view stays on min's month.
    expect(date.select('Month').props.value).toBe(12);
    date.choose('Year', 2027);
    date.choose('Month', 2);
    expect(date.day('2027-02-15')!.props.disabled).toBe(false);
    expect(date.day('2027-02-16')!.props.disabled).toBe(true);
    expect(date.navDisabled('Next month')).toBe(true);
    const years = nodes(date.select('Year').props.children as React.ReactNode).map((option) => option.props.value);
    expect(years).toEqual([2026, 2027]);
  });

  it('an empty field shows its placeholder; Clear, where offered, hands back an empty string', () => {
    const date = field('', { clearable: true });
    expect(date.trigger().props['data-value']).toBe('');
    expect(textOf(date.trigger().props.children as React.ReactNode)).toContain('Choose a date');
    date.open();
    expect(nodes(date.tree()).some((node) => textOf(node.props.children as React.ReactNode) === 'Clear')).toBe(false);
    const set = field('2026-12-05', { clearable: true });
    set.open();
    set.clear();
    expect(set.state.changes).toEqual(['']);
  });

  it('a locked field does not open', () => {
    const state = { value: '2026-12-05' };
    const view = renderHook(() => DateField({ value: state.value, onChange: () => undefined, readOnly: true, disabled: true }));
    const popover = nodes(view.result.current)[0]!;
    (popover.props.onOpenChange as (open: boolean) => void)(true);
    expect(nodes(view.result.current)[0]!.props.open).toBe(false);
    expect(nodes(view.result.current).find((node) => node.type === 'button')!.props.disabled).toBe(true);
  });
});

describe('a date formatted on a Thai-Buddhist device still prints the Gregorian year', () => {
  const day = new Date('2026-12-10T05:00:00Z');
  // What a counter iPad set to the Buddhist calendar resolves its own locale to, and Thai, whose calendar is Buddhist.
  const BUDDHIST_DEFAULTS = ['en-TH-u-ca-buddhist', 'th-TH-u-ca-buddhist', 'th', 'th-TH'];

  it('the device calendar alone gives 2569; gregorian() gives 2026 with the same words and order', () => {
    for (const locale of BUDDHIST_DEFAULTS) {
      const options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Bangkok' };
      const before = day.toLocaleDateString(locale, options);
      const after = day.toLocaleDateString(locale, gregorian(options));
      expect(before, locale).toContain('2569');
      expect(after, locale).toContain('2026');
      expect(after, locale).not.toContain('2569');
      expect(after.replace('2026', '#'), locale).toBe(before.replace('2569', '#').replace(/\s*BE$/, ''));
    }
  });

  it('a call that passed no options keeps the default date and time and only changes the year', () => {
    const shown = day.toLocaleString('en-TH-u-ca-buddhist', { ...GREGORIAN, timeZone: 'Asia/Bangkok' });
    expect(shown).toContain('2026');
    expect(shown).toMatch(/12:00:00/);
  });

  it('the visit date a Thai family reads is in Gregorian years', () => {
    expect(formatVisitDate('2026-12-10', 'th')).toContain('2026');
    expect(formatVisitDate('2026-12-10', 'th')).not.toContain('2569');
    expect(formatVisitDate('2026-12-10', 'en')).toBe('Thursday, December 10, 2026');
  });
});

describe('every date the till formats asks for the Gregorian calendar', () => {
  const root = path.resolve(import.meta.dirname, '..', 'src');
  const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? files(full) : /\.(ts|tsx)$/.test(name) ? [full] : [];
  });
  /** A number, not a date: money in the stock reports. */
  const NUMBER_FORMATS = ['components/mobile/stock/StockReports.tsx'];

  it('no date call made with no locale, the device’s, or the screen’s language leaves the calendar to the device', () => {
    const unpinned: string[] = [];
    // The device's locale (none, undefined, [], "default") or the screen's language (`lang`, which may be Thai).
    const call = /(toLocaleDateString|toLocaleString|new Intl\.DateTimeFormat)\(\s*(\)|undefined\b|\[\]|"default"|'default'|lang\b)/g;
    for (const file of files(root)) {
      const rel = path.relative(root, file).replace(/\\/g, '/');
      if (NUMBER_FORMATS.includes(rel)) continue;
      const source = readFileSync(file, 'utf8');
      for (const match of source.matchAll(call)) {
        const rest = source.slice(match.index, match.index + 200);
        if (!/gregorian\(|GREGORIAN/.test(rest.split('\n').slice(0, 7).join('\n'))) {
          unpinned.push(`${rel}: ${source.slice(match.index, match.index + 60)}`);
        }
      }
    }
    expect(unpinned).toEqual([]);
  });

  it('the staff screens use the till’s own field, never the device’s date picker', () => {
    for (const file of ['components/shared/VerifyTierModal.tsx', 'components/parties/PartyEditForm.tsx', 'pages/History.tsx', 'pages/Today.tsx']) {
      const source = readFileSync(path.join(root, file), 'utf8');
      expect(source, file).not.toMatch(/type="date"/);
      expect(source, file).toContain('<DateField');
    }
    expect(readFileSync(path.join(root, 'components/parties/PartyEditForm.tsx'), 'utf8').match(/<DateField/g)).toHaveLength(2);
  });
});
