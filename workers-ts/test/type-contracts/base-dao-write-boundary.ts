import { integer, pgTable, serial, text } from "drizzle-orm/pg-core";
import type { BaseDao } from "../../src/dao/BaseDao";

const table = pgTable("base_dao_type_contract", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  stock: integer("stock").notNull().default(0),
});

type Row = typeof table.$inferSelect;
type Dao = BaseDao<typeof table>;
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends
  (<T>() => T extends B ? 1 : 2) ? true : false;
type Assert<T extends true> = T;

// Keep exact result types, including nullable lookup and numeric column value.
export type SaveResult = Assert<Equal<ReturnType<Dao["save"]>, Promise<Row>>>;
export type GetResult = Assert<Equal<ReturnType<Dao["get"]>, Promise<Row | null>>>;
export type ListResult = Assert<Equal<ReturnType<Dao["selectList"]>, Promise<Row[]>>>;

// This function is compile-only. The full unit tsconfig includes this file;
// it neither opens a connection nor imports the application's schema/DI graph.
export function assertWriteBoundaryTypes(dao: Dao): void {
  void dao.save({ name: "item", stock: 4 });
  void dao.save({}); // Existing save API intentionally accepts Partial inserts.
  void dao.update(1, { name: "renamed" });
  void dao.inc({ id: 1 }, "stock", 1);
  void dao.dec({ id: 1 }, "stock", 1);
  const value: Promise<number | null> = dao.value({ id: 1 }, "stock");
  void value;

  // @ts-expect-error Column values remain tied to the concrete insert model.
  void dao.save({ name: 123 });
  // @ts-expect-error An object literal cannot add an unknown insert column.
  void dao.save({ unknown: "value" });
  // @ts-expect-error Update must retain the insert model's numeric stock type.
  void dao.update(1, { stock: "four" });
  // @ts-expect-error Update cannot introduce an unknown column.
  void dao.update(1, { unknown: 1 });
  // @ts-expect-error Only concrete insert columns can be incremented.
  void dao.inc({ id: 1 }, "unknown", 1);
  // @ts-expect-error Only concrete insert columns can be decremented.
  void dao.dec({ id: 1 }, "unknown", 1);
  // @ts-expect-error Values can only be selected from concrete select columns.
  void dao.value({ id: 1 }, "unknown");
  // @ts-expect-error A numeric selected value must not become a string promise.
  const wrongValue: Promise<string | null> = dao.value({ id: 1 }, "stock");
  void wrongValue;
}
