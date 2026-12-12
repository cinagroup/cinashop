import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { storeBargain, storeCombination, storeIntegral, storeProduct, storeSeckill, systemAdmin, systemForm,
  systemFormData, systemLog, systemMenus } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));
const base = '/adminapi/system/form/', manager = 'config.manage', viewer = 'config.view';
const adjacent = 'product.manage,order.manage', numeric = '8901,8902,8903';
const fields = [
  { id: 'unit', name: 'texts', titleConfig: { value: '单位' }, titleShow: { val: true }, timestamp: 1, value: '' },
  { id: 'answer', name: 'radios', titleConfig: { value: '选项' }, timestamp: 2,
    wordsConfig: { list: [{ val: '是' }, { val: '否' }] }, value: '' },
];
const create = { name: '新表单', value: fields };
const actions = [['POST', 'update_name/7'], ['POST', 'save/0'], ['POST', 'save/7'], ['DELETE', 'del/7']];

describe('legacy Admin system form authoring', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  const snapshot = async () => ({
    forms: await f.db.select().from(systemForm).orderBy(systemForm.id),
    answers: await f.db.select().from(systemFormData).orderBy(systemFormData.id),
    logs: await f.db.select().from(systemLog).orderBy(systemLog.id),
  });
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('Unexpected network request'));
    f = await adminLegacyHttp([storeProduct, storeBargain, storeCombination, storeSeckill, storeIntegral,
      systemForm, systemFormData, systemLog], [manager, viewer, adjacent, numeric]);
    session.mockReturnValue(f.session);
    await f.db.insert(systemMenus).values([
      { id: 8901, authType: 2, apiUrl: base + 'save/<id>', methods: 'POST' },
      { id: 8902, authType: 2, apiUrl: 'system/form/update_name/<id>', methods: 'POST' },
      { id: 8903, authType: 2, apiUrl: base + 'del/<id>', methods: 'DELETE' },
    ]);
    await f.db.insert(systemForm).values([
      { id: 7, name: '测试表单', status: 1, value: JSON.stringify(fields) },
      { id: 8, name: '已删除', isDel: 1 },
      { id: 9, name: '已被商品使用', status: 1 },
    ]);
    await f.db.insert(systemFormData).values({ id: 20, systemFormId: '7', uid: 18, value: '[{"value":"private-marker"}]' });
    await f.db.insert(storeProduct).values({ id: 10, systemFormId: 9, storeName: '商品' });
    await f.db.insert(storeSeckill).values({ id: 11, systemFormId: 9, status: 1 });
    await f.db.insert(storeBargain).values({ id: 12, systemFormId: 9, status: 1 });
    await f.db.insert(storeCombination).values({ id: 13, systemFormId: 9, status: 1 });
    await f.db.insert(storeIntegral).values({ id: 14, systemFormId: 9, status: 1 });
  }, 30_000);
  beforeEach(() => { session.mockClear(); f.session.close.mockClear(); });
  afterEach(() => {
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

  async function call(suffix: string, role: string | null, method: string, body?: unknown, headers?: Record<string, string>) {
    const response = await f.request(base + suffix, role, method,
      typeof body === 'string' ? body : JSON.stringify(body), headers);
    expect(response.status, suffix).toBe(200);
    expect(response.headers.get('Cache-Control'), suffix).toContain('private, no-store');
    const result = await response.json<{ status: number; msg: string; data: { id: number } }>();
    expect(JSON.stringify(result)).not.toContain('private-marker');
    if (result.status !== 200) expect(result.data).toBeNull();
    return result;
  }
  const post = (suffix: string, body: unknown) => call(suffix, manager, 'POST', body);

  it('requires an existing management grant and exact route before opening an Admin session', async () => {
    const before = await snapshot();
    expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys(numeric)).toEqual([]);
    for (const [method, suffix] of actions) {
      expect(requiredAdminPermission(method, base + suffix)).toBe(manager);
      expect(requiredAdminPermission('GET', base + suffix)).toBeNull();
      expect(requiredAdminPermission('PUT', base + suffix)).toBeNull();
      expect(requiredAdminPermission(method, '/api/admin/system/form/' + suffix)).toBeNull();
      for (const actor of [null, 'customer', viewer, numeric, adjacent]) {
        const status = actor === null ? ApiErrorCode.ERR_LOGIN : actor === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
        expect((await call(suffix, actor, method, method === 'POST' ? create : undefined)).status).toBe(status);
      }
      expect((await call(suffix + '?uid=1', manager, method)).status).toBe(400);
      expect((await f.request('/api/admin/system/form/' + suffix, manager, method)).status).toBe(404);
    }
    for (const suffix of ['save/%30', 'save/00', 'save/-1', 'update_name/0', 'del/0', 'del/07', 'del/2147483648'])
      expect((await call(suffix, manager, suffix.startsWith('del/') ? 'DELETE' : 'POST')).status).toBe(400);
    expect(await (await f.request(base + 'set_show/7/0', manager)).json()).toMatchObject({ status: 501 });
    expect(session).not.toHaveBeenCalled();
    expect(await snapshot()).toEqual(before);
  });

  it('rejects malformed JSON, reserved attachment scope, unrelated fields and invalid components atomically', async () => {
    const before = await snapshot();
    for (const input of ['[]', '{}', ' '.repeat(1_100_001), '{"n\\u0061me":"secret",' + JSON.stringify(create).slice(1),
      { ...create, id: 8 }, { ...create, name: '\ud800' }, { ...create, name: '测试表单' },
      { ...create, value: '[{"id":"duplicate","id":"again"}]' },
      ...[[], [fields[0], fields[0]], [{ ...fields[0], id: 1.5 }], [{ ...fields[0], name: 'html' }], [{ ...fields[0], value: 'submitted-data' }],
        [{ ...fields[0], cashierImageScope: { adminId: 8100 } }], [{ ...fields[0], valConfig: { tabVal: [1] } }],
        [{ ...fields[1], wordsConfig: { list: [{ val: '是' }, { val: '是' }] } }],
        [{ ...fields[0], name: 'uploadPicture', numConfig: { val: 10 } }],
      ].map(value => ({ ...create, value }))]) expect((await post('save/0', input)).status).toBe(400);
    expect((await call('save/0', manager, 'POST', create, { 'content-type': 'text/plain' })).status).toBe(400);
    for (const body of [' '.repeat(4097), create, { name: '测试表单' }, { name: '已被商品使用' }, { name: '' }])
      expect((await post('update_name/7', body)).status).toBe(400);
    expect((await call('del/7', manager, 'DELETE', {})).status).toBe(400);
    for (const id of [8, 999]) {
      expect((await post('save/' + id, create)).status).toBe(404);
      expect((await post('update_name/' + id, { name: '修改' })).status).toBe(404);
      expect((await call('del/' + id, manager, 'DELETE')).status).toBe(404);
    }
    expect(await call('del/9', manager, 'DELETE')).toMatchObject({ status: 400, msg: expect.stringContaining('商品、秒杀、拼团、砍价、积分商品') });
    expect(await snapshot()).toEqual(before);
  });

  it('creates, orders timestamp-keyed definitions, renames and soft deletes while preserving submission rows', async () => {
    const before = await snapshot();
    const result = await post('save/0', create);
    expect(result).toMatchObject({ status: 200, msg: '保存成功', data: { id: expect.any(Number) } });
    const id = result.data.id;
    const keyed = JSON.stringify({ 2: fields[0], 1: fields[1] });
    expect(await post('save/' + id, { name: '修改表单', value: keyed })).toEqual(result);
    expect(await post('update_name/' + id, { name: '新名称' })).toEqual({ status: 200, msg: '修改成功', data: null });
    expect(await call('info/' + id, viewer, 'GET')).toMatchObject({ status: 200, data: { info: {
      id, name: '新名称', value: fields, status: 0, is_del: 0,
    } } });
    expect(await call('del/' + id, manager, 'DELETE')).toEqual({ status: 200, msg: '删除成功', data: null });
    expect((await call('info/' + id, viewer, 'GET')).status).toBe(404);
    expect((await call('del/' + id, manager, 'DELETE')).status).toBe(404);
    const after = await snapshot();
    expect(after.forms.find(form => form.id === id)).toMatchObject({ status: 0, isDel: 1 });
    expect(after.logs.map(log => [log.type, log.method, log.adminId, log.action])).toEqual(
      ['create', 'update', 'rename', 'delete'].map(operation => ['admin_config', operation === 'delete' ? 'DELETE' : 'POST',
        8100, 'system_form.' + operation + ';id=' + id]));
    expect(after.answers).toEqual(before.answers);
    expect(JSON.stringify(after.logs)).not.toContain('新名称');
  });

  it('rolls back every mutation when the audit insert fails and preserves the original active definition', async () => {
    const before = await snapshot();
    await f.exec("ALTER TABLE system_log ADD CONSTRAINT reject_form CHECK (type <> 'admin_config') NOT VALID");
    try {
      for (const [method, suffix] of actions) {
        const body = suffix.startsWith('update_name/') ? { name: '拒绝改名' } : method === 'POST' ? create : undefined;
        expect(await call(suffix, manager, method, body)).toEqual({ status: 500, msg: '系统繁忙,请稍后再试', data: null });
        expect(await snapshot()).toEqual(before);
      }
    } finally { await f.exec('ALTER TABLE system_log DROP CONSTRAINT reject_form'); }
  });

  it('does not accept a session after the issuing account is disabled', async () => {
    const before = await snapshot();
    await f.db.update(systemAdmin).set({ status: 0 }).where(eq(systemAdmin.id, 8100));
    try { expect((await post('save/0', create)).status).toBe(ApiErrorCode.ERR_BANNED); }
    finally { await f.db.update(systemAdmin).set({ status: 1 }).where(eq(systemAdmin.id, 8100)); }
    expect(await snapshot()).toEqual(before);
  });
});
