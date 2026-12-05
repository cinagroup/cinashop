import { drizzle } from 'drizzle-orm/pg-proxy';
import { describe, expect, it, vi } from 'vitest';
import type { Container } from '../src/lib/di';
import { recordSeckillVisit, type SeckillVisitReadReceipt } from '../src/services/activity/SeckillVisitService';

interface Visit {
  id: number; productId: number; productType: string; cateId: number;
  type: string; uid: number; count: number; content: string; addTime: number;
}
interface Log { id: number; type: string; productId: number; uid: number; visitNum: number; addTime: number }
interface Query { sql: string; params: unknown[] }

// Real Drizzle SQL construction/row mapping and withTx callback. The transport,
// transaction/rollback mechanics and persisted rows are synthetic. No database,
// provider, native lock or concurrency behavior is exercised by this fixture.
function fixture(options: { visits?: Visit[]; mode?: boolean; failAt?: 'lock' | 'log' | 'aggregate' | 'update' | 'lost-update' } = {}) {
  let visits = [...(options.visits ?? [])], logs: Log[] = [];
  const queries: Query[] = [], events: string[] = [];
  let inTransaction = false;
  const tx = drizzle(async (query, parameters) => {
    expect(inTransaction).toBe(true);
    const params = [...parameters];
    queries.push({ sql: query, params });
    if (/^SET TRANSACTION ISOLATION LEVEL READ COMMITTED, READ WRITE$/i.test(query)) {
      events.push('write-mode'); return { rows: [] };
    }
    if (/^SET LOCAL (?:lock|statement)_timeout=/i.test(query)) return { rows: [] };
    if (query.includes('current_setting')) { events.push('verify-mode'); return { rows: [[options.mode ?? true]] }; }
    if (query.includes('pg_advisory_xact_lock')) {
      events.push('lock');
      if (options.failAt === 'lock') throw new Error('synthetic lock denial');
      return { rows: [] };
    }
    if (/^insert into "store_product_log"/i.test(query)) {
      events.push('log');
      if (options.failAt === 'log') throw new Error('synthetic log denial');
      const [type, productId, uid, visitNum, addTime] = params as [string, number, number, number, number];
      const id = logs.length + 1;
      logs.push({ id, type, productId, uid, visitNum, addTime });
      return { rows: [[id]] };
    }
    if (/^select .* from "store_visit"/i.test(query)) {
      events.push('aggregate-read');
      const [uid, productId, productType, limit] = params;
      return { rows: visits.filter(row => row.uid === uid && row.productId === productId && row.productType === productType)
        .slice(0, limit as number).map(row => [row.id, row.count, row.addTime]) };
    }
    if (/^insert into "store_visit"/i.test(query)) {
      events.push('aggregate-insert');
      if (options.failAt === 'aggregate') throw new Error('synthetic insert denial');
      const [productId, productType, cateId, type, uid, count, content, addTime] = params as [number, string, number, string, number, number, string, number];
      const id = Math.max(0, ...visits.map(row => row.id)) + 1;
      visits.push({ id, productId, productType, cateId, type, uid, count, content, addTime });
      return { rows: [[id]] };
    }
    if (/^update "store_visit"/i.test(query)) {
      events.push('aggregate-update');
      if (options.failAt === 'update') throw new Error('synthetic update denial');
      if (options.failAt === 'lost-update') return { rows: [] };
      const [count, addTime, uid, productId, productType, id] = params;
      const target = visits.find(row => row.id === id && row.uid === uid && row.productId === productId && row.productType === productType);
      if (!target) return { rows: [] };
      visits = visits.map(row => row === target ? { ...row, count: count as number, addTime: addTime as number } : row);
      return { rows: [[target.id]] };
    }
    throw new Error(`Unexpected query: ${query}`);
  });
  const transaction = vi.fn(async (operation: (db: unknown) => Promise<unknown>) => {
    expect(inTransaction).toBe(false);
    const before = { logs: [...logs], visits: [...visits] };
    inTransaction = true; events.push('begin');
    try {
      const result = await operation(tx); events.push('commit'); return result;
    } catch (error) {
      logs = before.logs; visits = before.visits; events.push('rollback'); throw error;
    } finally { inTransaction = false; }
  });
  const container = { db: { transaction } } as unknown as Container;
  return { container, transaction, queries, events, logs: () => logs, visits: () => visits };
}

function event(uid = 0, activityId = 20, baseProductId = 70): SeckillVisitReadReceipt {
  return { uid, activityId, baseProductId };
}

function prior(overrides: Partial<Visit> = {}): Visit {
  return { id: 9, uid: 0, productId: 20, productType: 'seckill', cateId: 41, type: 'view',
    count: 5, content: 'existing', addTime: 100, ...overrides };
}

describe('seckill detail visit writer candidate', () => {
  it('appends the base-product log and inserts the activity aggregate for UID zero in one transaction', async () => {
    const f = fixture();
    const clock = vi.fn().mockReturnValueOnce(100).mockReturnValueOnce(101);
    expect(await recordSeckillVisit(f.container, event(), clock)).toBe('inserted');
    expect(f.logs()).toEqual([{ id: 1, type: 'visit', productId: 70, uid: 0, visitNum: 1, addTime: 100 }]);
    expect(f.visits()).toEqual([{ id: 1, productId: 20, productType: 'seckill', cateId: 70, type: 'view',
      uid: 0, count: 1, content: '', addTime: 101 }]);
    expect(f.events).toEqual(['begin','write-mode','verify-mode','lock','log','aggregate-read','aggregate-insert','commit']);
    expect(f.transaction).toHaveBeenCalledTimes(1);
    expect(clock).toHaveBeenCalledTimes(2);
    const lock = f.queries.find(q => q.sql.includes('pg_advisory_xact_lock'))!;
    expect(lock.params).toEqual([731615, '0:20:seckill']);
    const select = f.queries.find(q => q.sql.includes('from "store_visit"'))!;
    expect(select.params).toEqual([0, 20, 'seckill', 2]);
    expect(select.sql).toMatch(/"uid" = \$1 and "store_visit"\."product_id" = \$2 and "store_visit"\."product_type" = \$3/i);
    expect(select.sql).toMatch(/limit \$4 for update/i);
    expect(f.queries.some(q => /store_seckill|from "store_product"/.test(q.sql))).toBe(false);
  });

  it('always appends a log, but applies the strictly greater-than-20-second aggregate threshold', async () => {
    const f = fixture({ visits: [prior()] });
    expect(await recordSeckillVisit(f.container, event(), () => 120)).toBe('throttled');
    expect(f.visits()).toEqual([prior()]);
    const clock = vi.fn().mockReturnValueOnce(120).mockReturnValueOnce(121).mockReturnValueOnce(122);
    expect(await recordSeckillVisit(f.container, event(), clock)).toBe('incremented');
    expect(f.logs().map(row => row.addTime)).toEqual([120,120]);
    expect(f.visits()).toEqual([prior({ count: 6, addTime: 122 })]);
    expect(clock).toHaveBeenCalledTimes(3);
    const update = f.queries.find(q => q.sql.startsWith('update "store_visit"'))!;
    expect(update.params).toEqual([6,122,0,20,'seckill',9]);
    expect(update.sql).toMatch(/set "count" = \$1, "add_time" = \$2 where/i);
    expect(update.sql).not.toContain('"cate_id"');
    expect(f.events.filter(e => e === 'aggregate-update')).toEqual(['aggregate-update']);
  });

  it('isolates activity, UID and visit type even with the same base product', async () => {
    const ordinary = prior({ id: 2, productId: 20, productType: 'product' });
    const otherActor = prior({ id: 3, uid: 12 });
    const otherActivity = prior({ id: 4, productId: 21 });
    const f = fixture({ visits: [ordinary, otherActor, otherActivity] });
    expect(await recordSeckillVisit(f.container, event(11), () => 140)).toBe('inserted');
    expect(await recordSeckillVisit(f.container, event(11, 21), () => 140)).toBe('inserted');
    expect(f.visits().slice(0,3)).toEqual([ordinary, otherActor, otherActivity]);
    expect(f.visits().slice(3).map(row => [row.uid,row.productId,row.productType,row.cateId])).toEqual([[11,20,'seckill',70],[11,21,'seckill',70]]);
    expect(f.logs().map(row => [row.productId,row.uid])).toEqual([[70,11],[70,11]]);
    expect(f.queries.filter(q => q.sql.includes('pg_advisory_xact_lock')).map(q => q.params)).toEqual([[731615,'11:20:seckill'],[731615,'11:21:seckill']]);
  });

  it('fails on ambiguous duplicate aggregate rows without choosing/deleting one or committing the log', async () => {
    const rows = [prior(), prior({ id: 10, count: 17 })];
    const f = fixture({ visits: rows });
    await expect(recordSeckillVisit(f.container, event(), () => 140)).rejects.toThrow('重复聚合');
    expect(f.logs()).toEqual([]); expect(f.visits()).toEqual(rows);
    expect(f.events).toEqual(['begin','write-mode','verify-mode','lock','log','aggregate-read','rollback']);
  });

  it.each(['lock','log','aggregate','update','lost-update'] as const)('propagates %s failure and leaves both rows uncommitted', async failAt => {
    const rows = failAt === 'update' || failAt === 'lost-update' ? [prior()] : [];
    const f = fixture({ visits: rows, failAt });
    await expect(recordSeckillVisit(f.container, event(), () => 140)).rejects.toThrow();
    expect(f.logs()).toEqual([]); expect(f.visits()).toEqual(rows);
    expect(f.events.at(-1)).toBe('rollback'); expect(f.events).not.toContain('commit');
  });

  it('rejects the wrong transaction mode before lock or mutation', async () => {
    const f = fixture({ mode: false });
    await expect(recordSeckillVisit(f.container, event(), () => 140)).rejects.toThrow('可写的 READ COMMITTED');
    expect(f.events).toEqual(['begin','write-mode','verify-mode','rollback']);
    expect(f.logs()).toEqual([]); expect(f.visits()).toEqual([]);
  });

  it('refuses malformed event frames before opening a transaction (no request-field coercion)', async () => {
    const f = fixture();
    let getterRun = false;
    const getter = { uid: 0, activityId: 20, get baseProductId() { getterRun = true; return 70; } };
    const invalid: unknown[] = [null, {}, event(-1), event(0,0), event(0,20,0), event(2 ** 31),
      event(0,20,2 ** 31), { ...event(), uid: '9' }, { ...event(), time: 99 }, getter];
    for (const value of invalid) await expect(recordSeckillVisit(f.container, value as SeckillVisitReadReceipt, () => 140)).rejects.toThrow('参数错误');
    expect(getterRun).toBe(false);
    expect(f.transaction).not.toHaveBeenCalled(); expect(f.queries).toHaveLength(0);
  });

  it('does not wrap an overflowing count or invalid target-schema clock value', async () => {
    const rows = [prior({ count: 2 ** 31 - 1 })], f = fixture({ visits: rows });
    await expect(recordSeckillVisit(f.container, event(), () => 140)).rejects.toThrow('整数容量');
    expect(f.visits()).toEqual(rows); expect(f.logs()).toEqual([]);
    const next = fixture();
    const clock = vi.fn().mockReturnValueOnce(140).mockReturnValueOnce(2 ** 31);
    await expect(recordSeckillVisit(next.container, event(), clock)).rejects.toThrow('时间错误');
    expect(next.logs()).toEqual([]); expect(next.visits()).toEqual([]);
  });
});
