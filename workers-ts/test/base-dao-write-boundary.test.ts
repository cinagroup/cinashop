import { describe, expect, it } from 'vitest';
import { drizzle } from 'drizzle-orm/pg-proxy';
import { integer, pgTable, serial, text, type AnyPgTable } from 'drizzle-orm/pg-core';
import { BaseDao, type DB } from '../src/dao/BaseDao';

const sample = pgTable('boundary_item', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  stock: integer('stock').notNull(),
});

// A read-path hook override must never become a write-path hook.
class GuardDao extends BaseDao<typeof sample> {
  protected override get fromTable(): AnyPgTable {
    throw new Error('read-only table hook must not be used for writes');
  }
}

// The driver is a SQL-generation test double only: no PostgreSQL connection,
// transaction, catalog, trigger, constraint or server execution is claimed.
function setup() {
  const calls: Array<{sql: string; params: unknown[]; method: string}> = [];
  const responses: unknown[][][] = [];
  const proxy = drizzle(async (sql, params, method) => {
    calls.push({ sql, params: [...params], method });
    return { rows: responses.shift() ?? [] };
  });
  const dao = new GuardDao(proxy as unknown as DB, sample);
  return { dao, calls, responses };
}

describe('BaseDao write builder table boundary', () => {
  it('uses the original table for save, update and delete with scoped parameters', async () => {
    const { dao, calls, responses } = setup();
    responses.push([[7, 'item', 8]]);
    expect(await dao.save({ name: 'item', stock: 8 })).toEqual({ id: 7, name: 'item', stock: 8 });
    await dao.update(7, { name: 'changed' });
    await dao.delete({ id: 7 });
    expect(calls).toHaveLength(3);
    expect(calls[0]!.sql).toMatch(/^insert into "boundary_item"/i);
    expect(calls[0]!.sql).toMatch(/returning/i);
    expect(calls[0]!.params).toEqual(['item', 8]);
    expect(calls[1]!.sql).toMatch(/^update "boundary_item"/i);
    expect(calls[1]!.sql).toMatch(/where "boundary_item"\."id" = \$2/i);
    expect(calls[1]!.params).toEqual(['changed', 7]);
    expect(calls[2]!.sql).toMatch(/^delete from "boundary_item"/i);
    expect(calls[2]!.sql).toMatch(/where "boundary_item"\."id" = \$1/i);
    expect(calls[2]!.params).toEqual([7]);
  });

  it('keeps the increment and guarded decrement scoped and reports returned rows', async () => {
    const { dao, calls, responses } = setup();
    responses.push([], [[1]], []);
    await dao.inc({ id: 7 }, 'stock', 3);
    expect(await dao.dec({ id: 7 }, 'stock', 2)).toBe(true);
    expect(await dao.dec({ id: 7 }, 'stock', 2)).toBe(false);
    expect(calls).toHaveLength(3);
    for (const call of calls) expect(call.sql).toMatch(/^update "boundary_item"/i);
    expect(calls[0]!.sql).toContain('"boundary_item"."stock" + $1');
    expect(calls[0]!.params).toEqual([3, 7]);
    for (const call of calls.slice(1)) {
      expect(call.sql).toContain('"boundary_item"."stock" - $1');
      expect(call.sql).toContain('"boundary_item"."stock" >= $3');
      expect(call.sql).toMatch(/where .*"boundary_item"\."id" = \$2/i);
      expect(call.params).toEqual([2, 7, 2]);
      expect(call.sql).toMatch(/returning/i);
    }
  });

  it('rejects missing insert result and refuses invalid or unscoped writes before SQL', async () => {
    const { dao, calls } = setup();
    await expect(dao.save({ name: 'missing', stock: 1 })).rejects.toThrow('insert returned no row');
    expect(calls).toHaveLength(1);
    for (const id of [NaN, Infinity, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
      await expect(dao.update(id, { name: 'x' })).rejects.toThrow();
      await expect(dao.delete(id)).rejects.toThrow();
    }
    await expect(dao.update({}, { name: 'x' })).rejects.toThrow('Refusing unscoped update');
    await expect(dao.update({ unknown: 'x' }, { name: 'x' })).rejects.toThrow('Refusing unscoped update');
    await expect(dao.delete({})).rejects.toThrow('Refusing unscoped delete');
    await expect(dao.delete({ unknown: 1 })).rejects.toThrow('Refusing unscoped delete');
    await expect(dao.inc({}, 'stock', 1)).rejects.toThrow('Refusing unscoped increment');
    await expect(dao.dec({ unknown: 1 }, 'stock', 1)).rejects.toThrow('Refusing unscoped decrement');
    expect(calls).toHaveLength(1);
  });
});
