import * as React from 'react';
import { createElement } from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StepAwaitCustomer } from '@/components/till/StepAwaitCustomer';
import { StepIdentify } from '@/components/till/StepIdentify';

/**
 * SCRUM-1203 — THE CUSTOMER'S HALF IS NEVER DRAWN ON THE STAFF SCREEN BY ITSELF.
 *
 * Every staff surface (the till, the food station, the shop and the party
 * windows) draws the customer's screen as a half beside its own only when the
 * one shared switch is on. The switch starts hidden on every load; a staff
 * press of "Show customer display" turns it on for every surface until
 * "Hide customer display" is pressed or the page loads again. A band scan,
 * F&B or Shop, a separate display that cannot take the flow, a display error
 * and a payment step never turn it on.
 *
 * Where the till waits for the customer to do something on their screen and
 * no separate display can take that step, the staff screen offers the press
 * right there, saying why.
 */

const src = (file: string) => readFileSync(path.resolve(import.meta.dirname, '../src', file), 'utf8');

const surfaces = [
  'pages/Till.tsx',
  'pages/OrderStation.tsx',
  'pages/MerchStation.tsx',
  'components/parties/AddAttendeeModal.tsx',
  'components/parties/PartyBalanceModal.tsx',
  'components/parties/PartyFnbModal.tsx',
  'components/parties/PartySettleModal.tsx',
  'components/parties/PartyTicketModal.tsx',
];

describe('the shared switch', () => {
  beforeEach(() => vi.resetModules());

  it('starts hidden, and a press on one surface shows the half on every surface', async () => {
    vi.doMock('react', () => ({
      useCallback: <T>(fn: T) => fn,
      useSyncExternalStore: (subscribe: (l: () => void) => () => void, get: () => boolean) => {
        subscribe(() => undefined);
        return get();
      },
    }));
    const { useCustomerDisplayPref } = await import('@/lib/customerDisplayPref');
    const [tillShown, setFromTill] = useCustomerDisplayPref();
    const [foodShown] = useCustomerDisplayPref();
    expect(tillShown).toBe(false);
    expect(foodShown).toBe(false);

    // Staff press "Show customer display" on the till.
    setFromTill((v) => !v);
    const [shopShown, setFromShop] = useCustomerDisplayPref();
    const [foodAfter] = useCustomerDisplayPref();
    expect(shopShown).toBe(true);
    expect(foodAfter).toBe(true);

    // Staff press "Hide customer display" on the shop.
    setFromShop((v) => !v);
    expect(useCustomerDisplayPref()[0]).toBe(false);
    vi.doUnmock('react');
  });

  it('starts hidden again on a fresh load', async () => {
    vi.doMock('react', () => ({
      useCallback: <T>(fn: T) => fn,
      useSyncExternalStore: (_subscribe: unknown, get: () => boolean) => get(),
    }));
    const first = await import('@/lib/customerDisplayPref');
    first.useCustomerDisplayPref()[1](true);
    expect(first.useCustomerDisplayPref()[0]).toBe(true);
    vi.resetModules();
    const reloaded = await import('@/lib/customerDisplayPref');
    expect(reloaded.useCustomerDisplayPref()[0]).toBe(false);
    vi.doUnmock('react');
  });

  it('keeps no browser storage', () => {
    const pref = src('lib/customerDisplayPref.ts');
    expect(pref).toContain('let showCustomerDisplay = false;');
    expect(pref).not.toMatch(/localStorage|sessionStorage|indexedDB/);
  });
});

describe('every staff surface', () => {
  it('draws the half only when the switch is on, in all four display cases', () => {
    // Till, F&B and Shop: the half needs the switch AND (no display, or it cannot take the
    // flow, or it has an error). With the switch off, none of the four cases draws it.
    expect(src('pages/Till.tsx')).toContain(
      'const inlineDisplay = showCustomerDisplay && (!linkedDisplay.connected.length || !linkedDisplay.supported || !!linkedDisplay.error);');
    expect(src('pages/OrderStation.tsx')).toContain(
      'const inlineDisplay = showCustomerDisplay && (!separateDisplay.connected.length || !separateDisplay.supported || !!separateDisplay.error);');
    expect(src('pages/MerchStation.tsx')).toContain(
      'const inlineDisplay = !mobile && showCustomerDisplay && (!separateDisplay.connected.length || !separateDisplay.supported || !!separateDisplay.error);');
    for (const file of ['pages/OrderStation.tsx', 'pages/MerchStation.tsx']) {
      const page = src(file);
      expect(page).toMatch(/\{inlineDisplay && \(\s*<div className=\{`w-1\/2/);
      // Nothing else draws a customer half on these pages.
      expect(page.match(/w-1\/2 h-full min-w-0/g)).toHaveLength(1);
    }
    for (const file of surfaces.filter((f) => f.startsWith('components/parties/'))) {
      expect(src(file)).toMatch(/\{showCustomerDisplay && /);
    }
  });

  it('turns the switch on only from a staff press', () => {
    // SCRUM-1213 — on Tickets, F&B and Shop the Show/Hide is the top row's
    // Customer screen button (and its twin in Settings → Display): the page
    // hands the header its toggle, and the header calls it only from a press.
    const selling = ['pages/Till.tsx', 'pages/OrderStation.tsx', 'pages/MerchStation.tsx'];
    for (const file of surfaces) {
      const page = src(file);
      const calls = page.split('\n').filter((line) => line.includes('setShowCustomerDisplay('));
      expect(calls.length).toBeGreaterThan(0);
      for (const line of calls) {
        if (line.includes('onEnterNumber:')) {
          expect(file).toBe('pages/Till.tsx');
          expect(line.trim()).toBe('{...(!inlineDisplay ? { onEnterNumber: () => setShowCustomerDisplay(true) } : {})}');
          expect(src('components/shared/CustomerDisplayNotice.tsx')).toContain(
            '{numberStep && onEnterNumber && <Button variant="link" onClick={onEnterNumber}>Enter number here</Button>}');
          continue;
        }
        // A Show/Hide button's onClick, the header's toggle, or the waiting step's own Show button.
        expect(line).toMatch(/onClick=\{\(\) => setShowCustomerDisplay\(\(?v\)? => !v\)\}|onToggle: \(\) => setShowCustomerDisplay\(\(?v\)? => !v\)|\? \(\) => setShowCustomerDisplay\(true\) : undefined\}|onClick=\{\(\) => setShowCustomerDisplay\(true\)\}><Monitor className="w-4 h-4" \/>Show customer display<\/Button>/);
      }
      if (selling.includes(file)) expect(page).toMatch(/onToggle: \(\) => setShowCustomerDisplay\(\(?v\)? => !v\)/);
      else expect(page).toContain("{showCustomerDisplay ? 'Hide' : 'Show'} customer display");
    }
    const header = src('components/shared/StationHeader.tsx');
    expect(header).toContain("aria-label={control.shown ? 'Hide customer display' : 'Show customer display'}");
    expect(header).toContain('onClick={control.onToggle}');
    expect(src('components/shared/SettingsWindow.tsx')).toContain("{customerScreen.shown ? 'Hide' : 'Show'} customer display");
  });
});

describe('a till with no separate display that can take the step', () => {
  beforeEach(() => vi.stubGlobal('React', React));
  afterEach(() => vi.unstubAllGlobals());

  it('offers the customer screen at the customer details step (SCRUM-1236: the membership check uses the top row\'s button)', () => {
    const till = src('pages/Till.tsx');
    const offer = '!showCustomerDisplay && (!linkedDisplay.connected.length || !linkedDisplay.supported || !!linkedDisplay.error)\n                ? () => setShowCustomerDisplay(true) : undefined}';
    expect(till).toContain(`onShowCustomerScreen={${offer}`);
    expect(till).toMatch(/<StepAwaitCustomer[\s\S]*?onShowCustomerScreen=\{!showCustomerDisplay && \(!linkedDisplay\.connected\.length \|\| !linkedDisplay\.supported \|\| !!linkedDisplay\.error\)/);
    expect(till.split(offer)).toHaveLength(2);
  });

  it('offers the customer screen on the family form and the saved children review, saying why', () => {
    const till = src('pages/Till.tsx');
    expect(till).toContain('const customerScreenOffer = !showCustomerDisplay && (!linkedDisplay.connected.length || !linkedDisplay.supported || !!linkedDisplay.error)');
    expect(till).toMatch(/const customerScreenOffer = [\s\S]{0,400}The customer needs their screen for this step\.[\s\S]{0,200}Show customer display/);
    // Step 7 (the family form) and step 8 (the saved children review) each draw it.
    const step8 = till.slice(till.indexOf('{step === 8 && tier && ('), till.indexOf('{step === 7 && tier && ('));
    expect(step8).toContain('{customerScreenOffer && <div className="mx-6 mt-3">{customerScreenOffer}</div>}');
    const step7 = till.slice(till.indexOf('{step === 7 && tier && ('), till.indexOf('{step === 7 && tier && (') + 1500);
    expect(step7).toContain('{customerScreenOffer && <div className="mb-3">{customerScreenOffer}</div>}');
  });

  it('says why on the customer details step, and stays quiet when the display takes it', () => {
    const offered = renderToStaticMarkup(createElement(StepAwaitCustomer, {
      phone: '', nickname: '', onBack: () => undefined, onShowCustomerScreen: () => undefined,
    }));
    expect(offered).toContain('The customer needs their screen for this step.');
    expect(offered).toContain('Show customer display');
    const quiet = renderToStaticMarkup(createElement(StepAwaitCustomer, {
      phone: '', nickname: '', onBack: () => undefined,
    }));
    expect(quiet).not.toContain('The customer needs their screen for this step.');
    expect(quiet).not.toContain('Show customer display');
  });

  it('SCRUM-1236: the membership check has no button of its own (the top row\'s Customer screen button opens the half)', () => {
    const html = renderToStaticMarkup(createElement(StepIdentify, { phone: '', nickname: '', member: null }));
    expect(html).not.toContain('Show customer screen to enter the phone');
  });
});
