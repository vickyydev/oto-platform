import { describe, expect, it } from 'vitest';
import { handleEndingOf, recipientNameOf } from '../src/party-send-preview';

/**
 * SCRUM-1116 — the "To" line of the window that asks before anything is sent to
 * a family never prints a whole number or an address: the handle shows its last
 * four only, and the chat's shown name (often the number itself in the Inbox)
 * has any number in it cut to its last four and any address left out.
 * Every number here is made up.
 */
describe('the window names the recipient without their number', () => {
  it('the handle: its last four, nothing else', () => {
    expect(handleEndingOf('66810009101')).toBe('9101');
    expect(handleEndingOf('  ')).toBeNull();
    expect(handleEndingOf(null)).toBeNull();
  });

  it('a name that is a number is no name; a number inside a name is cut to its end', () => {
    expect(recipientNameOf('+66 81 000 9101')).toBeNull();
    expect(recipientNameOf('081-000-9101')).toBeNull();
    expect(recipientNameOf('66810009101')).toBeNull();
    expect(recipientNameOf('ZZ TEST Family 081 000 9101')).toBe('ZZ TEST Family …9101');
    expect(recipientNameOf('ZZ TEST (+66) 81-000-9101 mum')).toBe('ZZ TEST …9101 mum');
  });

  it('an address in a name is left out', () => {
    expect(recipientNameOf('zz-family@example.test')).toBeNull();
    expect(recipientNameOf('ZZ TEST Family zz-family@example.test')).toBe('ZZ TEST Family …');
  });

  it('a name stays a name: short figures, Thai and Russian letters kept', () => {
    expect(recipientNameOf('ZZ TEST Family')).toBe('ZZ TEST Family');
    expect(recipientNameOf('  ZZ TEST   Room 12  ')).toBe('ZZ TEST Room 12');
    expect(recipientNameOf('ZZ ทดสอบ 2024')).toBe('ZZ ทดสอบ 2024');
    expect(recipientNameOf('ZZ Тест')).toBe('ZZ Тест');
    expect(recipientNameOf('')).toBeNull();
    expect(recipientNameOf(null)).toBeNull();
  });
});
