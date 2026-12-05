import { describe, expect, it } from 'vitest';
import { eq, getTableColumns, sql } from 'drizzle-orm';
import { alias, integer, pgTable, pgView, text } from 'drizzle-orm/pg-core';
import { drizzle } from 'drizzle-orm/postgres-js';
import type { Table } from 'drizzle-orm/table';
import type { PgDeleteBase } from 'drizzle-orm/pg-core/query-builders/delete';
import type { PostgresJsQueryResultHKT } from 'drizzle-orm/postgres-js/session';
import type { PgSelectBuilder } from 'drizzle-orm/pg-core/query-builders/select';
import type { CreatePgSelectFromBuilderMode, SelectedFields, TableLikeHasEmptySelection } from 'drizzle-orm/pg-core/query-builders/select.types';
import type { GetSelectTableName, GetSelectTableSelection } from 'drizzle-orm/query-builders/select.types';
import type { PgTable } from 'drizzle-orm/pg-core/table';
import type { PgViewBase } from 'drizzle-orm/pg-core/view-base';
import type { SQL } from 'drizzle-orm/sql';
import type { Subquery } from 'drizzle-orm/subquery';
import type { DrizzleTypeError, Equal } from 'drizzle-orm/utils';
import type { SelectTable } from '../src/lib/drizzle-select-table';

const records = pgTable('records', { id: integer('id').primaryKey(), label: text('label') });
const peers = alias(records, 'peers');
const db = drizzle.mock();
const nested = db.select({ id: records.id }).from(records).as('recent');
const view = pgView('recent_records', { id: integer('id') }).existing();

// The original Drizzle 0.45.2 signature remains the last, general overload.
type Source = PgTable | Subquery | PgViewBase | SQL;
type Valid<T extends Source> = TableLikeHasEmptySelection<T> extends true
  ? DrizzleTypeError<"Cannot reference a data-modifying statement subquery if it doesn't contain a `returning` clause"> : T;
interface Original<S extends SelectedFields | undefined, M extends 'db' | 'qb'> {
  from<T extends Source>(source: Valid<T>): CreatePgSelectFromBuilderMode<M, GetSelectTableName<T>,
    S extends undefined ? GetSelectTableSelection<T> : S, S extends undefined ? 'single' : 'partial'>;
}
type Assert<T extends true> = T;
type Projection = { value: typeof records.label };

export type SourceContracts = [
  Assert<Equal<PgTable['$inferInsert'], {}>>, Assert<Equal<PgTable['_']['inferInsert'], {}>>,
  Assert<SelectTable extends PgTable ? true : false>,
  Assert<Equal<Parameters<PgSelectBuilder<undefined>['from']>, Parameters<Original<undefined, 'db'>['from']>>>,
  Assert<Equal<ReturnType<PgSelectBuilder<undefined>['from']>, ReturnType<Original<undefined, 'db'>['from']>>>,
];

// Both directions must remain assignable even when the caller's source and
// builder mode are unresolved. Keep generic calls in this compile-only body.
export function genericSource<T extends Source, S extends SelectedFields | undefined, M extends 'db' | 'qb'>(
  current: PgSelectBuilder<S, M>, original: Original<S, M>, source: Valid<T>,
) {
  const upstream = original.from<T>(source), selected = current.from<T>(source);
  const toOriginal: typeof upstream = selected, fromOriginal: typeof selected = upstream;
  return [toOriginal, fromOriginal] as const;
}

export function genericTable<T extends SelectTable, S extends SelectedFields | undefined, M extends 'db' | 'qb'>(
  current: PgSelectBuilder<S, M>, original: Original<S, M>, source: Valid<T> & (T extends Subquery ? never : T),
) {
  const upstream = original.from<T>(source), selected = current.from<T>(source);
  const toOriginal: typeof upstream = selected, fromOriginal: typeof selected = upstream;
  return [toOriginal, fromOriginal] as const;
}

export function checkSources(upstream: Original<undefined, 'db'>, partial: Original<Projection, 'db'>,
  mixed: typeof records | typeof nested, invalid: Omit<typeof records, '$inferInsert'> & { $inferInsert: null },
  malformed: Omit<typeof records, '_'> & { _: Omit<typeof records._, 'inferInsert'> & { inferInsert: undefined } },
  fallback: Omit<typeof records, '$inferInsert'> & { $inferInsert: string },
) {
  const fresh = db.select(), projection = db.select({ value: records.label });
  const a = fresh.from(records), b = upstream.from(records);
  const c = fresh.from(peers), d = upstream.from(peers);
  const e = fresh.from(nested), f = upstream.from(nested);
  const g = fresh.from(view), h = upstream.from(view);
  const i = fresh.from(sql`records`), j = upstream.from(sql`records`);
  const k = fresh.from(mixed), l = upstream.from(mixed);
  const m = projection.from(records), n = partial.from(records);
  const o = fresh.from(fallback), p = upstream.from(fallback);
  const joined = db.select({ label: peers.label, id: records.id }).from(records).leftJoin(peers, eq(peers.id, records.id));
  type Checks = [Assert<Equal<typeof a, typeof b>>, Assert<Equal<typeof c, typeof d>>, Assert<Equal<typeof e, typeof f>>,
    Assert<Equal<typeof g, typeof h>>, Assert<Equal<typeof i, typeof j>>, Assert<Equal<typeof k, typeof l>>,
    Assert<Equal<typeof m, typeof n>>, Assert<Equal<typeof o, typeof p>>, Assert<Equal<Awaited<typeof joined>, { label: string | null; id: number }[]>>];
  const all: Checks = [true, true, true, true, true, true, true, true, true];
  // @ts-expect-error A table's inferred INSERT row cannot be null.
  fresh.from(invalid);
  // @ts-expect-error The second INSERT row view is required too.
  fresh.from(malformed);
  // @ts-expect-error A table-shaped object still needs its Drizzle SQL implementation.
  fresh.from({ _: records._, $inferInsert: {} });
  const noReturning = db.$with('removed').as(db.delete(records));
  // @ts-expect-error Drizzle rejects a data-modifying CTE without RETURNING.
  fresh.from(noReturning);
  fresh.from(db.$with('removed').as(db.delete(records).returning({ id: records.id })));
  return all;
}

type OriginalColumns = <T extends Table>(table: T) => T['_']['columns'];
type OriginalDelete = <T extends PgTable>(table: T) => PgDeleteBase<T, PostgresJsQueryResultHKT>;

export type ColumnAndDeleteContracts = [
  Assert<Equal<Parameters<typeof getTableColumns>, Parameters<OriginalColumns>>>,
  Assert<Equal<ReturnType<typeof getTableColumns>, ReturnType<OriginalColumns>>>,
  Assert<Equal<Parameters<typeof db.delete>, Parameters<OriginalDelete>>>,
  Assert<Equal<ReturnType<typeof db.delete>, ReturnType<OriginalDelete>>>,
];

export function checkTableOperations<T extends PgTable>(
  table: T, otherTable: Table, columns: OriginalColumns, remove: OriginalDelete,
  invalid: Omit<typeof records, '$inferInsert'> & { $inferInsert: null },
) {
  const actualColumns = getTableColumns(table), originalColumns = columns(table);
  const actualDelete = db.delete(table), originalDelete = remove(table);
  const aliasedColumns = getTableColumns(peers), originalAliased = columns(peers);
  const otherColumns = getTableColumns(otherTable), originalOtherColumns = columns(otherTable);
  const actualRows = db.delete(records).returning(), originalRows = remove(records).returning();
  type Checks = [
    Assert<Equal<typeof actualColumns, typeof originalColumns>>,
    Assert<Equal<typeof actualDelete, typeof originalDelete>>,
    Assert<Equal<typeof aliasedColumns, typeof originalAliased>>,
    Assert<Equal<typeof otherColumns, typeof originalOtherColumns>>,
    Assert<Equal<Awaited<typeof actualRows>, Awaited<typeof originalRows>>>,
    Assert<Equal<Awaited<typeof actualRows>, { id: number; label: string | null }[]>>,
  ];
  const matches: Checks = [true, true, true, true, true, true];
  // @ts-expect-error A malformed PostgreSQL table is not a column source.
  getTableColumns(invalid);
  // @ts-expect-error A malformed table cannot be deleted from.
  db.delete(invalid);
  // @ts-expect-error A view is not a DELETE target.
  db.delete(view);
  return matches;
}

describe('PostgreSQL table operations', () => {
  it('builds a parameterized DELETE returning actual table columns', () => {
    const { id } = getTableColumns(records);
    const query = db.delete(records).where(eq(id, 10)).returning({ id }).toSQL();
    expect(query.sql).toBe('delete from "records" where "records"."id" = $1 returning "id"');
    expect(query.params).toEqual([10]);
  });

  it('preserves nullable columns, table aliases and SQL bindings in real Drizzle builders', () => {
    const query = db.select({ label: peers.label }).from(records)
      .leftJoin(peers, eq(records.id, peers.id)).where(eq(records.id, 7)).toSQL();
    expect(query.sql).toBe('select "peers"."label" from "records" left join "records" "peers" on "records"."id" = "peers"."id" where "records"."id" = $1');
    expect(query.params).toEqual([7]);
  });
});
