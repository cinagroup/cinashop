import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { outAccount, outInterface, systemAdmin, systemMenus } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));
const base = '/adminapi/setting/system_out/', modern = '/adminapi/system_out/';
const view = 'external_api.view', manage = 'external_api.manage', config = 'config.manage', numeric = '8701,8702,8703,8704';
const paths = ['index', 'info/7', 'interface/list', 'interface/info/21'];
const marker = 'private-marker';
const demo = {
  id: 7, appid: 'erp-demo', title: '仓储_接口', rules: [21, 22], status: 1,
  add_time: 700, last_time: 710, is_del: 0, credential_state: 'hashed', legacy_plaintext_present: true,
  push_configured: true, push_runtime: 'not_migrated',
};

describe('legacy setting/system_out isolated Admin reads', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  const snapshot = async () => ({
    accounts: await f.db.select().from(outAccount).orderBy(outAccount.id),
    catalog: await f.db.select().from(outInterface).orderBy(outInterface.id),
  });
  let before: Awaited<ReturnType<typeof snapshot>>;
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('Unexpected network request'));
    f = await adminLegacyHttp([outAccount, outInterface], [view, manage, config, numeric]);
    session.mockReturnValue(f.session);
    await f.db.insert(systemMenus).values(paths.map((path, i) => ({
      id: 8701 + i, authType: 2, apiUrl: (i % 2 === 0 ? base : 'setting/system_out/') + path.replace(/\d+$/u, '<id>'), methods: 'GET',
    })));
    await f.db.insert(outAccount).values([
      { id: 7, appid: 'erp-demo', title: '仓储_接口', rules: '[21,22,21]', status: 1, addTime: 700, lastTime: 710,
        appsecret: '$2b$' + marker, apppwd: marker, pushPassword: marker, pushAccount: marker,
        pushTokenUrl: 'https://example.invalid/' + marker, orderPayPush: marker, ip: '192.0.2.99' },
      { id: 8, appid: 'erp.reader', title: '仓储新接口', status: 2, rules: '21,22,23' },
      { id: 9, appid: 'removed', title: marker, isDel: 1 },
    ]);
    await f.db.insert(outInterface).values([
      { id: 20, name: '商品' },
      { id: 21, name: '商品列表', type: 1, pid: 20, method: 'GET', url: '/product/list', describe: '分页读取商品',
        requestParams: '[{"name":"page","type":"int","required":false}]',
        returnParams: '{"data":{"list":"array"}}',
        requestExample: JSON.stringify({ page: 1, limit: 20, appsecret: marker, authorization: marker, nested: { name: marker } }),
        returnExample: JSON.stringify({ status: 200, data: { list: [{ id: 99, name: marker, phone: marker, token: marker }] } }),
        errorCode: '{"code":400}' },
      { id: 22, name: '商品新增', type: 1, pid: 20, method: 'POST', url: '/product' },
      { id: 23, name: '旧地址', type: 1, pid: 20, method: 'GET', url: 'https://example.invalid/' + marker,
        describe: 'Authorization: ' + marker, requestExample: marker,
        requestParams: '{"page":1,"page":2}', returnParams: 'x'.repeat(65537) },
      { id: 24, name: '异常地址', type: 1, pid: 20, method: 'GET', url: '//product/list' },
      { id: 25, name: marker, type: 1, pid: 20, method: 'GET', url: '/product/{id}', isDel: 1 },
      { id: 26, name: '空组' }, { id: 27, name: '孤立项', type: 1, pid: 99, method: 'GET', url: '/category/list' },
    ]);
    before = await snapshot();
  }, 30_000);
  beforeEach(() => { session.mockClear(); f.session.close.mockClear(); });
  afterEach(async () => {
    expect(await snapshot()).toEqual(before);
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });
  async function get(suffix: string, role: string | null = view, headers?: Record<string, string>) {
    const response = await f.request(base + suffix, role, 'GET', undefined, headers);
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toContain('private, no-store');
    const result = await response.json<{ status: number; msg: string; data: unknown }>();
    expect(JSON.stringify(result)).not.toMatch(/private-marker|example\.invalid|192\.0\.2\.99|\$2b\$|push_token_url|push_password|appsecret|apppwd/u);
    if (result.status !== 200) expect(result.data).toBeNull();
    return result;
  }

  it('retains old numeric config inference but requires explicit external read authority', async () => {
    const permissions = new AdminPermissionService(f.session.container);
    expect(new Set(await permissions.resolveRulePermissionKeys(numeric))).toEqual(new Set(['config.view']));
    for (const suffix of paths) {
      expect(requiredAdminPermission('GET', base + suffix)).toBe(view);
      expect(requiredAdminPermission('HEAD', base + suffix)).toBe(view);
      expect(requiredAdminPermission('POST', base + suffix)).toBeNull();
      for (const role of [null, 'customer', config, numeric]) {
        const status = role === null ? ApiErrorCode.ERR_LOGIN : role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
        expect((await get(suffix, role)).status).toBe(status);
      }
      expect((await f.request('/api/admin/setting/system_out/' + suffix, view)).status).toBe(404);
      expect((await get(suffix, view, { 'content-length': '1' })).status).toBe(400);
    }
    for (const path of ['index?page=%xx', 'index?name=a&%6eame=a', 'info/07', 'info/%37', 'interface/info/0', 'interface/info/2147483648'])
      expect((await get(path)).status, path).toBe(400);
    expect(session).not.toHaveBeenCalled();
  });

  it('keeps account information compatible while hiding credentials and escaping filter metacharacters', async () => {
    for (const path of ['index?name=ERP&page=1&limit=100', 'info/7']) {
      const modernBody = await (await f.request(modern + path, view)).json();
      const result = await get(path);
      expect(result).toEqual(modernBody);
      expect(result.status).toBe(200);
    }
    expect((await get('info/7', manage)).data).toEqual(demo);
    expect((await get('index?keyword=_')).data).toEqual({ count: 1, list: [demo] });
    expect((await get('index?keyword=%25')).data).toEqual({ count: 0, list: [] });
    expect((await get('index?name=仓储&limit=1&page=2&status=')).data).toEqual({ count: 2, list: [demo] });
    expect((await get('index?status=2')).data).toMatchObject({ count: 1, list: [{
      id: 8, rules: [21, 22, 23], credential_state: 'invalid_or_missing_hash', legacy_plaintext_present: false, push_configured: false,
    }] });
    expect((await get('info/9')).status).toBe(404);
    expect((await get('info/99')).status).toBe(404);
  });

  it('keeps the two-level catalog and projects safe examples without arbitrary URLs or historical values', async () => {
    expect((await get('interface/list')).data).toMatchObject([
      { id: 20, title: '商品', runtime_status: 'group', children: [
        { id: 21, method: 'GET', url: '/product/list', runtime_status: 'available_read' },
        { id: 22, method: 'POST', url: '/product', runtime_status: 'available_write' },
        { id: 23, url: '', runtime_status: 'not_migrated' }, { id: 24, url: '', runtime_status: 'not_migrated' },
      ] }, { id: 26, children: [] },
    ]);
    expect((await get('interface/info/21')).data).toEqual({
      id: 21, name: '商品列表', title: '商品列表', pid: 20, type: 1, method: 'GET', url: '/product/list', runtime_status: 'available_read',
      describe: '分页读取商品', request_params: [{ name: 'page', type: 'int', required: false }], return_params: { data: { list: 'array' } },
      request_example: { page: 1, limit: 20 }, return_example: { status: 200, data: { list: [{ id: null, name: null }] } },
      error_code: { code: 400 },
    });
    expect((await get('interface/info/23')).data).toMatchObject({
      url: '', describe: null, request_params: null, return_params: null, request_example: null,
    });
    expect((await get('interface/info/25')).status).toBe(404);
    const head = await f.request(base + 'interface/list', view, 'HEAD');
    expect(head.headers.get('Cache-Control')).toContain('no-store');
    expect(await head.text()).toBe('');
  });

  it('rejects unknown fields, ambiguous aliases, scope changes, invalid pages and disabled accounts', async () => {
    for (const path of ['index?uid=1', 'index?keyword=test&name=test', 'index?status=0', 'index?page=01',
      'index?limit=101', 'index?page=1002&limit=100', 'index?name=' + 'x'.repeat(101), 'info/7?name=foo',
      'interface/list?page=1', 'interface/info/21?id=22']) expect((await get(path)).status, path).toBe(400);
    await f.db.update(systemAdmin).set({ status: 0 }).where(eq(systemAdmin.id, 8100));
    try { expect((await get('index')).status).toBe(ApiErrorCode.ERR_BANNED); }
    finally { await f.db.update(systemAdmin).set({ status: 1 }).where(eq(systemAdmin.id, 8100)); }
  });
});
