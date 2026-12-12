import { readFileSync } from "node:fs";
import { Hono } from "hono";
import { PgDialect } from "drizzle-orm/pg-core";
import { type SQL } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import type { AppVariables, Env } from "@/env";
import type { Container } from "@/lib/di";
import { errorHandler } from "@/middleware/error";
import { agreement, memberRight, memberShip } from "@/models/schema";
import { adminapiRoutes } from "@/routes/adminapi";
import { AdminPermissionService, canRetainOpaqueLegacyMenu, hasAdminPermission, requiredAdminPermission } from "@/services/admin/AdminPermissionService";
import { AdminLegacyPaidMembershipDefinitionService } from "@/services/admin/AdminLegacyPaidMembershipDefinitionService";
import { legacyPaidMembershipDefinitionRequestPermission, parseMembershipDefinitionPage, validateMembershipDefinitionPath } from "@/services/admin/AdminLegacyPaidMembershipDefinitionInput";
import { AdminPaidMembershipService } from "@/services/user/AdminPaidMembershipService";
import { AdminMembershipRightAuthorService } from "@/services/admin/AdminMembershipRightAuthorService";
import { MembershipScanService } from "@/services/user/MembershipScanService";
import { ValidateException } from "@/utils/errors";

// Portable registry witness, not real auth. The separate GitHub-hosted PG16
// case drives actual JWT, account, role/menu SQL and definition reads.
vi.mock("@/middleware/admin-runtime-auth", async () => {
  const { AdminPermissionService, requiredAdminPermission, hasAdminPermission } = await import("@/services/admin/AdminPermissionService");
  return { adminRuntimeAuthMiddleware: () => async (c: import("hono").Context, next: () => Promise<void>) => {
    const permission = requiredAdminPermission(c.req.method, c.req.routePath);
    const [granted] = await new AdminPermissionService({} as Container).resolveManyRulePermissionKeys([c.req.header("x-fixture-permission") ?? ""]);
    if (!permission || !hasAdminPermission(new Set(granted), permission)) return c.json({ status: 400011, msg: "fixture denied", data: null });
    await next();
  } };
});

const old = "/adminapi/user/member/", modern = "/adminapi/member/";
const paths = ["ship", "ship_select", "agreement", "right"] as const;
const operations = [
  ["GET", "/user/member_batch/index"], ["GET", "/user/member_card/index/1"], ["GET", "/user/member/record"],
  ["POST", "/user/member_batch/save/1"], ["POST", "/user/member_ship/save/1"], ["DELETE", "/user/member_ship/delete/1"],
  ["POST", "/user/member_right/save/1"], ["POST", "/user/member/save/content/1"], ["POST", "/user/member_agreement/save/1"],
  ["GET", "/user/member_scan"],
];
const statusChanges = ["/user/member_card/set_status", "/user/member_batch/set_value/1", "/user/member_ship/set_ship_status"];
const withheld = [
  ["POST", "/user/member_scan"], ["GET", "/user/member_scan/1"],
];
const url = (path: string) => new URL("https://fixture.invalid" + path);
const plan = { id: 11, type: "month", title: "定义", vip_day: 30, price: "10.00", pre_price: "5.00", is_label: 1, sort: 5, is_del: 0, add_time: 100 };
const right = { id: 12, right_type: "definition", title: "definition", show_title: "显示", image: "/raw-image", explain: "说明", content: "原始内容", number: 2, sort: 3, status: 0, add_time: 200 };
const terms = { id: 13, type: 1, title: "协议", content: null, sort: 7, status: 0, addTime: 300 };
const selectedPlan = { id: plan.id, title: plan.title, type: plan.type };

describe("exact historical paid membership definitions", () => {
  it("uses only existing paid_membership.view on four exact absolute GET/HEAD request paths", async () => {
    for (const suffix of paths) {
      for (const verb of ["GET", "HEAD"]) {
        expect(legacyPaidMembershipDefinitionRequestPermission(verb, old + suffix)).toBe("paid_membership.view");
        expect(requiredAdminPermission(verb, old + suffix)).toBe("paid_membership.view");
        expect(requiredAdminPermission(verb, modern + suffix)).toBe("paid_membership.view");
      }
      for (const verb of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
        expect(requiredAdminPermission(verb, old + suffix)).toBeNull();
        expect(requiredAdminPermission(verb, modern + suffix)).toBe("paid_membership.manage");
      }
      for (const path of [old + suffix + "/", old + suffix + "/1", old + suffix.toUpperCase(), "user/member/" + suffix,
        "/user/member/" + suffix, "/api/admin/user/member/" + suffix, "/ADMINAPI/user/member/" + suffix]) {
        expect(requiredAdminPermission("GET", path), path).toBeNull();
      }
    }
    for (const [method, path] of operations) expect(requiredAdminPermission(method, "/adminapi" + path))
      .toBe(method === "GET" ? "paid_membership.view" : "paid_membership.manage");
    for (const path of ["/user/member_right/save/1", "/user/member/save/content/1", "/user/member_agreement/save/1"]) {
      for (const method of ["GET", "HEAD", "PUT", "DELETE"]) expect(requiredAdminPermission(method, "/adminapi" + path)).toBeNull();
    }
    for (const path of statusChanges) {
      expect(requiredAdminPermission("GET", "/adminapi" + path)).toBe("paid_membership.manage");
      for (const method of ["HEAD", "POST", "PUT", "DELETE"])
        expect(requiredAdminPermission(method, "/adminapi" + path)).toBeNull();
    }
    for (const [method, path] of withheld) expect(requiredAdminPermission(method, "/adminapi" + path), path).toBeNull();
    expect(requiredAdminPermission("GET", "/adminapi/user/member/%72ight")).toBeNull();
    expect(requiredAdminPermission("GET", "/adminapi/member/record")).toBe("paid_membership.view");
    expect(requiredAdminPermission("GET", "/adminapi/member_card/set_status")).toBe("paid_membership.manage");
    expect(requiredAdminPermission("GET", "/adminapi/member_scan")).toBe("paid_membership.view");
    expect(requiredAdminPermission("GET", "/adminapi/user/filter_options")).toBe("user.view");
    expect(requiredAdminPermission("POST", "/adminapi/user/edit/7")).toBe("user.manage");
    const auth = new AdminPermissionService({} as Container);
    for (const [key, allowed] of [["paid_membership.view", true], ["paid_membership.manage", true], ["user.view", false],
      ["user.manage", false], ["level.manage", false], ["order.manage", false]] as const) {
      const [grants] = await auth.resolveManyRulePermissionKeys([key]);
      expect(hasAdminPermission(new Set(grants), "paid_membership.view")).toBe(allowed);
    }
  });

  it("preserves prior broad numeric API-menu inference, existing explicit grants and SQL admission", async () => {
    const sample = { id: 1_900_000_201, type: 1, pid: 0, module: "", controller: "", action: "", authType: 2,
      apiUrl: old + "ship", methods: "GET", menuPath: "", uniqueAuth: "" };
    const rows = [
      sample,
      { ...sample, apiUrl: "user/member/ship_select", methods: "HEAD" },
      { ...sample, apiUrl: old + "right", methods: "GET,POST" },
      { ...sample, apiUrl: old + "agreement" },
      { ...sample, apiUrl: "user/member/card/index/<id>" },
      { ...sample, apiUrl: "user/member_right/save/<id>", methods: "DELETE" },
      { ...sample, apiUrl: "user/member_ship/set_ship_status" },
      { ...sample, apiUrl: "/api/admin/user/member/right" },
      { ...sample, apiUrl: modern + "ship" },
      { ...sample, apiUrl: modern + "right", methods: "PUT" },
      { ...sample, apiUrl: "", authType: 1, methods: "", menuPath: "/member" },
      { ...sample, apiUrl: "", authType: 1, methods: "", menuPath: "/admin/user/member/index" },
      { ...sample, apiUrl: old + "ship", uniqueAuth: "paid_membership.view" },
      { ...sample, apiUrl: old + "ship", uniqueAuth: "user.manage" },
    ].map((row, index) => ({ ...row, id: sample.id + index }));
    // SQL only admits active platform API rules and the specifically audited
    // page tuples. Neither unlisted membership-shaped page is admitted;
    // execute the real predicate in the separate hosted case.
    const select = vi.fn((_predicate: SQL) => Promise.resolve(rows.filter(row => row.authType === 2)));
    const auth = new AdminPermissionService({ db: { select: () => ({ from: () => ({ where: select }) }) } } as unknown as Container);
    // Before: unmounted old API URLs fell through the broad user/ group.
    // After: numeric entries retain the same keys although request admission
    // now requires paid_membership.view and rejects unmounted operations.
    const expected = [["user.view"], ["user.view"], ["user.manage", "user.view"], ["user.view"], ["user.view"],
      ["user.manage", "user.view"], ["user.view"], ["user.view"], ["paid_membership.view"], ["paid_membership.manage", "paid_membership.view"],
      [], [], ["paid_membership.view"], ["user.manage", "user.view"]];
    for (const [i, row] of rows.entries()) {
      expect((await auth.resolveRulePermissionKeys(String(row.id))).sort(), row.apiUrl).toEqual(expected[i]);
      // API metadata is not opaque: the old inferred key remains assignable
      // only under exactly the same broad existing role-delegation authority.
      expect(canRetainOpaqueLegacyMenu(row)).toBe(false);
    }
    const query = new PgDialect().sqlToQuery(select.mock.calls[0][0]);
    expect(query.params).not.toContain("/member");
    expect(query.params).not.toContain("/admin/user/member/index");
    expect(query.params).toContain("/admin/user/group");
  });

  it("rejects every noncanonical or out-of-scope query before definition I/O", () => {
    expect(parseMembershipDefinitionPage(url(old + "ship"))).toEqual({limit: 50, offset: 0, includeDeleted: false});
    expect(parseMembershipDefinitionPage(url(old + "ship?page=101&limit=100&include_deleted=1"))).toEqual({limit: 100, offset: 10_000, includeDeleted: true});
    expect(parseMembershipDefinitionPage(url(old + "ship?page=10001&limit=1&include_deleted=0"))).toEqual({limit: 1, offset: 10_000, includeDeleted: false});
    for (const query of ["page=0", "page=01", "page=+1", "page=1.0", "page=1%0A", "page=", "page=10002&limit=1",
      "page=102&limit=100", "limit=0", "limit=101", "limit=010", "limit=1e2", "limit=1&limit=2", "page=1&page=2",
      "include_deleted=2", "include_deleted=true", "include_deleted=", "include_deleted=01", "include_deleted=1%0A",
      "include_deleted=0&include_deleted=1", "includeDeleted=1", "is_del=1", "uid=1", "adminId=1", "author=1", "title=anything",
      "page=" + "9".repeat(300)]) {
      expect(() => parseMembershipDefinitionPage(url(old + "ship?" + query)), query).toThrow(ValidateException);
    }
    for (const read of ["right", "agreement", "ship_select"] as const) {
      expect(() => validateMembershipDefinitionPath(read, url(old + read))).not.toThrow();
      for (const query of ["author=1", "include_deleted=1", "page=1", "limit=1", "uid=1", "type=1", "&"])
        expect(() => validateMembershipDefinitionPath(read, url(old + read + "?" + query))).toThrow(ValidateException);
      expect(() => validateMembershipDefinitionPath(read, url(modern + read))).toThrow(ValidateException);
    }
  });

  it("mounts exactly four reads, denies unrelated roles, retains DTOs and rejects author/write/inventory boundaries", async () => {
    const service = AdminLegacyPaidMembershipDefinitionService.prototype;
    const plans = vi.spyOn(service, "plans").mockResolvedValue({ list: [plan], count: 2 });
    const options = vi.spyOn(service, "planSelect").mockResolvedValue([selectedPlan]);
    const rights = vi.spyOn(service, "rights").mockResolvedValue({ list: [right], count: 1 });
    const agreementRead = vi.spyOn(service, "membershipAgreement").mockResolvedValue(terms);
    const forbidden = [vi.spyOn(AdminPaidMembershipService.prototype, "batches"), vi.spyOn(AdminPaidMembershipService.prototype, "cards"),
      vi.spyOn(AdminPaidMembershipService.prototype, "records"), vi.spyOn(AdminPaidMembershipService.prototype, "saveBatch"),
      vi.spyOn(AdminPaidMembershipService.prototype, "setBatchValue"), vi.spyOn(AdminPaidMembershipService.prototype, "setCardStatus"),
      vi.spyOn(AdminPaidMembershipService.prototype, "savePlan"), vi.spyOn(AdminPaidMembershipService.prototype, "setPlanStatus"),
      vi.spyOn(AdminPaidMembershipService.prototype, "saveRight"), vi.spyOn(AdminPaidMembershipService.prototype, "saveRightContent"),
      vi.spyOn(AdminPaidMembershipService.prototype, "saveAgreement"), vi.spyOn(AdminMembershipRightAuthorService.prototype, "list"),
      vi.spyOn(MembershipScanService.prototype, "memberScan")];
    const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
    app.use("*", async (c, next) => { c.set("container", {} as Container); await next(); });
    app.onError(errorHandler); app.route("/adminapi", adminapiRoutes);
    async function request(path: string, permission = "paid_membership.view", method = "GET") {
      const r = await app.request(path, {method, headers: {"x-fixture-permission": permission}}, {} as Env);
      return { cache: r.headers.get("Cache-Control"), body: await r.json<{status: number; data: unknown}>() };
    }
    try {
      const data = [{list: [plan], count: 2}, [selectedPlan], terms, {list: [right], count: 1}];
      for (const [i, suffix] of paths.entries()) {
        const result = await request(old + suffix);
        expect(result.cache).toBe("private, no-store");
        expect(result.body).toMatchObject({status: 200, data: data[i]});
        expect((await request(old + suffix, "paid_membership.manage")).body.status).toBe(200);
        for (const denied of ["", "user.view", "user.manage", "level.manage", "order.manage"]) {
          expect(await request(old + suffix, denied)).toMatchObject({cache: "private, no-store", body: {status: 400011, data: null}});
        }
        for (const method of ["POST", "PUT", "DELETE"]) expect((await request(old + suffix, "paid_membership.manage", method)).body.status).toBe(501);
        const head = await app.request(old + suffix, {method: "HEAD", headers: {"x-fixture-permission": "paid_membership.view"}}, {} as Env);
        expect(head.status).toBe(200); expect(head.headers.get("Cache-Control")).toBe("private, no-store"); expect(await head.text()).toBe("");
      }
      expect((await request(old + "ship?page=101&limit=100&include_deleted=1")).body.status).toBe(200);
      expect(plans.mock.calls.at(-1)).toEqual([{limit: 100, offset: 10_000, includeDeleted: true}]);
      const calls = [plans, options, agreementRead, rights].map(spy => spy.mock.calls.length);
      for (const s of ["ship?uid=1", "ship?include_deleted=true", "ship?page=01", "right?author=1", "agreement?type=2", "ship_select?limit=1"])
        expect(await request(old + s)).toMatchObject({cache: "private, no-store", body: {status: 400, data: null}});
      for (const [method, path] of operations)
        expect((await request("/adminapi" + path, "user.manage", method)).body.status, path).toBe(400011);
      for (const path of ["/user/member_right/save/1", "/user/member/save/content/1", "/user/member_agreement/save/1"]) {
        expect((await request("/adminapi" + path, "paid_membership.view", "POST")).body.status).toBe(400011);
      }
      for (const path of statusChanges) expect(await request("/adminapi" + path, "paid_membership.manage", "GET"))
        .toMatchObject({cache: "private, no-store", body: {status: 400, data: null}});
      expect(await request("/adminapi/user/member_scan?uid=1", "paid_membership.view"))
        .toMatchObject({ cache: "private, no-store", body: { status: 400, data: null } });
      for (const [method, path] of withheld) expect((await request("/adminapi" + path, "paid_membership.manage", method)).body.status, path).toBe(501);
      expect([plans, options, agreementRead, rights].map(spy => spy.mock.calls.length)).toEqual(calls);
      for (const spy of forbidden) expect(spy).not.toHaveBeenCalled();
    } finally { vi.restoreAllMocks(); }
  });

  it("uses bounded projections and one read-only repeatable-read transaction, rejecting incomplete or oversized data instead of clipping it", async () => {
    type Selection = { columns: Record<string, unknown>; table?: unknown; where?: SQL; order?: unknown[]; limit?: number; offset?: number };
    const resultRows: unknown[][] = [];
    const queries: Selection[] = [];
    const execute = vi.fn<(_query: SQL) => Promise<unknown[]>>().mockResolvedValue([]);
    const select = vi.fn((columns: Record<string, unknown>) => {
      const query: Selection = {columns};
      queries.push(query);
      const chain = {
        from: (table: unknown) => { query.table = table; return chain; },
        where: (where: SQL | undefined) => { query.where = where; return chain; },
        orderBy: (...order: unknown[]) => { query.order = order; return chain; },
        limit: (limit: number) => { query.limit = limit; return chain; },
        offset: (offset: number) => { query.offset = offset; return chain; },
        then: (resolve: (rows: unknown[]) => void) => { resolve(resultRows.shift() ?? []); },
      };
      return chain;
    });
    const tx = {select, execute};
    const transaction = vi.fn(async (run: (value: typeof tx) => Promise<unknown>) => run(tx));
    const service = new AdminLegacyPaidMembershipDefinitionService({db: {transaction}} as unknown as Container);
    const dialect = new PgDialect();
    resultRows.push([{count: 8}], [plan]);
    expect(await service.plans({limit: 1, offset: 1, includeDeleted: false})).toEqual({list:[plan], count:8});
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(queries[0].table).toBe(memberShip); expect(queries[1].table).toBe(memberShip);
    expect(Object.keys(queries[0].columns)).toEqual(["count"]);
    expect(Object.keys(queries[1].columns)).toEqual(Object.keys(plan));
    expect(dialect.sqlToQuery(queries[0].where!).params).toEqual([0]);
    expect(queries[1].where).toBe(queries[0].where);
    expect(queries[1]).toMatchObject({limit: 1,offset: 1});
    expect(dialect.sqlToQuery(queries[1].order![0] as SQL).sql).toContain('"member_ship"."sort" desc');
    expect(queries[1].order![1]).toBe(memberShip.id);
    resultRows.push([{count: 9}], [plan]);
    await service.plans({limit: 100,offset: 0,includeDeleted: true});
    expect(queries.slice(-2).map(q => q.where)).toEqual([undefined,undefined]);
    resultRows.push([selectedPlan]); expect(await service.planSelect()).toEqual([selectedPlan]);
    expect(Object.keys(queries.at(-1)!.columns)).toEqual(["id","title","type"]);
    expect(queries.at(-1)).toMatchObject({table: memberShip,limit:100});
    expect(dialect.sqlToQuery(queries.at(-1)!.where!).params).toEqual([0]);
    resultRows.push([{bytes: 1},{bytes: 9}], [{...right,content:null},right]);
    expect(await service.rights()).toEqual({list:[{...right,content:""},right],count:2});
    expect(queries.slice(-2).map(q=>[q.table,q.limit])).toEqual([[memberRight,101],[memberRight,101]]);
    expect(Object.keys(queries.at(-1)!.columns)).toEqual(Object.keys(right));
    expect(dialect.sqlToQuery(queries.at(-2)!.columns.bytes as SQL).sql).toContain('octet_length("member_right"."content")');
    resultRows.push(Array.from({length:101},()=>({bytes:1})));
    await expect(service.rights()).rejects.toThrow(ValidateException);
    expect(queries.at(-1)!.columns).toHaveProperty("bytes");
    resultRows.push([{bytes:1024*1024+1}]);
    await expect(service.rights()).rejects.toThrow(ValidateException);
    expect(queries.at(-1)!.columns).toHaveProperty("bytes");
    // Raw text is bounded separately from its escaped JSON representation.
    resultRows.push([{bytes:180_000}],[{...right,content:"\u0001".repeat(180_000)}]);
    await expect(service.rights()).rejects.toThrow(ValidateException);
    resultRows.push([{bytes: 9}], []);
    await expect(service.rights()).rejects.toThrow(ValidateException);
    resultRows.push([{id:terms.id,bytes:5}],[terms]);
    expect(await service.membershipAgreement()).toEqual(terms);
    expect(queries.slice(-2).map(q=>[q.table,q.limit])).toEqual([[agreement,1],[agreement,1]]);
    expect(queries.slice(-2).map(q=>dialect.sqlToQuery(q.where!).params)).toEqual([[1],[1]]);
    expect(dialect.sqlToQuery(queries.at(-1)!.order![0] as SQL).sql).toContain('"agreement"."id" desc');
    expect(Object.keys(queries.at(-1)!.columns)).toEqual(Object.keys(terms));
    resultRows.push([]);
    expect(await service.membershipAgreement()).toBeNull();
    resultRows.push([{id:terms.id,bytes:1024*1024+1}]);
    await expect(service.membershipAgreement()).rejects.toThrow(ValidateException);
    const executions = execute.mock.calls.map(([query])=>dialect.sqlToQuery(query).sql);
    for (let i=0;i<executions.length;i+=2) {
      expect(executions[i]).toBe("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
      expect(executions[i+1]).toContain("statement_timeout");
      expect(executions[i+1]).toContain("lock_timeout");
      expect(executions[i+1]).toContain("idle_in_transaction_session_timeout");
    }
    const before = transaction.mock.calls.length;
    for (const input of [{limit:101,offset:0,includeDeleted:false}, {limit:2,offset:1,includeDeleted:false}, {limit:100,offset:10_100,includeDeleted:true}])
      expect(()=>service.plans(input)).toThrow(ValidateException);
    expect(transaction).toHaveBeenCalledTimes(before);
  });

  it("registers exactly the four historic definitions without replacing the canonical handlers", () => {
    const source = readFileSync("src/routes/adminapi.ts", "utf8");
    const routes = [...source.matchAll(/adminapiRoutes\.(\w+)\(\s*"(\/user\/member(?:_\w+)?\/[^"]*|\/user\/member_scan)"/g)].map(match => [match[1], match[2]]);
    expect(routes).toEqual([
      ["get", "/user/member_batch/index"], ["get", "/user/member_card/index/:card_batch_id"], ["get", "/user/member/record"],
      ["post", "/user/member_batch/save/:id"], ["post", "/user/member_ship/save/:id"], ["delete", "/user/member_ship/delete/:id"],
      ["get", "/user/member_card/set_status"], ["get", "/user/member_batch/set_value/:id"], ["get", "/user/member_ship/set_ship_status"],
      ["post", "/user/member_right/save/:id"], ["post", "/user/member/save/content/:id"],
      ["post", "/user/member_agreement/save/:id"], ["get", "/user/member_scan"],
      ...paths.map(path=>["get","/user/member/" + path]),
    ]);
    for (const [path,handler] of [["ship","plans"],["ship_select","planSelect"],["agreement","membershipAgreement"],["right","rights"]]) {
      expect(source).toContain('adminapiRoutes.get("/member/' + path + '", adminAuth, AdminPaidMembership.' + handler + ');');
      expect(source).toContain('adminapiRoutes.get("/user/member/' + path + '", AdminPaidMembershipDefinitionCompatibility.privateResponse, adminAuth, AdminPaidMembershipDefinitionCompatibility.' + handler + ');');
    }
  });
});
