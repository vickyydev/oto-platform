// @vitest-environment jsdom
/**
 * SCRUM-1203 — THE TILL REMEMBERS ITS LOOK; THE CUSTOMER SCREEN STARTS LIGHT.
 *
 * Reported at the counter: a theme chosen on one screen of the till was not
 * the one on the next. The staff look lived in page memory and on the
 * signed-in account only, so every page load began light until `/me` answered,
 * and every sign-in, unlock and resume put back whatever the account held
 * (the device's own scheme for an account that never saved one, or an older
 * value when the write had not landed). The device now keeps the choice: it
 * is painted before the first frame, and it stands at every sign-in.
 *
 * Every staff screen of the till (the till, the food station, the shop,
 * History, Today, Events, the mobile shell, the full-screen party flows and
 * every portaled dialog) paints from the document root that one controller
 * owns, so the last block pins that nothing else writes a look there.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { runInNewContext } from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ThemePreference } from '@oto/shared/ui-preferences';

const put = vi.fn(async (..._args: unknown[]) => ({ preferences: { theme: 'dark', language: 'en' } }));
vi.mock('@/api/client', () => ({
  api: { put: (...args: unknown[]) => put(...args), get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
  idemKey: () => 'k',
  ApiError: class extends Error {},
}));

const KEY = 'oto.pos.staffTheme';
const here = import.meta.dirname;
const src = path.resolve(here, '..', 'src');

function fakeRoot() {
  const classes = new Set<string>();
  return {
    classes,
    classList: {
      toggle(token: string, force?: boolean) {
        if (force) classes.add(token);
        else classes.delete(token);
        return Boolean(force);
      },
    },
  };
}

function fakeDevice(initial: ThemePreference | null = null) {
  let value = initial;
  return { read: () => value, write: (next: ThemePreference) => { value = next; }, peek: () => value };
}

/** One page load of the till on this device. */
async function pageLoad(device: ReturnType<typeof fakeDevice>, systemDark = false) {
  const { createStaffTheme } = await import('@/lib/themePref');
  const { preferencesApi } = await import('@/api/platform');
  const root = fakeRoot();
  let n = 0;
  const controller = createStaffTheme({
    root: () => root,
    colorScheme: () => ({ matches: systemDark }),
    write: (body, key) => preferencesApi.put(body, key),
    newKey: () => `key-${++n}`,
    device,
  });
  return { controller, root, look: () => (root.classes.has('dark') ? 'dark' : root.classes.has('light') ? 'light' : 'none') };
}

beforeEach(() => {
  put.mockClear();
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
  document.documentElement.className = '';
});
afterEach(() => { vi.resetModules(); });

describe('the staff look stays the one chosen (SCRUM-1203)', () => {
  it('the owner’s case: dark chosen on one screen is the look after a reload, an unlock, a sign-out and the next sign-in', async () => {
    const device = fakeDevice();
    const first = await pageLoad(device);
    first.controller.adopt({ theme: 'system' }); // an account that never saved a choice, on a light device
    expect(first.look()).toBe('light');
    first.controller.set('dark');
    expect(first.look()).toBe('dark');
    expect(device.peek()).toBe('dark');
    expect(put).toHaveBeenCalledWith('/me/preferences', { theme: 'dark' }, { idempotencyKey: 'key-1' });

    // A reload: dark from the first paint, before anybody is known.
    const second = await pageLoad(device);
    expect(second.look()).toBe('dark');
    // The resume reads an account whose write had not landed: the device's choice stands.
    second.controller.adopt({ theme: 'light' });
    expect(second.look()).toBe('dark');
    // Lock and unlock re-read /me the same way.
    second.controller.adopt({ theme: 'system' });
    expect(second.look()).toBe('dark');
    // Sign-out keeps the look on the lock screen, and a reload there too.
    second.controller.release();
    expect(second.look()).toBe('dark');
    const third = await pageLoad(device);
    expect(third.look()).toBe('dark');
    // The next person signs in: the till keeps its look.
    third.controller.adopt({ theme: 'light' });
    expect(third.look()).toBe('dark');
    // And a press still reaches that person's account for the other apps.
    put.mockClear();
    third.controller.set('light');
    expect(third.look()).toBe('light');
    expect(device.peek()).toBe('light');
    expect(put).toHaveBeenCalledWith('/me/preferences', { theme: 'light' }, { idempotencyKey: 'key-1' });
  });

  it("a device with no choice yet takes the account's at sign-in and keeps it", async () => {
    const device = fakeDevice();
    const first = await pageLoad(device);
    expect(first.look()).toBe('light');
    first.controller.adopt({ theme: 'dark' });
    expect(first.look()).toBe('dark');
    expect(device.peek()).toBe('dark');
    expect(put).not.toHaveBeenCalled();
    const second = await pageLoad(device);
    expect(second.look()).toBe('dark');
  });

  it("'system' is kept as 'system' and painted from the device's scheme", async () => {
    const device = fakeDevice('system');
    const page = await pageLoad(device, true);
    expect(page.controller.preference()).toBe('system');
    expect(page.look()).toBe('dark');
  });

  it('an api without preferences changes nothing and keeps nothing', async () => {
    const device = fakeDevice();
    const page = await pageLoad(device);
    page.controller.adopt(null);
    expect(page.look()).toBe('light');
    expect(device.peek()).toBeNull();
  });
});

describe('the device store and the real controller', () => {
  it('keeps one key, and a reload of the till paints it on the document root from the start', async () => {
    window.localStorage.setItem(KEY, 'dark');
    const { staffThemeController } = await import('@/lib/themePref');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.classList.contains('light')).toBe(false);
    staffThemeController.adopt({ theme: 'light' });
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    staffThemeController.set('light');
    expect(window.localStorage.getItem(KEY)).toBe('light');
    vi.resetModules();
    document.documentElement.className = '';
    await import('@/lib/themePref');
    expect(document.documentElement.classList.contains('light')).toBe(true);
  });

  it('ignores a value that is not a look', async () => {
    window.localStorage.setItem(KEY, 'blue');
    const { deviceStaffTheme } = await import('@/lib/themePref');
    expect(deviceStaffTheme.read()).toBeNull();
  });

  it('is never read or written on the customer pages the same bundle serves', async () => {
    window.localStorage.setItem(KEY, 'dark');
    for (const page of ['/display', '/display/', '/kiosk']) {
      vi.resetModules();
      document.documentElement.className = '';
      window.history.replaceState(null, '', page);
      const { deviceStaffTheme } = await import('@/lib/themePref');
      expect(document.documentElement.classList.contains('dark')).toBe(false);
      expect(deviceStaffTheme.read()).toBeNull();
      deviceStaffTheme.write('light');
      expect(window.localStorage.getItem(KEY)).toBe('dark');
    }
  });

  it('a till whose storage refuses still works for the page', async () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    try {
      const { staffThemeController, deviceStaffTheme } = await import('@/lib/themePref');
      expect(deviceStaffTheme.read()).toBeNull();
      expect(() => staffThemeController.set('dark')).not.toThrow();
      expect(document.documentElement.classList.contains('dark')).toBe(true);
    } finally {
      getItem.mockRestore();
      setItem.mockRestore();
    }
  });
});

describe('the look before the first frame (index.html)', () => {
  const html = readFileSync(path.resolve(here, '..', 'index.html'), 'utf8');
  const script = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1] ?? '';

  function firstFrame(pathname: string, stored: string | null, systemDark = false) {
    const root = fakeRoot();
    runInNewContext(script, {
      location: { pathname },
      localStorage: { getItem: (key: string) => (key === KEY ? stored : null) },
      window: { matchMedia: () => ({ matches: systemDark }) },
      document: { documentElement: root },
    });
    return [...root.classes].sort().join(' ');
  }

  it('reads the same key as the app', () => {
    expect(script).toContain(`'${KEY}'`);
  });

  it('paints the stored look on the staff screens', () => {
    expect(firstFrame('/', 'dark')).toBe('dark');
    expect(firstFrame('/history', 'light')).toBe('light');
    expect(firstFrame('/parties', 'system', true)).toBe('dark');
    expect(firstFrame('/', null)).toBe('');
    expect(firstFrame('/', 'blue')).toBe('');
  });

  it('leaves the customer pages alone', () => {
    expect(firstFrame('/display', 'dark')).toBe('');
    expect(firstFrame('/kiosk', 'dark')).toBe('');
  });
});

describe('the customer screen starts light (SCRUM-1203)', () => {
  it("the till's customer half is light with the staff screens set to dark", async () => {
    window.localStorage.setItem(KEY, 'dark');
    const { staffThemeController } = await import('@/lib/themePref');
    const { customerDisplayTheme } = await import('@/lib/displayTheme');
    expect(staffThemeController.resolved()).toBe('dark');
    expect(customerDisplayTheme.get()).toBe('light');
    // A paired display the box never told is taken as light.
    customerDisplayTheme.adopt('light');
    expect(customerDisplayTheme.get()).toBe('light');
  });

  it('every customer half on a staff screen draws from the display theme, not the staff one', () => {
    const halves = ['pages/Till.tsx', 'pages/OrderStation.tsx', 'pages/MerchStation.tsx',
      'components/parties/PartyBalanceModal.tsx', 'components/parties/PartyFnbModal.tsx', 'components/parties/PartyTicketModal.tsx'];
    for (const file of halves) {
      const text = readFileSync(path.join(src, file), 'utf8');
      expect(text, file).toContain("${customerTheme === 'dark' ? 'dark' : 'light'}");
      expect(text, file).toContain('useCustomerTheme()');
    }
  });
});

describe('one look for every staff screen', () => {
  function files(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const full = path.join(dir, name);
      return statSync(full).isDirectory() ? files(full) : /\.tsx?$/.test(name) ? [full] : [];
    });
  }
  const all = files(src).map((file) => ({ file: path.relative(src, file).replace(/\\/g, '/'), text: readFileSync(file, 'utf8') }));

  it('the staff screens are all under the one shell that starts the controller', () => {
    const app = readFileSync(path.join(src, 'App.tsx'), 'utf8');
    expect(app).toContain('useEffect(() => staffThemeController.start(), []);');
    for (const surface of ['Till', 'OrderStation', 'MerchStation', 'History', 'Today', 'Events', 'MobileShell', 'Book']) {
      expect(app, surface).toMatch(new RegExp(`\\b${surface}\\b`));
    }
  });

  it('nothing else paints a look on the document root or keeps a staff look of its own', () => {
    const writers = all.filter(({ file, text }) => file !== 'lib/themePref.ts' && (
      /documentElement\.classList\.(add|remove|toggle)\(\s*['"](dark|light)['"]/.test(text)
      || /documentElement\.className\s*=/.test(text)
      || /createThemeController\(|createStaffTheme\(/.test(text)
      || /<ThemeProvider\b/.test(text)
    ));
    expect(writers.map(({ file }) => file)).toEqual([]);
  });

  it('no screen keeps a theme in browser storage under a key of its own', () => {
    const keys = all.flatMap(({ file, text }) =>
      [...text.matchAll(/['"](oto\.[\w.]*theme[\w.]*)['"]/gi)].map((match) => `${file}: ${match[1]}`));
    expect(keys.sort()).toEqual(['api/display.ts: oto.display.theme', 'lib/themePref.ts: oto.pos.staffTheme']);
  });
});
