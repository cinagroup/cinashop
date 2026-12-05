import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { adminAssistedPay, adminAssistedPayStatus } from '../src/controllers/api/v1/AdminController';
import { errorHandler } from '../src/middleware/error';
import { execute as executeAdminRefund } from '../src/controllers/api/v1/AdminRefundOperationController';
import { v1Routes } from '../src/routes/v1/index';
import { createToken, md5 } from '../src/utils/jwt';
import { balanceLogs } from '../src/controllers/api/v1/UserFinanceController';
import { moneyList } from '../src/controllers/api/v1/V2UserCompatibilityController';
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
  await fixture.exec(`INSERT INTO public.system_config(menu_name, value, sort)
    VALUES ('balance_func_status','1',2147483647), ('yue_pay_status','1',2147483647)`);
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

async function quote(amount = '0.00', points = 3) {
  const orderNo = 'wx' + randomUUID().replaceAll('-', '').slice(0, 24);
  const [buyer] = await fixture.db.execute<{ uid: number }>(sql`INSERT INTO public."user"(now_money, integral)
    VALUES (21.50, 10) RETURNING uid`);
  const [order] = await fixture.db.execute<{ id: number }>(sql`INSERT INTO public.store_order
    (uid, order_id, "unique", pay_price, pay_integral, add_time)
    VALUES (${buyer.uid}, ${orderNo}, ${orderNo}, ${amount}, ${points}, extract(epoch FROM clock_timestamp())::int) RETURNING id`);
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

async function memberHistory(uid: number, type: 0 | 1 | 2) {
  const app = new Hono<{ Variables: AppVariables; Bindings: Env }>();
  app.get('/api/v2/user/money_list/:type', async (c, next) => {
    c.set('uid', uid);
    c.set('container', createContainerFromDb(fixture.db));
    await next();
  }, moneyList);
  const reply = await app.request('/api/v2/user/money_list/' + type, undefined, env);
  return reply.json();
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

async function assisted(db: DbClient, q: Quote, method: string | null, adminId = 52, buyerUid = q.uid, amount = '5.10') {
  const app = new Hono<{ Variables: AppVariables; Bindings: Env }>();
  app.onError(errorHandler);
  app.use('*', async (c, next) => {
    c.set('adminInfo', { id: adminId, account: 'fixture', realName: '', roles: '', divisionId: 0, level: 0 });
    c.set('applicationContainer', createContainerFromDb(db));
    await next();
  });
  app.post('/api/admin/order/pay/:uid', adminAssistedPay);
  app.get('/api/admin/order/pay/status', adminAssistedPayStatus);
  const reply = method === null
    ? await app.request('/api/admin/order/pay/status?order_id=' + q.orderNo, undefined, env)
    : await app.request('/api/admin/order/pay/' + buyerUid, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ uni: q.orderNo, paytype: method, expected_pay_price: amount }),
    }, env);
  return reply.json();
}

async function assistedQuote(amount = '5.10') {
  const q = await quote(amount);
  await fixture.db.execute(sql`UPDATE public.store_order SET is_channel=2, staff_id=52 WHERE id=${q.id}`);
  return q;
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

describe.sequential('buyer wallet and assisted cashier recovery on PostgreSQL 16', () => {
  it('commits one member expense after a suppressed history write is retried by two concurrent buyer requests', async () => {
    const q = await quote('5.10');
    await fixture.db.execute(sql`INSERT INTO public.store_order_cart_info(uid, oid, cart_id, "unique", cart_info)
      VALUES (${q.uid}, ${q.id}, 'a', ${q.orderNo + 'a'}, ${JSON.stringify({ productInfo: { store_name: '🦊二三四五六七八九十' } })}),
             (${q.uid}, ${q.id}, 'b', ${q.orderNo + 'b'}, ${JSON.stringify({ product: { storeName: '第二件' } })})`);
    await fixture.exec(`CREATE FUNCTION public.fixture_skip_money() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN IF NEW.type='pay_product' THEN RETURN NULL; END IF; RETURN NEW; END $$;
      CREATE TRIGGER fixture_skip_money BEFORE INSERT ON public.user_money FOR EACH ROW EXECUTE FUNCTION public.fixture_skip_money()`);
    try {
      expect(await pay(fixture.db, q, 'yue')).toMatchObject({ status: 400, msg: '余额消费明细未写入' });
      await assertEffects(q, false, '');
      expect(queue).not.toHaveBeenCalled();
    } finally {
      await fixture.exec('DROP TRIGGER fixture_skip_money ON public.user_money; DROP FUNCTION public.fixture_skip_money()');
    }

    const replies = await fixture.withPeer!(peer => Promise.all([pay(peer.db, q, 'yue'), pay(fixture.db, q, 'yue')]));
    for (const reply of [...replies, await pay(fixture.db, q, 'yue')]) {
      expect(reply).toMatchObject({ status: 200, data: { order_id: q.orderNo, paid: true, pay_type: 'yue' } });
    }
    expect(await fixture.db.execute(sql`SELECT now_money, integral FROM public."user" WHERE uid=${q.uid}`))
      .toEqual([{ now_money: '16.40', integral: 7 }]);
    expect(await fixture.db.execute(sql`SELECT link_id, number, balance FROM public.user_bill
      WHERE uid=${q.uid} AND type='pay_product'`)).toEqual([{ link_id: q.orderNo, number: '5.10', balance: '16.40' }]);
    expect(await fixture.db.execute(sql`SELECT m.add_time = o.pay_time AS same_time FROM public.user_money m
      JOIN public.store_order o ON m.link_id=o.id::text WHERE o.id=${q.id}`)).toEqual([{ same_time: true }]);
    expect(await fixture.db.execute(sql`SELECT event_key FROM public.store_order_outbox WHERE aggregate_id=${q.id}`))
      .toEqual([{ event_key: `order.paid:${q.id}` }]);
    expect(queue).toHaveBeenCalledTimes(1);

    const row = { uid: q.uid, link_id: String(q.id), title: '购买🦊二三四五六七八九等', type: 'pay_product',
      type_name: '商城购物', number: '5.10', balance: '16.40', mark: '余额支付5.10元购买商品', pm: 0, status: 1 };
    for (const type of [0, 1] as const) {
      expect(await memberHistory(q.uid, type)).toMatchObject({ status: 200, data: { count: 1, list: [{ ...row, refund_status: '' }] } });
    }
    expect(await memberHistory(q.uid, 2)).toMatchObject({ status: 200, data: { count: 0, list: [] } });
    const other = await quote();
    expect(await memberHistory(other.uid, 1)).toMatchObject({ status: 200, data: { count: 0, list: [] } });
    await fixture.db.execute(sql`INSERT INTO public.store_order_refund(store_order_id,uid,order_id,refund_type)
      VALUES (${q.id}, ${q.uid}, ${q.orderNo + 'r'}, 6)`);
    expect(await memberHistory(q.uid, 1)).toMatchObject({ status: 200, data: { count: 1, list: [{ ...row, refund_status: '已退款' }] } });
  });

  it('preserves posted PHP history and the actual account balance when an already-paid order is retried', async () => {
    const q = await quote('5.10', 0);
    await fixture.db.execute(sql`UPDATE public.store_order SET paid=1, pay_type='yue', pay_time=1700000000 WHERE id=${q.id}`);
    await fixture.db.execute(sql`INSERT INTO public.user_money(uid,link_id,type,title,number,balance,pm,mark,status,add_time)
      VALUES (${q.uid},${String(q.id)},'pay_product','购买原商品',5.10,16.40,0,'余额支付5.10元购买商品',1,1700000000)`);
    const before = await memberHistory(q.uid, 1);
    expect(before).toMatchObject({ status: 200, data: { count: 1, list: [{ link_id: String(q.id), title: '购买原商品',
      number: '5.10', balance: '16.40', add_time: '2023/11/15 06:13', refund_status: '' }] } });
    expect(await pay(fixture.db, q, 'yue')).toMatchObject({ status: 200, data: { paid: true, pay_type: 'yue' } });
    expect(await memberHistory(q.uid, 1)).toEqual(before);
    expect(await fixture.db.execute(sql`SELECT now_money FROM public."user" WHERE uid=${q.uid}`)).toEqual([{ now_money: '21.50' }]);
    expect(await fixture.db.execute(sql`SELECT id FROM public.user_bill WHERE uid=${q.uid}`)).toHaveLength(0);
    expect(queue).not.toHaveBeenCalled();
  });

  it.each(['status', 'delete_time'] as const)('rechecks %s after waiting on a concurrent account revocation', async field => {
    const q = await quote('5.10', 0);
    await fixture.withPeer!(editor => fixture.withPeer!(async buyer => {
      let pending: ReturnType<typeof pay> | undefined;
      try {
        await editor.db.transaction(async tx => {
          await tx.execute(field === 'status'
            ? sql`UPDATE public."user" SET status=0 WHERE uid=${q.uid}`
            : sql`UPDATE public."user" SET delete_time=clock_timestamp() WHERE uid=${q.uid}`);
          pending = pay(buyer.db, q, 'yue');
          const deadline = Date.now() + 2000;
          while (Date.now() < deadline) {
            const [row] = await fixture.db.execute<{ blocked: boolean }>(sql`SELECT
              ${editor.pid}::integer = ANY(pg_blocking_pids(${buyer.pid})) AS blocked`);
            if (row.blocked) return;
            await new Promise(resolve => setTimeout(resolve, 10));
          }
          throw Error('Wallet debit did not wait on the buyer row');
        });
        expect(await pending).toMatchObject({ status: 400 });
      } finally { await pending; }
    }));
    await assertEffects(q, false, '');
    expect(queue).not.toHaveBeenCalled();
  });

  it('rolls back a missing wallet ledger write, then rejects a cash or QR acknowledgement of the wallet debit', async () => {
    const q = await assistedQuote();
    await fixture.exec(`CREATE FUNCTION public.fixture_skip_bill() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN IF NEW.type='pay_product' THEN RETURN NULL; END IF; RETURN NEW; END $$;
      CREATE TRIGGER fixture_skip_bill BEFORE INSERT ON public.user_bill FOR EACH ROW EXECUTE FUNCTION public.fixture_skip_bill()`);
    try {
      expect(await pay(fixture.db, q, 'yue')).toMatchObject({ status: 400, msg: '余额扣款账单未写入' });
      await assertEffects(q, false, '');
      expect(queue).not.toHaveBeenCalled();
    } finally {
      await fixture.exec('DROP TRIGGER fixture_skip_bill ON public.user_bill; DROP FUNCTION public.fixture_skip_bill()');
    }
    const replies = await fixture.withPeer!(peer => Promise.all([pay(peer.db, q, 'yue'), pay(fixture.db, q, 'yue')]));
    for (const reply of replies) expect(reply).toMatchObject({ status: 200, data: { paid: true, pay_type: 'yue' } });
    for (const rail of ['cash', 'weixin', 'alipay']) expect(await assisted(fixture.db, q, rail)).toMatchObject({ status: 400 });
    expect(await assisted(fixture.db, q, null)).toMatchObject({ status: 200, data: { order_id: q.orderNo, status: true } });
    expect(await fixture.db.execute(sql`SELECT now_money, integral FROM public."user" WHERE uid=${q.uid}`))
      .toEqual([{ now_money: '16.40', integral: 7 }]);
    expect(await fixture.db.execute(sql`SELECT type, pm, number, balance FROM public.user_bill WHERE uid=${q.uid} ORDER BY id`))
      .toEqual([{ type: 'storeIntegral_use_integral', pm: 0, number: '3.00', balance: '7.00' },
        { type: 'pay_product', pm: 0, number: '5.10', balance: '16.40' }]);
    expect(await fixture.db.execute(sql`SELECT paid, pay_type, trade_no FROM public.store_order WHERE id=${q.id}`))
      .toEqual([{ paid: 1, pay_type: 'yue', trade_no: '' }]);
    expect(await fixture.db.execute(sql`SELECT change_type FROM public.store_order_status WHERE oid=${q.id}`)).toHaveLength(0);
    expect(await fixture.db.execute(sql`SELECT event_key FROM public.store_order_outbox WHERE aggregate_id=${q.id}`))
      .toEqual([{ event_key: `order.paid:${q.id}` }]);
    expect(queue).toHaveBeenCalledTimes(1);
  });

  it('recovers the same audited cash action after a lost reply and refuses ambiguous or unrelated receipts', async () => {
    const q = await assistedQuote();
    const run = (db: DbClient) => assisted(db, q, 'cash');
    expect(await assisted(fixture.db, q, 'cash', 53)).toMatchObject({ status: 404 });
    expect(await assisted(fixture.db, q, 'cash', 52, q.uid + 1)).toMatchObject({ status: 404 });
    expect(await assisted(fixture.db, q, 'cash', 52, q.uid, '0.00')).toMatchObject({ status: 400 });
    const replies = await fixture.withPeer!(peer => Promise.all([run(peer.db), run(fixture.db)]));
    for (const reply of [...replies, await run(fixture.db)]) expect(reply).toMatchObject({ status: 200, data: { status: 'SUCCESS' } });
    expect(await fixture.db.execute(sql`SELECT change_type FROM public.store_order_status WHERE oid=${q.id}`))
      .toEqual([{ change_type: 'admin_assisted_pay' }]);
    await fixture.db.execute(sql`INSERT INTO public.store_order_status(oid,change_type,change_message,change_time)
      SELECT oid,change_type,change_message,change_time FROM public.store_order_status WHERE oid=${q.id}`);
    expect(await run(fixture.db)).toMatchObject({ status: 400, msg: '无法核对原代客收款记录，请查询支付状态' });
    expect(await assisted(fixture.db, q, null)).toMatchObject({ status: 200, data: { status: true } });
    expect(await fixture.db.execute(sql`SELECT now_money, integral FROM public."user" WHERE uid=${q.uid}`))
      .toEqual([{ now_money: '21.50', integral: 7 }]);
    expect(queue).toHaveBeenCalledTimes(1);
  });

  it('aborts a cash settlement with missing audit evidence and retries after rollback', async () => {
    const q = await assistedQuote();
    await fixture.exec(`CREATE FUNCTION public.fixture_skip_cash_audit() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN IF NEW.change_type='admin_assisted_pay' THEN RETURN NULL; END IF; RETURN NEW; END $$;
      CREATE TRIGGER fixture_skip_cash_audit BEFORE INSERT ON public.store_order_status FOR EACH ROW EXECUTE FUNCTION public.fixture_skip_cash_audit()`);
    try {
      expect(await assisted(fixture.db, q, 'cash')).toMatchObject({ status: 400, msg: '订单收款审计未写入' });
      await assertEffects(q, false, '');
      expect(queue).not.toHaveBeenCalled();
    } finally {
      await fixture.exec('DROP TRIGGER fixture_skip_cash_audit ON public.store_order_status; DROP FUNCTION public.fixture_skip_cash_audit()');
    }
    expect(await assisted(fixture.db, q, 'cash')).toMatchObject({ status: 200, data: { status: 'SUCCESS' } });
    expect(queue).toHaveBeenCalledTimes(1);
  });
});

describe.sequential('member wallet refund history through the Admin refund operation on PostgreSQL 16', () => {
  async function executeRefund(db: DbClient, admin: number, refund: { id: number; orderNo: string; uid: number; oid: number }, key: string) {
    const app = new Hono<{ Variables: AppVariables; Bindings: Env }>();
    app.onError(errorHandler);
    app.post('/adminapi/refund/operations/execute/:id', async (c, next) => {
      c.set('container', createContainerFromDb(db));
      c.set('adminId', admin);
      c.set('adminInfo', { id: admin, account: 'fixture', realName: '', roles: '', divisionId: 0, level: 0 });
      c.set('socketAuthId', admin);
      c.set('socketAuthVersion', md5('wallet-refund-test'));
      c.set('socketTokenExp', Math.floor(Date.now() / 1000) + 3600);
      await next();
    }, executeAdminRefund);
    const reply = await app.request('/adminapi/refund/operations/execute/' + refund.id, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key, 'X-Refund-Operation-Scope': `v1:admin:${admin}` },
      body: JSON.stringify({ version: 'admin-refund-operation-v1', action: 'refund',
        review: { uid: refund.uid, storeOrderId: refund.oid, storeId: 0, supplierId: 0, orderId: refund.orderNo, refundPrice: '2.55' },
        decision: { applyType: 1, refundType: 0, received: false } }),
    }, env);
    return reply.json();
  }

  it.each([[false, 'user_money', '余额退款明细未写入'], [true, 'user_bill', '余额退款账单未写入']] as const)(
    'rolls back a suppressed refund record and recovers concurrent approval for split=%s', async (split, suppressedTable, message) => {
    const q = await quote('5.10', 0);
    const [staff] = await fixture.db.execute<{ id: number }>(sql`INSERT INTO public.system_admin(account,pwd,admin_type,level,status,is_del)
      VALUES (${randomUUID().slice(0, 24)},'wallet-refund-test',1,0,1,0) RETURNING id`);
    await fixture.db.execute(sql`UPDATE public.store_order SET total_num=2 WHERE id=${q.id}`);
    await fixture.db.execute(sql`INSERT INTO public.store_order_cart_info(uid,oid,cart_id,cart_num,cart_info)
      VALUES (${q.uid},${q.id},'100',2,${JSON.stringify({ productInfo: { store_name: '原订单商品' } })})`);
    expect(await pay(fixture.db, q, 'yue')).toMatchObject({ status: 200, data: { paid: true } });

    let oid = q.id;
    if (split) {
      await fixture.db.execute(sql`UPDATE public.store_order SET pid=-1 WHERE id=${q.id}`);
      const [child] = await fixture.db.execute<{ id: number }>(sql`INSERT INTO public.store_order
        (uid,order_id,"unique",pid,paid,pay_type,total_num,pay_price,status)
        VALUES (${q.uid},${q.orderNo + 'c'},${q.orderNo + 'c'},${q.id},1,'yue',2,5.10,2) RETURNING id`);
      oid = child.id;
      await fixture.db.execute(sql`INSERT INTO public.store_order_cart_info(uid,oid,cart_id,cart_num,cart_info)
        VALUES (${q.uid},${oid},'101',2,${JSON.stringify({ product: { storeName: '子单商品' } })})`);
    } else {
      await fixture.db.execute(sql`UPDATE public.store_order SET status=2 WHERE id=${oid}`);
    }
    const refundNo = q.orderNo + 'r';
    const [application] = await fixture.db.execute<{ id: number }>(sql`INSERT INTO public.store_order_refund
      (store_order_id,uid,order_id,apply_type,refund_num,refund_price)
      VALUES (${oid},${q.uid},${refundNo},1,1,2.55) RETURNING id`);
    const request = { id: application.id, uid: q.uid, oid, orderNo: refundNo }, key = randomUUID();
    const run = (db: DbClient) => executeRefund(db, staff.id, request, key);
    await fixture.exec(`CREATE FUNCTION public.fixture_skip_refund_money() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN IF NEW.type='pay_product_refund' THEN RETURN NULL; END IF; RETURN NEW; END $$;
      CREATE TRIGGER fixture_skip_refund_money BEFORE INSERT ON public.${suppressedTable} FOR EACH ROW EXECUTE FUNCTION public.fixture_skip_refund_money()`);
    try {
      expect(await run(fixture.db)).toMatchObject({ status: 400, msg: message });
      expect(await fixture.db.execute(sql`SELECT now_money FROM public."user" WHERE uid=${q.uid}`)).toEqual([{ now_money: '16.40' }]);
      expect(await fixture.db.execute(sql`SELECT refund_type, refunded_price FROM public.store_order_refund WHERE id=${application.id}`))
        .toEqual([{ refund_type: 0, refunded_price: '0.00' }]);
      expect(await fixture.db.execute(sql`SELECT id FROM public.user_bill WHERE uid=${q.uid} AND type='pay_product_refund'`)).toHaveLength(0);
      expect(await fixture.db.execute(sql`SELECT id FROM public.store_order_status WHERE oid=${oid} AND change_type='refund_price'`)).toHaveLength(0);
      expect(await memberHistory(q.uid, 2)).toMatchObject({ status: 200, data: { count: 0, list: [] } });
    } finally {
      await fixture.exec(`DROP TRIGGER fixture_skip_refund_money ON public.${suppressedTable}; DROP FUNCTION public.fixture_skip_refund_money()`);
    }
    const replies = await fixture.withPeer!(peer => Promise.all([run(peer.db), run(fixture.db)]));
    for (const reply of [...replies, await run(fixture.db)]) {
      expect(reply).toMatchObject({ status: 200, data: { receipt: { outcome: 'balance-settled' } } });
    }
    expect(await fixture.db.execute(sql`SELECT now_money FROM public."user" WHERE uid=${q.uid}`)).toEqual([{ now_money: '18.95' }]);
    expect(await fixture.db.execute(sql`SELECT link_id,number,balance FROM public.user_bill WHERE uid=${q.uid} AND type='pay_product_refund'`))
      .toEqual([{ link_id: refundNo, number: '2.55', balance: '18.95' }]);
    expect(await memberHistory(q.uid, 2)).toMatchObject({ status: 200, data: { count: 1, list: [{
      uid: q.uid, link_id: String(q.id), title: '购买原订单商品', type_name: '商城购物退款', type: 'pay_product_refund',
      number: '2.55', balance: '18.95', pm: 1, status: 1, mark: '订单余额退款2.55元',
    }] } });
    expect(await memberHistory(q.uid, 0)).toMatchObject({ status: 200, data: { count: 2 } });
  });
});

describe.sequential('registered member balance statistics on PostgreSQL 16', () => {
  async function balance(uid: number, query = '') {
    const app = new Hono<{ Variables: AppVariables; Bindings: Env }>();
    app.onError(errorHandler);
    app.get('/api/user/balance', async (c, next) => {
      c.set('uid', uid);
      c.set('container', createContainerFromDb(fixture.db));
      await next();
    }, balanceLogs);
    const response = await app.request('/api/user/balance' + query, undefined, env);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    return await response.json() as { status: number; data: unknown };
  }

  it('reads the three account statistics after one wallet payment and replay', async () => {
    const q = await quote('5.10');
    const other = await quote();
    expect(await balance(q.uid)).toMatchObject({ status: 200, data: { now_money: '21.50', recharge: 0, orderStatusSum: 0 } });
    for (let i = 0; i < 2; i++) expect(await pay(fixture.db, q, 'yue')).toMatchObject({ status: 200, data: { paid: true } });
    const result = await balance(q.uid, '?uid=' + other.uid + '&page=2');
    expect(result.status).toBe(200);
    expect(result.data).toEqual({ now_money: '16.40', recharge: 0, orderStatusSum: 5.1 });
    expect((await balance(other.uid)).data).toEqual({ now_money: '21.50', recharge: 0, orderStatusSum: 0 });
    expect(await memberHistory(q.uid, 1)).toMatchObject({ data: { count: 1, list: [{ number: '5.10', pm: 0 }] } });
  });

  it('sums only posted recharge types and effective paid orders including split children', async () => {
    const q = await quote('17.82', 0);
    const other = await quote('88.00', 0);
    // Historical read fixtures exercise the PHP filter rules independently of gateway side effects.
    await fixture.db.execute(sql`INSERT INTO public.user_money (uid, pm, status, type, number) VALUES
      (${q.uid},1,1,'system_add',0.01), (${q.uid},1,1,'recharge',0.02), (${q.uid},1,1,'extract',0.04),
      (${q.uid},1,1,'lottery_add',0.08), (${q.uid},1,1,'newcomer_add',0.16), (${q.uid},1,1,'level_add',0.32),
      (${q.uid},1,0,'recharge',99), (${q.uid},0,1,'recharge',99), (${q.uid},1,1,'pay_product_refund',99),
      (${other.uid},1,1,'recharge',24)`);
    await fixture.db.execute(sql`INSERT INTO public.user_bill (uid, pm, status, category, type, number)
      VALUES (${q.uid},1,1,'now_money','recharge',99)`);
    await fixture.db.execute(sql`UPDATE public.store_order SET pid=-1,paid=1 WHERE id=${q.id}`);
    await fixture.db.execute(sql`UPDATE public.store_order SET paid=1 WHERE id=${other.id}`);
    await fixture.db.execute(sql`INSERT INTO public.store_order (uid, order_id, "unique", pid, paid, is_del, refund_status, pay_price)
      SELECT ${q.uid}, ${q.orderNo}::text || i, ${q.orderNo}::text || i, parent_id, paid, deleted, refund, price
      FROM (VALUES (1, ${q.id}::int, 1,0,0,7.12), (2, ${q.id}::int,1,0,3,10.70),
        (3,0,1,0,0,1.01), (4,0,0,0,0,90), (5,0,1,1,0,91), (6,0,1,0,2,92), (7,0,1,0,1,93))
        AS orders(i,parent_id,paid,deleted,refund,price)`);
    expect((await balance(q.uid)).data).toEqual({ now_money: '21.50', recharge: 0.63, orderStatusSum: 18.83 });
    expect((await balance(other.uid)).data).toEqual({ now_money: '21.50', recharge: 24, orderStatusSum: 88 });
  });
});

describe.sequential('signed integral exchange order reads on disposable PostgreSQL 16', () => {
  const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
  const key = randomUUID();
  const readEnv = { ...env, APP_KEY: key };
  let owner = 0, other = 0, ownerToken = '', otherToken = '';
  const ids: Record<string, number> = {};
  const prefix = 'ex' + randomUUID().replaceAll('-', '').slice(0, 10);
  let before: unknown;

  async function state() {
    return fixture.db.execute(sql`SELECT
      (SELECT jsonb_agg(to_jsonb(o) ORDER BY id) FROM public.store_order o WHERE uid IN (${owner},${other})) AS orders,
      (SELECT jsonb_agg(to_jsonb(r) ORDER BY id) FROM public.store_order_refund r WHERE uid IN (${owner},${other})) AS refunds,
      (SELECT jsonb_agg(jsonb_build_array(uid,now_money,integral) ORDER BY uid) FROM public."user" WHERE uid IN (${owner},${other})) AS accounts,
      (SELECT count(*) FROM public.user_bill WHERE uid IN (${owner},${other})) AS receipts,
      (SELECT count(*) FROM public.user_money WHERE uid IN (${owner},${other})) AS movements,
      (SELECT count(*) FROM public.store_order_outbox WHERE aggregate_id IN
        (SELECT id FROM public.store_order WHERE uid IN (${owner},${other}))) AS events`);
  }

  beforeAll(async () => {
    const addMember = async (account: string) => {
      const [row] = await fixture.db.execute<{ uid: number }>(sql`INSERT INTO public."user"(account, pwd, integral, now_money)
        VALUES (${prefix + account}, 'fixture-only', 321, 17.04) RETURNING uid`);
      return { uid: row.uid, token: (await createToken(row.uid, 'api', md5('fixture-only'), key)).token };
    };
    ({ uid: owner, token: ownerToken } = await addMember('a'));
    ({ uid: other, token: otherToken } = await addMember('b'));
    app.use('*', async (c, next) => { c.set('container', createContainerFromDb(fixture.db)); await next(); });
    app.onError(errorHandler);
    app.route('/api', v1Routes);
    async function order(name: string, opts: {
      uid?: number; type?: number; pid?: number; paid?: number; status?: number; refund?: number; stage?: number;
      deleted?: number; systemDeleted?: number; created?: number; paidAt?: number; alias?: string;
    } = {}) {
      const [row] = await fixture.db.execute<{ id: number }>(sql`INSERT INTO public.store_order
        (uid,order_id,"unique",type,pid,paid,status,refund_status,refund_type,is_del,is_system_del,add_time,pay_time,pay_price)
        VALUES (${opts.uid ?? owner},${prefix + name},${prefix + (opts.alias ?? 'key-' + name)},${opts.type ?? 4},
          ${opts.pid ?? 0},${opts.paid ?? 1},${opts.status ?? 0},${opts.refund ?? 0},${opts.stage ?? 0},
          ${opts.deleted ?? 0},${opts.systemDeleted ?? 0},${opts.created ?? 100},${opts.paidAt ?? 0},3.10)
        RETURNING id`);
      ids[name] = row.id;
    }
    await order('pending', { paid: 0 });
    await order('complete', { status: 3, created: 300, paidAt: 301 });
    await order('ordinary', { type: 0, status: 3 });
    await order('parent', { pid: -1 });
    await order('child', { pid: ids.parent, status: 3, created: 300, paidAt: 300, alias: 'pending' });
    await order('refund', { refund: 1, stage: 4 });
    await order('refunded', { refund: 2, stage: 6 });
    await order('deleted', { deleted: 1 });
    await order('system-deleted', { systemDeleted: 1 });
    await order('foreign', { uid: other, alias: 'key-pending' });
    await fixture.db.execute(sql`INSERT INTO public.store_order_refund(store_order_id,uid,order_id,refund_type)
      VALUES (${ids.refund},${owner},${prefix+'r'},4)`);
    before = await state();
  });

  interface OrderRow { uid: number; id: number; type: number; paid: number; orderId: string }
  async function read<T>(path: string, token = ownerToken) {
    const res = await app.request('/api/' + path, { headers: token ? { Authorization: token } : {} }, readEnv);
    expect(res.status).toBe(200);
    if (token) expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    return await res.json() as { status: number; data: T };
  }
  async function list(path: string, names: string[], token = ownerToken) {
    const res = await read<OrderRow[]>(path, token);
    expect(res.status).toBe(200);
    expect(res.data.map(o => o.orderId)).toEqual(names.map(n => prefix + n));
    expect(res.data.every(o => o.uid === (token === ownerToken ? owner : other))).toBe(true);
    return res.data;
  }

  it('intersects business type, lifecycle and refund stage and pages all orders by physical id', async () => {
    const all = ['refunded', 'refund', 'child', 'complete', 'pending'];
    const path = 'order/list?type=4&uid=' + other;
    const rows = await list(path, all);
    expect(rows.map(o => [o.type, o.paid])).toEqual([[4,1],[4,1],[4,1],[4,1],[4,0]]);
    await list(path+'&page=1&limit=2', all.slice(0, 2));
    await list(path+'&page=2&limit=2', all.slice(2, 4));
    await list(path+'&page=3&limit=2', ['pending']);
    await list(path+'&status=0', ['pending']);
    await list(path+'&status=4', ['complete', 'child']);
    await list('order/list?status=4', ['complete', 'child', 'ordinary']);
    await list(path+'&status=-3&refund_type=2', ['refund']);
    await list(path+'&status=-3&refund_type=4', ['refunded']);
    await list('order/list?type=4&uid='+owner, ['foreign'], otherToken);
    for (const invalid of ['type=4&type=0','type=NaN','type=4&status=0&status=4','type=4&page=2zzz']) {
      expect(await read('order/list?'+invalid)).toMatchObject({ status: 400, data: null });
    }
    expect(await read('order/list?type=4', '')).toMatchObject({ status: 410000, data: null });
    expect(await state()).toEqual(before);
  });

  it('resolves only owned visible generic detail identities and restricts dedicated history to paid exchange orders', async () => {
    await list('store_integral/order/list?uid='+other, ['complete','child','refunded','refund','parent']);
    await list('store_integral/order/list?page=2&limit=2', ['refunded','refund']);
    await list('store_integral/order/list?uid='+owner, ['foreign'], otherToken);
    for (const identity of [prefix+'pending', String(ids.pending), prefix+'key-pending']) {
      expect(await read('order/detail/'+identity)).toMatchObject({ status: 200,
        data: { id: ids.pending, type: 4, paid: 0, uid: owner, orderId: prefix+'pending' } });
    }
    expect(await read('order/detail/'+prefix+'parent')).toMatchObject({ status: 200,
      data: { id: ids.parent, splitOrders: [{ id: ids.child, uid: owner }] } });
    expect(await read('store_integral/order/detail/'+prefix+'child')).toMatchObject({ status: 200,
      data: { id: ids.child, type: 4, paid: 1, uid: owner, status_name: '已完成' } });
    for (const path of ['order/detail/', 'store_integral/order/detail/']) {
      for (const name of ['foreign','deleted','system-deleted']) {
        expect(await read(path+prefix+name+'?uid='+other)).toMatchObject({ status: 404, data: null });
      }
    }
    for (const identity of [prefix+'pending',prefix+'ordinary',String(ids.complete),prefix+'key-complete']) {
      expect(await read('store_integral/order/detail/'+identity)).toMatchObject({ status: 404, data: null });
    }
    expect(await read('order/detail/'+prefix+'key-pending',otherToken)).toMatchObject({
      status: 200, data: { uid: other, id: ids.foreign, orderId: prefix+'foreign' },
    });
    expect(await read('order/detail/'+prefix+'key-complete',otherToken)).toMatchObject({ status: 404, data: null });
    expect(await state()).toEqual(before);
  });
});
