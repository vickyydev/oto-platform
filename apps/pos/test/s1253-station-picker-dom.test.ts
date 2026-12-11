// @vitest-environment jsdom
import * as React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { StationPicker } from '@/components/station/StationPicker';
import { useStation } from '@/station/StationContext';
import { useOperator } from '@/auth/OperatorContext';

vi.mock('@/auth/OperatorContext', () => ({ useOperator: vi.fn() }));
vi.mock('@/station/StationContext', () => ({ useStation: vi.fn() }));
vi.mock('@/components/station/StationShell', () => ({ StationShell: ({ children }: React.PropsWithChildren) => children }));
vi.mock('@/components/ui/scroll-area', () => ({ ScrollArea: ({ children }: React.PropsWithChildren) => children }));
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }));
vi.mock('wouter', () => ({ useLocation: () => ['/', vi.fn()] }));

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const pick = vi.fn().mockResolvedValue(undefined);
const since = '2026-12-11T08:00:00.000Z';
beforeEach(() => {
  vi.stubGlobal('React', React);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  pick.mockClear();
  vi.mocked(useStation).mockReturnValue({ stations: [{ id: 'counter', name: 'ZZ TEST counter', kind: 'till',
    boxId: null, inUse: { name: 'ZZ TEST holder', since, lastSeenAt: since, mine: false } }],
    pick, reload: vi.fn() } as unknown as ReturnType<typeof useStation>);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

function button(text: string) {
  const found = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes(text));
  if (!found) throw new Error(`Missing button ${text}`);
  return found;
}

it('submits a manager takeover only after confirming the named holder', async () => {
  vi.mocked(useOperator).mockReturnValue({ can: (p: string) => p === 'pos:station:takeover' } as unknown as ReturnType<typeof useOperator>);
  act(() => root.render(React.createElement(StationPicker)));
  act(() => button('ZZ TEST counter').click());
  const dialog = document.querySelector('[role="alertdialog"]');
  expect(dialog?.textContent).toContain('ZZ TEST holder will have to pick another station.');
  expect(pick).not.toHaveBeenCalled();
  await act(async () => {
    [...dialog!.querySelectorAll('button')].find((b) => b.textContent === 'Take over this till')!.click();
  });
  expect(pick).toHaveBeenCalledWith('counter', undefined, { expectedSince: since });
});

it('sends an ordinary pick for a staff login, with no takeover choice', async () => {
  vi.mocked(useOperator).mockReturnValue({ can: () => false } as unknown as ReturnType<typeof useOperator>);
  act(() => root.render(React.createElement(StationPicker)));
  expect(host.textContent).not.toContain('Take over this till');
  await act(async () => { button('ZZ TEST counter').click(); });
  expect(pick).toHaveBeenCalledWith('counter');
});
