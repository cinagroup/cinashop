import type { Table } from 'drizzle-orm/table';
import type { Subquery } from 'drizzle-orm/subquery';
import type { SQL } from 'drizzle-orm/sql';
import type { DrizzleTypeError } from 'drizzle-orm/utils';
import type { PgViewBase } from 'drizzle-orm/pg-core/view-base';
import type { PgTable } from 'drizzle-orm/pg-core/table';
import type { PgQueryResultHKT } from 'drizzle-orm/pg-core/session';
import type { PgDeleteBase } from 'drizzle-orm/pg-core/query-builders/delete';
import type { TablesRelationalConfig } from 'drizzle-orm/relations';
import type { GetSelectTableName, GetSelectTableSelection } from 'drizzle-orm/query-builders/select.types';
import type { CreatePgSelectFromBuilderMode, SelectedFields, TableLikeHasEmptySelection } from 'drizzle-orm/pg-core/query-builders/select.types';

// Drizzle 0.45.2 exposes the inferred INSERT row twice. On the base PgTable
// both types are {}. Concrete table rows are objects, and TS5 can verify the
// object constraint without expanding every required and defaulted column.
export interface SelectTable extends Omit<PgTable, '_' | '$inferInsert'> {
  readonly _: Omit<PgTable['_'], 'inferInsert'> & { readonly inferInsert: object };
  readonly $inferInsert: object;
}

declare module 'drizzle-orm/pg-core/query-builders/select' {
  interface PgSelectBuilder<TSelection extends SelectedFields | undefined, TBuilderMode extends 'db' | 'qb' = 'db'> {
    // A SelectTable already satisfies Table. Express that in the table-name
    // calculation so its conditional type can reuse the known base even for a
    // generic source. Subqueries go through Drizzle's original returning check.
    from<T extends SelectTable>(source: T extends Subquery ? never : T): CreatePgSelectFromBuilderMode<
      TBuilderMode,
      GetSelectTableName<T & Table>,
      TSelection extends undefined ? GetSelectTableSelection<T> : TSelection,
      TSelection extends undefined ? 'single' : 'partial'
    >;

    // Keep the general signature last for Parameters, ReturnType and callers
    // selecting views, aliased subqueries or raw SQL.
    from<T extends PgTable | Subquery | PgViewBase | SQL>(
      source: TableLikeHasEmptySelection<T> extends true
        ? DrizzleTypeError<"Cannot reference a data-modifying statement subquery if it doesn't contain a `returning` clause"> : T
    ): CreatePgSelectFromBuilderMode<TBuilderMode, GetSelectTableName<T>,
      TSelection extends undefined ? GetSelectTableSelection<T> : TSelection,
      TSelection extends undefined ? 'single' : 'partial'>;
  }
}

// Neither column discovery nor a DELETE needs to check the table's INSERT row.
// Preserve the general overloads for other dialects and generic table callers.
declare module 'drizzle-orm/utils' {
  function getTableColumns<T extends SelectTable>(table: T): T['_']['columns'];
  function getTableColumns<T extends Table>(table: T): T['_']['columns'];
}

declare module 'drizzle-orm/pg-core/db' {
  interface PgDatabase<
    TQueryResult extends PgQueryResultHKT,
    TFullSchema extends Record<string, unknown>,
    TSchema extends TablesRelationalConfig,
  > {
    delete<T extends SelectTable>(table: T): PgDeleteBase<T, TQueryResult>;
    delete<T extends PgTable>(table: T): PgDeleteBase<T, TQueryResult>;
  }
}
