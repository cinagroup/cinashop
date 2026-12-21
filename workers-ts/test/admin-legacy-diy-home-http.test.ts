import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { homeComponents } from '@/controllers/api/v1/AdminLegacyDiyHomeController';
import type { Env } from '@/env';
import { systemAdmin, systemDise as page, systemLog, systemMenus, systemRole } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { DiyHomeCompatibilityService } from '@/services/content/DiyHomeCompatibilityService';
import { V2PublicCompatibilityService } from '@/services/content/V2PublicCompatibilityService';
import { PublicCatalogService } from '@/services/product/PublicCatalogService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { open } = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: open,
}));
const base = '/adminapi/diy/set_status/';
const grant = 'diy_home.manage', manage = 'dise.manage', author = grant + ',' + manage;
const division = author + ',config.view', merchant = author + ',order.view', menu = '8822';
const denied = [division, merchant, menu, manage, grant, grant + ',dise.view', manage + ',diy_draft.view', manage + ',' + menu, manage + ',8823'];
const command = { status: 1, expected_version: 'draft-2', current_id: 1, current_version: 'home-1', request_id: crypto.randomUUID() };
const env = { CONFIG_KV: { get: async () => '0' } } as unknown as Env;
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const pages = () => f.db.select().from(page).orderBy(page.id);
const logs = () => f.db.select().from(systemLog);
const snapshot = async () => ({ pages: await pages(), logs: await logs() });
let initial: Awaited<ReturnType<typeof pages>>;

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No network'));
  const bundle = await build({ stdin: { resolveDir: resolve(import.meta.dirname, '../../view/admin-ts/src'),
    contents: "export * from './utils/diyPresentationEditor';" }, bundle: true, write: false, format: 'esm', platform: 'browser' });
  const editor: typeof import('../../view/admin-ts/src/utils/diyPresentationEditor') =
    await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));
  f = await adminLegacyHttp([page, systemLog], [author, ...denied]);
  open.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 7 }).where(eq(systemAdmin.id, 8101));
  await f.db.update(systemAdmin).set({ relationId: 7 }).where(eq(systemAdmin.id, 8102));
  const apiMenu = { access: 1, authType: 2, type: 1, methods: 'PUT', apiUrl: base + ':id' };
  await f.db.insert(systemMenus).values([{ ...apiMenu, id: 8822 }, { ...apiMenu, id: 8823, uniqueAuth: grant }]);
  await f.db.insert(page).values([1, 2, 3, 4].map(id => {
    const heading = editor.newPresentationBlock('titles', id);
    heading.titleConfig = { value: '精选' + id };
    return { id, name: '页面' + id, title: 'PRIVATE-' + id, templateName: id === 1 ? 'default' : '',
      type: id === 4 ? 2 : 1, status: id === 1 || id === 4 ? 1 : 0, isDiy: 1, updateTime: 10,
      version: id === 1 ? 'home-1' : 'draft-' + id, value: JSON.stringify([heading, { name: 'pageFoot', timestamp: 10 + id }]) };
  }));
  initial = await pages();
}, 30000);
beforeEach(async () => {
  open.mockClear(); f.session.close.mockClear();
  await f.db.delete(systemLog);
  await f.db.delete(page);
  await f.db.insert(page).values(initial);
});
afterEach(() => {
  expect(f.session.close).toHaveBeenCalledTimes(open.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

async function put(id: number | string = 2, data: unknown = command, role: string | null = author, headers?: Record<string, string>) {
  const r = await f.request(base + id, role, 'PUT', typeof data === 'string' ? data : JSON.stringify(data), headers);
  expect(r.headers.get('cache-control')).toBe('private, no-store');
  const result = await r.json<{ status: number; data: { id: number; version: string; previous_id: number;
    previous_version: string; request_id: string; replayed: boolean; update_time: number } }>();
  if (result.status !== 200) expect(result.data).toBeNull();
  if (result.status === 409) expect(r.status).toBe(409);
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|精选|pageFoot|system_dise|system_log|SQL|home-1|draft-2/i);
  return result;
}

it('checks the renderer list and requires the exact action plus management, independently of numeric menu inference', async () => {
  const client = readFileSync(resolve(import.meta.dirname, '../../view/uniapp-ts/src/api/diy.ts'), 'utf8');
  const names = client.split('export const DIY_COMPONENT_NAMES = [')[1].split('] as const')[0];
  expect([...homeComponents]).toEqual([...names.matchAll(/"(\w+)"/gu)].map(match => match[1]));
  for (const suffix of [':id', '2']) {
    expect(requiredAdminPermission('PUT', base + suffix)).toBe(grant);
    for (const verb of ['GET', 'HEAD', 'POST', 'DELETE']) expect(requiredAdminPermission(verb, base + suffix)).toBeNull();
  }
  const permissions = new AdminPermissionService(f.session.container);
  expect(await permissions.resolveRulePermissionKeys('8823')).toEqual([]);
  const keys = await permissions.resolveRulePermissionKeys(menu);
  expect(keys).toContain(manage);
  expect(keys).not.toContain(grant);
  for (const role of [null, 'customer', ...denied]) {
    const expected = role === null ? ApiErrorCode.ERR_LOGIN :
      role === 'customer' || role === merchant ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
    expect((await put(2, command, role)).status, String(role)).toBe(expected);
  }
  expect((await f.request('/api/admin/diy/set_status/2', author, 'PUT', JSON.stringify(command))).status).toBe(404);
  expect(await snapshot()).toEqual({ pages: initial, logs: [] });
});

it('accepts only an explicit activation with two version checks and a unique request id', async () => {
  for (const id of ['0', '-2', '02', '%32', '2147483648', '2?status=1']) expect((await put(id)).status, id).toBe(400);
  for (const bad of ['', '[]', '{}', 'null', '{"status":1,' + JSON.stringify(command).slice(1),
    { status: 1 }, { ...command, extra: 0 }, { ...command, current_id: '1' }, { ...command, current_id: 0 },
    { ...command, current_id: 2 }, { ...command, current_version: '' }, { ...command, expected_version: ' ' },
    { ...command, request_id: 'id' }, ...[true, 0, '1', null, 2].map(status => ({ ...command, status }))])
    expect((await put(2, bad)).status, JSON.stringify(bad)).toBe(400);
  for (const [k, v] of Object.entries({ 'content-type': 'text/plain', 'content-encoding': 'gzip', 'content-length': '4097' }))
    expect((await put(2, command, author, { [k]: v })).status).toBe(400);
  for (const patch of [{ expected_version: 'other' }, { current_version: 'other' }, { current_id: 3 },
    { current_id: 0, current_version: '' }]) expect((await put(2, { ...command, ...patch })).status).toBe(409);
  expect((await put(999)).status).toBe(404);
  expect(await snapshot()).toEqual({ pages: initial, logs: [] });
});

async function readers(id: number, version: string) {
  const home = new DiyHomeCompatibilityService(f.session.container, env);
  const blocks = JSON.parse(initial[id - 1].value!);
  expect(await home.diyVersion(0)).toEqual({ version });
  expect(await home.getDiy(0)).toMatchObject({ title: 'PRIVATE-' + id, value: [blocks[0]] });
  expect(await new V2PublicCompatibilityService(f.session.container, env).diy('')).toEqual(blocks);
  expect(await new PublicCatalogService(f.session.container, env).navigation()).toEqual(blocks[1]);
}

it('uses directory versions, rotates both cache versions and reverses the switch through the same contract', async () => {
  await readers(1, 'home-1');
  const directory = await f.request('/adminapi/diy/get_list', author);
  const rows = (await directory.json<{ data: Array<{ id: number; status: number; type: number; version: string }> }>()).data;
  const current = rows.find(row => row.type === 1 && row.status === 1)!;
  const input = { ...command, current_id: current.id, current_version: current.version, expected_version: rows.find(r => r.id === 2)!.version };
  const result = await put(2, input);
  expect(result.status).toBe(200);
  const { version, previous_version, update_time } = result.data;
  expect(result.data).toEqual({ id: 2, version, previous_id: 1, previous_version, update_time, request_id: command.request_id, replayed: false });
  expect(new Set([version, previous_version, command.expected_version, command.current_version]).size).toBe(4);
  const state = await snapshot();
  expect(state.logs).toHaveLength(1);
  expect(JSON.stringify(state.logs)).not.toMatch(/PRIVATE|精选|draft-2|home-1|pageFoot/);
  expect(state.pages).toEqual(initial.map(row => row.id > 2 ? row : { ...row, status: row.id === 2 ? 1 : 0,
    updateTime: row.id === 2 ? update_time : expect.any(Number), version: row.id === 2 ? version : previous_version }));
  await readers(2, version);
  expect((await put()).data).toEqual({ ...result.data, replayed: true });
  expect((await put(2, { ...command, current_version: 'changed' })).status).toBe(409);
  expect(await snapshot()).toEqual(state);
  const reverse = await put(1, { ...command, expected_version: previous_version, current_id: 2,
    current_version: version, request_id: crypto.randomUUID() });
  expect(reverse.status).toBe(200);
  await readers(1, reverse.data.version);
  expect((await put()).status).toBe(409);
  expect(await logs()).toHaveLength(2);
});

it('supports first publication and rejects a replay after an unrelated edit to the activated page', async () => {
  await f.db.update(page).set({ status: 0 }).where(eq(page.id, 1));
  const first = { ...command, current_id: 0, current_version: '' };
  const result = await put(2, first);
  expect(result.data).toMatchObject({ previous_id: 0, previous_version: '' });
  await readers(2, result.data.version);
  await f.db.update(page).set({ title: 'later' }).where(eq(page.id, 2));
  expect((await put(2, first)).status).toBe(409);
  expect(await logs()).toHaveLength(1);
});

it('refuses ambiguous selection, invalid targets and corrupt or invisible component lists', async () => {
  for (const [id, patches, status] of [
    [1, [{ isDel: 1 }, { isDiy: 0 }, { templateName: 'member' }, { updateTime: 2147483647 }], 409],
    [2, [{ isDel: 1 }, { isDiy: 0 }, { type: 2 }, { type: 3 }, { templateName: 'category' }, { templateName: ' Default ' }], 404],
    [2, [{ status: -1 }, { updateTime: 2147483647 }, ...[null, '{}', '[', '[]', '[{"name":"titles","name":"titles"}]',
      '[{"name":"pageFoot"}]', '[{"name":"titles","__proto__":1}]', '[{"name":"x"}]', '[{"name":"titles","isHide":true}]',
      JSON.stringify(Array(201).fill({ name: 'titles' }))].map(value => ({ value }))], 409],
    [3, [{ status: 1 }, { status: 1, isDiy: 0 }, { status: 1, isDel: 1 }], 409],
  ] as const) {
    for (const patch of patches) {
      await f.db.update(page).set(patch).where(eq(page.id, id));
      const state = await snapshot();
      expect((await put()).status, JSON.stringify(patch)).toBe(status);
      expect(await snapshot()).toEqual(state);
      await f.db.update(page).set(initial[id - 1]).where(eq(page.id, id));
    }
  }
});

it('allows only one of two competing versions of the homepage selection to commit', async () => {
  const attempts = await Promise.all([put(), put(3, { ...command, expected_version: 'draft-3', request_id: crypto.randomUUID() })]);
  expect(attempts.map(r => r.status).sort()).toEqual([200, 409]);
  const winner = attempts.find(r => r.status === 200)!.data;
  await readers(winner.id, winner.version);
  expect(await logs()).toHaveLength(1);
});

it('rechecks live grants and rolls back both rows when any write, audit or deferred check fails', async () => {
  const db = f.session.container.db, run = db.transaction.bind(db);
  const gate = vi.spyOn(db, 'transaction').mockImplementationOnce(async callback => {
    await f.db.update(systemRole).set({ rules: manage }).where(eq(systemRole.id, 8100));
    return run(callback);
  });
  try { expect((await put()).status).toBe(ApiErrorCode.ERR_AUTH); }
  finally { gate.mockRestore(); await f.db.update(systemRole).set({ rules: author }).where(eq(systemRole.id, 8100)); }
  expect(await snapshot()).toEqual({ pages: initial, logs: [] });
  const probes: [string, string, number][] = [
    ['BEFORE UPDATE ON system_dise', 'IF NEW.id=2 THEN RETURN NULL; END IF; RETURN NEW;', 409],
    ['BEFORE INSERT ON system_log', 'RETURN NULL;', 500],
    ['BEFORE INSERT ON system_log', "NEW.action='PRIVATE'; RETURN NEW;", 500],
    ['AFTER INSERT ON system_log', "UPDATE system_dise SET title='changed' WHERE id=1; RETURN NEW;", 409],
    ['AFTER INSERT ON system_log', 'UPDATE system_dise SET status=1 WHERE id=3; RETURN NEW;', 409],
    ['AFTER INSERT ON system_log', "UPDATE system_dise SET value='[]' WHERE id=2; RETURN NEW;", 409],
    ['AFTER INSERT ON system_log', "UPDATE system_role SET rules='dise.manage' WHERE id=8100; RETURN NEW;", ApiErrorCode.ERR_AUTH],
  ];
  for (const [event, run, status] of probes) {
    const deferred = event.startsWith('AFTER');
    const table = event.endsWith('system_log') ? 'system_log' : 'system_dise';
    await f.exec('CREATE FUNCTION interfere() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN ' + run + ' END$$; CREATE ' +
      (deferred ? 'CONSTRAINT ' : '') + 'TRIGGER interfere_write ' + event +
      (deferred ? ' DEFERRABLE INITIALLY DEFERRED' : '') + ' FOR EACH ROW EXECUTE FUNCTION interfere()');
    try {
      expect((await put()).status, run).toBe(status);
      expect(await snapshot()).toEqual({ pages: initial, logs: [] });
    } finally { await f.exec('DROP TRIGGER interfere_write ON ' + table + '; DROP FUNCTION interfere()'); }
  }
});
