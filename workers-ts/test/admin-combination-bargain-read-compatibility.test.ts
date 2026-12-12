import { readFileSync } from "node:fs";
import { Hono } from "hono";
import { getTableColumns, type SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it, vi } from "vitest";
import type { AppVariables, Env } from "@/env";
import type { Container } from "@/lib/di";
import { errorHandler } from "@/middleware/error";
import { storeBargain } from "@/models/schema";
import { AdminPermissionService, ADMIN_PERMISSION_GROUPS, canRetainOpaqueLegacyMenu, hasAdminPermission, requiredAdminPermission } from "@/services/admin/AdminPermissionService";
import { canonicalDefinitionId, legacyCombinationBargainReadRequestPermission, validateLegacyCombinationBargainRead } from "@/services/admin/AdminLegacyCombinationBargainReadInput";
import { AdminBargainDefinitionReadService } from "@/services/admin/AdminBargainDefinitionReadService";
import { AdminCombinationService } from "@/services/admin/AdminCombinationService";
import { AdminCombinationStatisticsService } from "@/services/admin/AdminCombinationStatisticsService";
import { AdminCombinationExportService } from "@/services/admin/AdminCombinationExportService";
import { AdminBargainRecordsService } from "@/services/admin/AdminBargainRecordsService";
import * as ActivityList from "@/services/admin/AdminActivityListService";
import { NotFoundException, ValidateException } from "@/utils/errors";
import { adminapiRoutes } from "@/routes/adminapi";

vi.mock("@/middleware/admin-runtime-auth", async () => {
  const { AdminPermissionService, requiredAdminPermission, hasAdminPermission } = await import("@/services/admin/AdminPermissionService");
  return { adminRuntimeAuthMiddleware: () => async (c: import("hono").Context, next: () => Promise<void>) => {
    const required = requiredAdminPermission(c.req.method, c.req.routePath);
    const [granted] = await new AdminPermissionService({} as Container).resolveManyRulePermissionKeys([c.req.header("x-fixture-permission") ?? ""]);
    if (!required || !hasAdminPermission(new Set(granted), required)) return c.json({ status: 400011, msg: "fixture denied", data: null });
    await next();
  }};
});

const combination = "/adminapi/marketing/combination", bargain = "/adminapi/marketing/bargain";
const currentCombination = "/adminapi/activity/combinations", currentBargain = "/adminapi/activity/bargain";
const url = (path: string) => new URL("https://fixture.invalid" + path);
const reads = [
  [combination, currentCombination, "combination.view"], [combination + "/:id", currentCombination + "/:id", "combination.view"],
  [bargain, currentBargain, "activity.view"], [bargain + "/:id", null, "activity.view"],
] as const;
const stats = ["head", "list", "order"].map(suffix => bargain + "/statistics/" + suffix);
const methods = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];
const participationReads = [
  [combination + "/statistics", "combination_group.view"],
  [combination + "/combine/list", "combination_group.view"],
  [combination + "/order_pink/:id", "combination_group.view"],
  [combination + "/statistics/head/:id", "combination_statistics.view"],
  [combination + "/statistics/list/:id", "combination_statistics.view"],
  [combination + "/statistics/order/:id", "combination_statistics.view"],
] as const;
const statusPaths = [combination, bargain].flatMap(base => [base + "/set_status/7/1", base + "/set_status/:id/:status"]);
const permissions = ["combination.view", "activity.view", "bargain_statistics.view", "bargain_record.view",
  "combination_export.view", "combination_group.view", "combination_statistics.view"] as const;
function appWithSyntheticActor() {
  const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
  app.use("*", async (c, next) => { c.set("container", {} as Container); await next(); });
  app.onError(errorHandler); app.route("/adminapi", adminapiRoutes);
  return app;
}
async function request(app: ReturnType<typeof appWithSyntheticActor>, path: string, permission: string, method = "GET") {
  const r = await app.request(path, { method, headers: { "x-fixture-permission": permission } }, {} as Env);
  return { http: r.status, cache: r.headers.get("Cache-Control"), body: await r.json<{ status: number; data: unknown }>() };
}

describe("exact old combination and bargain definition reads", () => {
  it("admits only the four new definition routes with existing permissions without changing independent statistics/record permissions", async () => {
    expect(ADMIN_PERMISSION_GROUPS.some(group => group.key === "bargain")).toBe(false);
    for (const [legacy, modern, permission] of reads) {
      for (const path of [legacy, legacy.replace(":id", "2147483647")]) {
        for (const method of methods) expect(requiredAdminPermission(method, path)).toBe(
          ["GET", "HEAD"].includes(method) ? permission
            : legacy.endsWith("/:id") && ["POST", "DELETE"].includes(method) ? permission.replace(".view", ".manage") : null);
      }
      expect(legacyCombinationBargainReadRequestPermission("GET", legacy)).toBe(permission);
      if (modern) expect(requiredAdminPermission("GET", modern)).toBe(permission);
      for (const path of [legacy.replace("/adminapi/", ""), legacy.replace("/adminapi/", "/api/admin/"),
        legacy.replace("/adminapi/", "/ADMINAPI/"), legacy + "/"])
        expect(requiredAdminPermission("GET", path)).toBeNull();
    }
    for (const base of [combination, bargain]) for (const suffix of ["/0", "/01", "/%31", "/2147483648", "/create", "/1/extra", "/:other", "/<id>"])
      expect(requiredAdminPermission("GET", base + suffix)).toBeNull();
    for (const path of statusPaths) for (const method of methods)
      expect(requiredAdminPermission(method, path)).toBe(method !== "PUT" ? null : path.startsWith(combination) ? "combination.manage" : "activity.manage");
    for (const base of stats) for (const method of methods) for (const id of ["7", ":id"])
      expect(requiredAdminPermission(method, base + "/" + id)).toBe("bargain_statistics.view");
    for (const [path, permission] of [
      ["/adminapi/marketing/bargain_list", "bargain_record.view"], ["/adminapi/marketing/bargain_list_info/7", "bargain_record.view"],
      [currentBargain + "-records", "bargain_record.view"], [currentBargain + "-statistics/7/head", "bargain_statistics.view"],
      [currentCombination + "/export", "combination_export.view"], ["/adminapi/activity/combination-groups", "combination_group.view"],
      ["/adminapi/activity/combination-statistics/7/head", "combination_statistics.view"],
    ]) expect(requiredAdminPermission("GET", path)).toBe(permission);
    const authority = new AdminPermissionService({} as Container);
    for (const source of [...permissions, "combination.manage", "activity.manage"]) {
      const [granted] = await authority.resolveManyRulePermissionKeys([source]);
      for (const target of permissions)
        expect(hasAdminPermission(new Set(granted), target)).toBe(source === target || source.replace(".manage", ".view") === target);
    }
  });
  it("separates global group reads from activity statistics on exact GET and HEAD paths", () => {
    for (const [template, permission] of participationReads) {
      for (const path of new Set([template, template.replace(":id", "7"), template.replace(":id", "2147483647")])) {
        for (const method of methods) {
          const expected = ["GET", "HEAD"].includes(method) ? permission : null;
          expect(requiredAdminPermission(method, path), path).toBe(expected);
          expect(legacyCombinationBargainReadRequestPermission(method, path), path).toBe(expected);
        }
        for (const invalid of [path.replace("/adminapi/", ""), path.replace("/adminapi/", "/api/admin/"),
          path.replace("/adminapi/", "/ADMINAPI/"), path + "/", path + "/extra", path + "?uid=1"])
          expect(requiredAdminPermission("GET", invalid), invalid).toBeNull();
      }
      if (template.includes(":id")) for (const id of ["", "0", "01", "%31", "2147483648", "1.0", "1/extra", ":other", "<id>"])
        expect(requiredAdminPermission("GET", template.replace(":id", id)), id).toBeNull();
    }
  });
  it("preserves opaque historic numeric definitions, existing canonical grants and exact existing statistics numeric non-grants", async () => {
    const base = { id: 1_900_020_001, pid: 0, type: 1, module: "", controller: "", action: "", authType: 2,
      apiUrl: "", methods: "GET", menuPath: "", uniqueAuth: "" };
    const legacy = [...reads.map(([path]) => path.replace(":id", "<id>")), ...statusPaths,
      ...[combination, bargain].flatMap(base => [base + "/0", base + "/7", base + "/:id", base + "/set_status/<id>/<status>"]),
      ...participationReads.flatMap(([path]) => path.includes(":id") ? [path, path.replace(":id", "7"), path.replace(":id", "<id>")] : [path])];
    const old = legacy.flatMap(apiUrl => methods.map(method => ({ apiUrl, methods: method, grants: [] as string[], opaque: true })));
    const retainedStats = stats.flatMap(path => methods.map(method => ({ apiUrl: path + "/<id>", methods: method, grants: [] as string[], opaque: false })));
    const modern = [{ apiUrl: currentCombination, methods: "GET", grants: ["combination.view"], opaque: false },
      { apiUrl: currentCombination + "/<id>", methods: "GET", grants: ["combination.view"], opaque: false },
      { apiUrl: currentBargain, methods: "GET", grants: ["activity.view"], opaque: false }];
    const fixtures = [...old, ...retainedStats, ...modern];
    const rows = fixtures.map(({ apiUrl, methods }, i) => ({ ...base, id: base.id + i, apiUrl, methods }));
    const authority = new AdminPermissionService({ db: { select: () => ({ from: () => ({ where: async () => rows }) }) } } as unknown as Container);
    for (const [i, row] of rows.entries()) {
      expect(canRetainOpaqueLegacyMenu(row), row.apiUrl).toBe(fixtures[i].opaque);
      expect(await authority.resolveRulePermissionKeys(String(row.id)), row.apiUrl).toEqual(fixtures[i].grants);
    }
  });
  it("retains current list filters and caps, validates exact canonical detail paths before any read", () => {
    for (const base of [combination, bargain]) {
      const kind = base === combination ? "combination-list" : "bargain-list";
      for (const query of ["", "?page=1&limit=100&keyword=a%25%5F&status=1", "?page=10001&limit=1",
        "?keyword=" + encodeURIComponent("😀".repeat(100))]) expect(() => validateLegacyCombinationBargainRead(kind, url(base + query)), query).not.toThrow();
      for (const query of ["?page=0", "?page=01", "?page=1&page=2", "?limit=101", "?limit=0", "?page=102&limit=100", "?status=2",
        "?keyword=x&keyword=y", "?keyword=x%00y", "?keyword=" + encodeURIComponent("😀".repeat(101)), "?uid=1", "?owner=1", "?supplier_id=1"])
        expect(() => validateLegacyCombinationBargainRead(kind, url(base + query)), query).toThrow(ValidateException);
      const detailKind = base === combination ? "combination-detail" : "bargain-detail";
      for (const id of ["1", "2147483647"]) expect(() => validateLegacyCombinationBargainRead(detailKind, url(base + "/" + id))).not.toThrow();
      for (const id of ["0", "01", "%31", "2147483648", "1%0a", "1.0", ":id", "create", "1/extra"])
        expect(() => validateLegacyCombinationBargainRead(detailKind, url(base + "/" + id)), id).toThrow(ValidateException);
      expect(() => validateLegacyCombinationBargainRead(detailKind, url(base + "/7?uid=1"))).toThrow(ValidateException);
    }
    for (const phase of ["all", "future", "active", "ended", "invalid"])
      expect(() => validateLegacyCombinationBargainRead("combination-list", url(combination + "?status=all&phase=" + phase))).not.toThrow();
    expect(() => validateLegacyCombinationBargainRead("combination-list", url(combination + "?phase=wrong"))).toThrow(ValidateException);
    for (const query of ["?status=all", "?phase=active", "?status="])
      expect(() => validateLegacyCombinationBargainRead("bargain-list", url(bargain + query))).toThrow(ValidateException);
  });
  it("dispatches mounted aliases to the exact current services and returns private no-store including denied and HEAD cases", async () => {
    const single = { id: 7, title: "fixture", sort: 3 };
    const combiPage = { list: [single], count: 1, page: 1, limit: 15 };
    const bargainRow = { id: 9, title: "bargain", storeName: "fixture", isDel: 0 } as typeof storeBargain.$inferSelect;
    const bargainPage = { list: [bargainRow], count: 1, page: 1, limit: 20 };
    const list = vi.spyOn(AdminCombinationService.prototype, "list").mockResolvedValue(combiPage as unknown as Awaited<ReturnType<AdminCombinationService["list"]>>);
    const detail = vi.spyOn(AdminCombinationService.prototype, "detail").mockResolvedValue(single as unknown as Awaited<ReturnType<AdminCombinationService["detail"]>>);
    const bList = vi.spyOn(ActivityList, "listAdminActivities").mockResolvedValue(bargainPage);
    const bDetail = vi.spyOn(AdminBargainDefinitionReadService.prototype, "detail").mockResolvedValue(bargainRow);
    const network = vi.spyOn(globalThis, "fetch").mockRejectedValue(Error("No provider access in local definition reads"));
    const app = appWithSyntheticActor();
    try {
      for (const [i, [legacy, modern, key]] of reads.entries()) {
        const suffix = ["?page=1&keyword=fixture", "", "?page=1&keyword=fixture", ""][i];
        const path = legacy.replace(":id", i < 2 ? "7" : "9") + suffix;
        const a = await request(app, path, key);
        expect(a.body.status).toBe(200); expect(a.cache).toBe(i === 2 ? "private, no-store, max-age=0" : "private, no-store");
        if (modern) {
          const b = await request(app, modern.replace(":id", "7") + suffix, key);
          expect(a.http).toBe(b.http); expect(a.cache).toBe(b.cache); expect(a.body).toEqual(b.body);
        } else expect(a.body.data).toEqual(bargainRow);
        for (const permission of permissions.filter(p => p !== key)) {
          const denied = await request(app, path, permission);
          expect(denied.body.status).toBe(400011); expect(denied.cache).toBe("private, no-store");
        }
        const manager = await request(app, path, key.replace(".view", ".manage"));
        expect(manager.body).toEqual(a.body);
        const head = await app.request(path, { method: "HEAD", headers: { "x-fixture-permission": key } }, {} as Env);
        expect(head.status).toBe(200); expect(head.headers.get("Cache-Control")).toBe(i === 2 ? "private, no-store, max-age=0" : "private, no-store"); expect(await head.text()).toBe("");
      }
      expect(list.mock.calls.map(([q]) => q.toString())).toEqual(Array(4).fill("page=1&keyword=fixture"));
      expect(detail.mock.calls).toEqual(Array(4).fill(["7"]));
      expect(bList.mock.calls.map(([, type, q]) => [type, q.toString()])).toEqual(Array(4).fill(["bargain", "page=1&keyword=fixture"]));
      expect(bDetail.mock.calls).toEqual(Array(3).fill(["9"])); expect(network).not.toHaveBeenCalled();
    } finally { vi.restoreAllMocks(); }
  });
  it("reads only the same full existing bargain definition projection in one bounded read-only transaction", async () => {
    const row = { id: 9, title: "fixture" } as typeof storeBargain.$inferSelect;
    const dialect = new PgDialect(), limit = vi.fn(async (_n: number) => [row]);
    const where = vi.fn((_predicate: SQL) => ({ limit })), from = vi.fn((_table: unknown) => ({ where }));
    const select = vi.fn((_columns: unknown) => ({ from })), execute = vi.fn(async (_query: SQL) => []);
    const tx = { select, execute }, transaction = vi.fn(async (fn: (value: typeof tx) => Promise<unknown>) => fn(tx));
    const service = new AdminBargainDefinitionReadService({ db: { transaction } } as unknown as Container);
    for (const invalid of [0, -1, "01", "9\n", "9.0", "%39", 2_147_483_648, null, {}]) {
      expect(canonicalDefinitionId(invalid)).toBe(false);
      await expect(service.detail(invalid)).rejects.toBeInstanceOf(ValidateException);
    }
    expect(transaction).not.toHaveBeenCalled();
    expect(await service.detail("9")).toEqual(row); expect(transaction).toHaveBeenCalledTimes(1);
    expect(dialect.sqlToQuery(execute.mock.calls[0][0]).sql).toBe("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
    expect(dialect.sqlToQuery(execute.mock.calls[1][0]).sql).toContain("5000"); expect(execute).toHaveBeenCalledTimes(2);
    expect(select.mock.calls).toEqual([[getTableColumns(storeBargain)]]);
    expect(from.mock.calls).toEqual([[storeBargain]]); expect(limit.mock.calls).toEqual([[1]]);
    const predicate = dialect.sqlToQuery(where.mock.calls[0][0]);
    expect(predicate.params).toEqual([9, 0]);
    expect(predicate.sql).toBe('("store_bargain"."id" = $1 and "store_bargain"."is_del" = $2)');
    limit.mockResolvedValueOnce([]); await expect(service.detail(10)).rejects.toBeInstanceOf(NotFoundException);
  });
  it("never reaches participation/statistics/export or mutation readers for withheld routes or definition-authorized existing stats routes", async () => {
    const spies = [
      vi.spyOn(AdminCombinationService.prototype, "list"), vi.spyOn(AdminCombinationService.prototype, "detail"),
      vi.spyOn(AdminCombinationService.prototype, "mutate"), vi.spyOn(AdminCombinationService.prototype, "options"),
      vi.spyOn(AdminCombinationService.prototype, "candidates"), vi.spyOn(AdminCombinationService.prototype, "source"),
      vi.spyOn(AdminBargainDefinitionReadService.prototype, "detail"), vi.spyOn(ActivityList, "listAdminActivities"),
      vi.spyOn(AdminBargainRecordsService.prototype, "head"), vi.spyOn(AdminBargainRecordsService.prototype, "records"),
      vi.spyOn(AdminBargainRecordsService.prototype, "orders"), vi.spyOn(AdminBargainRecordsService.prototype, "helpers"),
      vi.spyOn(AdminCombinationStatisticsService.prototype, "globalHead"), vi.spyOn(AdminCombinationStatisticsService.prototype, "groups"),
      vi.spyOn(AdminCombinationStatisticsService.prototype, "members"), vi.spyOn(AdminCombinationStatisticsService.prototype, "head"),
      vi.spyOn(AdminCombinationStatisticsService.prototype, "orders"), vi.spyOn(AdminCombinationExportService.prototype, "manifest"),
      vi.spyOn(globalThis, "fetch"),
    ];
    const app = appWithSyntheticActor();
    try {
      for (const base of [combination, bargain]) {
        const key = base === combination ? "combination.manage" : "activity.manage";
        for (const query of ["?page=01", "?page=1&page=2", "?limit=101", "?uid=1", "?owner=1"])
          expect((await request(app, base + query, key)).body.status).toBe(400);
        for (const suffix of ["/0", "/01", "/%31", "/2147483648", "/create", "/7?uid=1"])
          expect((await request(app, base + suffix, key)).body.status).toBe(400);
        for (const [suffix, method] of [["/7", "POST"], ["/7", "DELETE"], ["/set_status/7/1", "PUT"]])
          expect((await request(app, base + suffix, key.replace(".manage", ".view"), method)).body.status).toBe(400011);
        expect((await request(app, base + "/7", key, "PUT")).body.status).toBe(501);
      }
      for (const [template, required] of participationReads) {
        const path = template.replace(":id", "7");
        for (const key of [...permissions, "combination.manage", "activity.manage"]) {
          if (key === required) continue;
          const denied = await request(app, path, key);
          expect(denied.body.status, path + " " + key).toBe(400011);
        }
      }
      for (const base of stats) for (const key of ["activity.manage", "combination.manage", "bargain_record.view"])
        expect((await request(app, base + "/7", key)).body.status).toBe(400011);
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
      const source = readFileSync("src/routes/adminapi.ts", "utf8");
      expect([...source.matchAll(/adminapiRoutes\.(\w+)\("(\/marketing\/(?:combination|bargain)(?:\/[^"]*)?)"/gu)].map(m => [m[1], m[2]])).toEqual([
        ["get", "/marketing/bargain/statistics/head/:id"], ["get", "/marketing/bargain/statistics/list/:id"], ["get", "/marketing/bargain/statistics/order/:id"],
        ["get", "/marketing/bargain"], ["get", "/marketing/bargain/:id"], ["get", "/marketing/combination"],
        ...participationReads.map(([path]) => ["get", path.slice("/adminapi".length)]),
        ["get", "/marketing/combination/:id"],
        ...["/marketing/combination", "/marketing/bargain"].flatMap(base => [
          ["post", base + "/:id"], ["delete", base + "/:id"], ["put", base + "/set_status/:id/:status"],
        ]),
      ]);
      for (const [suffix, handler] of [["head", "head"], ["list", "legacyActivityRecords"], ["order", "legacyOrders"]])
        expect(source).toContain('adminapiRoutes.get("/marketing/bargain/statistics/' + suffix + '/:id", adminAuth, AdminBargainRecords.' + handler + ');');
    } finally { vi.restoreAllMocks(); }
  });
});
