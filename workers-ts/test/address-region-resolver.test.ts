import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import type { DbClient } from "../src/lib/di";
import { cityArea } from "../src/models/schema";
import { findCityAreaBySegments } from "../src/services/user/UserCenterService";

// No database is opened. Exercise actual Drizzle predicates and parameters
// over synthetic geography; this reproduces the collapsed-city path gap.
const synthetic = [
  { id: 1, parent: 0, path: "/", name: "测试直辖市" },
  { id: 2, parent: 1, path: "/1/", name: "测试直辖市" },
  { id: 3, parent: 2, path: "/1/2/", name: "测试区" },
  { id: 4, parent: 3, path: "/1/2/3/", name: "测试街道" },
  { id: 5, parent: 0, path: "/", name: "其他省" },
  { id: 6, parent: 5, path: "/5/", name: "其他市" },
  { id: 7, parent: 6, path: "/5/6/", name: "测试区" },
  { id: 8, parent: 7, path: "/5/6/7/", name: "测试街道" },
];
function model() {
  const predicates: unknown[][] = [];
  const db = {
    select: () => ({ from: (table: unknown) => {
      expect(table).toBe(cityArea);
      return { where: (condition: SQL) => {
        const { sql, params } = new PgDialect().sqlToQuery(condition);
        predicates.push(params);
        return { orderBy: () => ({ limit: async () => synthetic.filter(row => {
          if (sql.includes(' like ')) return row.path.startsWith(String(params[0]).slice(0, -1)) && row.name === params[1];
          return row.name === params[0] && (params.length < 2 || row.parent === params[1]);
        }).sort((a, b) => a.id - b.id).slice(0, 1) }) };
      } };
    } }),
  } as unknown as DbClient;
  return { db, predicates };
}
describe("authoritative address region walk", () => {
  it("uses the actual skipped municipality ancestor to resolve a street", async () => {
    const { db, predicates } = model();
    await expect(findCityAreaBySegments(db, ["测试直辖市", "测试区", "测试街道"])).resolves.toMatchObject({ id: 4, matched: 3 });
    expect(predicates).toEqual([["测试直辖市", 0], ["/1/%", "测试区"], ["/1/2/3/%", "测试街道"]]);
  });
  it("keeps ordinary provinces and duplicate district/street names scoped to their full paths", async () => {
    const { db, predicates } = model();
    await expect(findCityAreaBySegments(db, ["其他省", "其他市", "测试区", "测试街道"])).resolves.toMatchObject({ id: 8, matched: 4 });
    expect(predicates).toEqual([["其他省", 0], ["/5/%", "其他市"], ["/5/6/%", "测试区"], ["/5/6/7/%", "测试街道"]]);
  });
  it("keeps a missing street a partial match that addressSave rejects", async () => {
    const { db } = model();
    await expect(findCityAreaBySegments(db, ["测试直辖市", "测试区", "不存在"])).resolves.toMatchObject({ id: 3, matched: 2 });
  });
});
