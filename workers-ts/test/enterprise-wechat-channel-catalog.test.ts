import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { drizzle, PostgresJsPreparedQuery } from "drizzle-orm/postgres-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Container } from "../src/lib/di";
import { requiredAdminPermission } from "../src/services/admin/AdminPermissionService";
import { EnterpriseWechatCatalogService } from "../src/services/work/EnterpriseWechatCatalogService";

function fixture() {
  const queries: { sql: string; params: unknown[] }[] = [];
  // Compile the actual catalog's Drizzle SELECTs without any database/client
  // connection. The hosted PG16 fixture verifies row filtering and counts.
  vi.spyOn(PostgresJsPreparedQuery.prototype, "execute").mockImplementation(async function (
    this: PostgresJsPreparedQuery<{ execute: unknown; all: unknown; values: unknown }>,
  ) {
    const query = this.getQuery();
    queries.push(query);
    return query.sql.startsWith("select count(") ? [{ value: 1 }] : [];
  });
  const db = drizzle.mock();
  const catalog = new EnterpriseWechatCatalogService({ db } as unknown as Container);
  return { catalog, queries };
}

afterEach(() => vi.restoreAllMocks());

describe("Imported channel-code catalog query boundary", () => {
  it("is reached through the existing authorized business route and leaves writes unavailable", () => {
    const routes = readFileSync(resolve(import.meta.dirname, "../src/routes/adminapi.ts"), "utf8");
    const controller = readFileSync(
      resolve(import.meta.dirname, "../src/controllers/api/v1/AdminEnterpriseWechatController.ts"), "utf8",
    );
    expect(routes).toContain(
      'adminapiRoutes.get("/work/channel_code", adminAuth, AdminEnterpriseWechat.channels)',
    );
    expect(controller).toContain('jsonOk(c, await service(c).channels(c.req.query()))');
    expect(requiredAdminPermission("GET", "/adminapi/work/channel_code")).toBe("enterprise_wechat.view");
    for (const [verb, path] of [["post", ""], ["put", "/:id"], ["delete", "/:id"]]) {
      expect(routes).toContain(
        `adminapiRoutes.${verb}("/work/channel_code${path}", adminAuth, AdminEnterpriseWechat.remoteWriteUnavailable)`,
      );
      expect(requiredAdminPermission(verb.toUpperCase(), `/adminapi/work/channel_code${path ? "/1" : ""}`))
        .toBe("enterprise_wechat.manage");
    }
    expect(controller).toContain("501");
  });
  it.each([
    [{ cate_id: "4", type: "", name: "", status: "0" }, [
      '"work_channel_code"."status" = $1', '"work_channel_code"."cate_id" = $2',
    ], [0, 4]],
    [{ cate_id: "0" }, ['"work_channel_code"."cate_id" = $1'], [0]],
    [{ cate_id: "4", type: "0" }, ['"work_channel_code"."type" = $1'], [0]],
    [{ cate_id: "4", name: "campaign" }, ['"work_channel_code"."name" ilike $1'], ["%campaign%"]],
    [{ cate_id: "4", keyword: "a%b_", type: "1" }, [
      '"work_channel_code"."type" = $1', '"work_channel_code"."name" ilike $2',
    ], [1, "%a\\%b\\_%"]],
    [{ cate_id: "4", name: "campaign", type: "0" }, [
      '"work_channel_code"."type" = $1', '"work_channel_code"."name" ilike $2',
    ], [0, "%campaign%"]],
    [{ cate_id: "invalid", type: "0" }, ['"work_channel_code"."type" = $1'], [0]],
    [{ cate_id: "", status: "" }, [], []],
  ] as const)("compiles identical count and page filters for %j", async (query, predicates, params) => {
    const { catalog, queries } = fixture();
    const response = await catalog.channels({ ...query, page: "2", limit: "5" });
    expect(response).toMatchObject({
      count: 1,
      catalog_authority: "postgresql_imported_history",
      remote_write_authority: "not_migrated_requires_idempotent_outbox",
      pii_display: "masked",
    });
    expect(queries).toHaveLength(2);
    const count = queries.find(query => query.sql.startsWith("select count("))!;
    const page = queries.find(query => !query.sql.startsWith("select count("))!;
    const expectedWhere = [
      '"work_channel_code"."delete_time" is null', ...predicates,
    ];
    const expected = expectedWhere.length > 1 ? `(${expectedWhere.join(" and ")})` : expectedWhere[0];
    expect(count.sql.split(" where ")[1]).toBe(expected);
    expect(page.sql.split(" where ")[1]?.split(" order by ")[0]).toBe(expected);
    expect(count.params).toEqual(params);
    expect(page.params).toEqual([...params, 5, 5]);
    expect(page.sql).toContain('order by "work_channel_code"."create_time" desc, "work_channel_code"."id" desc');
  });

  it.each([
    [{ cate_id: "-1" }, "渠道码分类格式错误"],
    [{ cate_id: "2.5" }, "渠道码分类格式错误"],
    [{ type: "invalid" }, "渠道码类型格式错误"],
    [{ type: "256", name: "campaign" }, "渠道码类型格式错误"],
  ] as const)("rejects malformed filter %j before querying", async (query, message) => {
    const { catalog, queries } = fixture();
    await expect(catalog.channels(query)).rejects.toThrow(message);
    expect(queries).toEqual([]);
  });
});

describe("Channel category selector source boundaries", () => {
  it("selects only platform work-category selector metadata with legacy sort and visibility", async () => {
    const { catalog, queries } = fixture();
    expect(await catalog.channelCategories()).toEqual([]);
    expect(queries).toEqual([{
      sql: 'select "id", "name", "sort" from "category" where ("category"."group" = $1 and "category"."type" = $2 and "category"."owner_id" = $3 and "category"."relation_id" = $4) order by "category"."sort" desc, "category"."id" desc',
      params: [4, 0, 0, 0],
    }]);
  });
  it("retains the original selector and scopes the independent local category mutations", () => {
    const registered = readFileSync(resolve(import.meta.dirname, "../src/routes/adminapi.ts"), "utf8");
    expect(registered).toContain('adminapiRoutes.get("/work/channel/cate", adminAuth, AdminEnterpriseWechat.channelCategories)');
    expect(requiredAdminPermission("GET", "/adminapi/work/channel/cate")).toBe("enterprise_wechat.view");
    expect(requiredAdminPermission("POST", "/adminapi/work/channel/cate")).toBe("enterprise_wechat.manage");
    expect(registered.match(/^adminapiRoutes\.(?:post|put|delete)\(["']\/work\/channel\/cate.*$/gmu)).toEqual([
      'adminapiRoutes.post("/work/channel/cate", privateExactAdminWrite, adminAuth, AdminWorkCategory.add);',
      'adminapiRoutes.put("/work/channel/cate/:id", privateExactAdminWrite, adminAuth, AdminWorkCategory.edit);',
      'adminapiRoutes.delete("/work/channel/cate/:id", privateExactAdminWrite, adminAuth, AdminWorkCategory.remove);',
    ]);
    expect(requiredAdminPermission("GET", "/adminapi/work/channel/cate/create")).toBe("work_channel_category.manage");
    expect(requiredAdminPermission("DELETE", "/adminapi/work/channel/cate/2")).toBe("enterprise_wechat.manage");
  });
});
