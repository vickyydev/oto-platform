import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api/client';
import { INSIDE_KIND_LABEL, NAME_SEARCH_MIN, insideLine, looksLikePhone, posMessagesApi } from '@/api/posMessages';

/**
 * SCRUM-733 — who a new text from the Messages tab can go to: a registered
 * member found by name or number, or a family inside the park now. Picking
 * opens the composer; the check-and-send window stays the only way to send.
 */

const src = (rel: string) => readFileSync(path.resolve(import.meta.dirname, '..', 'src', rel), 'utf8');

afterEach(() => vi.restoreAllMocks());

describe('SCRUM-733 — finding the recipient', () => {
  it('tells a number from a name', () => {
    expect(looksLikePhone('0800000731')).toBe(true);
    expect(looksLikePhone('080 000 0731')).toBe(true);
    expect(looksLikePhone('+66 80 000 0731')).toBe(true);
    expect(looksLikePhone('ZZ TEST Mali')).toBe(false);
    expect(looksLikePhone('0731')).toBe(false);
    expect(NAME_SEARCH_MIN).toBe(2);
  });

  it('asks the api for members by name and for the families inside', async () => {
    const get = vi.spyOn(api, 'get').mockResolvedValue({ members: [], families: [], businessDate: '2026-12-10' });
    await posMessagesApi.members(' ZZ TEST Mali ');
    await posMessagesApi.inside();
    expect(get.mock.calls.map((c) => c[0])).toEqual(['/pos-messages/members?q=ZZ%20TEST%20Mali', '/pos-messages/inside']);
  });

  it('says how many children and why, never who', () => {
    expect(insideLine({ children: 1, kinds: ['dropoff'] })).toBe('1 child · Drop-Off');
    expect(insideLine({ children: 2, kinds: ['visit', 'nanny'] })).toBe('2 children · Visit and Nanny');
    expect(INSIDE_KIND_LABEL).toEqual({ visit: 'Visit', dropoff: 'Drop-Off', nanny: 'Nanny' });
  });
});

describe('SCRUM-733 — the New message window', () => {
  const page = src('pages/Messages.tsx');
  const find = page.slice(page.indexOf('function FindGuest'), page.indexOf('export function PosMessagesView'));

  it('finds by name through the register, by number exactly, and lists the families inside', () => {
    expect(find).toContain('posMessagesApi.members(t)');
    expect(find).toContain('membersApi.lookup(phone)');
    expect(find).toMatch(/posMessagesApi\s*\.inside\(\)/);
    expect(find).toContain('Inside the park now');
    // Without the register's permission a name is not searched; the number and the list remain.
    expect(find).toContain('if (!mayList)');
    expect(page).toContain("const mayList = can('pos:member:list', branch.apiId ?? null);");
    expect(page).toContain('mayList={mayList}');
  });

  it('picks a recipient, never sends: the composer and the check-and-send window follow', () => {
    expect(find).not.toContain('posMessagesApi.send');
    expect(find).toContain('onFound(r)');
    expect(page.match(/posMessagesApi\.send\(/g)).toHaveLength(1);
    expect(page).toContain('onFound={openMember}');
  });

  it('greys a guardian who is not a registered member, with the reason, and names no child', () => {
    expect(find).toContain('aria-disabled="true"');
    expect(find).toContain('f.reason');
    expect(find).toContain('f.memberId && f.phone ?');
    expect(page).not.toMatch(/childName|allerg|photo/i);
  });

  it('fits the iPad held sideways: the window scrolls inside itself', () => {
    expect(find).toContain('max-h-[90dvh] flex flex-col');
    expect(find).toContain('flex-1 min-h-0 overflow-y-auto');
  });
});
