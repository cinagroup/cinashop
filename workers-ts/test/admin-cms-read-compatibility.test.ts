import { readFileSync } from "node:fs";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import type { AppVariables, Env } from "@/env";
import type { Container } from "@/lib/di";
import { errorHandler } from "@/middleware/error";
import { AdminPermissionService, canRetainOpaqueLegacyMenu, requiredAdminPermission } from "@/services/admin/AdminPermissionService";
import { legacyCmsReadRequestPermission, validateLegacyCmsReadRequest } from "@/services/admin/AdminLegacyCmsReadInput";
import { AdminArticleService } from "@/services/content/AdminArticleService";
import { ValidateException } from "@/utils/errors";
import { adminapiRoutes } from "@/routes/adminapi";

// Actual mounted route registry and permission resolver, with a portable fixture
// replacing live authentication and DB. Actual deployed auth is witnessed by
// the independent hosted PG16 case; no local database is needed here.
vi.mock("@/middleware/admin-runtime-auth", async () => {
  const { requiredAdminPermission } = await import("@/services/admin/AdminPermissionService");
  return { adminRuntimeAuthMiddleware: () => async (c: import("hono").Context, next: () => Promise<void>) => {
    if (requiredAdminPermission(c.req.method, c.req.routePath) !== "article.view"
      || c.req.header("x-fixture-permission") !== "article.view")
      return c.json({ status: 400011, msg: "fixture denied", data: null });
    await next();
  } };
});

const prefix = "/adminapi/cms/", modern = "/adminapi/article/";
const url = (path: string) => new URL("https://fixture.invalid" + path);
const writes = [
  ["post", "category"], ["put", "category/:id"], ["put", "category/set_status/:id/:status"], ["delete", "category/:id"],
  ["post", "cms"], ["put", "cms/:id"], ["delete", "cms/:id"], ["put", "cms/relation/:id"], ["put", "cms/unrelation/:id"],
];

describe("exact legacy Admin CMS read aliases", () => {
  it("requires the existing article.view only for exact absolute read paths", () => {
    for (const path of ["cms", "category", "cms/:id", "cms/1", "cms/2147483647", "category/:id", "category/1", "category/2147483647"]) {
      for (const method of ["GET", "HEAD"]) {
        expect(legacyCmsReadRequestPermission(method, prefix + path)).toBe("article.view");
        expect(requiredAdminPermission(method, prefix + path)).toBe("article.view");
      }
      for (const method of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
        const admitted = path.includes("/") ? ["PUT", "DELETE"].includes(method) : method === "POST";
        expect(requiredAdminPermission(method, prefix + path)).toBe(admitted ? "article.manage" : null);
      }
    }
    for (const path of ["category_list", "category/create", "cms/create", "cms/1/edit", "category/1/edit"]) {
      for (const method of ["GET", "HEAD"])
        expect(requiredAdminPermission(method, prefix + path)).toBe(path === "category_list" ? "article.view" : "article.manage");
      for (const method of ["PUT", "POST", "DELETE", "PATCH"])
        expect(requiredAdminPermission(method, prefix + path)).toBeNull();
    }
    for (const path of ["category/0", "cms/01/edit", "category/0/edit", "cms/edit/1", "cms/set_show/1", "cms/0",
      "cms/01", "cms/2147483648", "cms/%31", "cms/1.0", "cms/:other", "cms/1/extra", "cms/1\n", "cms/"])
      expect(requiredAdminPermission("GET", prefix + path), path).toBeNull();
    for (const path of ["cms/cms", "/cms/cms", "/api/admin/cms/cms", "/ADMINAPI/cms/cms",
      "/adminapi/cms/CMS", " /adminapi/cms/cms", "/adminapi//cms/cms", "/adminapi/cms/cms/"])
      expect(requiredAdminPermission("GET", path), path).toBeNull();
    for (const path of ["list", "detail/1", "category"])
      expect(requiredAdminPermission("GET", modern + path)).toBe("article.view");
    expect(requiredAdminPermission("POST", modern + "save")).toBe("article.manage");
  });

  it("keeps legacy opaque numeric menu rules from becoming group-wide article grants", async () => {
    const menu = { id: 1_900_000_001, pid: 0, type: 1, module: "", controller: "", action: "", authType: 2,
      apiUrl: prefix + "cms", methods: "GET", menuPath: "", uniqueAuth: "" };
    const relative = { ...menu, id: 1_900_000_002, apiUrl: "cms/cms/:id" };
    const category = { ...menu, id: 1_900_000_003, apiUrl: prefix + "category" };
    const current = { ...menu, id: 1_900_000_004, apiUrl: "article/list" };
    const numeric = writes.flatMap(([verb, path], index) => [path, path.replace(":id", "<id>").replace(":status", "<status>"),
      path.replace(":id", "7").replace(":status", "0")].map((suffix, i) =>
        ({ ...menu, id: 1_900_000_005 + index * 3 + i, apiUrl: prefix + suffix, methods: verb.toUpperCase() })));
    const selected = vi.fn(() => Promise.resolve([menu, relative, category, current, ...numeric]));
    const db = { select: () => ({ from: () => ({ where: selected }) }) };
    const service = new AdminPermissionService({ db } as unknown as Container);
    for (const row of [menu, relative, category, ...numeric]) {
      expect(canRetainOpaqueLegacyMenu(row)).toBe(true);
      expect(await service.resolveRulePermissionKeys(String(row.id))).toEqual([]);
    }
    expect(canRetainOpaqueLegacyMenu(current)).toBe(false);
    expect(await service.resolveRulePermissionKeys(String(current.id))).toContain("article.view");
    expect(await service.resolveRulePermissionKeys(["article.view", String(menu.id)])).toEqual(["article.view"]);
    expect(selected).toHaveBeenCalled();
  });

  it("admits only singular bounded current read queries and canonical detail IDs", () => {
    for (const path of ["cms", "cms?page=10000&limit=100&cid=2147483647&status=0&title=%E6%96%87%E7%AB%A0",
      "cms?cid=&status=&title=", "cms?page=1&limit=1&title=" + "x".repeat(80)])
      expect(() => validateLegacyCmsReadRequest("list", url(prefix + path))).not.toThrow();
    for (const path of ["category", "category?page=10000&limit=500&status=1&title=" + "界".repeat(50), "category?status=&title="])
      expect(() => validateLegacyCmsReadRequest("category", url(prefix + path))).not.toThrow();
    for (const path of ["cms/1", "cms/2147483647"])
      expect(() => validateLegacyCmsReadRequest("detail", url(prefix + path))).not.toThrow();
    for (const q of ["page=0", "page=01", "page=10001", "page=1.0", "page=1%0a", "page=", "limit=0", "limit=101",
      "title=" + "x".repeat(81), "title=" + "😀".repeat(41), "title=a%00b", "title=a%7fb", "title=a&title=b",
      "status=-1", "status=01", "status=2", "cid=0", "cid=01", "cid=2147483648", "cid=1&cid=2",
      "page=1&page=2", "uid=1", "product_id=1", "is_del=1"])
      expect(() => validateLegacyCmsReadRequest("list", url(prefix + "cms?" + q)), q).toThrow(ValidateException);
    for (const q of ["limit=501", "cid=1", "title=" + "x".repeat(51), "status=2", "status=0&status=1", "page=01", "pid=1"])
      expect(() => validateLegacyCmsReadRequest("category", url(prefix + "category?" + q)), q).toThrow(ValidateException);
    for (const path of ["cms/0", "cms/01", "cms/2147483648", "cms/%31", "cms/:id", "cms/1.0", "cms/1?page=1", "cms/1?uid=7"])
      expect(() => validateLegacyCmsReadRequest("detail", url(prefix + path)), path).toThrow(ValidateException);
    expect(() => validateLegacyCmsReadRequest("list", url(modern + "list"))).toThrow(ValidateException);
  });

  it("actual registered routes preserve immutable modern read DTOs, cache and delegation only after permission and validation", async () => {
    const row = { id: 7, cid: 8, category_title: "fixture", title: "article", author: "fixture", synopsis: "summary",
      status: 1, add_time: 1700000000, image_input: "/static/article.png", visit: 0, sort: 9, product_id: 0,
      product_name: null, is_hot: 0, is_banner: 0, image_preview: "/static/article.png" };
    const category = { id: 8, pid: 0, title: "fixture", intr: "", image: "", status: 1, sort: 1, hidden: 0,
      add_time: 1700000000, image_preview: "" };
    const list = vi.spyOn(AdminArticleService.prototype, "list").mockResolvedValue({ list: [row], count: 1, page: 1, limit: 20 });
    const detail = vi.spyOn(AdminArticleService.prototype, "detail").mockResolvedValue({
      ...row, content: "<p>fixture</p>", is_del: 0, share_title: "", share_synopsis: "", likes: 0, url: "" });
    const categories = vi.spyOn(AdminArticleService.prototype, "categories").mockResolvedValue({ list: [category], count: 1, page: 1, limit: 100 });
    const categoryDetail = vi.spyOn(AdminArticleService.prototype, "categoryDetail").mockResolvedValue(category);
    const relation = vi.spyOn(AdminArticleService.prototype, "setProduct").mockRejectedValue(Error("unexpected write"));
    const save = vi.spyOn(AdminArticleService.prototype, "save").mockRejectedValue(Error("unexpected write"));
    const remove = vi.spyOn(AdminArticleService.prototype, "remove").mockRejectedValue(Error("unexpected write"));
    const saveCategory = vi.spyOn(AdminArticleService.prototype, "saveCategory").mockRejectedValue(Error("unexpected write"));
    const status = vi.spyOn(AdminArticleService.prototype, "setCategoryStatus").mockRejectedValue(Error("unexpected write"));
    const removeCategory = vi.spyOn(AdminArticleService.prototype, "removeCategory").mockRejectedValue(Error("unexpected write"));
    const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
    app.use("*", async (c, next) => { c.set("container", {} as Container); await next(); });
    app.onError(errorHandler); app.route("/adminapi", adminapiRoutes);
    const read = async (path: string, permission = "article.view", method = "GET") => {
      const response = await app.request(path, { method, headers: { "x-fixture-permission": permission } }, {} as Env);
      return { http: response.status, cache: response.headers.get("Cache-Control"), body: await response.json<{ status: number; data: unknown }>() };
    };
    try {
      for (const [old, current] of [["list?page=1&limit=20&cid=8", "cms?page=1&limit=20&cid=8"],
        ["detail/7", "cms/7"], ["category?page=1&limit=100", "category?page=1&limit=100"]]) {
        const previous = await read(modern + old), alias = await read(prefix + current);
        expect(alias).toEqual(previous); expect(alias.body.status).toBe(200); expect(alias.cache).toBe("private, no-store");
      }
      expect(list.mock.calls).toEqual([[{ page: "1", limit: "20", cid: "8" }], [{ page: "1", limit: "20", cid: "8" }]]);
      expect(detail.mock.calls).toEqual([["7"], ["7"]]);
      expect(categories.mock.calls).toEqual([[{ page: "1", limit: "100" }], [{ page: "1", limit: "100" }]]);
      expect((await read(prefix + "category/8")).body).toMatchObject({ status: 200, data: category });
      for (const path of ["cms", "cms/7", "category", "category/8"]) {
        const denied = await read(prefix + path, "config.view");
        expect(denied.body.status).toBe(400011); expect(denied.cache).toContain("no-store");
      }
      for (const path of ["cms?page=1&page=2", "cms?uid=1", "cms?cid=0", "cms/01", "cms/%37", "cms/7?page=1",
        "cms/0", "category?limit=501", "category?cid=8", "category/0", "category/01", "category/%38", "category/8?cid=8"]) {
        const invalid = await read(prefix + path);
        expect(invalid.body.status, path).toBe(400); expect(invalid.cache).toContain("no-store");
      }
      for (const path of ["cms/create", "category/create", "cms/7/edit", "category/8/edit"]) {
        const denied = await read(prefix + path, "article.view");
        expect(denied.body, path).toMatchObject({ status: 400011, data: null });
        expect(denied.cache).toBe("private, no-store");
      }
      expect((await read(prefix + "category_list", "config.view")).body).toMatchObject({ status: 400011, data: null });
      for (const [path, method] of [["cms/edit/7", "GET"], ["cms/7/set_show/0", "GET"],
        ["cms/7", "PATCH"], ["category/8", "PATCH"]])
        expect((await read(prefix + path, "article.view", method)).body.status).toBe(501);
      for (const [verb, template] of writes) {
        const path = template.replace(":id", "7").replace(":status", "1");
        expect((await read(prefix + path, "article.view", verb.toUpperCase())).body).toMatchObject({ status: 400011, data: null });
      }
      expect(categoryDetail.mock.calls).toEqual([["8"]]);
      expect(list).toHaveBeenCalledTimes(2); expect(detail).toHaveBeenCalledTimes(2); expect(categories).toHaveBeenCalledTimes(2);
      for (const write of [save, remove, saveCategory, status, removeCategory, relation]) expect(write).not.toHaveBeenCalled();
      const head = await app.request(prefix + "cms/7", { method: "HEAD", headers: { "x-fixture-permission": "article.view" } }, {} as Env);
      expect(head.status).toBe(200); expect(head.headers.get("Cache-Control")).toBe("private, no-store"); expect(await head.text()).toBe("");
    } finally { vi.restoreAllMocks(); }
  });

  it("pins the complete registry and keeps write handling outside the read compatibility controller", () => {
    const source = readFileSync("src/routes/adminapi.ts", "utf8");
    const controller = readFileSync("src/controllers/api/v1/AdminCmsReadCompatibilityController.ts", "utf8");
    expect([...source.matchAll(/adminapiRoutes\.(\w+)\("\/cms\/([^\"]+)"[^\n]+/g)].map(m => [m[1], m[2]])).toEqual([
      ["get", "cms"], ["get", "cms/create"], ["get", "cms/:id/edit"], ["get", "cms/:id"],
      ["get", "category_list"], ["get", "category"], ["get", "category/create"], ["get", "category/:id/edit"],
      ["get", "category/:id"], ...writes,
    ]);
    for (const name of ["list", "detail", "categoryList"]) expect(controller).toContain("return AdminArticle." + name + "(c)");
    for (const name of ["save", "remove", "createCategory", "updateCategory", "categoryStatus", "removeCategory"])
      expect(controller).not.toContain("AdminArticle." + name);
  });
});
