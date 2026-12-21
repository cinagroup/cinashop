import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import type { AppVariables, Env } from '@/env';
import { createContainerFromDb } from '@/lib/di';
import { errorHandler } from '@/middleware/error';
import { storeCouponIssue, storeCouponIssueUser, storeCouponUser, user } from '@/models/schema';
import { v1Routes } from '@/routes/v1';
import { createToken, md5 } from '@/utils/jwt';
import { couponTemplateSnapshot, couponTemplateTables, seedCouponTemplates } from './helpers/couponTemplateFixture';
import { financeMemoryPostgres } from './helpers/financePostgres';

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
const env = { APP_KEY: 'synthetic-batch-claim', UPSTASH_REDIS_URL: '', UPSTASH_REDIS_TOKEN: '' } as Env;
let f: Awaited<ReturnType<typeof financeMemoryPostgres>>;
let token: string;
beforeAll(async () => {
  f = await financeMemoryPostgres(couponTemplateTables, { namespace: 'public' });
  const container = createContainerFromDb(f.db);
  app.use('*', async (c, next) => { c.set('container', container); await next(); });
  app.route('/api', v1Routes);
  app.onError(errorHandler);
  token = (await createToken(4110, 'api', md5('synthetic'), env.APP_KEY)).token;
}, 30000);
afterAll(async () => { await f?.close(); });
beforeEach(async () => {
  await f.reset();
  await seedCouponTemplates(f.db);
  await f.db.update(user).set({ pwd: 'synthetic', status: 1 }).where(eq(user.uid, 4110));
  await f.db.insert(storeCouponIssue).values({ id: 46002, couponTitle: '普通券', title: '普通券', couponPrice: '3.00',
    category: 1, receiveType: 1, day: 7, totalCount: 3, remainCount: 3, receiveLimit: 1 });
});

async function post(body: string, query = '', auth = token, type = 'application/json') {
  const response = await app.request('/api/coupon/receive/batch' + query, {
    method: 'POST', body, headers: { Authorization: auth, 'Content-Type': type },
  }, env);
  if (auth) expect(response.headers.get('cache-control')).toContain('no-store');
  return await response.json() as { status: number; msg: string; data: { issueId: number; couponUserId: number }[] };
}
const input = JSON.stringify({ couponIds: [46002, 46001] });

it('returns ordered receipts for the authenticated user and respects lifetime limits', async () => {
  const result = await post(input);
  expect(result.status, result.msg).toBe(200);
  const rows = await f.db.select().from(storeCouponUser).orderBy(storeCouponUser.id);
  expect(rows.map(r => [r.uid, r.issueCouponId])).toEqual([[4110, 46001], [4110, 46002]]);
  expect(result.data).toEqual(rows.reverse().map(r => ({ issueId: r.issueCouponId, couponUserId: r.id })));
  expect(await f.db.select().from(storeCouponIssueUser)).toHaveLength(2);
  expect((await f.db.select().from(storeCouponIssue)).map(r => r.remainCount)).toEqual([2, 2]);
  const before = await couponTemplateSnapshot(f.db);
  expect((await post(input)).msg).toContain('限领');
  expect(await couponTemplateSnapshot(f.db)).toEqual(before);
});

it('rejects anonymous, ambiguous and out-of-range requests before issuing coupons', async () => {
  const before = await couponTemplateSnapshot(f.db);
  expect((await post(input, '', '')).status).toBe(410000);
  expect((await post(input, '?uid=9')).status).toBe(400);
  expect((await post(input, '', token, 'text/plain')).status).toBe(400);
  for (const raw of ['{}', '{', '{"couponIds":[46001],"couponIds":[46002]}', '{"uid":9,"couponIds":[46001]}',
    '{"couponIds":[46001.0000000000001]}', '{"couponIds":[46001,99999]}', '{"couponIds":[46001.0]}', ...[[], [46001, 46001], [0], [2147483648], ['46001'],
      Array.from({ length: 11 }, (_, i) => i + 1)].map(couponIds => JSON.stringify({ couponIds }))]) {
    expect((await post(raw)).status, raw).toBe(400);
  }
  expect(await couponTemplateSnapshot(f.db)).toEqual(before);
});

it.each([{ category: 2 }, { receiveType: 3 }, { remainCount: 0 }, { day: -1 }])(
  'rolls back earlier grants, stock and evidence on a later rejection: %j', async changes => {
    await f.db.update(storeCouponIssue).set(changes).where(eq(storeCouponIssue.id, 46002));
    const before = await couponTemplateSnapshot(f.db);
    expect((await post(input)).status).toBe(400);
    expect(await couponTemplateSnapshot(f.db)).toEqual(before);
  });

it.each([
  'RETURN NULL',
  'UPDATE store_coupon_user SET uid=4109 WHERE issue_coupon_id=46001; RETURN NEW',
  'UPDATE store_coupon_issue SET remain_count=0 WHERE id=46001; RETURN NEW',
])('rejects a false receipt after late writes and rolls back the entire batch (%s)', async change => {
  const before = await couponTemplateSnapshot(f.db);
  await f.exec(`CREATE FUNCTION test_batch_claim_integrity() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF NEW.issue_coupon_id=46002 THEN ${change}; END IF; RETURN NEW; END $$;
    CREATE TRIGGER test_batch_claim_integrity BEFORE INSERT ON store_coupon_issue_user
    FOR EACH ROW EXECUTE FUNCTION test_batch_claim_integrity()`);
  try {
    expect(await post(input)).toMatchObject({ status: 400, msg: '批量领取校验失败' });
    expect(await couponTemplateSnapshot(f.db)).toEqual(before);
  } finally {
    await f.exec('DROP TRIGGER test_batch_claim_integrity ON store_coupon_issue_user; DROP FUNCTION test_batch_claim_integrity()');
  }
});
