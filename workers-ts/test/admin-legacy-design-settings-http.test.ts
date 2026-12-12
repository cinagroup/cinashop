import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { systemAttachment, systemDise, systemLog, systemMenus } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { fabCanonical, fabHash, type FabValues } from '@/services/admin/AdminFabSettingsInput';
import { themeCanonical } from '@/services/admin/AdminThemeSettingsInput';
import { themeHash } from '@/services/content/ThemeReadService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const base = '/adminapi/diy/', getTheme = base + 'get_color_change/color_change';
const setTheme = (value: number | string) => base + 'color_change/' + value + '/color_change';
const getFab = base + 'get_suspended_window', setFab = base + 'save_suspended_window';
const theme = '/adminapi/setting/theme-style', fab = '/adminapi/setting/fab';
const tv = 'theme_settings.view', tm = 'theme_settings.manage', fv = 'fab_settings.view', fm = 'fab_settings.manage';
const generic = 'dise.manage,config.manage', both = tm + ',' + fm;
const oldActions = '1280,1281,1900040781,1900040782';
const oldValues = { is_show: 1, index: 1, shifting: 70, main_ago_image: '/legacy/main.png', main_after_image: '',
  button: [{ img: '/one.png', url: '/pages/index/index', extra: 'private-one' },
    { img: '/two.png', url: '/pages/order_addcart/order_addcart', extra: 'private-two' }],
  extra_root: { keep: 'private-root' } };
const newValues: FabValues = { is_show: 0, index: 2, shifting: 0,
  main_ago_image: '/legacy/changed.png', main_after_image: '', button: [] };
type Revision = { revision: string };
type FabRead = Revision & FabValues & { present: boolean; editable: boolean };

describe('restricted legacy color and suspended-window Admin settings', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external resources'));
    f = await adminLegacyHttp([systemDise, systemLog, systemAttachment],
      [tv, tm, fv, fm, both, generic, '1035', '1075', '1612', oldActions, '1036', '1900040783']);
    session.mockReturnValue(f.session);
    const page = { type: 1, authType: 1, access: 1 };
    const api = { type: 1, authType: 2, access: 1, uniqueAuth: '' };
    await f.db.insert(systemMenus).values([
      ...[1035, 1075].map(id => ({ ...page, id, menuPath: '/admin/setting/theme_style', uniqueAuth: 'admin-setting-theme_style' })),
      { ...page, id: 1036, menuPath: '/admin/setting/pc_setting', uniqueAuth: 'admin-setting-pc_setting' },
      { ...page, id: 1612, menuPath: '/admin/setting/pages/fab', uniqueAuth: 'setting-system-fab' },
      { ...page, id: 1900040783, menuPath: '/admin/setting/other', uniqueAuth: 'setting-system-fab' },
      { ...api, id: 1280, apiUrl: 'diy/get_color_change/<type>', methods: 'GET' },
      { ...api, id: 1281, apiUrl: 'diy/color_change/:status/<type>', methods: 'PUT' },
      { ...api, id: 1900040781, apiUrl: getFab, methods: 'GET' },
      { ...api, id: 1900040782, apiUrl: setFab, methods: 'POST' },
    ]);
    await f.db.insert(systemAttachment).values([
      { attId: 42, type: 4, relationId: 77, moduleType: 1, fileType: 1, imageType: 8,
        name: 'attachments/supplier/77/2026/10/00000000-0000-4000-8000-000000000042.png',
        attDir: '/api/assets/42', sattDir: '/api/assets/42', attType: 'image/png' },
    ]);
  }, 30000);
  beforeEach(async () => {
    session.mockClear(); f.session.close.mockClear();
    await f.db.delete(systemLog);
    await f.db.delete(systemDise);
    await f.db.insert(systemDise).values([
      { id: 81, type: 3, templateName: 'color_change', value: '2', name: '一键换色', isShow: 0, status: 0, updateTime: 123 },
      { id: 82, type: 3, templateName: 'suspended_window', value: JSON.stringify(oldValues), isShow: 0, status: 0 },
      { id: 83, type: 1, templateName: 'ordinary', value: 'private-unrelated' },
    ]);
  });
  afterEach(() => {
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

  async function call<T = unknown>(path: string, role: string | null, body?: unknown, method = body === undefined ? 'GET' : 'POST',
    extra?: Record<string, string>) {
    const response = await f.request(path, role, method, typeof body === 'string' ? body : JSON.stringify(body), extra);
    expect(response.headers.get('cache-control'), path).toContain('private, no-store');
    const reply = await response.json<{ status: number; msg: string; data: T }>();
    if (path.startsWith(base)) expect(JSON.stringify(reply)).not.toMatch(/private-|raw_values|INSERT |UPDATE |constraint/i);
    return { http: response.status, ...reply };
  }
  const snapshot = async () => ({ rows: await f.db.select().from(systemDise).orderBy(systemDise.id),
    logs: await f.db.select().from(systemLog).orderBy(systemLog.id) });
  const intent = async (path: string) => ({ request_id: crypto.randomUUID(), revision: (await call<Revision>(path, both)).data.revision });

  it('keeps the two authorities independent, permits exact legacy read menus and preserves broad action inference', async () => {
    const before = await snapshot();
    const permissions = new AdminPermissionService(f.session.container);
    expect(await permissions.resolveManyRulePermissionKeys(oldActions.split(','))).toEqual([
      ['dise.view'], ['dise.manage', 'dise.view'], ['dise.view'], ['dise.manage', 'dise.view'],
    ]);
    for (const [get, put, read, write, denied, menu] of [
      [getTheme, setTheme(1), tv, tm, fm, '1035'], [getFab, setFab, fv, fm, tm, '1612'],
    ]) {
      const method = get === getTheme ? 'PUT' : 'POST';
      for (const verb of ['GET', 'HEAD']) expect(requiredAdminPermission(verb, get)).toBe(read);
      expect(requiredAdminPermission(method, put)).toBe(write);
      for (const role of [null, 'customer', generic, oldActions, denied, '1036', '1900040783']) {
        const status = role === null ? ApiErrorCode.ERR_LOGIN : role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
        expect(await call(get, role)).toMatchObject({ status, data: null });
        expect(await call(put, role, {}, method)).toMatchObject({ status, data: null });
      }
      for (const role of [read, menu]) {
        expect(await call(put, role, {}, method)).toMatchObject({ status: ApiErrorCode.ERR_AUTH, data: null });
      }
    }
    expect(session).not.toHaveBeenCalled();
    for (const role of [tv, tm, '1035', '1075']) expect(await call(getTheme, role)).toMatchObject({ status: 200, data: { status: 2 } });
    for (const role of [fv, fm, '1612']) expect(await call(getFab, role)).toMatchObject({ status: 200, data: { is_show: 1 } });
    for (const path of [getTheme, getFab]) {
      const head = await f.request(path, both, 'HEAD');
      expect(head.headers.get('cache-control')).toContain('private, no-store');
      expect(await head.text()).toBe('');
    }
    expect(await snapshot()).toEqual(before);
  });

  it('accepts only the proven template and six path choices, never arbitrary names, query, body status or unversioned writes', async () => {
    const before = await snapshot(), input = await intent(getTheme);
    for (const name of ['3', 'COLOR_CHANGE', 'pc', 'suspended_window', '%63olor_change']) {
      expect(await call(base + 'get_color_change/' + name, tm)).toMatchObject({ status: 400, data: null });
      expect(await call(base + 'color_change/2/' + name, tm, input, 'PUT')).toMatchObject({ status: 400, data: null });
    }
    for (const choice of ['0', '7', '03', '%33']) expect(await call(setTheme(choice), tm, input, 'PUT')).toMatchObject({ status: 400 });
    for (const body of [{}, { ...input, status: 2 }, { ...input, actor: 1 }, { revision: input.revision },
      { ...input, request_id: 'invalid' }, '{"revision":"a","revision":"b"}', ' '.repeat(4097)]) {
      expect(await call(setTheme(1), tm, body, 'PUT')).toMatchObject({ http: 200, status: 400, data: null });
    }
    for (const path of [getTheme, getFab]) {
      expect(await call(path + '?x=1', both)).toMatchObject({ status: 400 });
      expect(await call(path, both, undefined, 'GET', { 'content-length': '2' })).toMatchObject({ status: 400 });
    }
    expect(await call(setFab, fm, newValues)).toMatchObject({ status: 400, data: null });
    expect(await call(setFab, fm, { ...input, values: newValues })).toMatchObject({ status: 400, data: null });
    expect(await call(setFab, fm, { ...input, ...newValues, status: 1 })).toMatchObject({ status: 400, data: null });
    expect(await call(setFab, fm, { ...input, ...newValues }, 'POST', { 'content-type': 'text/plain' })).toMatchObject({ status: 400 });
    expect(await snapshot()).toEqual(before);
  });

  it('writes all choices, preserves switches and replays across the modern receipt namespace before CAS', async () => {
    const original = await snapshot();
    for (const status of [1, 2, 3, 4, 5, 6]) {
      const input = await intent(getTheme);
      const saved = await call(setTheme(status), tm, input, 'PUT');
      const payload_hash = await themeHash(themeCanonical({ ...input, status }).canonical);
      expect(saved).toMatchObject({ http: 200, status: 200, data: { operation: 'update', id: 81, request_id: input.request_id, payload_hash } });
      expect(await call(getTheme, tv)).toMatchObject({ status: 200, data: { status, configured: true, editable: true, issues: [] } });
      expect(await call(theme, tm, { ...input, status })).toEqual(saved);
      expect(await call(setTheme(status), tm, input, 'PUT')).toEqual(saved);
      expect(await call(theme + '/request/' + input.request_id, tm)).toEqual({ ...saved, msg: 'ok' });
      expect(await call(setTheme(status), both, input, 'PUT')).toMatchObject({ http: 200, status: 400, data: null });
      expect(await call(setTheme(status % 6 + 1), tm, input, 'PUT')).toMatchObject({ http: 200, status: 400, data: null });
      const stale = { ...input, request_id: crypto.randomUUID() };
      expect(await call(setTheme(status), tm, stale, 'PUT')).toMatchObject({ http: 409, status: 409,
        data: { code: 'THEME_SETTINGS_STALE_VERSION', request_id: stale.request_id, payload_hash } });
    }
    const after = await snapshot();
    expect(after.rows[0]).toMatchObject({ status: 0, isShow: 0, value: '6', type: 3, name: '一键换色' });
    expect(after.rows.slice(1)).toEqual(original.rows.slice(1));
    expect(after.logs.map(row => row.method)).toEqual(Array(6).fill('PUT'));
  });

  it('refuses a missing theme under CAS but keeps explicit modern initialization and value repair', async () => {
    await f.db.delete(systemDise).where(eq(systemDise.id, 81));
    const before = await snapshot(), input = await intent(getTheme);
    expect(await call(getTheme, tv)).toMatchObject({ data: { status: 0, configured: false, editable: false, issues: ['theme_missing'] } });
    expect(await call(setTheme(3), tm, input, 'PUT')).toMatchObject({ http: 400, status: 400, data: {
      code: 'THEME_SETTINGS_REJECTED', request_id: input.request_id, payload_hash: await themeHash(themeCanonical({ ...input, status: 3 }).canonical) } });
    expect(await snapshot()).toEqual(before);
    expect(await call(theme, tm, { ...input, request_id: crypto.randomUUID(), status: 4 })).toMatchObject({ status: 200 });
    await f.db.update(systemDise).set({ value: 'private-corrupt' }).where(eq(systemDise.templateName, 'color_change'));
    const repair = await intent(getTheme);
    expect(await call(getTheme, tv)).toMatchObject({ data: { status: 0, editable: true, issues: ['theme_status_invalid'] } });
    expect(await call(setTheme(6), tm, repair, 'PUT')).toMatchObject({ status: 200 });
    await f.db.insert(systemDise).values({ id: 90, templateName: ' COLOR_CHANGE ', type: 1 });
    const ambiguous = await intent(getTheme);
    expect(await call(setTheme(5), tm, ambiguous, 'PUT')).toMatchObject({ http: 400, data: { code: 'THEME_SETTINGS_REJECTED' } });
  });

  it('projects the six FAB settings, retains historical button properties on reorder and shares modern receipts', async () => {
    const current = await call<FabRead>(getFab, fm), page = current.data;
    expect(page).toMatchObject({ present: true, editable: true, is_show: 1, shifting: 70,
      button: [{ source_id: expect.stringMatching(/^[a-f0-9]{64}$/u) }, { source_id: expect.any(String) }] });
    expect(page).not.toHaveProperty('row');
    const values = { ...newValues, button: [page.button[1], page.button[0]] };
    const input = { ...values, revision: page.revision, request_id: crypto.randomUUID() };
    const modern = { values, request_id: input.request_id, revision: page.revision };
    const saved = await call(setFab, fm, input);
    const payload_hash = await fabHash(fabCanonical(modern).canonical);
    expect(saved).toMatchObject({ status: 200, data: { operation: 'update', id: 82, request_id: input.request_id, payload_hash } });
    expect(await call(fab, fm, modern)).toEqual(saved);
    expect(await call(setFab, fm, input)).toEqual(saved);
    expect(await call(fab + '/request/' + input.request_id, fm)).toEqual({ ...saved, msg: 'ok' });
    expect(await call(setFab, both, input)).toMatchObject({ status: 400, data: null });
    expect(await call(setFab, fm, { ...input, shifting: 21 })).toMatchObject({ status: 400, data: null });
    expect(await call(setFab, fm, { ...input, request_id: crypto.randomUUID() })).toMatchObject({ http: 409,
      data: { code: 'FAB_SETTINGS_STALE_VERSION', payload_hash } });
    const after = await snapshot();
    expect(after.logs).toHaveLength(1);
    expect(after.rows[1]).toMatchObject({ id: 82, status: 0, isShow: 0 });
    expect(JSON.parse(after.rows[1].value!)).toEqual({ ...oldValues, ...newValues, button: [oldValues.button[1], oldValues.button[0]] });
  });

  it('rejects reused sources, private assets, invalid style combinations, links and corrupt or duplicate templates', async () => {
    const page = (await call<FabRead>(getFab, fm)).data, button = page.button[0], before = await snapshot();
    for (const patch of [{ index: 3 }, { index: 4 }, { main_ago_image: '/api/assets/42' },
      { button: [button, button] }, { button: [{ ...button, source_id: 'a'.repeat(64) }] },
      { button: [{ ...button, url: 'javascript:invalid' }] }]) {
      const input = { ...newValues, ...patch, revision: page.revision, request_id: crypto.randomUUID() };
      expect(await call(setFab, fm, input)).toMatchObject({ http: 400, status: 400,
        data: { code: 'FAB_SETTINGS_REJECTED', request_id: input.request_id } });
    }
    expect(await snapshot()).toEqual(before);
    await f.db.update(systemDise).set({ value: '{private-bad' }).where(eq(systemDise.id, 82));
    expect(await call(getFab, fm)).toMatchObject({ data: { present: true, editable: false } });
    expect(await call(setFab, fm, { ...await intent(getFab), ...newValues })).toMatchObject({ http: 400, data: { code: 'FAB_SETTINGS_REJECTED' } });
    await f.db.insert(systemDise).values({ id: 90, templateName: ' SUSPENDED_WINDOW ', type: 1 });
    expect(await call(setFab, fm, { ...await intent(getFab), ...newValues })).toMatchObject({ http: 400, data: { code: 'FAB_SETTINGS_REJECTED' } });
    expect((await snapshot()).logs).toEqual([]);
  });

  it('never initializes FAB on GET and issues no rollback proof when a late journal write fails', async () => {
    await f.db.delete(systemDise).where(eq(systemDise.id, 82));
    const before = await snapshot();
    expect(await call(getFab, fm)).toMatchObject({ status: 200, data: { present: false, editable: true } });
    const t = await intent(getTheme), s = { ...await intent(getFab), ...newValues };
    expect(await snapshot()).toEqual(before);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    await f.exec("ALTER TABLE system_log ADD CONSTRAINT reject_design CHECK (type NOT IN ('theme_settings','fab_settings'))");
    try {
      expect(await call(setTheme(1), tm, t, 'PUT')).toMatchObject({ http: 200, status: 500, data: null });
      expect(await call(setFab, fm, s)).toMatchObject({ http: 200, status: 500, data: null });
    } finally {
      errors.mockRestore();
      await f.exec('ALTER TABLE system_log DROP CONSTRAINT reject_design');
    }
    expect(await snapshot()).toEqual(before);
    expect(await call(setFab, fm, s)).toMatchObject({ status: 200 });
    expect(await call(getFab, fv)).toMatchObject({ data: { present: true, editable: true, is_show: 0, button: [] } });
  });
});
