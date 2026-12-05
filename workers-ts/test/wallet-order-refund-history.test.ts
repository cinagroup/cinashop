import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import type { DbClient } from '../src/lib/di';
import { storeOrder, storeOrderCartInfo, userMoney } from '../src/models/schema';
import { recordWalletOrderRefundHistory } from '../src/services/order/WalletOrderMoneyHistory';

function model(parentPresent = true, suppress = false) {
  const reads: unknown[][] = [];
  const entries: (typeof userMoney.$inferInsert)[] = [];
  const db = {
    select: () => ({ from: (table: unknown) => ({ where: (condition: SQL) => {
      reads.push(new PgDialect().sqlToQuery(condition).params);
      if (table === storeOrder) return { limit: async () => parentPresent ? [{ id: 30, uid: 5 }] : [] };
      expect(table).toBe(storeOrderCartInfo);
      return { orderBy: async () => [{ cartInfo: JSON.stringify({ productInfo: { store_name: '原付款商品' } }) }] };
    } }) }),
    insert: (table: unknown) => ({ values: (row: typeof userMoney.$inferInsert) => {
      expect(table).toBe(userMoney);
      return { returning: async () => {
        if (suppress) return [];
        entries.push(row);
        return [{ id: 8 }];
      } };
    } }),
  } as unknown as DbClient;
  const credit = (pid: number) => recordWalletOrderRefundHistory(db,
    { id: 12, uid: 5, pid } as typeof storeOrder.$inferSelect, '2.55', '18.95', 1710000000);
  return { credit, entries, reads };
}

describe('member wallet refund history', () => {
  it.each([0, -1, 30])('uses the confirmed physical payment and its purchase title for pid=%i', async pid => {
    const f = model();
    await f.credit(pid);
    const payment = pid > 0 ? 30 : 12;
    expect(f.reads).toEqual(pid > 0 ? [[30, 5, 1, 'yue'], [payment]] : [[payment]]);
    expect(f.entries).toEqual([{ uid: 5, linkId: String(payment), type: 'pay_product_refund', title: '购买原付款商品',
      number: '2.55', balance: '18.95', mark: '订单余额退款2.55元', pm: 1, status: 1, addTime: 1710000000 }]);
  });

  it('rejects an unconfirmed parent payment without creating a financial entry', async () => {
    const f = model(false);
    await expect(f.credit(30)).rejects.toThrow('无法核对余额退款的原支付订单');
    expect(f.entries).toEqual([]);
    expect(f.reads).toEqual([[30, 5, 1, 'yue']]);
  });

  it('surfaces a suppressed income insert to the refund transaction', async () => {
    const f = model(true, true);
    await expect(f.credit(0)).rejects.toThrow('余额退款明细未写入');
    expect(f.entries).toEqual([]);
  });
});
