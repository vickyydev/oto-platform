import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { attentionCount, linkNeedsAttention, needAttentionWords, settingsButtonName } from '@/lib/tillAttention';
import { seesCheckIn } from '@/lib/checkInAccess';
import { clearFocusMode, focusApplies, focusModeOn, setFocusMode } from '@/lib/focusMode';
import type { LinkState } from '@/station/link';

/**
 * SCRUM-1213 — the till's one top row: the rules behind it.
 *
 *  - the red count on the Settings button (station link, each printer fault,
 *    out of stock; low stock alone never counts);
 *  - who sees the Check-in board (managers and admins, not reception);
 *  - Focus mode: on for the selling screens only, cleared on lock and sign-out.
 */
const src = (rel: string) => readFileSync(path.resolve(import.meta.dirname, '..', 'src', rel), 'utf8');

describe('the attention count on the Settings button', () => {
  it('is zero when all is well', () => {
    expect(attentionCount({ linkNeedsAttention: false, printersNeedingAttention: 0, outOfStock: 0 })).toBe(0);
  });

  it('counts the station link once', () => {
    expect(attentionCount({ linkNeedsAttention: true, printersNeedingAttention: 0, outOfStock: 0 })).toBe(1);
  });

  it('counts each printer that needs attention', () => {
    expect(attentionCount({ linkNeedsAttention: false, printersNeedingAttention: 1, outOfStock: 0 })).toBe(1);
    expect(attentionCount({ linkNeedsAttention: false, printersNeedingAttention: 3, outOfStock: 0 })).toBe(3);
  });

  it('counts out of stock once, however many lines are out', () => {
    expect(attentionCount({ linkNeedsAttention: false, printersNeedingAttention: 0, outOfStock: 1 })).toBe(1);
    expect(attentionCount({ linkNeedsAttention: false, printersNeedingAttention: 0, outOfStock: 7 })).toBe(1);
  });

  it('adds the three together', () => {
    expect(attentionCount({ linkNeedsAttention: true, printersNeedingAttention: 2, outOfStock: 4 })).toBe(4);
  });

  it('never goes below zero on a bad printer reading', () => {
    expect(attentionCount({ linkNeedsAttention: false, printersNeedingAttention: -1, outOfStock: 0 })).toBe(0);
  });

  it('takes the station link as needing attention in every state but fine and unknown', () => {
    const states: Record<LinkState, boolean> = {
      till_cut_off: true,
      box_silent: true,
      box_alone: true,
      catching_up: true,
      fine: false,
      unknown: false,
    };
    for (const [state, expected] of Object.entries(states)) {
      expect(linkNeedsAttention(state as LinkState), state).toBe(expected);
    }
  });

  it('says the number in words and in the Settings button name', () => {
    expect(needAttentionWords(1)).toBe('1 needs attention');
    expect(needAttentionWords(3)).toBe('3 need attention');
    expect(settingsButtonName(0)).toBe('Settings');
    expect(settingsButtonName(1)).toBe('Settings, 1 needs attention');
    expect(settingsButtonName(2)).toBe('Settings, 2 need attention');
  });

  it('low stock stays out of the count: the header counts only the out-of-stock lines', () => {
    const header = src('components/shared/StationHeader.tsx');
    expect(header).toMatch(/attentionCount\(\{/);
    expect(header).toMatch(/const outOfStock = stockAlerts\.filter\(\(a\) => a\.status === 'out'\)\.length;/);
    expect(header).not.toMatch(/lowStock/);
  });
});

describe('who sees the Check-in board', () => {
  it('a manager does', () => {
    expect(seesCheckIn({ role: 'manager' })).toBe(true);
  });

  it('reception and other staff do not', () => {
    expect(seesCheckIn({ role: 'staff' })).toBe(false);
  });

  it('nobody signed in does not', () => {
    expect(seesCheckIn(null)).toBe(false);
    expect(seesCheckIn(undefined)).toBe(false);
  });

  it('the tablet tab, the phone tabs and the board page itself all ask it', () => {
    expect(src('components/shared/StationHeader.tsx')).toMatch(/seesCheckIn\(operator\)/);
    expect(src('components/mobile/MobileShell.tsx')).toMatch(/seesCheckIn\(operator\)/);
    expect(src('pages/DropOff.tsx')).toMatch(/<CheckInOnly>/);
    expect(src('components/dropoff/CheckInOnly.tsx')).toMatch(/navigate\('\/', \{ replace: true \}\)/);
  });
});

describe('Focus mode', () => {
  afterEach(() => clearFocusMode());

  it('starts off', () => {
    expect(focusModeOn()).toBe(false);
  });

  it('turns on and off', () => {
    setFocusMode(true);
    expect(focusModeOn()).toBe(true);
    setFocusMode(false);
    expect(focusModeOn()).toBe(false);
  });

  it('is cleared by clearFocusMode (lock and sign-out)', () => {
    setFocusMode(true);
    clearFocusMode();
    expect(focusModeOn()).toBe(false);
  });

  it('applies to Tickets, F&B and Shop only', () => {
    for (const surface of ['tickets', 'fnb', 'merch']) {
      expect(focusApplies(true, surface), surface).toBe(true);
      expect(focusApplies(false, surface), surface).toBe(false);
    }
    for (const surface of ['parties', 'dropoff', 'history', 'today', 'messages']) {
      expect(focusApplies(true, surface), surface).toBe(false);
    }
  });

  it('the account context clears it on lock and on sign-out', () => {
    expect(src('auth/OperatorContext.tsx')).toMatch(/if \(locked \|\| !operator\) clearFocusMode\(\);/);
  });
});
