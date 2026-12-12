import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { shippingTemplates, shippingTemplatesRegion, shippingTemplatesFree, shippingTemplatesNoDelivery, storeProduct, systemCity,
  storeSeckill, storeBargain, storeCombination, storeIntegral, storeDiscountsProducts, systemMenus, systemLog } from '@/models/schema';
import { SHIPPING_TEMPLATE_CREATE_REPLAY_SQL } from '@/migrations/shippingTemplateCreateReplay';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';
import { shippingRegion } from './helpers/adminShippingFixture';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));
const view = 'shipping.view', manage = 'shipping.manage', other = 'config.manage,product.manage', numeric = '9101,9102';
const base = '/adminapi/setting/shipping_templates/';
const scope = { 'X-Shipping-Creation-Scope': 'v1:0:0:8101' };
const key = () => ({ ...scope, 'Idempotency-Key': crypto.randomUUID() });
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('No network'));
  f = await adminLegacyHttp([shippingTemplates, shippingTemplatesRegion, shippingTemplatesFree, shippingTemplatesNoDelivery,
    storeProduct, systemCity, storeSeckill, storeBargain, storeCombination, storeIntegral, storeDiscountsProducts, systemLog],
    [view, manage, other, numeric]);
  session.mockReturnValue(f.session);
  await f.exec(SHIPPING_TEMPLATE_CREATE_REPLAY_SQL);
  await f.db.insert(systemMenus).values([
    { id: 9101, apiUrl: base + 'save/<id>', authType: 2, methods: 'POST' },
    { id: 9102, apiUrl: base + 'del/<id>', authType: 2, methods: 'DELETE' },
  ]);
  await f.db.insert(shippingTemplates).values([
    { id: 1, name: '默认' }, { id: 10, name: '可编辑' }, { id: 11, name: '供应', ownerType: 2, relationId: 7 },
    { id: 12, name: '被引用' }, { id: 13, name: '可移除' }, { id: 14, name: '回滚' },
  ]);
  await f.db.insert(storeProduct).values({ id: 7, tempId: 12, freight: 3 });
  await f.db.insert(shippingTemplatesRegion).values({ templateId: 13, regionName: '保留' });
  await f.exec("SELECT setval(pg_get_serial_sequence('shipping_templates','id'), 20)");
}, 30000);
beforeEach(() => { session.mockClear(); f.session.close.mockClear(); });
afterEach(() => {
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
async function call(path: string, data?: unknown, role: string | null = manage, headers?: Record<string, string>) {
  const method = path.startsWith('del/') ? 'DELETE' : path.startsWith('save/') ? 'POST' : 'GET';
  const response = await f.request(base + path, role, method, typeof data === 'string' ? data : JSON.stringify(data), headers);
  expect(response.headers.get('cache-control')).toContain('no-store');
  return await response.json() as { status: number; msg: string; data: { id: number; revision: string; replayed: boolean } };
}
const logs = () => f.db.select().from(systemLog);
const parent = async (id: number) => (await f.db.select().from(shippingTemplates).where(eq(shippingTemplates.id, id)))[0];
it.each(['save/10', 'del/10'])('requires an authenticated shipping manager for %s', async path => {
  for (const role of [view, other, numeric]) expect(await call(path, undefined, role)).toMatchObject({ status: 400011, data: null });
  for (const role of [null, 'customer']) expect((await call(path, undefined, role)).status).not.toBe(200);
  expect((await f.request('/api/admin/setting/shipping_templates/' + path, manage, path === 'save/10' ? 'POST' : 'DELETE')).status).toBe(404);
});
it('refuses noncanonical, conflicting or ambiguous input before mutation', async () => {
  for (const path of ['save/01', 'save/%31', 'save/2147483648', 'save/1?id=1', 'del/0', 'del/01', 'del/13?uid=1'])
    expect((await call(path)).status, path).toBe(400);
  for (const body of [{ id: 2, name: 'B' }, { owner_type: 2 }, { regions: [{ ...shippingRegion(), relation_id: 7 }] },
    '{"name":"B","name":"C"}', { name: '没有版本' }, { region_info: [] }, {}])
    expect((await call('save/10', body)).status).not.toBe(200);
  expect((await call('del/13', {})).status).toBe(400);
  expect(await parent(10)).toMatchObject({ isDel: 0, name: '可编辑' });
});
it('binds scope and UUID to creation, replays only the exact content and audits once', async () => {
  const body = { name: '全国', regions: [shippingRegion()] }, headers = key(), before = await logs();
  expect((await call('save/0', body)).status).toBe(412);
  expect((await call('save/0', body, manage, scope)).status).not.toBe(200);
  const first = await call('save/0', body, manage, headers);
  expect(first.status, first.msg).toBe(200);
  expect(first.data).toMatchObject({ replayed: false, version: 'shipping-create-v1' });
  expect(await parent(first.data.id)).toMatchObject({ ownerType: 0, relationId: 0, name: '全国' });
  expect((await call('save/0', body, manage, headers)).data).toEqual({ ...first.data, replayed: true });
  expect((await call('save/0', { name: '其他' }, manage, headers)).status).toBe(409);
  expect(await logs()).toHaveLength(before.length + 1);
});
it('checks the editor revision and preserves submitted grouped rates on stale retries', async () => {
  const expectedRevision = (await call('10/edit', undefined, view)).data.revision;
  const data = { id: '10', name: '整组', type: 3, status: 1, sort: 2, appoint: 0, no_delivery: 0, expectedRevision,
    region_info: [{ city_ids: [[0]], first: '1.50', first_price: '6.25', continue: '2', continue_price: '3' }],
    appoint_info: [], no_delivery_info: [] };
  const first = await call('save/10', data);
  expect(first.status, first.msg).toBe(200);
  expect((await call('save/10', { name: '旧版本覆盖', expectedRevision })).status).not.toBe(200);
  expect(await parent(10)).toMatchObject({ name: '整组' });
  expect(await f.db.select().from(shippingTemplatesRegion).where(eq(shippingTemplatesRegion.templateId, 10)))
    .toMatchObject([{ firstPrice: '6.25' }]);
});
it('protects the default, supplier and referenced rows and retires an unused template exactly once', async () => {
  const before = await logs();
  for (const id of [1, 11, 12, 999]) expect((await call('del/' + id)).status).toBe(400);
  const expectedRevision = (await call('11/edit', undefined, view)).data.revision;
  expect((await call('save/11', { expectedRevision, name: '跨域' })).status).toBe(400);
  for (const id of [1, 11, 12]) expect((await parent(id)).isDel).toBe(0);
  for (let repeat = 0; repeat < 2; repeat++) expect(await call('del/13')).toMatchObject({ status: 200, data: { id: 13 } });
  expect((await parent(13)).isDel).toBe(1);
  expect(await f.db.select().from(shippingTemplatesRegion).where(eq(shippingTemplatesRegion.templateId, 13))).toHaveLength(1);
  expect(await logs()).toHaveLength(before.length + 1);
});
it('rolls back the parent and child changes on audit failure', async () => {
  const expectedRevision = (await call('14/edit', undefined, view)).data.revision;
  await f.exec("ALTER TABLE system_log ADD CONSTRAINT block_shipping CHECK (path <> '/adminapi/setting/shipping_templates/save/14')");
  try {
    expect((await call('save/14', { name: '失败', expectedRevision, regions: [shippingRegion()] })).status).toBe(500);
    expect((await parent(14)).name).toBe('回滚');
    expect(await f.db.select().from(shippingTemplatesRegion).where(eq(shippingTemplatesRegion.templateId, 14))).toHaveLength(0);
  } finally { await f.exec('ALTER TABLE system_log DROP CONSTRAINT block_shipping'); }
});
