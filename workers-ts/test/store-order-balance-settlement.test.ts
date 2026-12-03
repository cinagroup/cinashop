import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Container } from '../src/lib/di';
import type { Env } from '../src/env';
import { storeOrder, storeOrderInvoice, user, userBill } from '../src/models/schema';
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

function scenario(read: Partial<typeof initial> = {}, locked: Partial<typeof initial> = {}) {
  const quoted = { ...initial, ...read };
  let state = { order: { ...quoted, ...locked }, bills: [] as string[], updates: [] as string[] };
  const attempts: string[] = [];
  let suppressPaidUpdate = false;
  const container = {
    storeOrderDao: { findByOrderId: async () => ({ ...quoted }) },
    db: {
      async transaction(action: (tx: unknown) => Promise<unknown>) {
        const staged = structuredClone(state);
        const tx = {
          select: () => ({ from: () => ({ where: () => ({ limit: () => ({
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
            values: async (bill: { type: string }) => {
              expect(table).toBe(userBill);
              staged.bills.push(bill.type);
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

  it('settles unchanged zero cash with points and skips balance funding readiness', async () => {
    const f = scenario({ payPrice: '0.00' });
    expect(await f.pay('weixin')).toEqual({ order_id: initial.orderId, paid: true, pay_type: 'yue' });
    expect(effects.readiness).not.toHaveBeenCalled();
    expect(f.state().updates).toEqual(['integral']);
    expect(f.state().bills).toEqual(['storeIntegral_use_integral']);
    expect(effects.admission).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ expectedAmountCents: 0 }));
  });

  it('retries a lost response once against the locked balance result', async () => {
    const f = scenario();
    const result = await f.pay();
    expect(await f.pay()).toEqual(result);
    expect(f.state().updates).toEqual(['integral', 'nowMoney']);
    expect(f.state().bills).toEqual(['storeIntegral_use_integral', 'pay_product']);
    expect(effects.enqueue).toHaveBeenCalledTimes(1);
    expect(effects.dispatch).toHaveBeenCalledTimes(1);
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

  it.each(['yue', 'cash'])('aborts the entire %s transaction when the paid UPDATE returns no row', async method => {
    const f = scenario();
    const pay = () => method === 'yue' ? f.pay() : applyStoreOrderPayment(f.container, { orderId: initial.id, payType: method });
    f.suppress(true);
    await expect(pay()).rejects.toThrow('订单付款状态未更新');
    expect(f.attempts).toEqual(method === 'yue' ? ['integral', 'nowMoney', 'order'] : ['integral', 'order']);
    expect(f.state()).toEqual({ order: initial, bills: [], updates: [] });
    expect(effects.enqueue).not.toHaveBeenCalled();
    f.suppress(false);
    await pay();
    expect(f.state().order).toMatchObject({ paid: 1, payType: method });
    expect(effects.enqueue).toHaveBeenCalledTimes(1);
  });
});
