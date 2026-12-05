import { describe, expect, it, vi } from 'vitest';
import type { Container } from '../src/lib/di';
import type { Env } from '../src/env';
import { storeOrder, storeOrderStatus } from '../src/models/schema';
import { AdminAssistedOrderService } from '../src/services/admin/AdminAssistedOrderService';

vi.mock('@/services/payment/LocalPaymentAdmission', () => ({ lockLocalPaymentAdmissionTx: vi.fn() }));

const paid = { id: 13, orderId: 'ORIGINAL', uid: 12, staffId: 4, isChannel: 2, pid: 0, isDel: 0,
  isSystemDel: 0, payPrice: '2.35', paid: 1, payType: 'cash', tradeNo: '', payTime: 90 };
const audit = { message: '管理员 4 确认代客订单 ORIGINAL 收款（买家 12，cash，2.35 元）', time: 90 };
function recover(changes: Partial<typeof paid>, audits: typeof audit[], method = 'cash') {
  const row = { ...paid, ...changes };
  const execute = async () => [{ present: false, customer_created: false }];
  const tx = {
    execute,
    select: () => ({ from: (table: unknown) => ({ where: () => ({ limit: () => {
      if (table === storeOrderStatus) return audits;
      expect(table).toBe(storeOrder);
      return { for: async () => [row] };
    } }) }) }),
  };
  const db = { execute, transaction: async (run: (db: unknown) => Promise<unknown>) => run(tx),
    select: () => ({ from: () => ({ where: () => ({ limit: async () => [row] }) }) }) };
  const service = new AdminAssistedOrderService({ db } as unknown as Container, {} as Env);
  return service.pay(4, 12, { uni: paid.orderId, expected_pay_price: row.payPrice, paytype: method }, '');
}

describe('assisted cashier submission after an existing payment', () => {
  it('recovers a matching cash audit and matching local zero-price label', async () => {
    expect(await recover({}, [audit])).toEqual({ status: 'SUCCESS', result: { order_id: paid.orderId } });
    expect(await recover({ payPrice: '0.00', payType: 'alipay' }, [{ ...audit, message: audit.message.replace('cash，2.35', 'alipay，0.00') }], 'alipay'))
      .toEqual({ status: 'SUCCESS', result: { order_id: paid.orderId } });
  });

  it.each(['cash', 'weixin', 'alipay'])('cannot acknowledge a member wallet debit as %s', async rail => {
    await expect(recover({ payType: 'yue' }, [], rail)).rejects.toThrow('查询支付状态');
  });

  it.each([{ rows: [] }, { rows: [audit, audit] }, { rows: [{ ...audit, message: '管理员 4 确认代客订单 ORIGINAL 收款' }] }, { rows: [{ ...audit, time: 91 }] }, { rows: [{ ...audit, message: 'other cashier' }] }])(
    'requires exactly one audit of the original actor, order and payment time %#', async ({ rows }) => {
      await expect(recover({}, rows)).rejects.toThrow('无法核对原代客收款记录');
    });

  it('rejects another selected method or external trade on a zero-price order', async () => {
    await expect(recover({ payPrice: '0.00', payType: 'weixin' }, [audit], 'alipay')).rejects.toThrow('其他方式');
    await expect(recover({ payPrice: '0.00', payType: 'weixin', tradeNo: 'external' }, [audit], 'weixin')).rejects.toThrow('其他方式');
  });
});
