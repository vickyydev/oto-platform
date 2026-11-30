import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '../../../apps/pos/test/support/hooks';
import {
  AccountPermissionsDialog, PERMISSION_ROLES, grantScope, permissionScopeOptions,
} from '../src/roles/AccountPermissionsDialog';
import { appsShown, INBOX_ACCESS_POINTER } from '../src/apps/AccountAppsDialog';
import { scopeWords } from '../src/roles/presentation';
import type { AdminApi } from '../src/api/admin-api';
import type { DirectoryDepartment } from '../src/api/roles';

vi.mock('react', async importOriginal => ({ ...await importOriginal<typeof import('react')>(), ...await import('../../../apps/pos/test/support/hooks') }));
vi.mock('../src/hooks/use-toast', () => ({ toast: vi.fn() }));

/**
 * SCRUM-1087 — the Console can place a person in the Inbox: the Permissions
 * drawer offers the Inbox roles and a department scope (live departments
 * only), and the Apps dialog no longer offers an Inbox link that opened onto
 * an empty Inbox.
 */

const OPERATOR = '018f0000-0000-7000-8000-0000000000a1';
const ACCOUNT = '018f0000-0000-7000-8000-0000000000b1';
const HKT = '018f0000-0000-7000-8000-0000000000c1';
const RECEPTION = '018f0000-0000-7000-8000-0000000000d1';
const RETIRED = '018f0000-0000-7000-8000-0000000000d2';
const BIRTHDAYS = '018f0000-0000-7000-8000-0000000000d3';
const me = { operatorId: OPERATOR, isPlatformAdmin: false };
const branches = [{ id: 'hkt-central', apiId: HKT, name: 'HKT Central' }];
const departments: DirectoryDepartment[] = [
  { id: RECEPTION, name: 'Reception', branch: { id: HKT, name: 'HKT Central' }, memberCount: 4, source: 'otoapp', externalId: 'zz-1', archivedAt: null },
  { id: RETIRED, name: 'reception', branch: { id: HKT, name: 'HKT Central' }, memberCount: 0, source: 'otoapp', externalId: 'zz-2', archivedAt: '2026-11-01T00:00:00.000Z' },
  { id: BIRTHDAYS, name: 'birthdays & events', branch: null, memberCount: 0, source: 'platform', externalId: null, archivedAt: null },
];

type Element = ReactElement<{ children?: ReactNode; onClick?: (event: { preventDefault: () => void }) => void;
  onChange?: (event: { target: { value: string } }) => void; value?: string; 'aria-label'?: string }>;
function elements(node: ReactNode): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement(node)) return [];
  const element = node as Element;
  return [element, ...elements(element.props.children)];
}
function text(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(text).join('');
  return isValidElement(node) ? text((node as Element).props.children) : '';
}
const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

describe('SCRUM-1087 — Inbox roles and department scopes in the Permissions drawer', () => {
  it('offers the three Inbox roles beside the system bundles', () => {
    expect(PERMISSION_ROLES).toEqual(expect.arrayContaining(['inbox_agent', 'inbox_manager', 'inbox_admin', 'reception', 'branch_manager']));
  });

  it('lists live departments with their park, hides retired ones, and keeps the park and operator choices', () => {
    const options = permissionScopeOptions(branches, departments, me);
    expect(options.map(o => o.label)).toEqual([
      'Branch — HKT Central',
      'Department — birthdays & events (all parks)',
      'Department — Reception (HKT Central)',
      'Operator-wide (all branches)',
    ]);
    expect(options.some(o => o.key === `department:${RETIRED}`)).toBe(false);
  });

  it('a department option grants at department scope', () => {
    expect(grantScope(`department:${RECEPTION}`, me)).toEqual({ scopeType: 'department', scopeId: RECEPTION });
    expect(grantScope(`branch:${HKT}`, me)).toEqual({ scopeType: 'branch', scopeId: HKT });
    expect(grantScope('operator', me)).toEqual({ scopeType: 'operator', scopeId: OPERATOR });
    expect(scopeWords('department', RECEPTION, branches, departments)).toBe('department: Reception (HKT Central)');
    expect(scopeWords('department', RETIRED, branches, [])).toBe(`department: ${RETIRED}`);
  });
});

describe('SCRUM-1087 — the drawer itself', () => {
  type Props = Parameters<typeof AccountPermissionsDialog>[0];
  let get: ReturnType<typeof vi.fn>, post: ReturnType<typeof vi.fn>;
  let mounted: ReturnType<typeof renderHook<Props, ReactElement>> | undefined;
  beforeEach(() => {
    get = vi.fn(async (path: string) => {
      if (path === '/departments') return { departments };
      if (path.startsWith('/roles/preview')) return { accountId: ACCOUNT, operation: 'grant', added: [], removed: [], unchanged: [], before: [], after: [] };
      if (path.endsWith('/permissions')) return { assignments: [], effective: [] };
      throw new Error(`unexpected read ${path}`);
    });
    post = vi.fn(async () => ({ id: '018f0000-0000-7000-8000-0000000000e1' }));
  });
  afterEach(() => { mounted?.unmount(); mounted = undefined; });

  it('reads the departments on opening, and saves an inbox_agent grant at the chosen department', async () => {
    const api = { get, post, put: vi.fn(), patch: vi.fn(), delete: vi.fn() } as unknown as AdminApi;
    const props: Props = { account: { id: ACCOUNT, phone: 'ZZ TEST', employee: null }, api, branches, me, canAssign: true,
      onClose: vi.fn() };
    mounted = renderHook<Props, ReactElement>(AccountPermissionsDialog, props);
    await flush();
    expect(get).toHaveBeenCalledWith('/departments');
    const select = (label: string) => elements(mounted!.result.current).find(e => e.type === 'select' && e.props['aria-label'] === label)!;
    const options = (label: string) => elements(select(label).props.children).filter(e => e.type === 'option').map(e => text(e.props.children));
    expect(options('Role')).toEqual(expect.arrayContaining(['inbox_agent', 'inbox_manager', 'inbox_admin']));
    expect(options('Scope')).toContain('Department — Reception (HKT Central)');
    expect(options('Scope').filter(o => o.startsWith('Department —'))).toHaveLength(2);

    select('Role').props.onChange!({ target: { value: 'inbox_agent' } });
    select('Scope').props.onChange!({ target: { value: `department:${RECEPTION}` } });
    const button = (name: string) => elements(mounted!.result.current).find(e => e.props.onClick && text(e.props.children) === name)!;
    button('Add').props.onClick!({ preventDefault: () => undefined });
    await flush();
    expect(get.mock.calls.some(([path]) => String(path).startsWith('/roles/preview?') && String(path).includes('scopeType=department')
      && String(path).includes(`scopeId=${RECEPTION}`))).toBe(true);
    button('Save role change').props.onClick!({ preventDefault: () => undefined });
    await flush();
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0]![0]).toBe(`/accounts/${ACCOUNT}/role-assignments`);
    expect(post.mock.calls[0]![1]).toEqual({ roleName: 'inbox_agent', scopeType: 'department', scopeId: RECEPTION });
  });
});

describe('SCRUM-1087 — the Apps dialog no longer gives an empty Inbox', () => {
  it('draws no Inbox row unless the account already has an Inbox link, and points to Permissions', () => {
    expect(appsShown([])).not.toContain('inbox');
    expect(appsShown([{ app: 'oto_app' }])).toEqual(expect.arrayContaining(['pos', 'console', 'oto_app']));
    expect(appsShown([{ app: 'inbox' }])).toContain('inbox');
    expect(INBOX_ACCESS_POINTER).toMatch(/Permissions/);
  });
});
