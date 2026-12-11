import { expect, it, vi } from 'vitest';
import type { Wristband } from '@/types';
import { useCreditBands } from '@/lib/creditBands';
import { renderHook } from './support/hooks';

vi.mock('react', () => import('./support/hooks'));
const guest: Wristband = { id: 'guest', code: 'T1-7KMQ4X', customerNickname: 'Guest one', gateAccess: false,
  creditBalanceTHB: 350, shareableCreditSatang: 10000, allergiesMedical: 'Peanuts' };
const child = { ...guest, id: 'child', code: 'T1-7KMQ4Y', customerNickname: 'Guest two', shareableCreditSatang: 7000 };

it('keeps the guest separate and makes only a child’s play credit available to another order', () => {
  const mounted = renderHook((scope: string) => useCreditBands(scope, guest), String('first'));
  try {
    expect(mounted.result.current.add(child)).toBeNull();
    expect(mounted.result.current.balance).toBe(420);
    expect(mounted.result.current.rows.map(r => r.playCreditOnly)).toEqual([false, true]);
    expect(mounted.result.current.add({ ...child, code: 'alias' })).toMatch(/already/);
    mounted.result.current.remove('guest');
    expect(mounted.result.current.rows.map(r => r.id)).toEqual(['child']);
    expect(guest.allergiesMedical).toBe('Peanuts');
    expect(mounted.result.current.wallets(true)[0]!.playCreditOnly).toBe(true);
    expect(mounted.result.current.add(guest)).toBeNull();
    expect(mounted.result.current.rows.map(r => r.id)).toEqual(['child', 'guest']);
    const first = mounted.result.current.rows[0]!;
    mounted.result.current.setBoxPreview(first, 1500);
    expect(mounted.result.current.balance).toBe(115);
    mounted.result.current.remove(first.id);
    mounted.result.current.setBoxPreview(first, 35000);
    expect(mounted.result.current.balance).toBe(100);
    mounted.rerender('next');
    expect(mounted.result.current.rows.map(r => r.id)).toEqual(['guest']);
  } finally { mounted.unmount(); }
});

it('allows wristbands on an unnamed order and refuses prepaid-only or unverified balances', () => {
  const mounted = renderHook(() => useCreditBands('tab', null));
  try {
    expect(mounted.result.current.add({ ...child, shareableCreditSatang: 0 })).toMatch(/no play credit/);
    expect(mounted.result.current.add({ ...child, shareableCreditSatang: undefined })).toMatch(/no play credit/);
    expect(mounted.result.current.add(child)).toBeNull();
    expect(mounted.result.current.wallets(true)[0]).toMatchObject({ key: child.code, playCreditOnly: true, previewSatang: 7000 });
    expect(mounted.result.current.rows[0]).not.toHaveProperty('allergiesMedical');
  } finally { mounted.unmount(); }
});
