import { readFileSync } from "node:fs";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import type { AppVariables, Env } from "@/env";
import type { Container } from "@/lib/di";
import { errorHandler } from "@/middleware/error";
import { storeIntegral } from "@/models/schema";
import { adminapiRoutes } from "@/routes/adminapi";
import * as Activity from "@/services/admin/AdminActivityListService";
import * as Integral from "@/services/admin/AdminIntegralDefinitionReadService";
import { AdminCouponIssueService, type CouponIssueRow } from "@/services/admin/AdminCouponIssueService";
import { AdminCouponTemplateService, type CouponTemplateRow } from "@/services/admin/AdminCouponTemplateService";
import { AdminPermissionService, canRetainOpaqueLegacyMenu, hasAdminPermission, requiredAdminPermission } from "@/services/admin/AdminPermissionService";
import { legacyIntegralCouponDefinitionRequestPermission, validateLegacyIntegralCouponDirectory, validateLegacyIntegralDefinitionDetail } from "@/services/admin/AdminLegacyIntegralCouponDefinitionInput";
import { NotFoundException, ValidateException } from "@/utils/errors";

vi.mock("@/middleware/admin-runtime-auth", async () => {
  const { AdminPermissionService, requiredAdminPermission, hasAdminPermission } = await import("@/services/admin/AdminPermissionService");
  return { adminRuntimeAuthMiddleware: () => async (c: import("hono").Context, next: () => Promise<void>) => {
    const permission = requiredAdminPermission(c.req.method, c.req.routePath);
    const [granted] = await new AdminPermissionService({} as Container).resolveManyRulePermissionKeys([c.req.header("x-fixture-permission") ?? ""]);
    if (!permission || !hasAdminPermission(new Set(granted), permission)) return c.json({ status: 400011, msg: "fixture denied", data: null });
    await next();
  } };
});

const integralList = "/adminapi/marketing/integral_product", integralDetail = "/adminapi/marketing/integral/";
const template = "/adminapi/marketing/coupon/list", issue = "/adminapi/marketing/coupon/released";
const currentIntegral = "/adminapi/activity/integral", currentTemplate = "/adminapi/marketing/coupon-templates", currentIssue = "/adminapi/marketing/coupon-issues";
const url = (path: string) => new URL("https://fixture.invalid" + path);
const integralRow: typeof storeIntegral.$inferSelect = {
  id: 7, type: 0, productId: 41, productType: 1, relationId: 0, storeName: "definition fixture", image: "/fixture", images: "[]",
  unitName: "fixture", integral: 120, price: "9.00", otPrice: "10.00", quota: 8, quotaShow: 3, stock: 7, sales: 2, num: 1,
  isHost: 0, isShow: 0, isDel: 0, onceNum: 1, deliveryType: "1", freight: 2, postage: "0.00", tempId: 0,
  customForm: '{"fixture":true}', systemFormId: 21, storeLabelId: "[]", ensureId: "[]", specs: "[]", status: 0, sort: 3, addTime: 1700000000,
};
const templateRow: CouponTemplateRow = {
  id: 7, title: "template fixture", scope_type: 0, category_id: 0, product_ids: [], coupon_price: "1.50", use_min_price: "0.00",
  valid_days: 15, sort: 2, status: 1, deleted: false, add_time: 1700000000, revision: "fixture", valid: true,
  issues: [], category_name: "", products: [], issue_count: 2,
};
const issueRow: CouponIssueRow = {
  title: "issue fixture", discount_type: 1, scope_type: 0, category: 0, category_id: 0, brand_id: 0, product_ids: [],
  coupon_price: "1.50", use_min_price: "0.00", valid_days: 7, use_start_time: null, use_end_time: null, start_time: null, end_time: null,
  receive_type: 1, is_permanent: 0, total_count: 5, rule: "", status: 1, sort: 2, id: 8, deleted: false, remain_count: 2, receive_limit: 1,
  add_time: 1700000000, cid: 0, app_type: 0, source_template: null, revision: "fixture", valid: true, issues: [], category_name: "",
  brand_name: "", products: [], copy_input: null,
};
const page = <T>(row: T) => ({ list: [row], count: 1, page: 1, limit: 15 });

describe("exact historical integral product and coupon definition readers", () => {
  it("uses independent existing request permissions, without affecting canonical grants or user-point/category boundaries", async () => {
    for (const [path, permission] of [[integralList, "activity.view"], [integralDetail + ":id", "activity.view"],
      [integralDetail + ":id{[0-9]+}", "activity.view"], [integralDetail + "1", "activity.view"],
      [integralDetail + "2147483647", "activity.view"], [template, "coupon_template.view"], [issue, "coupon.view"]]) {
      for (const verb of ["GET", "HEAD"]) {
        expect(legacyIntegralCouponDefinitionRequestPermission(verb, path)).toBe(permission);
        expect(requiredAdminPermission(verb, path)).toBe(permission);
      }
      for (const verb of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
        expect(legacyIntegralCouponDefinitionRequestPermission(verb, path)).toBeNull();
        const productWriter = (verb === "POST" || verb === "DELETE") &&
          [integralDetail + ":id", integralDetail + "1", integralDetail + "2147483647"].includes(path);
        expect(requiredAdminPermission(verb, path)).toBe(productWriter ? "activity.manage" : null);
      }
    }
    expect(requiredAdminPermission("GET", integralDetail.slice(0,-1))).toBe("integral_log.view");
    expect(requiredAdminPermission("GET", integralDetail + "statistics")).toBe("integral_log.view");
    expect(requiredAdminPermission("GET", integralDetail + "order/list")).toBe("order.view");
    expect(requiredAdminPermission("POST", integralDetail + "batch")).toBe("integral_batch.manage");
    for (const path of [integralList + "/", integralDetail + "batch", integralDetail + "0", integralDetail + "01", integralDetail + "2147483648", integralDetail + "%31",
      integralDetail + "1/extra", integralDetail + "1\n", template + "/", issue + "/1", "/adminapi/marketing/coupon/copy/01",
      "marketing/coupon/list", "/marketing/integral_product", "/api/admin/marketing/coupon/list", "/ADMINAPI/marketing/coupon/released",
      "/adminapi/marketing/Coupon/list"]) expect(requiredAdminPermission("GET", path), path).toBeNull();
    expect(requiredAdminPermission("GET", "/adminapi/marketing/coupon/status/1/0")).toBe("coupon.manage");
    expect(requiredAdminPermission("HEAD", "/adminapi/marketing/coupon/status/1/0")).toBeNull();
    expect(requiredAdminPermission("GET", "/adminapi/marketing/coupon/status/2147483648/0")).toBeNull();
    expect(requiredAdminPermission("GET", "/adminapi/marketing/coupon/grant")).toBe("coupon.view");
    expect(requiredAdminPermission("GET", "/adminapi/marketing/coupon/copy/1")).toBe("coupon.view");
    expect(requiredAdminPermission("GET", "/adminapi/marketing/coupon/user")).toBe("coupon_record.view");
    expect(requiredAdminPermission("GET", issue + "/issue_log/7")).toBe("coupon_record.view");
    expect(requiredAdminPermission("GET", currentIntegral)).toBe("activity.view");
    expect(requiredAdminPermission("POST", "/adminapi/activity/integral-batch")).toBe("integral_batch.manage");
    expect(requiredAdminPermission("GET", integralDetail + "category")).toBe("integral_category.view");
    expect(requiredAdminPermission("GET", integralDetail + "category/:id")).toBe("integral_category.view");
    expect(requiredAdminPermission("GET", "/adminapi/marketing/integral-categories")).toBe("integral_category.view");
    expect(requiredAdminPermission("GET", "/adminapi/marketing/user-point/list")).toBe("integral_log.view");
    expect(requiredAdminPermission("GET", currentTemplate)).toBe("coupon_template.view");
    expect(requiredAdminPermission("GET", currentIssue)).toBe("coupon.view");
    expect(requiredAdminPermission("GET", currentIssue + "/1/claims")).toBe("coupon_record.view");
    expect(requiredAdminPermission("POST", "/adminapi/marketing/coupon-template-issues")).toBe("coupon_template_issue.manage");
    const service = new AdminPermissionService({} as Container);
    const grants = await service.resolveManyRulePermissionKeys(["activity.manage", "coupon_template.manage", "coupon.manage", "coupon_record.view", "coupon_template_issue.manage", "integral_category.manage", "integral_log.view"]);
    for (const [i, grant] of grants.entries()) {
      for (const [j, key] of ["activity.view", "coupon_template.view", "coupon.view"].entries()) expect(hasAdminPermission(new Set(grant), key)).toBe(i === j);
    }
  });

  it("preserves opaque legacy numeric API rules and preexisting canonical, category, batch and page mappings", async () => {
    const base = { id: 1_900_000_100, pid: 0, type: 1, module: "", controller: "", action: "", authType: 2, apiUrl: integralList, methods: "GET", menuPath: "", uniqueAuth: "" };
    const rows = [base, { ...base, apiUrl: "marketing/integral/<id>" }, { ...base, apiUrl: integralDetail + "7" },
      { ...base, apiUrl: "marketing/coupon/list" }, { ...base, apiUrl: issue }, { ...base, apiUrl: "marketing/coupon/released/status/<id>", methods: "PUT" },
      { ...base, apiUrl: "marketing/integral/category/<id>" }, { ...base, apiUrl: "marketing/integral" },
      { ...base, apiUrl: "marketing/integral/batch", methods: "POST" }, { ...base, apiUrl: "marketing/integral/batch" },
      { ...base, apiUrl: "activity/integral" }, { ...base, apiUrl: "marketing/coupon-templates" },
      { ...base, apiUrl: "marketing/coupon-issues" }, { ...base, apiUrl: "marketing/integral-categories" }, { ...base, apiUrl: "marketing/user-point/list" },
      { ...base, apiUrl: "marketing/coupon-records/list" }, { ...base, apiUrl: "marketing/coupon-template-issues", methods: "POST" },
      { ...base, apiUrl: "", authType: 1, menuPath: "/admin/marketing/store_coupon/index" },
      { ...base, apiUrl: "", authType: 1, menuPath: "/admin/marketing/store_coupon_issue/index" },
      { ...base, apiUrl: "", authType: 1, menuPath: "/admin/marketing/store_integral/add_store_integral", uniqueAuth: "marketing-store_integral-create" },
    ].map((row, i) => ({ ...row, id: base.id + i }));
    // This portable fixture models the existing SQL admission boundary:
    // API rows are eligible; the exact existing integral-batch page is the
    // only admitted page among these three. The live PG16 case independently
    // executes that predicate instead of trusting this simulated selection.
    const admittedRows = rows.filter(row => row.authType === 2
      || (row.menuPath === "/admin/marketing/store_integral/add_store_integral" && row.uniqueAuth === "marketing-store_integral-create"));
    const selected = vi.fn((_predicate: SQL) => Promise.resolve(admittedRows));
    const service = new AdminPermissionService({ db: { select: () => ({ from: () => ({ where: selected }) }) } } as unknown as Container);
    for (const row of rows.slice(0, 8)) {
      expect(canRetainOpaqueLegacyMenu(row)).toBe(true);
      expect(await service.resolveRulePermissionKeys(String(row.id))).toEqual([]);
    }
    const expected = [["integral_batch.manage", "integral_batch.view"], [], ["activity.view"], ["coupon_template.view"], ["coupon.view"],
      ["integral_category.view"], ["integral_log.view"], ["coupon_record.view"], ["coupon_template_issue.manage", "coupon_template_issue.view"],
      [], [], ["integral_batch.manage", "integral_batch.view"]];
    for (const [i, keys] of expected.entries()) {
      expect(canRetainOpaqueLegacyMenu(rows[i + 8])).toBe(false);
      expect((await service.resolveRulePermissionKeys(String(rows[i + 8].id))).sort()).toEqual(keys.sort());
    }
    expect(selected).toHaveBeenCalled();
    const query = new PgDialect().sqlToQuery(selected.mock.calls[0][0]);
    expect(query.params).toContain("marketing-store_integral-create");
    expect(query.params).toContain("/admin/marketing/store_integral/add_store_integral");
    expect(query.params).not.toContain("/admin/marketing/store_coupon/index");
    expect(query.params).not.toContain("/admin/marketing/store_coupon_issue/index");
  });

  it("accepts only current bounded directory filters and canonical positive int32 detail without query", () => {
    for (const [path, kind, valid, invalid] of [
      [integralList, "integral-list", ["", "?page=1&limit=100&status=0&keyword=%25_%5C", "?page=10001&limit=1", "?keyword=" + "x".repeat(100)],
        ["?status=", "?status=-1", "?status=2", "?keyword=" + "x".repeat(101), "?keyword=" + "%20".repeat(201)]],
      [template, "template-list", ["", "?page=1&limit=100&status=&keyword=%25_%5C", "?page=10001&limit=1", "?status=0"],
        ["?status=-1", "?discount_type=1", "?receive_type=1", "?keyword=" + "x".repeat(101)]],
      [issue, "issue-list", ["", "?page=1&limit=100&status=-1&discount_type=2&receive_type=4", "?page=10001&limit=1", "?status=&discount_type=&receive_type="],
        ["?status=2", "?discount_type=0", "?receive_type=5", "?keyword=" + "x".repeat(101)]],
    ] as const) {
      for (const query of valid) expect(() => validateLegacyIntegralCouponDirectory(kind, url(path + query)), query).not.toThrow();
      for (const query of [...invalid, "?page=0", "?page=01", "?page=1%0A", "?page=10002&limit=1", "?limit=101", "?page=102&limit=100",
        "?page=1&page=2", "?keyword=a&keyword=b", "?keyword=x%00", "?uid=1", "?is_del=1"])
        expect(() => validateLegacyIntegralCouponDirectory(kind, url(path + query)), query).toThrow(ValidateException);
      expect(() => validateLegacyIntegralCouponDirectory(kind, url(path + "/"))).toThrow(ValidateException);
    }
    for (const id of ["1", "2147483647"]) expect(validateLegacyIntegralDefinitionDetail(url(integralDetail + id))).toBe(Number(id));
    for (const id of ["0", "01", "-1", "2147483648", "%31", "1%0A", "1/extra", "1?status=1", "1?uid=1", "statistics", ":id"])
      expect(() => validateLegacyIntegralDefinitionDetail(url(integralDetail + id)), id).toThrow(ValidateException);
  });

  it("registers four exact read aliases, preserves current DTOs and doesn't reach claimant, selection, copy or mutation methods", async () => {
    const ilist = vi.spyOn(Activity, "listAdminActivities").mockResolvedValue(page(integralRow));
    const idetail = vi.spyOn(Integral, "readAdminIntegralDefinition").mockResolvedValue(integralRow);
    const tlist = vi.spyOn(AdminCouponTemplateService.prototype, "list").mockResolvedValue(page(templateRow));
    const clist = vi.spyOn(AdminCouponIssueService.prototype, "list").mockResolvedValue(page(issueRow));
    const forbidden = [vi.spyOn(AdminCouponTemplateService.prototype, "mutate"), vi.spyOn(AdminCouponTemplateService.prototype, "issues"),
      vi.spyOn(AdminCouponTemplateService.prototype, "products"), vi.spyOn(AdminCouponTemplateService.prototype, "detail"),
      vi.spyOn(AdminCouponIssueService.prototype, "mutate"), vi.spyOn(AdminCouponIssueService.prototype, "copy"),
      vi.spyOn(AdminCouponIssueService.prototype, "claims"), vi.spyOn(AdminCouponIssueService.prototype, "detail"),
      vi.spyOn(AdminCouponIssueService.prototype, "products")];
    const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
    app.use("*", async (c, next) => { c.set("container", {} as Container); await next(); });
    app.onError(errorHandler); app.route("/adminapi", adminapiRoutes);
    const req = async (path: string, permission: string, method = "GET") => {
      const response = await app.request(path, { method, headers: { "x-fixture-permission": permission } }, {} as Env);
      return { http: response.status, cache: response.headers.get("Cache-Control"), body: await response.json<{ status: number; data: unknown }>() };
    };
    try {
      for (const [old, current, key] of [[integralList, currentIntegral, "activity.view"], [template, currentTemplate, "coupon_template.view"], [issue, currentIssue, "coupon.view"]]) {
        const query = "?page=1&limit=15&keyword=fixture";
        const a = await req(old + query, key), b = await req(current + query, key);
        expect(a).toEqual(b); expect(a.body.status).toBe(200); expect(a.cache).toContain("private, no-store");
        for (const denied of ["", "coupon_record.view", "coupon_template_issue.manage", "integral_category.manage", "integral_log.view", ...["activity.view", "coupon_template.view", "coupon.view"].filter(k => k !== key)]) {
          const result = await req(old, denied);
          expect(result.body.status).toBe(400011); expect(result.body.data).toBeNull(); expect(result.cache).toBe("private, no-store");
        }
        expect((await req(old + "?limit=101", key)).body.status).toBe(400);
        expect((await req(old + "?uid=7", key)).body.status).toBe(400);
      }
      const detail = await req(integralDetail + "7", "activity.view");
      expect(detail.body.status).toBe(200); expect(detail.body.data).toEqual(integralRow); expect(detail.cache).toBe("private, no-store");
      expect((await req(integralDetail + "7", "integral_category.manage")).body.status).toBe(400011);
      for (const id of ["0", "01", "2147483648", "7?status=0", "7?uid=1"]) expect((await req(integralDetail + id, "activity.view")).body.status, id).toBe(400);
      for (const path of [integralDetail.slice(0,-1), integralDetail + "statistics", integralDetail + "order/list", integralDetail + "order/chart"])
        expect((await req(path, "activity.manage", "GET")).body.status).toBe(400011);
      expect((await req(integralDetail + "batch", "integral_batch.manage", "POST")).body.status).toBe(400);
      expect((await req(integralDetail + "batch", "activity.manage", "POST")).body.status).toBe(400011);
      for (const [path, method] of [[integralDetail + "7", "POST"], [integralDetail + "7", "DELETE"], [integralDetail + "set_show/7/1", "PUT"]]) {
        for (const denied of ["activity.view", "integral_batch.manage", "integral_category.manage", "integral_log.view"])
          expect((await req(path, denied, method)).body).toMatchObject({ status: 400011, data: null });
        expect((await req(path, "activity.manage", method)).body).toMatchObject({ status: 400, data: null });
      }
      for (const [path, method, key] of [
        [template, "POST", "coupon_template.manage"], [issue, "POST", "coupon.manage"],
      ]) expect((await req(path, key, method)).body.status, method + " " + path).toBe(501);
      const noBearer = await req("/adminapi/marketing/coupon/status/7/1", "coupon.manage", "GET");
      expect(noBearer.body).toMatchObject({ status: 410000, data: null });
      expect(noBearer.cache).toBe("private, no-store");
      for (const [path, method, key] of [
        [issue + "/7", "DELETE", "coupon.view"], ["/adminapi/marketing/coupon/copy/7", "GET", "coupon_record.view"],
        [issue + "/issue_log/7", "GET", "coupon.manage"], ["/adminapi/marketing/coupon/user", "GET", "coupon.manage"],
        ["/adminapi/marketing/coupon/grant", "GET", "coupon_record.view"],
      ]) expect((await req(path, key, method)).body.status, method + " " + path).toBe(400011);
      expect(ilist).toHaveBeenCalledTimes(2); expect(idetail).toHaveBeenCalledTimes(1); expect(tlist).toHaveBeenCalledTimes(2); expect(clist).toHaveBeenCalledTimes(2);
      expect(idetail.mock.calls[0][1]).toBe(7);
      expect(ilist.mock.calls.map(call => [call[1], [...call[2].entries()]])).toEqual(Array(2).fill(["integral", [["page", "1"], ["limit", "15"], ["keyword", "fixture"]]]));
      for (const [path, key] of [[integralList, "activity.view"], [integralDetail + "7", "activity.view"], [template, "coupon_template.view"], [issue, "coupon.view"]]) {
        const head = await app.request(path, { method: "HEAD", headers: { "x-fixture-permission": key } }, {} as Env);
        expect(head.status).toBe(200); expect(head.headers.get("Cache-Control")).toContain("private, no-store"); expect(await head.text()).toBe("");
      }
      for (const spy of forbidden) expect(spy).not.toHaveBeenCalled();
    } finally { vi.restoreAllMocks(); }
  });

  it("reads one full nondeleted store_integral row under repeatable-read/read-only and rejects invalid IDs before a transaction", async () => {
    const limit = vi.fn().mockResolvedValue([integralRow]);
    const where = vi.fn((_predicate: SQL) => ({ limit }));
    const from = vi.fn(() => ({ where }));
    const select = vi.fn(() => ({ from }));
    const execute = vi.fn().mockResolvedValue([]);
    const tx = { select, execute };
    const transaction = vi.fn(async (read: (value: typeof tx) => Promise<unknown>) => read(tx));
    const container = { db: { transaction } } as unknown as Container;
    const result = await Integral.readAdminIntegralDefinition(container, 7);
    expect(result).toEqual(integralRow);
    expect(select.mock.calls).toEqual([[]]); expect(from).toHaveBeenCalledWith(storeIntegral); expect(limit).toHaveBeenCalledWith(1);
    const dialect = new PgDialect();
    const sql = dialect.sqlToQuery(where.mock.calls[0][0] as SQL);
    expect(sql.sql).toBe('("store_integral"."id" = $1 and "store_integral"."is_del" = $2)');
    expect(sql.params).toEqual([7, 0]);
    expect(execute.mock.calls.map(call => dialect.sqlToQuery(call[0] as SQL).sql)).toEqual([
      "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY",
      expect.stringContaining("statement_timeout"),
    ]);
    limit.mockResolvedValueOnce([]);
    await expect(Integral.readAdminIntegralDefinition(container, 8)).rejects.toThrow(NotFoundException);
    for (const invalid of [0, -1, 1.5, NaN, 2147483648]) await expect(Integral.readAdminIntegralDefinition(container, invalid)).rejects.toThrow(ValidateException);
    expect(transaction).toHaveBeenCalledTimes(2);
  });

  it("has exactly the scoped registered reads and no changed current definition handlers", () => {
    const source = readFileSync("src/routes/adminapi.ts", "utf8");
    const routes = [...source.matchAll(/adminapiRoutes\.(\w+)\("(\/marketing\/(?:integral_product|integral\/(?::id|set_show)|coupon\/(?:list|released))[^"]*)"/g)].map(match => [match[1], match[2]]);
    expect(routes).toEqual([["get", "/marketing/integral_product"], ["get", "/marketing/integral/:id{[0-9]+}"],
      ["post", "/marketing/integral/:id"], ["put", "/marketing/integral/set_show/:id/:is_show"], ["delete", "/marketing/integral/:id"],
      ["get", "/marketing/coupon/list"], ["get", "/marketing/coupon/released/:id/status"], ["get", "/marketing/coupon/released"],
      ["get", "/marketing/coupon/released/issue_log/:id"], ["put", "/marketing/coupon/released/status/:id"],
      ["delete", "/marketing/coupon/released/:id"]]);
    const controller = readFileSync("src/controllers/api/v1/AdminIntegralCouponDefinitionReadCompatibilityController.ts", "utf8");
    for (const fragment of ["return Activity.adminIntegralList(c)", "return Template.list(c)", "return Issue.list(c)"]) expect(controller).toContain(fragment);
    for (const fragment of [".claims(", ".copy(", ".mutate(", ".publish(", ".products(", ".options(", ".issues("]) expect(controller).not.toContain(fragment);
  });
});
