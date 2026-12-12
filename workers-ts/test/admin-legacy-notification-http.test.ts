import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { systemMenus, systemNotification as table } from '@/models/schema';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));
const root = '/adminapi/setting/notification/', index = root + 'index', info = root + 'info';
const view = 'notification.view', manage = 'notification.manage', numeric = '17671,17672';
const other = 'config.manage,order.manage,wechat_content.manage';
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
let rows: (typeof table.$inferSelect)[];
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('No providers'));
  f = await adminLegacyHttp([table], [view, manage, other, numeric]);
  session.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values([
    { id: 17671, apiUrl: index, methods: 'GET', authType: 2 },
    { id: 17672, apiUrl: info, methods: 'GET', authType: 2 },
  ]);
  await f.db.insert(table).values([
    { id: 5, type: 1, mark: 'same', name: '通知甲', isApp: 1, isWechat: 1, systemText: '仅详情可见' },
    { id: 2, type: 2, mark: 'same', name: '平台通知', isEntWechat: 1, isSms: 1, entWechatText: '平台文本' },
    { id: 1, type: 1, mark: 'same', name: '通知乙', isSystem: 1, isRoutine: 1 },
    { id: 3, type: 3, mark: 'hidden', name: '未知对象', systemText: 'HIDDEN' },
  ]);
  rows = await f.db.select().from(table).orderBy(table.id);
}, 30000);
afterEach(async () => {
  expect(await f.db.select().from(table).orderBy(table.id)).toEqual(rows);
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });

async function read(url: string, role: string | null = view) {
  const response = await f.request(url, role);
  expect(response.headers.get('Cache-Control')).toContain('no-store');
  const text = await response.text();
  expect(text).not.toMatch(/HIDDEN|未知对象/);
  return JSON.parse(text);
}
it('keeps both member rows even with duplicate marks and projects flags without message bodies', async () => {
  const first = await read(index);
  expect(first).toMatchObject({ status: 200, data: { count: 2, list: [
    { id: 1, type: 1, is_system: 1, is_routine: 1 }, { id: 5, type: 1, is_app: 1, is_wechat: 1 },
  ] } });
  expect(JSON.stringify(first)).not.toMatch(/仅详情可见|平台通知|sms_id|system_text|variable/);
  expect((await read(index + '?type=1&page=2&limit=1', manage)).data).toEqual({ list: [first.data.list[1]], count: 2 });
  expect((await read(index + '?type=2')).data).toMatchObject({
    count: 1, list: [{ id: 2, type: 2, is_ent_wechat: 1, is_sms: 1 }],
  });
});
it('binds the numeric row to its catalog and never expands a duplicate mark', async () => {
  expect(await read(info + '?id=5&type=1')).toMatchObject({ status: 200, data: { id: 5, system_text: '仅详情可见' } });
  expect(await read(info + '?id=2')).toMatchObject({ status: 200, data: { id: 2, ent_wechat_text: '平台文本' } });
  for (const query of ['?id=5&type=2', '?id=3', '?id=99']) expect(await read(info + query))
    .toMatchObject({ status: 404, data: null });
});
it('enforces notification roles, no automatic API menu grants, HEAD and the separate write boundary', async () => {
  for (const route of [index, info + '?id=1']) {
    for (const role of [other, numeric]) expect(await read(route, role)).toMatchObject({ status: 400011, data: null });
    for (const role of [null, 'customer']) expect((await read(route, role)).status).not.toBe(200);
    const head = await f.request(route, manage, 'HEAD');
    expect(head.status).toBe(200); expect(await head.text()).toBe('');
    expect(head.headers.get('Cache-Control')).toContain('no-store');
  }
  for (const [path, method, msg] of [['save', 'POST', '请提交 UTF-8 JSON'], ['set_status/1/1/5', 'PUT', '站内信开关路径或参数无效']]) {
    const denied = await f.request(root + path, manage, method);
    expect(denied.headers.get('cache-control')).toContain('no-store');
    expect(await denied.json()).toMatchObject({ status: 400, msg, data: null });
  }
  expect(await (await f.request(root + 'unknown', manage, 'POST')).json()).toMatchObject({ status: 501, data: null });
});
it('rejects ambiguous selectors, malformed query bytes, out-of-range types and paging', async () => {
  for (const url of [index + '?type=0', index + '?type=03', index + '?type=3', index + '?page=102&limit=100',
    index + '?limit=101', index + '?type=1&%74ype=2', index + '?type=%ff', info, info + '?id=01',
    info + '?id=2147483648', info + '?mark=same', info + '?id=1&id=2', info + '?id=1&type='])
    expect(await read(url), url).toMatchObject({ status: 400, data: null });
});
it('does not turn failed reads into an empty catalog', async () => {
  await f.exec('ALTER TABLE system_notification RENAME TO unavailable_fixture');
  try {
    for (const url of [index, info + '?id=1']) {
      const response = await read(url);
      expect(response).toMatchObject({ status: 500, data: null });
      expect(JSON.stringify(response)).not.toMatch(/system_notification|unavailable_fixture/);
    }
  } finally { await f.exec('ALTER TABLE unavailable_fixture RENAME TO system_notification'); }
});
