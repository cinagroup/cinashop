import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import type { AppVariables, Env } from "@/env";
import type { Container } from "@/lib/di";
import { errorHandler } from "@/middleware/error";
import { adminapiRoutes } from "@/routes/adminapi";
import { AdminPermissionService, hasAdminPermission, requiredAdminPermission } from "@/services/admin/AdminPermissionService";
import { AdminLegacyPickupFeatureGateService, assertLegacyPickupFeatureGateRequest } from "@/services/admin/AdminLegacyPickupFeatureGateService";
import { V2PublicCompatibilityService } from "@/services/content/V2PublicCompatibilityService";
import * as pickup from "@/services/order/CheckoutPickupPolicy";
import { SystemConfigService } from "@/services/system/SystemConfigService";
import { ValidateException } from "@/utils/errors";

// Portable permission admission; hosted PG16 exercises actual JWT, account,
// role and SQL-admitted historical menu authority with disposable identities.
vi.mock("@/middleware/admin-runtime-auth", async () => {
  const { AdminPermissionService, requiredAdminPermission, hasAdminPermission } = await import("@/services/admin/AdminPermissionService");
  return { adminRuntimeAuthMiddleware: () => async (c: import("hono").Context, next: () => Promise<void>) => {
    const required = requiredAdminPermission(c.req.method, c.req.routePath);
    const [granted] = await new AdminPermissionService({} as Container).resolveManyRulePermissionKeys([c.req.header("x-fixture-permission") ?? ""]);
    if (!required || !hasAdminPermission(new Set(granted), required)) return c.json({status:400011,msg:"fixture denied",data:null});
    await next();
  } };
});

const path = "/adminapi/diy/get_store_status";
const url = (suffix: string) => new URL("https://fixture.invalid" + suffix);
function readFixture(rows: unknown[]) {
  const queries: Array<{columns:Record<string,SQL>;from?:SQL}> = [];
  const execute = vi.fn<(_query:SQL) => Promise<unknown[]>>().mockResolvedValue([]);
  const select = vi.fn((columns:Record<string,SQL>) => {
    const query:{columns:Record<string,SQL>;from?:SQL} = {columns};queries.push(query);
    return {from:(from:SQL)=>{query.from=from;return Promise.resolve(rows);}};
  });
  const transaction = vi.fn(async(run:(tx:{select:typeof select;execute:typeof execute})=>Promise<unknown>)=>run({select,execute}));
  const container = {db:{select,transaction}} as unknown as Container;
  return {container,service:new AdminLegacyPickupFeatureGateService(container),queries,execute,select,transaction};
}

describe("exact historical Admin pickup feature gate read",()=>{
  it("uses only existing independent dise.view while preserving old broad request and numeric-menu authority",async()=>{
    for(const method of ["GET","HEAD"])expect(requiredAdminPermission(method,path)).toBe("dise.view");
    for(const method of ["POST","PUT","PATCH","DELETE"])expect(requiredAdminPermission(method,path)).toBe("dise.manage");
    expect(requiredAdminPermission("GET","/adminapi/diy/get_page_category")).toBe("dise.view");
    expect(requiredAdminPermission("GET","/adminapi/diy/get_page_link/17")).toBe("dise.view");
    expect(requiredAdminPermission("GET","/adminapi/dise/author-options/link-categories")).toBe("dise.author_selection_view");
    expect(requiredAdminPermission("GET","/adminapi/setting/theme-style")).toBe("theme_settings.view");
    const permission=new AdminPermissionService({} as Container);
    for(const rule of ["dise.view","dise.manage","config.view","config.manage","theme_settings.view","theme_settings.manage","shipping_settings.view","shipping_settings.manage",
      "store.view","store.manage","order.view","order.manage","product.view","product.manage"]){
      const [keys]=await permission.resolveManyRulePermissionKeys([rule]);expect(hasAdminPermission(new Set(keys),"dise.view"),rule).toBe(["dise.view","dise.manage"].includes(rule));
    }
    expect(adminapiRoutes.routes.filter(r=>r.path==="/diy/get_store_status").map(r=>r.method)).toEqual(["GET","GET","GET"]);
  });

  it("preserves actual resolver keys for modeled SQL-admitted legacy metadata and unrelated controls",async()=>{
    const base={id:1_900_000_640,pid:0,type:1,module:"",controller:"",action:"",authType:2,apiUrl:"",methods:"GET",menuPath:"",uniqueAuth:""};
    const rows=[{...base,apiUrl:"diy/get_store_status"},{...base,apiUrl:path,methods:"HEAD"},
      {...base,apiUrl:"diy/get_page_category"},{...base,apiUrl:"diy/get_store_status",methods:"POST"},
      {...base,apiUrl:"diy/get_page_link/<id>",methods:"GET,PUT"},{...base,apiUrl:"setting/theme-style"},
      {...base,apiUrl:"setting/city/list/<parent_id>"},{...base,apiUrl:path,uniqueAuth:"store.view"},
      {...base,authType:1,methods:"",menuPath:"/admin/marketing/discount/list",uniqueAuth:"marketing-discount-list"},
      {...base,authType:1,methods:"",menuPath:"/admin/setting/freight/city/list"}].map((row,i)=>({...row,id:base.id+i}));
    const expected=[["dise.view"],["dise.view"],["dise.view"],["dise.manage","dise.view"],["dise.manage","dise.view"],[],["config.view"],["store.view"],["time_discount.view"],[]];
    const sqlAdmission=vi.fn((_predicate:SQL)=>Promise.resolve(rows.filter(r=>r.authType===2||r.uniqueAuth==="marketing-discount-list")));
    const permission=new AdminPermissionService({db:{select:()=>({from:()=>({where:sqlAdmission})})}} as unknown as Container);
    for(const [i,row] of rows.entries())expect((await permission.resolveRulePermissionKeys(String(row.id))).sort(),row.apiUrl||row.menuPath).toEqual(expected[i]);
    const predicate=new PgDialect().sqlToQuery(sqlAdmission.mock.calls[0][0]);expect(predicate.params).toContain("/admin/marketing/discount/list");expect(predicate.params).not.toContain("/admin/setting/freight/city/list");
  });

  it("strictly accepts the exact no-query historical path and rejects aliases, query or actor scope",()=>{
    expect(()=>assertLegacyPickupFeatureGateRequest(url(path))).not.toThrow();
    for(const bad of [path+"?",path+"?key=store_self_mention",path+"?is_store=1",path+"?store_id=17",path+"?uid=17",path+"?&",path+"#fragment",path+"/",path+"/17",
      "/adminapi/diy/get_%73tore_status","/api/v2/diy/get_store_status","/api/admin/diy/get_store_status","/adminapi/diy/get_color_change/color_change", "/adminapi/diy/get_suspended_window"]){
      expect(()=>assertLegacyPickupFeatureGateRequest(url(bad)),bad).toThrow(ValidateException);
    }
  });

  it("returns exactly the current independent V2 public 0/1 contract, including fixed missing defaults and scalar normalization",async()=>{
    const valid:Array<[string|null,string|null,0|1]>=[
      [null,null,0],[null,"1",1],["1",null,0],["0","1",0],["1","0",0],["1","1",1],["","1",0],["1","",0],
      ['"1"','"1"',1],['"0"','"1"',0],[' 1 ',' 1 ',1],['""','"1"',0],['"1"','""',0],
    ];
    for(const [func,self,expected] of valid){
      const f=readFixture([{func,self}]),publicFixture=readFixture([{func,self}]);
      const actual=await f.service.status(),established=await new V2PublicCompatibilityService(publicFixture.container,{} as Env).storeStatus();
      expect(actual).toEqual({store_status:expected});expect(actual).toEqual(established);
      expect(f.select).toHaveBeenCalledTimes(1);expect(publicFixture.select).toHaveBeenCalledTimes(1);expect(publicFixture.transaction).not.toHaveBeenCalled();
    }
  });

  it("fails closed on missing SQL result or malformed flags even when the other flag is disabled",async()=>{
    for(const rows of [[],...["2","true","{}","false","invalid","\"2\""].flatMap(value=>[[{func:value,self:"0"}],[{func:"0",self:value}]])]){
      const f=readFixture(rows),publicFixture=readFixture(rows);
      await expect(f.service.status()).rejects.toThrow(ValidateException);
      await expect(new V2PublicCompatibilityService(publicFixture.container,{} as Env).storeStatus()).rejects.toThrow(ValidateException);
      expect(f.select).toHaveBeenCalledTimes(1);expect(f.transaction).toHaveBeenCalledTimes(1);
    }
  });

  it("reuses one exact fixed two-subquery indexed global config read in bounded RR read-only isolation; no extra query or store join",async()=>{
    const f=readFixture([{func:"1",self:"1"}]);expect(await f.service.status()).toEqual({store_status:1});
    expect(f.transaction).toHaveBeenCalledTimes(1);expect(f.select).toHaveBeenCalledTimes(1);expect(f.queries).toHaveLength(1);
    const dialect=new PgDialect(),commands=f.execute.mock.calls.map(([s])=>dialect.sqlToQuery(s).sql);
    expect(commands).toHaveLength(2);expect(commands[0]).toBe("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
    for(const field of ["statement_timeout","lock_timeout","idle_in_transaction_session_timeout","LEAST(NULLIF","5000","2000"])expect(commands[1]).toContain(field);
    const [q]=f.queries;expect(Object.keys(q.columns)).toEqual(["func","self"]);
    for(const [field,key] of [["func","store_func_status"],["self","store_self_mention"]] as const){
      const rendered=dialect.sqlToQuery(q.columns[field]);expect(rendered.params).toEqual([key]);
      const sql=rendered.sql.replace(/\s+/g," ");expect(sql).toContain('SELECT "system_config"."value" FROM "system_config"');
      expect(sql).toContain('WHERE "system_config"."is_store"=0 AND "system_config"."menu_name"=$1');
      expect(sql).toContain('ORDER BY "system_config"."sort" DESC, "system_config"."id" DESC LIMIT 1');
      expect(sql).not.toContain("system_store");expect(sql).not.toContain("JOIN");expect(sql).not.toContain('"status"');
    }
    expect(dialect.sqlToQuery(q.from!).sql).toBe("(VALUES (1)) pickup_policy(n)");
  });

  it("mounts only the private no-store read and denies non-DIY authorities, request scopes, and adjacent settings outside the pickup permission",async()=>{
    const status=vi.spyOn(AdminLegacyPickupFeatureGateService.prototype,"status").mockResolvedValue({store_status:1});
    const forbidden=[vi.spyOn(pickup,"readCheckoutPickupPolicy"),vi.spyOn(pickup,"lockCheckoutPickupStore"),vi.spyOn(V2PublicCompatibilityService.prototype,"storeStatus"),
      vi.spyOn(SystemConfigService.prototype,"get"),vi.spyOn(SystemConfigService.prototype,"getMany"),vi.spyOn(globalThis,"fetch").mockRejectedValue(Error("No external I/O in gate fixture"))];
    const app=new Hono<{Bindings:Env;Variables:AppVariables}>();app.use("*",async(c,next)=>{c.set("container",{} as Container);await next();});app.onError(errorHandler);app.route("/adminapi",adminapiRoutes);
    async function request(requestPath:string,permission="dise.view",method="GET"){
      const r=await app.request(requestPath,{method,headers:{"x-fixture-permission":permission}},{} as Env);
      return {cache:r.headers.get("Cache-Control"),body:await r.json<{status:number;data:unknown}>()};
    }
    try{
      for(const rule of ["dise.view","dise.manage"])expect(await request(path,rule)).toMatchObject({cache:"private, no-store",body:{status:200,data:{store_status:1}}});
      for(const rule of ["","config.manage","theme_settings.manage","shipping_settings.manage","store.manage","order.manage","product.manage"])
        expect(await request(path,rule)).toMatchObject({cache:"private, no-store",body:{status:400011,data:null}});
      for(const suffix of ["?is_store=1","?store_id=17","?key=store_self_mention","?uid=17","?&"])expect(await request(path+suffix)).toMatchObject({cache:"private, no-store",body:{status:400,data:null}});
      for(const method of ["POST","PUT","PATCH","DELETE"])expect((await request(path,"dise.manage",method)).body.status).toBe(501);
      expect((await request(path+"/17","dise.manage")).body.status).toBe(501);
      expect(await request("/adminapi/file/category/17","dise.manage")).toMatchObject({cache:"private, no-store",body:{status:400011,data:null}});
      for(const alias of ["/adminapi/diy/get_color_change/color_change","/adminapi/diy/get_suspended_window"])
        expect(await request(alias,"dise.manage")).toMatchObject({cache:"private, no-store",body:{status:400011,data:null}});
      const head=await app.request(path,{method:"HEAD",headers:{"x-fixture-permission":"dise.view"}},{} as Env);
      expect(head.status).toBe(200);expect(head.headers.get("Cache-Control")).toBe("private, no-store");expect(await head.text()).toBe("");
      expect(status).toHaveBeenCalledTimes(3);for(const spy of forbidden)expect(spy).not.toHaveBeenCalled();
    }finally{vi.restoreAllMocks();}
  });
});
