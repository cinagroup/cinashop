import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { systemAdmin, systemRole, systemStore } from '@/models/schema';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const path = '/adminapi/export/storeMerchant', grant = 'pickup_store.export';
const full = 'store.view,' + grant, manager = 'store.manage,' + grant;
const denied = [full + ',config.view', grant, 'store.view', 'store.manage', 'store.manage,order.export'];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('Network disabled'));
  f = await adminLegacyHttp([systemStore], [full, ...denied, manager]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 7 }).where(eq(systemAdmin.id, 8101));
  const common = { isDel: 0, phone: 'PRIVATE', introduction: 'PRIVATE', image: 'PRIVATE', wechatQrcodeUrl: 'PRIVATE',
    dayTime: '09:00 - 18:00', address: '上海', detailedAddress: '大街1号', addTime: 1 };
  await f.db.insert(systemStore).values([
    { ...common, id: 33, name: 'Main街', isShow: 1 }, { ...common, id: 34, name: '=1+2', detailedAddress: ' @sort', isShow: 0 },
    { ...common, id: 35, name: '回收点', isDel: 1, isShow: 1 },
    { ...common, id: 36, name: 'PRIVATE invalid', isShow: 2 },
  ]);
}, 30000);
afterAll(async () => {
  expect(fetch).not.toHaveBeenCalled();
  vi.restoreAllMocks();
  await f?.close();
});
async function read(suffix = '', role: string | null = full, extra = {}) {
  const res = await f.request(path + suffix, role, 'GET', undefined, extra);
  expect(res.headers.get('cache-control')).toContain('no-store');
  const body = await res.json<{ status: number; data: { export: Record<string, string>[] } }>();
  if (body.status !== 200) expect(body.data).toBeNull();
  expect(JSON.stringify(body)).not.toMatch(/PRIVATE|phone|image|staff|erp_shop|qrcode/u);
  return body;
}
it('exports the pickup directory in descending ID order and escapes formulas in every column', async () => {
  const before = await f.db.select().from(systemStore);
  const shown = { id: '33', name: 'Main街', address: '上海', detailed_address: '大街1号', day_time: '09:00 - 18:00',
    status_name: '营业中', add_time: '1970-01-01 08:00:01' };
  const hidden = { ...shown, id: '34', name: "'=1+2", detailed_address: "' @sort", status_name: '已停业' };
  expect((await read()).data).toEqual({
    filename: expect.stringMatching(/^提货点_\d{14}$/u), bounded: true, filekey: Object.keys(shown),
    header: ['提货点ID', '提货点名称', '所在地区', '详细地址', '营业时段', '状态', '添加时间'],
    export: [hidden, shown],
  });
  expect((await read('?type=1&keyword=main', manager)).data.export).toEqual([shown]);
  expect((await read('?type=-1&keywords=34')).data.export).toEqual([hidden]);
  expect((await read('?type=2&keyword=上海')).data.export)
    .toEqual([{ ...shown, id: '35', name: '回收点', status_name: '已回收' }]);
  expect((await read('?keyword=PRIVATE')).data.export).toEqual([]);
  expect(await (await f.request(path, full, 'HEAD')).text()).toBe('');
  expect(await f.db.select().from(systemStore)).toEqual(before);
});
it('rejects unrelated export rights, revoked roles, cross-domain selectors and page truncation', async () => {
  for (const role of denied) expect((await read('', role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
  expect((await read('', null)).status).toBe(ApiErrorCode.ERR_LOGIN);
  for (const query of ['type=0', 'type=1&type=2', 'keyword=x&keywords=y', 'keyword=%25', 'keyword=_',
    'keyword=%zz', 'keyword=' + 'a'.repeat(81), 'page=1', 'limit=10', 'store_id=33'])
    expect((await read('?' + query)).status, query).toBe(400);
  for (const header of ['X-Store-Id','X-Merchant-Id','Content-Length'])
    expect((await read('', full, { [header]: '1' })).status).toBe(400);
  await f.db.update(systemRole).set({ rules: 'store.view' }).where(eq(systemRole.id, 8100));
  try { expect((await read()).status).toBe(ApiErrorCode.ERR_AUTH); }
  finally { await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id, 8100)); }
});
it('refuses the entire result over 1000 rows and still honors narrower filters', async () => {
  await f.exec("INSERT INTO system_store (id,name,is_show,is_del) SELECT i,'批量',1,0 FROM generate_series(100,1099) i");
  try {
    expect((await read()).status).toBe(400);
    expect((await read('?keyword=批量')).data.export).toHaveLength(1000);
  } finally { await f.exec('DELETE FROM system_store WHERE id>=100'); }
});
