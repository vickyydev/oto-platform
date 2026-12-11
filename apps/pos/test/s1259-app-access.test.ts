// @vitest-environment jsdom
import * as React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mayOpenAtPark, type ScopedGrant } from '@oto/shared/permissions';
import { MessagingPanel } from '@/components/shared/MessagingPanel';
import { PosMessagesView } from '@/pages/Messages';
import { inboxApi } from '@/api/inbox';
import { posMessagesApi } from '@/api/posMessages';

const grants = new Set<string>();
vi.mock('@/auth/OperatorContext', () => ({ useOperator: () => ({ operator: { id: 'actor' },
  can: (permission: string, branchId: string) => branchId === 'park' && grants.has(permission) }) }));
vi.mock('@/branch/BranchContext', () => ({ useBranch: () => ({ branch: { id: 'park', apiId: 'park' } }) }));
vi.mock('@/hooks/useInboxAttention', () => ({ useInboxAttention: () => 0 }));
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.stubGlobal('React', React);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  grants.clear();
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.querySelector('#root')!);
});
afterEach(() => { act(() => root.unmount()); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('withholds a handoff granted only in another park and allows an operator or department app door', () => {
  const rows: ScopedGrant[] = [{ permission: 'app:console:access', scopeType: 'branch', scopeId: 'other' }];
  expect(mayOpenAtPark(rows, 'app:console:access', 'operator', 'park')).toBe(false);
  expect(mayOpenAtPark(rows, 'app:console:access', 'operator', 'other')).toBe(true);
  rows[0] = { ...rows[0]!, scopeType: 'record' };
  expect(mayOpenAtPark(rows, 'app:console:access', 'operator', 'park')).toBe(false);
  rows[0] = { ...rows[0]!, scopeType: 'department' };
  expect(mayOpenAtPark(rows, 'app:console:access', 'operator', 'park')).toBe(true);
  rows[0] = { ...rows[0]!, scopeType: 'operator', scopeId: 'other' };
  expect(mayOpenAtPark(rows, 'app:console:access', 'operator', 'park')).toBe(false);
  rows[0] = { ...rows[0]!, scopeId: null };
  expect(mayOpenAtPark(rows, 'app:console:access', 'operator', 'park')).toBe(true);
});

it('explains a missing conversation grant without resolving it, then resolves after the grant', async () => {
  const resolve = vi.spyOn(inboxApi, 'resolve').mockResolvedValue('thread');
  const show = () => act(async () => root.render(React.createElement(MessagingPanel, { open: true, context: {
    kind: 'party', branchId: 'park', recordId: 'party', name: 'ZZ TEST',
  }, onOpenChange: () => undefined })));
  grants.add('app:inbox:access'); grants.add('pos:event:read'); grants.add('inbox:conversation:read');
  await show();
  expect(document.body.textContent).toContain('Ask an administrator');
  expect(resolve).not.toHaveBeenCalled();
  grants.add('inbox:conversation:reply');
  await show();
  expect(resolve).toHaveBeenCalledExactlyOnceWith({ kind: 'party', branchId: 'park', recordId: 'party' });
  expect(document.body.textContent).toContain('Open conversation in Inbox');
});

it('offers no Inbox handoff or automatic till-message list to an account without access', async () => {
  const list = vi.spyOn(posMessagesApi, 'list').mockResolvedValue({ messages: [], nextCursor: null });
  const handoff = vi.spyOn(inboxApi, 'handoff');
  const show = () => act(async () => root.render(React.createElement(PosMessagesView)));
  await show();
  expect(document.body.textContent).toContain('Ask an administrator');
  expect(document.querySelector('[aria-label="Open Inbox"]')).toBeNull();
  expect(list).not.toHaveBeenCalled();
  expect(handoff).not.toHaveBeenCalled();
  grants.add('app:inbox:access');
  await show();
  expect(document.querySelector('[aria-label="Open Inbox"]')).toBeTruthy();
  expect(list).not.toHaveBeenCalled();
  expect(handoff).not.toHaveBeenCalled();
});
