import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Container } from '../src/lib/di';
import { Hono } from 'hono';
import type { AppVariables, Env } from '../src/env';
import { orderPay } from '../src/controllers/api/v1/PayController';
import { storeOrder, storeOrderCartInfo, storeOrderInvoice, user, userBill, userMoney } from '../src/models/schema';
import { StoreOrderPayService, applyStoreOrderPayment } from '../src/services/order/StoreOrderPayService';

const effects = vi.hoisted(() => ({
  readiness: vi.fn(async () => ({ yue: { enabled: true } })),
  admission: vi.fn(),
  enqueue: vi.fn(async () => ({ id: 3, eventKey: 'paid' })),
  dispatch: vi.fn(),
}));
vi.mock('@/services/payment/PaymentReadinessService', () => ({ getPaymentReadiness: effects.readiness }));
vi.mock('@/services/payment/LocalPaymentAdmission', () => ({
  lockLocalPaymentAdmissionTx: vi.fn(), assertLocalPaymentAdmissionTx: effects.admission,
}));
vi.mock('@/services/payment/OrderPaymentPolicy', () => ({
  getOrderInvalidTime: async () => 0, assertMarketingOfflinePaymentAllowed: vi.fn(),
}));
vi.mock('@/services/activity/PinkLifecycleService', () => ({
  assertPinkOrderPayable: vi.fn(), activatePaidPink: vi.fn(),
}));
vi.mock('@/services/order/OrderOutboxService', () => ({
  enqueueOrderPaidEvent: effects.enqueue,
  OrderOutboxService: class { dispatchById = effects.dispatch; },
}));

const initial = {
  id: 12, uid: 6, orderId: 'buyer-order', type: 0, paid: 0, payType: '', payPrice: '5.10',
  payIntegral: 7, tradeNo: '', status: 0, isDel: 0, isSystemDel: 0, isChannel: 0,
};

function scenario(read: Partial<typeof initial> = {}, locked: Partial<typeof initial> = {}, carts: string[] = []) {
  const quoted = { ...initial, ...read };
  let state = { order: { ...quoted, ...locked }, bills: [] as string[], history: [] as (typeof userMoney.$inferInsert)[], updates: [] as string[] };
  const attempts: string[] = [];
  let suppressPaidUpdate = false;
  let suppressBalanceBill = false;
  let suppressMoney = false;
  const container = {
    storeOrderDao: { findByOrderId: async () => ({ ...quoted }) },
    db: {
      async transaction(action: (tx: unknown) => Promise<unknown>) {
        const staged = structuredClone(state);
        const tx = {
          select: () => ({ from: (table: unknown) => table === storeOrderCartInfo
            ? { where: () => ({ orderBy: async () => carts.map(cartInfo => ({ cartInfo })) }) }
            : ({ where: () => ({ limit: () => ({
            for: async (lock: string) => {
              expect(lock).toBe('update');
              return [{ ...staged.order }];
            },
          }) }) }) }),
          update: (table: unknown) => ({ set: (fields: Record<string, unknown>) => ({
            where: () => {
              if (table === storeOrderInvoice) return Promise.resolve();
              return {
                returning: async () => {
                  if (table === storeOrder) {
                    attempts.push('order');
                    if (suppressPaidUpdate) return [];
                    Object.assign(staged.order, fields);
                    return [staged.order];
                  }
                  expect(table).toBe(user);
                  const field = Object.keys(fields)[0]!;
                  attempts.push(field);
                  staged.updates.push(field);
                  return [{ uid: 6, integral: 50, nowMoney: '94.90' }];
                },
              };
            },
          }) }),
          insert: (table: unknown) => ({
            values: (bill: typeof userMoney.$inferInsert & {type: string}) => {
              if (table === userMoney) {
                if (suppressMoney) return { returning: async () => [] };
                staged.history.push(bill);
                return { returning: async () => [{ id: staged.history.length }] };
              }
              expect(table).toBe(userBill);
              if (bill.type === 'pay_product' && suppressBalanceBill) return { returning: async () => [] };
              staged.bills.push(bill.type);
              return { returning: async () => [{ id: staged.bills.length }] };
            },
          }),
        };
        const result = await action(tx);
        state = staged;
        return result;
      },
    },
  } as unknown as Container;
  const service = new StoreOrderPayService(container, {} as Env);
  return { container, pay: (method = 'yue') => service.pay(6, initial.orderId, method, 'h5'),
    suppressMoney: (value: boolean) => { suppressMoney = value; },
    suppressBill: (value: boolean) => { suppressBalanceBill = value; },
    state: () => state, attempts, suppress: (value: boolean) => { suppressPaidUpdate = value; } };
}

beforeEach(() => { vi.clearAllMocks(); });
describe('store order balance settlement with the original buyer and server-observed quote', () => {
  it.each([
    ['zero to positive', { payPrice: '0.00' }, { payPrice: '0.01' }, 'weixin'],
    ['positive to higher', {}, { payPrice: '6.10' }, 'yue'],
    ['positive to lower', {}, { payPrice: '0.01' }, 'yue'],
    ['points changed', {}, { payIntegral: 8 }, 'yue'],
    ['replacement row', {}, { id: 13 }, 'yue'],
  ] as const)('rejects %s before any debit', async (_name, read, locked, method) => {
    const f = scenario(read, locked);
    await expect(f.pay(method)).rejects.toThrow('请刷新后重新确认支付');
    expect(f.attempts).toEqual([]);
    expect(effects.enqueue).not.toHaveBeenCalled();
    expect(effects.dispatch).not.toHaveBeenCalled();
  });

  it.each(['weixin', 'alipay', 'offline', 'yue'])('records the selected %s label once on a free order with points', async method => {
    const f = scenario({ payPrice: '0.00' });
    const expected = { order_id: initial.orderId, paid: true, pay_type: method };
    expect(await f.pay(method)).toEqual(expected);
    expect(await f.pay(method)).toEqual(expected);
    expect(f.state().order).toMatchObject({ paid: 1, payType: method, tradeNo: '' });
    expect(effects.enqueue).toHaveBeenCalledTimes(1);
    expect(effects.readiness).not.toHaveBeenCalled();
    expect(f.state().updates).toEqual(['integral']);
    expect(f.state().history).toEqual([]);
    expect(f.state().bills).toEqual(['storeIntegral_use_integral']);
    expect(effects.admission).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ expectedAmountCents: 0 }));
  });

  it('rejects a competing free-order channel and a zero order already carrying an external trade number', async () => {
    const f = scenario({ payPrice: '0.00' });
    await f.pay('weixin');
    await expect(f.pay('alipay')).rejects.toThrow('订单已通过其他方式支付');
    expect(f.state().bills).toEqual(['storeIntegral_use_integral']);
    const conflict = scenario({ payPrice: '0.00' }, { paid: 1, payType: 'weixin', tradeNo: 'provider' });
    await expect(conflict.pay('weixin')).rejects.toThrow('订单已通过其他方式支付');
    expect(conflict.attempts).toEqual([]);
  });

  it('retries a lost response once against the locked balance result', async () => {
    const f = scenario();
    const result = await f.pay();
    expect(await f.pay()).toEqual(result);
    expect(f.state().updates).toEqual(['integral', 'nowMoney']);
    expect(f.state().bills).toEqual(['storeIntegral_use_integral', 'pay_product']);
    expect(effects.enqueue).toHaveBeenCalledTimes(1);
    expect(effects.dispatch).toHaveBeenCalledTimes(1);
    expect(f.state().history).toEqual([{
      uid: 6, linkId: '12', title: '购买', type: 'pay_product', pm: 0, status: 1,
      number: '5.10', balance: '94.90', mark: '余额支付5.10元购买商品', addTime: expect.any(Number),
    }]);
  });

  it.each([
    [[JSON.stringify({ productInfo: { store_name: '一二三四五六七八九十末' } })], '购买一二三四五六七八九十'],
    [['{', JSON.stringify({ product: { storeName: '🦊二三四五六七八九十' } }),
      JSON.stringify({ productInfo: { store_name: '第二项' } })], '购买🦊二三四五六七八九等'],
    [[JSON.stringify({ product: { storeName: '小盒|补充' } })], '购买小盒等'],
  ] as const)('uses the purchased cart snapshot in member history', async (rows, title) => {
    const f = scenario({}, {}, [...rows]);
    await f.pay();
    expect(f.state().history).toEqual([expect.objectContaining({ title })]);
  });

  it('rolls back points, wallet and the operational bill on a missing member money entry, then retries once', async () => {
    const f = scenario();
    f.suppressMoney(true);
    await expect(f.pay()).rejects.toThrow('余额消费明细未写入');
    expect(f.state()).toEqual({ order: initial, bills: [], history: [], updates: [] });
    expect(effects.enqueue).not.toHaveBeenCalled();
    f.suppressMoney(false);
    await f.pay();
    await f.pay();
    expect(f.state().history).toHaveLength(1);
    expect(f.state().updates).toEqual(['integral', 'nowMoney']);
    expect(effects.enqueue).toHaveBeenCalledTimes(1);
  });

  it.each([{ payType: 'weixin', tradeNo: 'provider' }, { payType: 'cash' }, { payType: 'yue', tradeNo: 'provider' }])(
    'rejects a concurrent payment with conflicting evidence %j', async winner => {
      const f = scenario({}, { paid: 1, ...winner });
      await expect(f.pay()).rejects.toThrow('订单已通过其他方式支付');
      expect(f.attempts).toEqual([]);
      expect(effects.enqueue).not.toHaveBeenCalled();
    },
  );

  it('rejects a change of buyer before touching the account', async () => {
    const f = scenario({}, { uid: 99 });
    await expect(f.pay()).rejects.toThrow('订单不属于当前用户');
    expect(f.attempts).toEqual([]);
  });

  it('rolls back both debits when the balance ledger insert is suppressed', async () => {
    const f = scenario();
    f.suppressBill(true);
    await expect(f.pay()).rejects.toThrow('余额扣款账单未写入');
    expect(f.attempts).toEqual(['integral', 'nowMoney']);
    expect(f.state()).toEqual({ order: initial, bills: [], history: [], updates: [] });
    expect(effects.enqueue).not.toHaveBeenCalled();
    f.suppressBill(false);
    await f.pay();
    expect(f.state().bills).toEqual(['storeIntegral_use_integral', 'pay_product']);
    expect(effects.enqueue).toHaveBeenCalledTimes(1);
  });

  it.each(['yue', 'cash'])('aborts the entire %s transaction when the paid UPDATE returns no row', async method => {
    const f = scenario();
    const pay = () => method === 'yue' ? f.pay() : applyStoreOrderPayment(f.container, { orderId: initial.id, payType: method });
    f.suppress(true);
    await expect(pay()).rejects.toThrow('订单付款状态未更新');
    expect(f.attempts).toEqual(method === 'yue' ? ['integral', 'nowMoney', 'order'] : ['integral', 'order']);
    expect(f.state()).toEqual({ order: initial, bills: [], history: [], updates: [] });
    expect(effects.enqueue).not.toHaveBeenCalled();
    f.suppress(false);
    await pay();
    expect(f.state().order).toMatchObject({ paid: 1, payType: method });
    expect(effects.enqueue).toHaveBeenCalledTimes(1);
  });
});

describe('buyer POST /api/order/pay', () => {
  function endpoint(f: ReturnType<typeof scenario>) {
    const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
    app.post('/api/order/pay', async (c, next) => {
      c.set('uid', initial.uid);
      c.set('container', f.container);
      await next();
    }, orderPay);
    return async (body: unknown) => (await app.request('/api/order/pay', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    }, {} as Env)).json();
  }

  it('defaults an omitted method to WeChat and requires explicit yue to debit a positive balance', async () => {
    const f = scenario(), request = endpoint(f);
    const wechat = vi.spyOn(StoreOrderPayService.prototype, 'wechatPay').mockResolvedValue({
      order_id: initial.orderId, paid: false, pay_type: 'weixin',
    });
    try {
      expect(await request({ uni: initial.orderId })).toMatchObject({ status: 200, data: { paid: false, pay_type: 'weixin' } });
      expect(wechat).toHaveBeenCalledTimes(1);
      expect(f.attempts).toEqual([]);
      expect(await request({ uni: initial.orderId, paytype: 'yue' })).toMatchObject({ status: 200, data: { paid: true, pay_type: 'yue' } });
      expect(f.state().bills).toEqual(['storeIntegral_use_integral', 'pay_product']);
    } finally { wechat.mockRestore(); }
  });

  it('rejects malformed order numbers, methods and channels before financial dispatch', async () => {
    const f = scenario(), request = endpoint(f);
    for (const body of [null, [], { uni: 2 }, { uni: '  ' }, { uni: initial.orderId, paytype: null },
      { uni: initial.orderId, paytype: [] }, { uni: initial.orderId, from: {} }]) {
      expect(await request(body)).toMatchObject({ status: 400, data: null });
    }
    expect(f.attempts).toEqual([]);
  });
});
