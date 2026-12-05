import { DatabaseSync } from 'node:sqlite';
import { getTableColumns } from 'drizzle-orm';
import { storeOrder } from '@/models/schema';
import { drizzle } from 'drizzle-orm/pg-proxy';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Container } from '@/lib/di';
import type { Env } from '@/env';
import { AdminAssistedOrderService } from '@/services/admin/AdminAssistedOrderService';

// The status lookup uses portable SELECT/EXISTS. Execute the emitted query on
// synthetic rows to check root correlation and exact-vs-alias precedence.
describe('assisted payment status across cashier order origins', () => {
  let memory: DatabaseSync;
  let service: AdminAssistedOrderService;
  beforeEach(() => {
    memory = new DatabaseSync(':memory:');
    const columns = Object.values(getTableColumns(storeOrder)).map(column => `"${column.name}"`);
    memory.function('to_regclass', (_name) => null);
    memory.exec(`
      CREATE TABLE store_order(${columns.join(',')});
      CREATE TABLE store_order_status(id INTEGER, oid INTEGER, change_type TEXT);
      INSERT INTO store_order(id, pid, order_id, paid, staff_id, is_channel, is_del, is_system_del) VALUES
        (10,0,'ORDER',1,5,2,0,0), (11,0,'123_ORDER',1,5,2,0,0),
        (12,0,'CARD',1,5,2,0,0), (13,12,'CHILD',1,5,2,0,0), (14,0,'PENDING',0,5,2,0,0);
      UPDATE store_order SET uid = 7, add_time = 100, total_num = 1, pay_price = '1.00', status = 0, refund_status = 0;
      INSERT INTO store_order_status VALUES (80,11,'customer_ordinary_cashier_create'),
        (81,12,'customer_cashier_create');
    `);
    const db = drizzle(async (query, params, method) => {
      if (query.startsWith('SET TRANSACTION') || query.includes("set_config('statement_timeout'")) return { rows: [] };
      const statement = memory.prepare(query.replace(/\$\d+/g, '?'));
      statement.setReturnArrays(method === 'all');
      return { rows: statement.all(...params) as unknown as unknown[][] };
    });
    const container = { db: Object.assign(db, { transaction: (read: (tx: typeof db) => unknown) => read(db) }) };
    service = new AdminAssistedOrderService(container as unknown as Container, {} as Env);
  });
  afterEach(() => memory.close());

  it.each(['123_ORDER', 'CARD', 'CHILD'])('excludes customer order %s even when its numeric creator matches the Admin', async orderNo => {
    await expect(service.payStatus(5, { order_id: orderNo })).rejects.toThrow('订单不存在');
  });

  it('excludes both cashier origins from the records page, detail and cash submission', async () => {
    const rows = await service.placeList(5, {});
    expect(rows).toMatchObject([{ order_id: 'PENDING' }, { order_id: 'ORDER' }]);
    for (const orderNo of ['123_ORDER', 'CARD']) {
      await expect(service.placeDetail(5, orderNo)).rejects.toThrow('订单不存在');
      await expect(service.pay(5, 7, { uni: orderNo, paytype: 'cash', expected_pay_price: '1.00' }, '')).rejects.toThrow('订单不存在');
    }
  });

  it('preserves an owned historical order without an Admin audit and refuses another Admin', async () => {
    await expect(service.payStatus(5, { order_id: '456_ORDER' })).resolves.toEqual({ order_id: 'ORDER', status: true, time: 0 });
    await expect(service.payStatus(5, { order_id: 'PENDING' })).resolves.toEqual({ order_id: 'PENDING', status: false, time: 0 });
    await expect(service.payStatus(6, { order_id: 'ORDER' })).rejects.toThrow('订单不存在');
  });
});
