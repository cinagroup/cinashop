import { readFileSync } from "node:fs";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import type { AppVariables, Env } from "@/env";
import type { Container } from "@/lib/di";
import { errorHandler } from "@/middleware/error";
import { AdminPermissionService, requiredAdminPermission, hasAdminPermission } from "@/services/admin/AdminPermissionService";
import { AdminActivityFrameService, parseAdminActivityFrameListQuery } from "@/services/admin/AdminActivityFrameService";
import { AdminActivityBackgroundService } from "@/services/admin/AdminActivityBackgroundService";
import { validateLegacyDecorativeRead, type DecorativeReadFamily } from "@/services/admin/AdminLegacyDecorativeReadInput";
import { ValidateException } from "@/utils/errors";
import { adminapiRoutes } from "@/routes/adminapi";

// Portable actual registry and real permission inference, with no live
// account/DB. Separate hosted PG16 witness runs actual Admin auth/session
// and existing modern definition services.
vi.mock("@/middleware/admin-runtime-auth", async () => {
  const { AdminPermissionService, requiredAdminPermission, hasAdminPermission } = await import("@/services/admin/AdminPermissionService");
  return { adminRuntimeAuthMiddleware: () => async (c: import("hono").Context, next: () => Promise<void>) => {
    const required = requiredAdminPermission(c.req.method, c.req.routePath);
    const [granted] = await new AdminPermissionService({} as Container).resolveManyRulePermissionKeys([c.req.header("x-fixture-permission") ?? ""]);
    if (!required || !hasAdminPermission(new Set(granted), required))
      return c.json({ status: 400011, msg: "fixture denied", data: null });
    await next();
  } };
});

const families: DecorativeReadFamily[] = ["activity_frame", "activity_background"];
const prefix = (family: DecorativeReadFamily) => "/adminapi/marketing/" + family + "/";
const modern = (family: DecorativeReadFamily) => "/adminapi/marketing/" + family.replace("_", "-");
const url = (path: string) => new URL("https://fixture.invalid" + path);
const window = "2026-01-01 00:00:00 - 2026-01-31 23:59:59";

describe("exact read-only historic decorative promotion definitions", () => {
  it("uses the existing separate permission families and preserves old status-write inference", async () => {
    for (const family of families) {
      for (const method of ["GET", "HEAD"]) {
        for (const suffix of ["list", "info/:id", "info/42"])
          expect(requiredAdminPermission(method, prefix(family) + suffix)).toBe(family + ".view");
        expect(requiredAdminPermission(method, modern(family))).toBe(family + ".view");
        expect(requiredAdminPermission(method, modern(family) + "/42")).toBe(family + ".view");
      }
      expect(requiredAdminPermission("GET", prefix(family) + "set_status/42/1")).toBe(family + ".manage");
      expect(requiredAdminPermission("POST", prefix(family) + "save/42")).toBe(family + ".manage");
      expect(requiredAdminPermission("DELETE", prefix(family) + "del/42")).toBe(family + ".manage");
      const service = new AdminPermissionService({} as Container);
      const [expanded] = await service.resolveManyRulePermissionKeys([family + ".manage"]);
      expect(new Set(expanded)).toEqual(new Set([family + ".manage", family + ".view"]));
      expect(hasAdminPermission(new Set(expanded), family + ".view")).toBe(true);
      expect(hasAdminPermission(new Set(["activity.manage"]), family + ".view")).toBe(false);
      expect(hasAdminPermission(new Set([(family === "activity_frame" ? "activity_background" : "activity_frame") + ".manage"]), family + ".view")).toBe(false);
    }
  });

  it("keeps the already-audited numeric menu permission inference separate with no new grants", async () => {
    const row = { pid: 0, type: 1, module: "", controller: "", action: "", authType: 1, access: 1, isDel: 0, apiUrl: "", methods: "", menuPath: "", uniqueAuth: "" };
    const frame = { ...row, id: 1541, menuPath: "/admin/marketing/activity_frame", uniqueAuth: "admin-marketing-activity_frame" };
    const frameCreate = { ...frame, id: 1543, menuPath: frame.menuPath + "/create", uniqueAuth: "marketing-activity_frame-create" };
    const background = { ...row, id: 1542, menuPath: "/admin/marketing/activity_background", uniqueAuth: "admin-marketing-activity_background" };
    const backgroundCreate = { ...background, id: 1546, menuPath: background.menuPath + "/create", uniqueAuth: "marketing-activity_background-create" };
    const selected = vi.fn(() => Promise.resolve([frame, frameCreate, background, backgroundCreate]));
    const service = new AdminPermissionService({ db: { select: () => ({ from: () => ({ where: selected }) }) } } as unknown as Container);
    expect(await service.resolveRulePermissionKeys(String(frame.id))).toEqual(["activity_frame.view"]);
    expect(new Set(await service.resolveRulePermissionKeys(String(frameCreate.id)))).toEqual(new Set(["activity_frame.manage", "activity_frame.view"]));
    expect(await service.resolveRulePermissionKeys(String(background.id))).toEqual(["activity_background.view"]);
    expect(new Set(await service.resolveRulePermissionKeys(String(backgroundCreate.id)))).toEqual(new Set(["activity_background.manage", "activity_background.view"]));
    expect(selected).toHaveBeenCalled();
  });

  it("enforces canonical path and singular bounded query without weakening modern list semantics", () => {
    const good = ["", "?page=1&limit=50&name=%E8%BE%B9%E6%A1%86&status=1", "?page=2001&limit=50&status=-1",
      "?name=&status=&time=&create_time=", "?page=100000&limit=1&time=" + encodeURIComponent(window) + "&create_time=" + encodeURIComponent(window)];
    const bad = ["?page=0", "?page=01", "?page=1%0A", "?page=100001", "?page=100000", "?limit=51", "?limit=01", "?limit=1%0A",
      "?page=2002&limit=50", "?page=1&page=2", "?name=a&name=b", "?name=" + "x".repeat(201), "?name=a%00b", "?name=a%C2%85b",
      "?status=2", "?status=01", "?status=-0", "?time=2026-02-30%2000:00:00%20-%202026-03-01%2000:00:00",
      "?time=" + encodeURIComponent("2026-02-01 00:00:00 - 2026-01-01 00:00:00"),
      "?create_time=" + encodeURIComponent("1969-12-31 00:00:00 - 1970-01-01 00:00:00"),
      "?time=" + encodeURIComponent(window + "\n"), "?create_time=2026-1-01", "?uid=1", "?promotions_type=6", "?owner=1"];
    for (const family of families) {
      for (const q of good) {
        const value = url(prefix(family) + "list" + q);
        expect(() => validateLegacyDecorativeRead(family, "list", value)).not.toThrow();
        expect(() => parseAdminActivityFrameListQuery(value.searchParams)).not.toThrow();
      }
      for (const q of bad) expect(() => validateLegacyDecorativeRead(family, "list", url(prefix(family) + "list" + q)), q).toThrow(ValidateException);
      for (const id of ["1", "2147483647"]) expect(() => validateLegacyDecorativeRead(family, "detail", url(prefix(family) + "info/" + id))).not.toThrow();
      for (const id of ["0", "01", "2147483648", "%31", "1.0", "1%0a", ":id", "create", "1/extra", "1?name=", "1?uid=1"])
        expect(() => validateLegacyDecorativeRead(family, "detail", url(prefix(family) + "info/" + id)), id).toThrow(ValidateException);
      expect(() => validateLegacyDecorativeRead(family, "list", url(modern(family)))).toThrow(ValidateException);
      expect(() => validateLegacyDecorativeRead(family, "detail", url(prefix(families.find(f => f !== family)!) + "info/1"))).toThrow(ValidateException);
    }
  });

  it("actual registered aliases preserve identical admitted modern read DTOs and do not invoke authoring operations", async () => {
    type List = Awaited<ReturnType<AdminActivityFrameService["list"]>>;
    type Detail = Awaited<ReturnType<AdminActivityFrameService["detail"]>>;
    const calls: Array<{ family: string; read: string; input: unknown }> = [];
    const familyOf = (self: AdminActivityFrameService) => self instanceof AdminActivityBackgroundService ? "activity_background" : "activity_frame";
    const list = vi.spyOn(AdminActivityFrameService.prototype, "list").mockImplementation(async function(this: AdminActivityFrameService, params) {
      const family = familyOf(this); calls.push({ family, read: "list", input: [...params.entries()] });
      return { list: [{ id: 7, name: family, promotionsType: family === "activity_frame" ? 5 : 6 }], count: 1, page: 1, limit: 15 } as unknown as List;
    });
    const detail = vi.spyOn(AdminActivityFrameService.prototype, "detail").mockImplementation(async function(this: AdminActivityFrameService, id) {
      const family = familyOf(this); calls.push({ family, read: "detail", input: id });
      return { info: { id: 7, name: family, revision: "fixture", products: [], brands: [], labels: [] } } as unknown as Detail;
    });
    const mutate = vi.spyOn(AdminActivityFrameService.prototype, "mutate").mockRejectedValue(Error("unexpected decorative write"));
    const choices = vi.spyOn(AdminActivityFrameService.prototype, "choices").mockRejectedValue(Error("unexpected decorative choices"));
    const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
    app.use("*", async (c, next) => { c.set("container", {} as Container); await next(); });
    app.onError(errorHandler); app.route("/adminapi", adminapiRoutes);
    const read = async (path: string, permission: string, method = "GET") => {
      const response = await app.request(path, { method, headers: { "x-fixture-permission": permission } }, {} as Env);
      return { http: response.status, cache: response.headers.get("Cache-Control"), body: await response.json<{ status: number; data: unknown }>() };
    };
    try {
      for (const family of families) {
        const permission = family + ".view", opposite = families.find(f => f !== family)! + ".manage";
        const q = "?page=1&limit=15&name=fixture&status=1";
        const aliasList = await read(prefix(family) + "list" + q, permission), currentList = await read(modern(family) + q, permission);
        const aliasDetail = await read(prefix(family) + "info/7", permission), currentDetail = await read(modern(family) + "/7", permission);
        expect(aliasList).toEqual(currentList); expect(aliasList.body.status).toBe(200);
        expect(aliasDetail).toEqual(currentDetail); expect(aliasDetail.body.status).toBe(200); expect(aliasList.cache).toBe("private, no-store, max-age=0");
        for (const denied of ["", "activity.manage", opposite])
          for (const path of ["list", "info/7"]) {
            const reply = await read(prefix(family) + path, denied); expect(reply.body.status).toBe(400011); expect(reply.cache).toContain("no-store");
          }
        for (const path of ["list?page=1&page=2", "list?promotions_type=6", "list?page=01", "list?limit=51", "info/01", "info/%37", "info/7?uid=1"]) {
          const reply = await read(prefix(family) + path, permission); expect(reply.body.status, path).toBe(400); expect(reply.cache).toContain("no-store");
        }
        for (const [path, method] of [["save/7", "POST"], ["del/7", "DELETE"]]) {
          for (const denied of [permission, opposite, "activity.manage"]) {
            const reply = await read(prefix(family) + path, denied, method);
            expect(reply.body.status).toBe(400011); expect(reply.cache).toContain("no-store");
          }
          const malformed = await read(prefix(family) + path + "?owner=7", family + ".manage", method);
          expect(malformed.body.status).toBe(400); expect(malformed.cache).toContain("no-store");
        }
        const unconfirmed = await read(prefix(family) + "set_status/7/1", family + ".manage");
        expect(unconfirmed.body).toMatchObject({ status: 410000, data: null });
        expect(unconfirmed.cache).toContain("no-store");
        for (const [path, method] of [["save/7", "GET"], ["del/7", "GET"], ["list", "POST"],
          ["info/7", "PUT"], ["info/7", "DELETE"], ["create", "GET"], ["info/7/extra", "GET"]])
          expect((await read(prefix(family) + path, family + ".manage", method)).body.status).toBe(501);
      }
      expect(calls.map(c => [c.family, c.read])).toEqual([
        ["activity_frame", "list"], ["activity_frame", "list"], ["activity_frame", "detail"], ["activity_frame", "detail"],
        ["activity_background", "list"], ["activity_background", "list"], ["activity_background", "detail"], ["activity_background", "detail"],
      ]);
      expect(calls[0].input).toEqual([["page", "1"], ["limit", "15"], ["name", "fixture"], ["status", "1"]]);
      expect(calls[2].input).toBe("7"); expect(list).toHaveBeenCalledTimes(4); expect(detail).toHaveBeenCalledTimes(4);
      expect(mutate).not.toHaveBeenCalled(); expect(choices).not.toHaveBeenCalled();
      for (const family of families) {
        const head = await app.request(prefix(family) + "info/7", { method: "HEAD", headers: { "x-fixture-permission": family + ".view" } }, {} as Env);
        expect(head.status).toBe(200); expect(head.headers.get("Cache-Control")).toBe("private, no-store, max-age=0"); expect(await head.text()).toBe("");
      }
    } finally { vi.restoreAllMocks(); }
  });

  it("keeps four historic read aliases separate from the six versioned writes", () => {
    const registry = readFileSync("src/routes/adminapi.ts", "utf8");
    const controller = readFileSync("src/controllers/api/v1/AdminDecorativeReadCompatibilityController.ts", "utf8");
    expect([...registry.matchAll(/adminapiRoutes\.(\w+)\("\/marketing\/(activity_frame|activity_background)\/([^\"]+)"/g)].map(m => [m[1], m[2], m[3]])).toEqual([
      ["get", "activity_frame", "list"], ["get", "activity_frame", "info/:id"],
      ["post", "activity_frame", "save/:id"], ["delete", "activity_frame", "del/:id"],
      ["get", "activity_frame", "set_status/:id/:status"],
      ["get", "activity_background", "list"], ["get", "activity_background", "info/:id"],
      ["post", "activity_background", "save/:id"], ["delete", "activity_background", "del/:id"],
      ["get", "activity_background", "set_status/:id/:status"],
    ]);
    for (const target of ["Frame.list(c)", "Frame.detail(c)", "Background.list(c)", "Background.detail(c)"]) expect(controller).toContain("return " + target);
    for (const target of ["create", "update", "status", "remove", "products", "brands", "labels"]) {
      expect(controller).not.toContain("Frame." + target); expect(controller).not.toContain("Background." + target);
    }
  });
});
