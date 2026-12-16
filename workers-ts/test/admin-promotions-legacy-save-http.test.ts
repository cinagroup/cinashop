import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { storeBrand, storeCouponIssue, storeOrder, storeOrderCartInfo, storeOrderPromotions, storeProduct,
  storeProductAttrValue, storeProductCategory, storeProductLabel, storeProductRelation, storePromotions,
  storePromotionsAuxiliary, systemAdmin, systemLog, systemMenus, systemRole, userLabel } from '@/models/schema';
import { quoteOrderPromotions } from '@/services/activity/OrderPromotionQuoteService';
import { promotionDiscountAdmission } from '@/services/admin/AdminLegacyPromotionPermission';
import { hasAdminPermission, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const base = '/adminapi/marketing/promotions/';
const domains = [
  { type: 1, save: 'save_discount/1/', modern: 'time-discounts', role: 'time_discount.manage' },
  { type: 2, save: 'save_discount/2/', modern: 'nth-discounts', role: 'nth_discount.manage' },
  { type: 3, save: 'save/3/', modern: 'full-discounts', role: 'full_discount.manage' },
];
const denied = ['time_discount.manage,full_discount.manage,user.view', 'activity.manage', 'full_gift.manage',
  'full_discount.view,time_discount.view,nth_discount.view', '9171,9172', promotionDiscountAdmission];
const date = (hours: number) => new Date(Date.now() + (hours + 8) * 3_600_000).toISOString().replace('T', ' ').slice(0, 19);
const input = (type: number) => ({
  name: '促销' + type, section_time: [date(-1), date(72)], request_id: crypto.randomUUID(), status: 1, sort: 7,
  product_partake_type: 2, product_id: [{ product_id: 1, unique: ['abc11111'] }],
  ...(type === 1 ? { discount: 90, is_limit: 1, limit_num: 3 } : type === 2 ? { n_piece_n_discount: 3, threshold: 3, discount: 80 }
    : { promotions_cate: 1, threshold_type: 1, promotions: [
      { threshold: 100, discount_type: 1, discount: 10 }, { threshold: 200, discount_type: 2, discount: 80 },
    ] }),
});
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const snapshot = async () => ({
  rows: await f.db.select().from(storePromotions).orderBy(storePromotions.id),
  links: await f.db.select().from(storePromotionsAuxiliary).orderBy(storePromotionsAuxiliary.id),
  logs: await f.db.select().from(systemLog).orderBy(systemLog.id),
  roles: await f.db.select().from(systemRole).orderBy(systemRole.id),
});
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No provider access'));
  f = await adminLegacyHttp([storePromotions, storePromotionsAuxiliary, storeCouponIssue, storeProduct,
    storeProductAttrValue, storeProductCategory, storeProductRelation, storeProductLabel, storeBrand, userLabel,
    storeOrder, storeOrderCartInfo, storeOrderPromotions, systemLog], [...domains.map(row => row.role), ...denied, '1398']);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 4 }).where(eq(systemAdmin.id, 8103));
  await f.db.insert(systemMenus).values([
    { id: 9171, authType: 2, apiUrl: base + 'save_discount/1/0', methods: 'POST' },
    { id: 9172, authType: 2, apiUrl: base + 'save/:type/:id', methods: 'POST' },
    { id: 1398, type: 1, authType: 1, access: 1, menuPath: '/admin/marketing/discount/add', uniqueAuth: 'marketing-discount-add' },
  ]);
  await f.db.insert(storeProduct).values({ id: 1, storeName: '示例', pid: 0, isShow: 1, isDel: 0, isVerify: 1 });
  await f.db.insert(storeProductAttrValue).values([
    { id: 1, productId: 1, type: 0, unique: 'abc11111', suk: '红色', price: '50.00' },
    { id: 2, productId: 1, type: 0, unique: 'abc22222', suk: '黑色', price: '50.00' },
  ]);
}, 30000);
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear();
  await f.db.delete(storePromotionsAuxiliary); await f.db.delete(storePromotions); await f.db.delete(systemLog);
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
type Result = { status: number; msg: string; data: { id: number; info: { name: string; revision: string } } };
async function post(path: string, role: string | null, data: unknown, headers?: Record<string, string>) {
  const res = await f.request(base + path, role, 'POST', typeof data === 'string' ? data : JSON.stringify(data), headers);
  expect(res.headers.get('cache-control')).toContain('no-store');
  return res.json<Result>();
}
async function detail(id: number, role: string) {
  const result = await (await f.request(base + 'info/' + id, role)).json<Result>();
  expect(result, result.msg).toMatchObject({ status: 200, data: { info: { revision: expect.stringMatching(/^[a-f0-9]{64}$/u) } } });
  return result.data.info;
}

it('uses concrete type grants, never turns a template admission, generic role or API menu into write access', async () => {
  expect(requiredAdminPermission('POST', base + 'save_discount/:type/:id')).toBe(promotionDiscountAdmission);
  expect(hasAdminPermission(new Set([promotionDiscountAdmission]), promotionDiscountAdmission)).toBe(false);
  const before = await snapshot();
  for (const { save, role, type } of domains) {
    expect(requiredAdminPermission('POST', base + save + '0')).toBe(role);
    expect(requiredAdminPermission('GET', base + save + '1')).toBeNull();
    for (const other of [...denied, ...domains.filter(item => item.type !== type).map(row => row.role)])
      expect((await post(save + '0', other, input(type))).status, save + other).toBe(ApiErrorCode.ERR_AUTH);
    expect((await post(save + '0', null, input(type))).status).toBe(ApiErrorCode.ERR_LOGIN);
  }
  expect(await snapshot()).toEqual(before);
  expect((await post('save_discount/1/0', '1398', input(1))).status).toBe(200);
  expect((await post('save_discount/2/0', '1398', input(2))).status).toBe(ApiErrorCode.ERR_AUTH);
});

it.each(domains)('creates, reads, revises and replays type $type with the modern writer and legacy detail', async ({ save, role, type, modern }) => {
  const body = input(type);
  const created = await post(save + '0', role, body);
  expect(created, created.msg).toMatchObject({ status: 200, data: { id: expect.any(Number) } });
  const { id } = created.data, first = await detail(id, role);
  expect(first.name).toBe(body.name);
  const quote = async (skuUnique: string) => (await quoteOrderPromotions(f.session.container, { uid: 11,
    lines: [{ key: 'test', productId: 1, skuUnique, quantity: 3, rawUnitPriceCents: 5000, memberUnitPriceCents: 5000 }],
  })).totalSavingsCents;
  // Three units at 50.00. Time saves 3 × 5, Nth saves 1 × 10 and the first full-reduction tier saves 10.
  await expect(quoteOrderPromotions(f.session.container, { uid: 11, lines: [
    { key: 'stale', productId: 1, skuUnique: 'abc11111', quantity: 3, rawUnitPriceCents: 4900, memberUnitPriceCents: 4900 },
  ] })).rejects.toThrow('商品规格或价格已变化');
  const savings = type === 1 ? 1500 : 1000;
  expect(await quote('abc11111')).toBe(savings);
  expect(await quote('abc22222')).toBe(0);
  const initial = await snapshot();
  expect(initial.rows[0]).toMatchObject({ id, promotionsType: type, storeId: 0, pid: 0, type: 1 });
  expect(initial.rows).toHaveLength(type === 3 ? 2 : 1);
  expect(initial.links).toHaveLength(initial.rows.length);
  expect(initial.links[0]).toMatchObject({ promotionsId: id, unique: 'abc11111' });
  expect(await post(save + '0', role, body)).toEqual(created);
  const response = await f.request('/adminapi/marketing/' + modern, role, 'POST', JSON.stringify(body));
  expect(await response.json()).toMatchObject({ status: 200, data: { id } });
  expect((await post(save + '0', role, { ...body, name: '请求冲突' })).status).toBe(409);
  expect(await snapshot()).toEqual(initial);
  const patch = { ...input(type), revision: first.revision, name: '已调整', product_id: [{ product_id: 1, unique: ['abc22222'] }] };
  expect(await post(save + id, role, patch)).toMatchObject({ status: 200, data: { id } });
  const current = await detail(id, role);
  expect(await quote('abc11111')).toBe(0);
  expect(await quote('abc22222')).toBe(savings);
  if (type === 3) {
    const tier = await quoteOrderPromotions(f.session.container, { uid: 11,
      lines: [{ key: 'tier', productId: 1, skuUnique: 'abc22222', quantity: 4, rawUnitPriceCents: 5000, memberUnitPriceCents: 5000 }],
    });
    expect(tier.totalSavingsCents).toBe(4000);
  }
  expect(current.name).toBe('已调整');
  expect(current.revision).not.toBe(first.revision);
  const after = await snapshot();
  expect(after.logs.map(row => row.method)).toEqual(['POST', 'PUT']);
  expect(after.links.find(link => link.promotionsId === id)).toMatchObject({ unique: 'abc22222' });
  if (type === 3) {
    expect(after.rows.filter(row => row.pid === id).map(row => row.isDel)).toEqual([1, 0]);
    expect(after.links.find(link => link.promotionsId === initial.rows[1].id)).toEqual(initial.links[1]);
  }
  expect((await post(save + id, role, patch)).status).toBe(200);
  expect((await post(save + id, role, { ...patch, request_id: crypto.randomUUID() })).status).toBe(409);
  expect(await snapshot()).toEqual(after);
});

it('rejects mismatched types, scope or SKU changes and never edits a child tier, shop or another domain', async () => {
  const { role, save } = domains[2];
  const { data } = await post(save + '0', role, input(3));
  await f.db.insert(storePromotions).values({ id: 9101, storeId: 7, type: 2, promotionsType: 3, name: '门店' });
  const before = await snapshot(), revision = (await detail(data.id, role)).revision;
  for (const suffix of ['save_discount/3/0', 'save/1/0', 'save/4/0', 'save/03/0', 'save/3/00', 'save/3/%31', 'save/3/2147483648', 'save/3/1?id=1'])
    expect((await post(suffix, role, input(3))).status, suffix).toBe(400);
  for (const patch of [{ is_store: 0 }, { id: 1 }, { promotions_type: 4 }, { threshold_type: 0 },
    { product_id: [{ product_id: 1, unique: ['missing1'] }] }, { promotions: [] }])
    expect((await post(save + '0', role, { ...input(3), ...patch })).status).toBe(400);
  expect((await post(save + '0', role, input(3), { 'x-store-id': '7' })).status).toBe(400);
  expect((await post(save + '0', role, '{"name":"1","name":"2"}')).status).toBe(400);
  expect((await post(save + data.id, role, input(3))).status).toBe(400);
  for (const id of [before.rows[1].id, 9101, 9102])
    expect(await post(save + id, role, { ...input(3), revision })).toMatchObject({ status: 404, data: null });
  expect((await post(domains[0].save + data.id, domains[0].role, { ...input(1), revision })).status).toBe(404);
  expect(await snapshot()).toEqual(before);
});

it.each(['DELETE FROM system_log', "UPDATE system_role SET rules='activity.manage' WHERE id=8102",
  'UPDATE store_promotions SET store_id=2 WHERE pid=0'])('rolls back root, tiers, SKUs and audit after %s', async sql => {
  const before = await snapshot();
  await f.exec(`CREATE FUNCTION disrupt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ${sql}; RETURN NEW; END $$;
    CREATE TRIGGER disrupt AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION disrupt()`);
  try {
    expect((await post('save/3/0', domains[2].role, input(3))).status).not.toBe(200);
    expect(await snapshot()).toEqual(before);
  } finally { await f.exec('DROP TRIGGER disrupt ON system_log; DROP FUNCTION disrupt()'); }
});
