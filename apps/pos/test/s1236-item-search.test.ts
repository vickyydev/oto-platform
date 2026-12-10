import { describe, expect, it } from 'vitest';
import { matchesSearch, searchItems, searchWords, type SearchableItem } from '@/lib/itemSearch';

/**
 * SCRUM-1236 — the search box on the F&B menu and the Shop (`lib/itemSearch.ts`):
 * the till's own items, every category, no request, case and spaces ignored,
 * on the name, the other-language name and the code.
 */
const items: (SearchableItem & { id: string })[] = [
  { id: 'rice', name: 'ZZ TEST Grilled Chicken Rice', code: '00127' },
  { id: 'nuggets', name: 'ZZ TEST Nuggets', code: 'FB-NUGGETS' },
  { id: 'soup', name: 'ZZ TEST Plain soup', code: null },
  { id: 'thai', name: 'ZZ TEST Iced tea', translations: { th: { name: 'ชาเย็น ทดสอบ' } } },
  { id: 'balloon', name: 'ZZ TEST Helium Balloon M', sku: 'BAL-M-01' },
];
const ids = (query: string) => searchItems(items, query).map((item) => item.id);

describe('SCRUM-1236: the till finds an item by what staff type', () => {
  it('ignores case and the spaces around the words', () => {
    expect(ids(' cHiCkEn ')).toEqual(['rice']);
    expect(ids('PLAIN   soup')).toEqual(['soup']);
  });

  it('finds every word typed, in any order', () => {
    expect(ids('rice chicken')).toEqual(['rice']);
    expect(ids('chicken soup')).toEqual([]);
  });

  it('matches part of a word', () => {
    expect(ids('nug')).toEqual(['nuggets']);
    expect(ids('ball')).toEqual(['balloon']);
  });

  it('finds a dish by its code and a shop item by its SKU', () => {
    expect(ids('127')).toEqual(['rice']);
    expect(ids('fb-nuggets')).toEqual(['nuggets']);
    expect(ids('bal-m')).toEqual(['balloon']);
  });

  it('finds an item by its name in another language', () => {
    expect(ids('ชาเย็น')).toEqual(['thai']);
    expect(ids('iced')).toEqual(['thai']);
  });

  it('keeps the items in their own order across every category', () => {
    expect(ids('zz test')).toEqual(['rice', 'nuggets', 'soup', 'thai', 'balloon']);
  });

  it('keeps every item when nothing, or only spaces, is typed', () => {
    expect(ids('')).toEqual(items.map((item) => item.id));
    expect(ids('   ')).toEqual(items.map((item) => item.id));
    expect(searchWords('  ')).toEqual([]);
  });

  it('finds nothing for words no item carries', () => {
    expect(ids('99999')).toEqual([]);
    expect(matchesSearch({ name: 'ZZ TEST Latte' }, 'mocha')).toBe(false);
  });

  it('reads an item with no code, SKU or other names by its name alone', () => {
    expect(matchesSearch({ name: 'ZZ TEST Latte', code: null, sku: null, translations: null }, 'latte')).toBe(true);
  });
});
