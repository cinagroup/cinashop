import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import type { AppVariables, Env } from "@/env";
import type { Container } from "@/lib/di";
import { errorHandler } from "@/middleware/error";
import { systemConfig } from "@/models/schema/system";
import { adminapiRoutes } from "@/routes/adminapi";
import { AdminPermissionService, hasAdminPermission, requiredAdminPermission } from "@/services/admin/AdminPermissionService";
import { AdminLegacyRefundReasonDefinitionService, assertLegacyRefundReasonDefinitionRequest,
  parseLegacyRefundReasonDefinitions } from "@/services/admin/AdminLegacyRefundReasonDefinitionService";
import { LegacyOrderCompatibilityService } from "@/services/order/LegacyOrderCompatibilityService";
import { parseSupplierRefundReasons, SupplierAfterSaleService } from "@/services/supplier/SupplierAfterSaleService";
import { SystemConfigService } from "@/services/system/SystemConfigService";
import { normalizeConfigScalar } from "@/utils/config";
import { ValidateException } from "@/utils/errors";

// Portable permission witness. The hosted fixture separately exercises real
// JWT, account, role and SQL-admitted historic menu checks.
vi.mock("@/middleware/admin-runtime-auth", async () => {
  const { AdminPermissionService, requiredAdminPermission, hasAdminPermission } = await import("@/services/admin/AdminPermissionService");
  return { adminRuntimeAuthMiddleware: () => async (c: import("hono").Context, next: () => Promise<void>) => {
    const required = requiredAdminPermission(c.req.method, c.req.routePath);
    const [granted] = await new AdminPermissionService({} as Container).resolveManyRulePermissionKeys([c.req.header("x-fixture-permission") ?? ""]);
    if (!required || !hasAdminPermission(new Set(granted), required)) return c.json({status:400011,msg:"fixture denied",data:null});
    await next();
  } };
});

const path = "/adminapi/refund/reason";
const url = (suffix: string) => new URL("https://fixture.invalid" + suffix);
function readFixture(rows: unknown[]) {
  const query: {columns?: Record<string,unknown>;table?: unknown;where?: SQL;order?: SQL[];limit?: number} = {};
  const execute = vi.fn<(_query: SQL) => Promise<unknown[]>>().mockResolvedValue([]);
  const select = vi.fn((columns: Record<string,unknown>) => {
    query.columns = columns;
    const chain = {
      from: (table: unknown) => {query.table = table;return chain;},
      where: (where: SQL) => {query.where = where;return chain;},
      orderBy: (...order: SQL[]) => {query.order = order;return chain;},
      limit: (limit: number) => {query.limit = limit;return Promise.resolve(rows);},
    };
    return chain;
  });
  const transaction = vi.fn(async (run: (tx: {select: typeof select;execute: typeof execute}) => Promise<unknown>) => run({select,execute}));
  return {service: new AdminLegacyRefundReasonDefinitionService({db:{transaction}} as unknown as Container),query,execute,select,transaction};
}

describe("exact historical Admin refund-reason definition read", () => {
  it("uses existing independent refund.view and leaves broad historic refund permission inference unchanged", async () => {
    for (const method of ["GET","HEAD"]) expect(requiredAdminPermission(method,path)).toBe("refund.view");
    // Request registrations exclude mutations; the historical rule resolver's
    // established broad numeric-menu behavior must not be narrowed or widened.
    for (const method of ["POST","PUT","PATCH","DELETE"]) expect(requiredAdminPermission(method,path)).toBe("refund.manage");
    expect(requiredAdminPermission("GET","/adminapi/refund/detail/17")).toBe("refund.view");
    expect(requiredAdminPermission("POST","/adminapi/refund/refund/17")).toBe("refund.manage");
    const permission = new AdminPermissionService({} as Container);
    for (const [rule,expected] of [["refund.view",true],["refund.manage",true],["order.view",false],["order.manage",false],
      ["config.view",false],["config.manage",false],["user.view",false],["system.manage",false]] as const) {
      const [keys] = await permission.resolveManyRulePermissionKeys([rule]);
      expect(hasAdminPermission(new Set(keys),"refund.view"),rule).toBe(expected);
    }
    expect(adminapiRoutes.routes.filter(r => r.path === "/refund/reason").map(r => r.method)).toEqual(["GET","GET","GET"]);
  });

  it("preserves actual resolver outcomes on modeled SQL-admitted historical API metadata, with unrelated/excluded controls", async () => {
    const base = {id:1_900_000_620,pid:0,type:1,module:"",controller:"",action:"",authType:2,apiUrl:"",methods:"GET",menuPath:"",uniqueAuth:""};
    const rows = [
      {...base,apiUrl:"refund/reason"},{...base,apiUrl:path,methods:"HEAD"},
      {...base,apiUrl:"refund/list"},{...base,apiUrl:"refund/reason",methods:"POST"},
      {...base,apiUrl:"refund/refund/<id>",methods:"PUT"},{...base,apiUrl:"order/list"},
      {...base,apiUrl:"setting/city/list/<parent_id>"},{...base,apiUrl:path,uniqueAuth:"order.view"},
      {...base,authType:1,methods:"",menuPath:"/admin/marketing/discount/list",uniqueAuth:"marketing-discount-list"},
      {...base,authType:1,methods:"",menuPath:"/admin/setting/freight/city/list"},
    ].map((row,i) => ({...row,id:base.id+i}));
    const expected = [["refund.view"],["refund.view"],["refund.view"],["refund.manage","refund.view"],["refund.manage","refund.view"],
      ["order.view"],["config.view"],["order.view"],["time_discount.view"],[]];
    const sqlAdmission = vi.fn((_predicate: SQL) => Promise.resolve(rows.filter(row => row.authType===2 || row.uniqueAuth==="marketing-discount-list")));
    const permission = new AdminPermissionService({db:{select:()=>({from:()=>({where:sqlAdmission})})}} as unknown as Container);
    for (const [i,row] of rows.entries()) expect((await permission.resolveRulePermissionKeys(String(row.id))).sort(),row.apiUrl||row.menuPath).toEqual(expected[i]);
    const predicate = new PgDialect().sqlToQuery(sqlAdmission.mock.calls[0][0]);
    expect(predicate.params).toContain("/admin/marketing/discount/list");
    expect(predicate.params).not.toContain("/admin/setting/freight/city/list");
  });

  it("strictly accepts the exact no-query path and rejects scope, alias, fragment or author inputs", () => {
    expect(() => assertLegacyRefundReasonDefinitionRequest(url(path))).not.toThrow();
    for (const bad of [path+"?",path+"?page=1",path+"?key=stor_reason",path+"?uid=17",path+"?is_store=1",path+"?&",path+"#fragment",
      path+"/",path+"/1","/adminapi/refund/%72eason","/api/admin/refund/reason","/adminapi/file/category/17","/adminapi/refund/list"]) {
      expect(() => assertLegacyRefundReasonDefinitionRequest(url(bad)),bad).toThrow(ValidateException);
    }
  });

  it("returns the independently mounted current H5 and supplier string[] projections over valid bounded values", async () => {
    const h5 = new LegacyOrderCompatibilityService({} as Container,{} as Env);
    const valid = ["", "  \n  ", "甲\r\n 乙\n\n甲  ", JSON.stringify(" 文本\r\n第二条 "), '"quoted"',
      Array.from({length:100},(_,i)=>String(i)).join("\n"),"x".repeat(200),Array.from({length:25},(_,i)=>"x".repeat(i===0?200:199)).join("\n")];
    const get = vi.spyOn(SystemConfigService.prototype,"get");
    try {
      for (const raw of valid) {
        get.mockResolvedValueOnce(normalizeConfigScalar(raw));
        const reasons = parseLegacyRefundReasonDefinitions(raw);
        expect(reasons).toEqual(await h5.refundReasons());
        expect(reasons).toEqual(parseSupplierRefundReasons(normalizeConfigScalar(raw)));
      }
      expect(parseLegacyRefundReasonDefinitions("甲\r\n 乙\n\n甲  ")).toEqual(["甲","乙","甲"]);
      expect(valid.at(-1)).toHaveLength(5000);
    } finally { get.mockRestore(); }
  });

  it("fails closed on ambiguity or excess without silent truncation", () => {
    for (const raw of ["甲\r乙",JSON.stringify("甲\r乙"),"x".repeat(5001)," ".repeat(5001),"x".repeat(201),
      Array.from({length:101},(_,i)=>String(i)).join("\n"),"甲"+"\n".repeat(100)+"乙","😀".repeat(101)]) {
      expect(() => parseLegacyRefundReasonDefinitions(raw)).toThrow(ValidateException);
    }
  });

  it("asks only for the deterministic fixed platform winner in a fresh bounded read-only repeatable-read transaction", async () => {
    const f=readFixture([{value:'" 甲\\n乙 "'}]);
    expect(await f.service.reasons()).toEqual(["甲","乙"]);
    expect(f.transaction).toHaveBeenCalledTimes(1);expect(f.select).toHaveBeenCalledTimes(1);
    const dialect=new PgDialect();
    const commands=f.execute.mock.calls.map(([query])=>dialect.sqlToQuery(query).sql);
    expect(commands).toHaveLength(2);expect(commands[0]).toBe("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
    expect(commands[1]).toContain("statement_timeout");expect(commands[1]).toContain("5000");expect(commands[1]).toContain("lock_timeout");
    expect(commands[1]).toContain("2000");expect(commands[1]).toContain("idle_in_transaction_session_timeout");expect(commands[1]).toContain("LEAST(NULLIF");
    expect(f.query.columns).toEqual({value:systemConfig.value});expect(f.query.table).toBe(systemConfig);expect(f.query.limit).toBe(1);
    expect(dialect.sqlToQuery(f.query.where!).params).toEqual([0,"stor_reason"]);
    expect(f.query.order!.map(item=>dialect.sqlToQuery(item).sql)).toEqual(['"system_config"."sort" desc','"system_config"."id" desc']);
    expect(await readFixture([]).service.reasons()).toEqual([]);
    for (const rows of [[{value:"甲"},{value:"乙"}],[{value:null}],[{value:"甲\r乙"}]]) {
      await expect(readFixture(rows).service.reasons()).rejects.toThrow(ValidateException);
    }
  });

  it("mounts only the private no-store read; denies other permissions, malformed inputs, and all old write/provider aliases", async () => {
    const reasons=vi.spyOn(AdminLegacyRefundReasonDefinitionService.prototype,"reasons").mockResolvedValue(["甲","乙"]);
    const forbidden=[vi.spyOn(SystemConfigService.prototype,"get"),vi.spyOn(LegacyOrderCompatibilityService.prototype,"refundReasons"),
      vi.spyOn(SupplierAfterSaleService.prototype,"reasons"),vi.spyOn(globalThis,"fetch").mockRejectedValue(Error("No external I/O in definition fixture"))];
    const app=new Hono<{Bindings:Env;Variables:AppVariables}>();
    app.use("*",async(c,next)=>{c.set("container",{} as Container);await next();});app.onError(errorHandler);app.route("/adminapi",adminapiRoutes);
    async function request(requestPath:string,permission="refund.view",method="GET") {
      const r=await app.request(requestPath,{method,headers:{"x-fixture-permission":permission}},{} as Env);
      return {cache:r.headers.get("Cache-Control"),body:await r.json<{status:number;data:unknown}>()};
    }
    try {
      for (const rule of ["refund.view","refund.manage"]) expect(await request(path,rule)).toMatchObject({cache:"private, no-store",body:{status:200,data:["甲","乙"]}});
      for (const rule of ["","order.manage","order.view","config.manage","user.view","system.manage"]) {
        expect(await request(path,rule)).toMatchObject({cache:"private, no-store",body:{status:400011,data:null}});
      }
      for (const bad of ["?key=stor_reason","?is_store=1","?uid=17","?page=1","?&"]) expect(await request(path+bad)).toMatchObject({cache:"private, no-store",body:{status:400,data:null}});
      for (const method of ["POST","PUT","DELETE","PATCH"]) expect((await request(path,"refund.manage",method)).body.status).toBe(501);
      expect(await request("/adminapi/file/category/17","refund.manage")).toMatchObject({cache:"private, no-store",body:{status:400011,data:null}});
      expect(requiredAdminPermission("GET","/adminapi/file/category/17")).toBe("attachment.view");
      const head=await app.request(path,{method:"HEAD",headers:{"x-fixture-permission":"refund.view"}},{} as Env);
      expect(head.status).toBe(200);expect(head.headers.get("Cache-Control")).toBe("private, no-store");expect(await head.text()).toBe("");
      expect(reasons).toHaveBeenCalledTimes(3);
      for (const spy of forbidden) expect(spy).not.toHaveBeenCalled();
    } finally {vi.restoreAllMocks();}
  });
});
