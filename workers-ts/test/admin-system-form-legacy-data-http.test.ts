import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { systemAdmin, systemForm, systemFormData, systemLog, systemMenus } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));
const base = '/adminapi/system/form/data/', manager = 'config.manage', viewer = 'config.view';
const adjacent = 'order.view,product.manage', numeric = '8955';
const choices = { wordsConfig: { list: [{ val: '上午' }, { val: '下午' }, { val: '<unsafe>' }] } };
const template = [
  { id: 1, name: 'selects', titleConfig: { value: '时段' }, ...choices },
  { id: 2, name: 'checkboxs', titleConfig: { value: '备选' }, ...choices },
  { id: 3, name: 'dates', titleConfig: { value: '日期' } },
  { id: 4, name: 'times', titleConfig: { value: '时间' } },
  { id: 5, name: 'texts', titleConfig: { value: '数量' }, valConfig: { tabVal: '4' } },
  { id: 6, name: 'texts', titleConfig: { value: '备注' } },
  { id: 7, name: 'texts', titleConfig: { value: '手机号' }, valConfig: { tabVal: 4 } },
  { id: 8, name: 'uploadPicture', titleConfig: { value: '图片' } },
  { id: 9, name: 'dateranges', titleConfig: { value: '起止日期' } },
  { id: 'a', name: 'timeranges', titleConfig: { value: '起止时间' } },
  { id: 11, name: 'radios', titleConfig: { value: '最爱' }, ...choices },
];
function answer(index: number, value: unknown) {
  const item = template[index - 1];
  return { id: item.id, type: item.name, title: item.titleConfig.value, value,
    name: 'private-marker', tip: 'private-marker', list: ['private-marker'] };
}
const visible = ['上午', ['上午', '下午'], '2024-02-29', '10:30', '25.03',
  ['2026-01-02', '2026-01-03'], '09:00 - 15:00', '下午'];
const valid = [1, 2, 3, 4, 5, 9, 10, 11].map((id, i) => answer(id, visible[i]));
const privateFields = [
  answer(6, 'private-marker'), answer(7, '14532'), answer(8, ['https://example.invalid/private-marker']),
  answer(1, 'private-marker'), answer(2, ['上午', 'private-marker']), answer(3, '2025-02-29'), answer(4, '24:00'),
  answer(5, '18300001234'), answer(9, ['2026-02-01', '2025-01-01']), answer(10, '10:00 - 08:00'),
  answer(11, '<unsafe>'), { ...answer(1, '上午'), title: 'private-marker' },
  { ...answer(1, '上午'), id: 'missing' }, { ...answer(1, '上午'), type: 'texts' },
];

describe('private submission projection for legacy system form data', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  const snapshot = async () => ({
    forms: await f.db.select().from(systemForm).orderBy(systemForm.id),
    answers: await f.db.select().from(systemFormData).where(eq(systemFormData.systemFormId, '7')).orderBy(systemFormData.id),
    logs: await f.db.select().from(systemLog),
  });
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('Unexpected network request'));
    // A User table is deliberately absent. Reading an answer must not load the respondent's profile.
    f = await adminLegacyHttp([systemForm, systemFormData, systemLog], [manager, viewer, adjacent, numeric]);
    session.mockReturnValue(f.session);
    await f.db.insert(systemMenus).values({ id: 8955, authType: 2, apiUrl: base + '<id>', methods: 'GET' });
    await f.db.insert(systemForm).values([
      { id: 7, name: '预约', status: 1, value: JSON.stringify(template) },
      { id: 8, name: '已删除', isDel: 1 },
      { id: 9, name: '停用', status: 0, value: JSON.stringify([template[0], template[0]]) },
      { id: 10, name: '超大', status: 0 },
    ]);
    const main = { uid: 12, type: 1, relationId: 301, systemFormId: '7', addTime: 700, value: JSON.stringify(valid) };
    await f.db.insert(systemFormData).values([
      { ...main, id: 1 }, { ...main, id: 2, value: JSON.stringify(privateFields), type: 2, relationId: 302, addTime: 701 },
      { ...main, id: 3, uid: 13, value: '[{"id":1,"id":2}]' }, { ...main, id: 4, uid: 13, value: 'private-marker' },
      { ...main, id: 5, isDel: 1 }, { ...main, id: 6, type: 3 }, { ...main, id: 7, systemFormId: '07' },
      { ...main, id: 8, systemFormId: '8' }, { ...main, id: 9, systemFormId: '9', value: JSON.stringify([valid[0]]) },
      { ...main, id: 10, systemFormId: '10', value: 'x'.repeat(2 * 1024 * 1024 + 1) },
    ]);
  }, 30_000);
  beforeEach(() => { session.mockClear(); f.session.close.mockClear(); });
  afterEach(() => {
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });
  async function get(suffix: string, role: string | null = manager, headers?: Record<string, string>) {
    const response = await f.request(base + suffix, role, 'GET', undefined, headers);
    expect(response.status, suffix).toBe(200);
    expect(response.headers.get('Cache-Control')).toContain('private, no-store');
    const result = await response.json<{ status: number; msg: string;
      data: { list: { id: number; value: { value: unknown; redacted: boolean }[] }[] } }>();
    expect(JSON.stringify(result)).not.toMatch(/private-marker|14532|18300001234|<unsafe>|example\.invalid/u);
    if (result.status !== 200) expect(result.data).toBeNull();
    return result;
  }

  it('requires a management grant and rejects alternate paths and malformed GETs', async () => {
    expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys(numeric)).toEqual([]);
    expect(requiredAdminPermission('GET', base + '7')).toBe(manager);
    expect(requiredAdminPermission('HEAD', base + ':id')).toBe(manager);
    expect(requiredAdminPermission('POST', base + '7')).toBeNull();
    expect(requiredAdminPermission('GET', '/adminapi/form/data/7')).toBe(viewer);
    for (const role of [null, 'customer', viewer, adjacent, numeric]) {
      const status = role === null ? ApiErrorCode.ERR_LOGIN : role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
      expect((await get('7', role)).status).toBe(status);
    }
    for (const path of ['0', '07', '%37', '2147483648', '7?uid=1&%75id=2', '7?uid=%XX'])
      expect((await get(path)).status).toBe(400);
    expect((await get('7', manager, { 'content-length': '1' })).status).toBe(400);
    expect((await f.request('/api/admin/system/form/data/7', manager)).status).toBe(404);
    expect(session).not.toHaveBeenCalled();
    for (const query of ['type=3', 'type=0', 'uid=01', 'page=0', 'limit=101', 'page=1001&limit=101', 'page=1002&limit=100',
      'start_time=3&end_time=2', 'start_time=-1', 'end_time=2147483648', 'relation_id=+1', 'phone=123', 'raw=1'])
      expect((await get('7?' + query)).status, query).toBe(400);
  });

  it('returns validated answers on the exact typed submission while excluding deleted, unrelated and malformed rows', async () => {
    const before = await snapshot();
    const first = await get('7?uid=12&relation_id=301&type=1&start_time=700&end_time=700');
    expect(first).toMatchObject({ status: 200, data: { page: 1, limit: 20, count: 1, list: [{
      id: 1, system_form_id: '7', system_form_name: '预约', uid: 12, type: 1, relation_id: 301, add_time: 700,
      avatar: null, phone: null, nickname: null, redacted: false,
    }] } });
    expect(first.data.list[0].value).toEqual(valid.map(({ title, type, value }) => ({ title, type, value, redacted: false })));
    const second = await get('7?limit=2&page=2&type=&uid=&start_time=&end_time=');
    expect(second).toMatchObject({ status: 200, data: { count: 4, list: [{ id: 2, redacted: true }, { id: 1 }] } });
    expect(second.data.list[0].value).toHaveLength(privateFields.length);
    for (const field of second.data.list[0].value) expect(field).toMatchObject({ value: '已隐藏', redacted: true });
    expect(await get('7?uid=13')).toMatchObject({ data: { count: 2, list: [
      { id: 4, value: [], redacted: true }, { id: 3, value: [], redacted: true },
    ] } });
    expect(await get('7?type=2&relation_id=302')).toMatchObject({ data: { count: 1, list: [{ id: 2 }] } });
    expect(await get('7?uid=0')).toMatchObject({ data: { count: 0, list: [] } });
    expect(await get('9')).toMatchObject({ data: { count: 1, list: [{ value: [{ value: '已隐藏', redacted: true }] }] } });
    expect((await get('8')).status).toBe(404);
    expect((await get('99')).status).toBe(404);
    expect((await get('10')).status).toBe(400);
    const head = await f.request(base + '7', manager, 'HEAD');
    expect(head.headers.get('Cache-Control')).toContain('no-store');
    expect(await head.text()).toBe('');
    expect(await snapshot()).toEqual(before);
  });

  it('denies a disabled issuer before returning answers', async () => {
    await f.db.update(systemAdmin).set({ status: 0 }).where(eq(systemAdmin.id, 8100));
    try { expect((await get('7')).status).toBe(ApiErrorCode.ERR_BANNED); }
    finally { await f.db.update(systemAdmin).set({ status: 1 }).where(eq(systemAdmin.id, 8100)); }
  });
});
