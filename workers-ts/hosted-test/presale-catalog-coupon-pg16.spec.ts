import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { AppVariables, Env } from '../src/env';
import { errorHandler } from '../src/middleware/error';
import { storeCouponIssue } from '../src/models/schema';
import { v1Routes } from '../src/routes/v1';
import { createToken, md5 } from '../src/utils/jwt';
import { openHostedQrDatabase } from './qr-pg16-database';

let container: Awaited<ReturnType<typeof openHostedQrDatabase>>;
beforeAll(async () => { container = await openHostedQrDatabase(); });
afterAll(async () => { vi.restoreAllMocks(); await container?.db.$client.end({ timeout: 5 }); });

it('serves the highest eligible presale issue per visible product and only the signed viewer’s wallet', async () => {
  const stamp = Math.floor(Date.now() / 1000);
  vi.spyOn(Date, 'now').mockReturnValue(stamp * 1000 + 999);
  const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('Unplanned provider access'));
  const db = container.db.$client;
  const env = { APP_KEY: randomUUID() } as Env;
  const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
  app.use('*', async (c, next) => { c.set('container', container); await next(); });
  app.onError(errorHandler);
  app.route('/api', v1Routes);
  const key = 'presale-' + randomUUID();
  async function member(label: string) {
    const [row] = await db`INSERT INTO public."user"(account,pwd,status,is_del)
      VALUES (${label + key.slice(-12)},'presale-wallet',1,0) RETURNING uid,pwd`;
    return { uid: row.uid as number, token: (await createToken(row.uid, 'api', md5(row.pwd), env.APP_KEY)).token };
  }
  const owner = await member('owner'), other = await member('other');
  async function category(parent = 0) {
    const [row] = await db`INSERT INTO public.store_product_category(cate_name,pid) VALUES ('优惠分类',${parent}) RETURNING id`;
    return row.id as number;
  }
  async function brand(parent = 0) {
    const [row] = await db`INSERT INTO public.store_brand(brand_name,pid,is_show) VALUES ('优惠品牌',${parent},0) RETURNING id`;
    return row.id as number;
  }
  const grandCategory = await category(), parentCategory = await category(grandCategory), childCategory = await category(parentCategory);
  const grandBrand = await brand(), parentBrand = await brand(grandBrand), childBrand = await brand(parentBrand);
  async function product(cats = '', brandId = 0, visible = 1) {
    const [row] = await db`INSERT INTO public.store_product
      (store_name,cate_id,brand_id,is_show,is_verify,is_presale_product,presale_start_time,presale_end_time,add_time)
      VALUES (${key},${cats},${brandId},${visible},1,1,${stamp},${stamp},2147483647) RETURNING id`;
    return row.id as number;
  }
  const direct = await product(), byCategory = await product('0, 00' + childCategory), byBrand = await product('', childBrand);
  const neither = await product(), rootBrand = await product('', grandBrand), hidden = await product('', 0, 0);
  type Issue = typeof storeCouponIssue.$inferInsert;
  const issueIds: number[] = [];
  async function issue(fields: Partial<Issue>) {
    const [row] = await container.db.insert(storeCouponIssue).values({ couponTitle: '预售专享', couponType: 2, type: 2,
      couponPrice: '15.00', useMinPrice: '48.50', status: 1, receiveType: 1, remainCount: 3, day: 3, ...fields })
      .returning({ id: storeCouponIssue.id });
    issueIds.push(row.id);
    return row.id;
  }
  const stampDate = (delta: number) => new Date((stamp + delta) * 1000);
  const directScope = { legacyProductIds: direct + ',2147483600' };
  await issue({ ...directScope, couponPrice: '9.99', sort: 300 });
  await issue({ ...directScope, sort: 4 });
  await issue({ ...directScope, sort: 5 });
  const selected = await issue({ ...directScope, sort: 5, remainCount: 0, isPermanent: 1, day: 0,
    startTime: stampDate(0), endTime: stampDate(0), useStartTime: stampDate(3600), useEndTime: stampDate(0) });
  const parentCategoryIssue = await issue({ couponType: 1, legacyCategoryId: parentCategory });
  const parentBrandIssue = await issue({ couponType: 3, legacyBrandId: parentBrand });
  const rootZeroIssue = await issue({ legacyCategoryId: grandCategory, couponPrice: '100.99' });
  await issue({ couponType: 3, legacyBrandId: grandBrand, couponPrice: '100.00' });
  await issue({ productId: direct + '0', couponPrice: '96.00' });
  await issue({ couponType: 1, legacyCategoryId: childCategory, couponPrice: '8.00' });
  await issue({ couponType: 3, brandId: String(childBrand), couponPrice: '7.00' });
  for (const invalid of [
    { status: 0 }, { isDel: 1 }, { remainCount: 0 }, { receiveType: 2 }, { day: -1 },
    { startTime: stampDate(1), endTime: stampDate(100) }, { startTime: stampDate(-5), endTime: stampDate(-1) },
    { startTime: stampDate(-1), endTime: null }, { day: 0, useEndTime: stampDate(-1) }, { day: 0, useEndTime: null },
  ]) await issue({ ...directScope, ...invalid, couponPrice: '999.00' });

  const [firstWallet] = await db`INSERT INTO public.store_coupon_user(uid,issue_coupon_id,status,is_fail,use_time)
    VALUES (${owner.uid},${selected},1,1,timestamp 'epoch' + ${stamp} * interval '1 second') RETURNING id`;
  await db`INSERT INTO public.store_coupon_user(uid,issue_coupon_id,status) VALUES
    (${owner.uid},${selected},2),(${other.uid},${selected},0),(0,${selected},2)`;
  const state = async () => ({
    issues: await db`SELECT id,remain_count FROM public.store_coupon_issue WHERE id = ANY(${db.array(issueIds)}::int[]) ORDER BY id`,
    wallets: await db`SELECT * FROM public.store_coupon_user WHERE issue_coupon_id=${selected} ORDER BY id`,
  });
  const before = await state();
  type Item = { id: number; coupon: unknown };
  async function page(token = '', page = 1, limit = 10) {
    const res = await app.request('/api/presale/list?time_type=2&uid=' + owner.uid + '&page=' + page + '&limit=' + limit,
      { headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), 'X-Uid': String(owner.uid) } }, env);
    const body = await res.json<{ status: number; data: { list: Item[]; count: number } }>();
    expect(body.status, JSON.stringify(body)).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    return body.data;
  }
  const coupons = (rows: Item[]) => new Map(rows.map(row => [row.id, row.coupon]));
  const guestPage = await page(), guest = coupons(guestPage.list);
  expect(guest.has(hidden)).toBe(false);
  expect(guest.get(direct)).toEqual({ id: selected, type: 2, coupon_type: 2, coupon_title: '预售专享',
    coupon_price: '15.00', use_min_price: '48.50', used: null });
  expect(guest.get(byCategory)).toMatchObject({ id: parentCategoryIssue, type: 1 });
  expect(guest.get(byBrand)).toMatchObject({ id: parentBrandIssue, type: 3 });
  expect(guest.get(neither)).toEqual([]);
  // The original includes the zero parent of an existing root brand in the untyped scope union.
  expect(guest.get(rootBrand)).toMatchObject({ id: rootZeroIssue });
  expect(coupons((await page('invalid-token')).list).get(direct)).toEqual(guest.get(direct));
  const privateRows = coupons((await page(owner.token)).list);
  expect(privateRows.get(direct)).toMatchObject({ used: { id: firstWallet.id, cid: selected, uid: owner.uid,
    start_time: 0, end_time: 0, use_time: stamp, status: '已使用', is_fail: 1 } });
  expect(coupons((await page(other.token)).list).get(direct)).toMatchObject({ used: { uid: other.uid, status: '未使用' } });
  expect((await page('', 2, 2)).list.map(row => row.id)).toEqual(guestPage.list.slice(2, 4).map(row => row.id));
  expect(await state()).toEqual(before);
  const directCategoryIssue = await issue({ category_id: String(childCategory), couponPrice: '18.00' });
  const directBrandIssue = await issue({ brandId: String(childBrand), couponPrice: '18.00' });
  const nativeProductIssue = await issue({ productId: String(neither), couponPrice: '7.00' });
  const native = coupons((await page()).list);
  expect(native.get(byCategory)).toMatchObject({ id: directCategoryIssue });
  expect(native.get(byBrand)).toMatchObject({ id: directBrandIssue });
  expect(native.get(neither)).toMatchObject({ id: nativeProductIssue });
  const general = await issue({ couponType: 0, couponPrice: '10.50', startTime: null, endTime: stampDate(1) });
  expect(coupons((await page()).list).get(neither)).toMatchObject({ id: general, type: 0, used: null });
  expect(fetch).not.toHaveBeenCalled();
});
