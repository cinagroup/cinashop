import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { orderPay } from '../src/controllers/api/v1/PayController';
import type { AppVariables, Env } from '../src/env';
import { createContainerFromDb, type DbClient } from '../src/lib/di';
import { ROUTINE_PAYMENT_ATTEMPT_SQL } from '../src/migrations/routinePaymentAttempt';
import { MigrationService } from '../src/services/MigrationService';
import { checkoutPricingMigrationDatabase } from '../test/helpers/checkoutPricingMigrationDatabase';

let fixture: Awaited<ReturnType<typeof checkoutPricingMigrationDatabase>>;
const queue = vi.fn(async () => {});
const env = {
  CONFIG_KV: { get: async () => null, put: async () => {} },
  ORDER_QUEUE: { sendBatch: queue },
} as unknown as Env;
const expectedUrl = 'postgresql://finance_test:hosted_buyer_fixture@127.0.0.1:5432/cinashop_finance_test';

beforeAll(async () => {
  if (process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted'
    || process.env.TEST_FINANCE_POSTGRES_URL !== expectedUrl) throw Error('Disposable hosted buyer PostgreSQL 16 required');
  // Independently verifies coordinator and random database, backend version and owner.
  fixture = await checkoutPricingMigrationDatabase();
  await fixture.exec('SET client_min_messages=warning');
  const result = await new MigrationService(createContainerFromDb(fixture.db)).runAll();
  expect(result.errors).toEqual([]);
  expect(result.executed).toEqual(Array.from({ length: 186 }, (_, i) => String(i).padStart(4, '0')));
  await fixture.exec(ROUTINE_PAYMENT_ATTEMPT_SQL);
});
beforeEach(() => {
  queue.mockClear();
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('External I/O is forbidden in the buyer fixture'));
});
afterEach(() => {
  try { expect(fetch).not.toHaveBeenCalled(); }
  finally { vi.restoreAllMocks(); }
});
afterAll(async () => { await fixture?.close(); });

async function quote() {
  const orderNo = 'wx' + randomUUID().replaceAll('-', '').slice(0, 24);
  const [buyer] = await fixture.db.execute<{ uid: number }>(sql`INSERT INTO public."user"(now_money, integral)
    VALUES (21.50, 10) RETURNING uid`);
  const [order] = await fixture.db.execute<{ id: number }>(sql`INSERT INTO public.store_order
    (uid, order_id, "unique", pay_price, pay_integral, add_time)
    VALUES (${buyer.uid}, ${orderNo}, ${orderNo}, 0, 3, extract(epoch FROM clock_timestamp())::int) RETURNING id`);
  return { uid: buyer.uid, orderNo, id: order.id };
}

type Quote = Awaited<ReturnType<typeof quote>>;

// The harness supplies the authenticated principal. Everything from the registered
// handler through SQL settlement, outbox persistence and replay is the real path.
async function pay(db: DbClient, q: Quote, paytype?: string) {
  const app = new Hono<{ Variables: AppVariables; Bindings: Env }>();
  app.post('/api/order/pay', async (c, next) => {
    c.set('uid', q.uid);
    c.set('container', createContainerFromDb(db));
    await next();
  }, orderPay);
  const response = await app.request('/api/order/pay', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ uni: q.orderNo, from: 'h5', paytype }),
  }, env);
  return response.json();
}

async function assertEffects(q: Quote, paid: boolean, method: string) {
  expect(await fixture.db.execute(sql`SELECT now_money, integral FROM public."user" WHERE uid=${q.uid}`))
    .toEqual([{ now_money: '21.50', integral: paid ? 7 : 10 }]);
  expect(await fixture.db.execute(sql`SELECT paid, pay_type, trade_no FROM public.store_order WHERE id=${q.id}`))
    .toEqual([{ paid: Number(paid), pay_type: method, trade_no: '' }]);
  expect(await fixture.db.execute(sql`SELECT category, type, pm, number, balance FROM public.user_bill WHERE uid=${q.uid}`))
    .toEqual(paid ? [{ category: 'integral', type: 'storeIntegral_use_integral', pm: 0, number: '3.00', balance: '7.00' }] : []);
  expect(await fixture.db.execute(sql`SELECT id FROM public.user_money WHERE uid=${q.uid}`)).toHaveLength(0);
  expect(await fixture.db.execute(sql`SELECT event_key FROM public.store_order_outbox WHERE aggregate_id=${q.id}`))
    .toEqual(paid ? [{ event_key: `order.paid:${q.id}` }] : []);
  expect(await fixture.db.execute(sql`SELECT order_no FROM public.routine_payment_attempt WHERE order_no=${q.orderNo}`)).toHaveLength(0);
  expect(await fixture.db.execute(sql`SELECT order_no FROM public.payment_reconciliation_case WHERE order_no=${q.orderNo}`)).toHaveLength(0);
}

describe.sequential('registered buyer zero-price payment on PostgreSQL 16', () => {
  it.each([[undefined, 'weixin'], ['alipay', 'alipay'], ['offline', 'offline'], ['yue', 'yue']] as const)(
    'recovers a lost %s reply with one points debit and one order-paid event', async (selected, expected) => {
      const q = await quote();
      const success = { status: 200, data: { order_id: q.orderNo, paid: true, pay_type: expected } };
      const results = await fixture.withPeer!(async peer => Promise.all([pay(peer.db, q, selected), pay(fixture.db, q, selected)]));
      expect(results).toEqual([expect.objectContaining(success), expect.objectContaining(success)]);
      expect(await pay(fixture.db, q, selected)).toMatchObject(success);
      await assertEffects(q, true, expected);
      expect(queue).toHaveBeenCalledTimes(1);
    });

  it('rejects a zero quote after waiting for a concurrent price edit to commit', async () => {
    const q = await quote();
    await fixture.withPeer!(editor => fixture.withPeer!(async buyer => {
      let pending: ReturnType<typeof pay> | undefined;
      try {
        await editor.db.transaction(async tx => {
          await tx.execute(sql`UPDATE public.store_order SET pay_price=0.01 WHERE id=${q.id}`);
          pending = pay(buyer.db, q, 'weixin');
          const deadline = Date.now() + 1500;
          while (Date.now() < deadline) {
            const [row] = await fixture.db.execute<{ blocked: boolean }>(
              sql`SELECT ${editor.pid}::integer = ANY(pg_blocking_pids(${buyer.pid})) AS blocked`);
            if (row.blocked) return;
            await new Promise(resolve => setTimeout(resolve, 10));
          }
          throw Error('Buyer did not reach the order lock while the zero quote was observable');
        });
        expect(await pending).toMatchObject({ status: 400, msg: '订单金额或积分已变化，请刷新后重新确认支付' });
      } finally { await pending; }
    }));
    await assertEffects(q, false, '');
    expect(queue).not.toHaveBeenCalled();
  });

  it('rolls back the points debit after a failed paid transition, then permits one explicit retry', async () => {
    const q = await quote();
    await fixture.exec(`CREATE FUNCTION public.fixture_skip_paid() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN IF NEW.paid = 1 THEN RETURN NULL; END IF; RETURN NEW; END $$;
      CREATE TRIGGER fixture_skip_paid BEFORE UPDATE ON public.store_order FOR EACH ROW EXECUTE FUNCTION public.fixture_skip_paid()`);
    try {
      expect(await pay(fixture.db, q, 'alipay')).toMatchObject({ status: 400, msg: '订单付款状态未更新' });
      await assertEffects(q, false, '');
      expect(queue).not.toHaveBeenCalled();
    } finally {
      await fixture.exec('DROP TRIGGER fixture_skip_paid ON public.store_order; DROP FUNCTION public.fixture_skip_paid()');
    }
    expect(await pay(fixture.db, q, 'alipay')).toMatchObject({ status: 200, data: { paid: true, pay_type: 'alipay' } });
    await assertEffects(q, true, 'alipay');
  });
});
