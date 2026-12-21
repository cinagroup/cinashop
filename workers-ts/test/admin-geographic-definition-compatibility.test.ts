import { readFileSync } from "node:fs";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import type { AppVariables, Env } from "@/env";
import type { Container } from "@/lib/di";
import { errorHandler } from "@/middleware/error";
import { cityArea } from "@/models/schema/geography";
import { adminapiRoutes } from "@/routes/adminapi";
import { AdminPermissionService, canRetainOpaqueLegacyMenu, hasAdminPermission, requiredAdminPermission } from "@/services/admin/AdminPermissionService";
import { legacyGeographicDefinitionRequestPermission, parseLegacyGeographicDefinitionParent } from "@/services/admin/AdminLegacyGeographicDefinitionInput";
import { AdminLegacyGeographicDefinitionService } from "@/services/admin/AdminLegacyGeographicDefinitionService";
import { PublicLocationStoreService } from "@/services/system/PublicLocationStoreService";
import { AdminStoreSupportService } from "@/services/admin/AdminStoreSupportService";
import { SupplierShippingTemplateService } from "@/services/supplier/SupplierShippingTemplateService";
import { NotFoundException, ValidateException } from "@/utils/errors";

// Portable request permission witness; the hosted PG16 case separately uses
// actual JWT/account and role/menu SQL admission with disposable credentials.
vi.mock("@/middleware/admin-runtime-auth", async () => {
  const { AdminPermissionService, requiredAdminPermission, hasAdminPermission } = await import("@/services/admin/AdminPermissionService");
  return { adminRuntimeAuthMiddleware: () => async (c: import("hono").Context, next: () => Promise<void>) => {
    const required = requiredAdminPermission(c.req.method, c.req.routePath);
    const [granted] = await new AdminPermissionService({} as Container).resolveManyRulePermissionKeys([c.req.header("x-fixture-permission") ?? ""]);
    if (!required || !hasAdminPermission(new Set(granted), required)) return c.json({status:400011,msg:"fixture denied",data:null});
    await next();
  } };
});

const prefix="/adminapi/setting/city/list/";
const author=[["GET","/adminapi/setting/city/add/0"],["GET","/adminapi/setting/city/12/edit"],
  ["POST","/adminapi/setting/city/save"]];
const removal="/adminapi/setting/city/del/12";
const cachePath="/adminapi/setting/city/clean_cache";
const url=(path:string)=>new URL("https://fixture.invalid"+path);
const rootProvince={id:10,pid:0,level:1,label:"  甲省\u0001 "};
const otherProvince={id:20,pid:0,level:1,label:"乙省"};
const rootDto=[{value:10,id:10,pid:0,level:1,label:"甲省",parent_name:"中国",children:[],loading:false as const,_loading:false as const},
  {value:20,id:20,pid:0,level:1,label:"乙省",parent_name:"中国"}];

function readFixture(results: unknown[][]) {
  type Read = {columns:Record<string,unknown>;table?:unknown;where?:SQL;order?:unknown[];group?:unknown[];limit?:number};
  const queries:Read[]=[];
  const execute=vi.fn<(_query:SQL)=>Promise<unknown[]>>().mockResolvedValue([]);
  const select=vi.fn((columns:Record<string,unknown>)=>{
    const query:Read={columns};queries.push(query);
    const chain={
      from:(table:unknown)=>{query.table=table;return chain;},
      where:(where:SQL)=>{query.where=where;return chain;},
      orderBy:(...order:unknown[])=>{query.order=order;return chain;},
      groupBy:(...group:unknown[])=>{query.group=group;return chain;},
      limit:(limit:number)=>{query.limit=limit;return chain;},
      then:(resolve:(rows:unknown[])=>void)=>{resolve(results.shift()??[]);},
    };
    return chain;
  });
  const tx={select,execute};
  const transaction=vi.fn(async(run:(value:typeof tx)=>Promise<unknown>)=>run(tx));
  return {service:new AdminLegacyGeographicDefinitionService({db:{transaction}} as unknown as Container),queries,execute,transaction};
}

describe("exact historical Admin geographic child definitions",()=>{
  it("requires config.view for both exact pickers while excluding cache, forms and alternate routing",async()=>{
    for(const id of [":parent_id","0","1","2147483647"]){
      for(const method of ["GET","HEAD"]){
        expect(legacyGeographicDefinitionRequestPermission(method,prefix+id)).toBe("config.view");
        expect(requiredAdminPermission(method,prefix+id)).toBe("config.view");
      }
      for(const method of ["POST","PUT","PATCH","DELETE","OPTIONS"])expect(requiredAdminPermission(method,prefix+id)).toBeNull();
    }
    for(const id of ["","00","01","-1","+1","2147483648","1.0","1e1","%31","1%0A","1/","1/extra","<parent_id>",":id"])
      expect(requiredAdminPermission("GET",prefix+id),id).toBeNull();
    for(const path of ["setting/city/list/0","/setting/city/list/0","/api/admin/setting/city/list/0","/ADMINAPI/setting/city/list/0",
      "/adminapi/Setting/city/list/0"," /adminapi/setting/city/list/0","/adminapi/setting/city"])
      expect(requiredAdminPermission("GET",path),path).toBeNull();
    for(const [method,path] of author){
      expect(legacyGeographicDefinitionRequestPermission(method,path)).toBeNull();
      expect(requiredAdminPermission(method,path)).toBe("city_definition.manage");
    }
    expect(legacyGeographicDefinitionRequestPermission("DELETE",removal)).toBeNull();
    expect(requiredAdminPermission("DELETE",removal)).toBe("city_removal.manage");
    expect(legacyGeographicDefinitionRequestPermission("GET",cachePath)).toBeNull();
    expect(requiredAdminPermission("GET",cachePath)).toBe("city_cache.manage");
    for (const method of ["HEAD","POST","DELETE","PUT","PATCH"]) expect(requiredAdminPermission(method,cachePath)).toBeNull();
    for(const method of ["GET","HEAD"]){
      expect(legacyGeographicDefinitionRequestPermission(method,"/adminapi/city")).toBeNull();
      expect(requiredAdminPermission(method,"/adminapi/city")).toBe("config.view");
      expect(requiredAdminPermission(method,"/api/admin/city")).toBeNull();
    }
    for(const method of ["POST","PUT","DELETE","PATCH"])expect(requiredAdminPermission(method,"/adminapi/city")).toBeNull();
    expect(requiredAdminPermission("GET","/adminapi/user/filter_regions")).toBe("user.view");
    expect(requiredAdminPermission("GET","/adminapi/merchant/store/author/regions")).toBe("store.manage");
    expect(requiredAdminPermission("GET","/adminapi/shipping_template/city_list")).toBe("shipping.view");
    expect(requiredAdminPermission("GET","/adminapi/setting/shipping_templates/city_list")).toBe("shipping.view");
    expect(requiredAdminPermission("GET","/adminapi/config/city-delivery")).toBe("city_delivery_settings.view");
    const permission=new AdminPermissionService({} as Container);
    for(const [rule,allowed] of [["config.view",true],["config.manage",true],["user.manage",false],["shipping.manage",false],["store.manage",false],
      ["city_delivery_settings.manage",false],["city_delivery_record.view",false]] as const){
      const [keys]=await permission.resolveManyRulePermissionKeys([rule]);expect(hasAdminPermission(new Set(keys),"config.view")).toBe(allowed);
    }
  });

  it("preserves old broad config numeric menu inference and excludes unadmitted page identities",async()=>{
    const base={id:1_900_000_401,pid:0,type:1,module:"",controller:"",action:"",authType:2,apiUrl:"",methods:"GET",menuPath:"",uniqueAuth:""};
    const rows=[
      {...base,apiUrl:"setting/city/list/<parent_id>"},{...base,apiUrl:prefix+"0",methods:"HEAD"},
      {...base,apiUrl:"/api/admin/setting/city/list/7",methods:"GET,PUT"},
      {...base,apiUrl:"setting/city/add/<parent_id>"},{...base,apiUrl:"setting/city/<id>/edit"},
      {...base,apiUrl:"setting/city/save",methods:"POST"},{...base,apiUrl:"setting/city/del/<city_id>",methods:"DELETE"},
      {...base,apiUrl:"setting/city/clean_cache"},{...base,apiUrl:"city"},{...base,apiUrl:"/adminapi/city"},
      {...base,apiUrl:"shipping_template/city_list"},{...base,apiUrl:"setting/shipping_templates/city_list"},
      {...base,apiUrl:"user/filter_regions"},{...base,apiUrl:"merchant/store/author/regions"},
      {...base,apiUrl:"setting/city/list/<parent_id>",uniqueAuth:"shipping.view"},
      {...base,authType:1,methods:"",menuPath:"/admin/setting/freight/city/list"},
      {...base,authType:1,methods:"",menuPath:"/admin/marketing/discount/list",uniqueAuth:"marketing-discount-list"},
    ].map((row,i)=>({...row,id:base.id+i}));
    // Existing SQL admits platform API rows and explicitly audited pages
    // only; the historical freight-city page is not on its page whitelist.
    const selected=vi.fn((_predicate:SQL)=>Promise.resolve(rows.filter(row=>row.authType===2||row.uniqueAuth==="marketing-discount-list")));
    const permission=new AdminPermissionService({db:{select:()=>({from:()=>({where:selected})})}} as unknown as Container);
    const expected=[["config.view"],["config.view"],["config.manage","config.view"],["config.view"],["config.view"],
      ["config.manage","config.view"],["config.manage","config.view"],["config.view"],[],[],["shipping.view"],["config.view"],
      ["user.view"],["store.manage","store.view"],["shipping.view"],[],["time_discount.view"]];
    for(const [i,row] of rows.entries()){
      expect((await permission.resolveRulePermissionKeys(String(row.id))).sort(),row.apiUrl||row.menuPath).toEqual(expected[i]);
      if(i<8)expect(canRetainOpaqueLegacyMenu(row)).toBe(false);
      if(i===8||i===9)expect(canRetainOpaqueLegacyMenu(row)).toBe(true);
    }
    const predicate=new PgDialect().sqlToQuery(selected.mock.calls[0][0]);
    expect(predicate.params).not.toContain("/admin/setting/freight/city/list");
    expect(predicate.params).toContain("/admin/marketing/discount/list");
  });

  it("strictly validates only canonical int32 path IDs without query, before data access",()=>{
    for(const id of ["0","1","2147483647"])expect(parseLegacyGeographicDefinitionParent(url(prefix+id))).toBe(Number(id));
    for(const bad of ["","00","01","+1","-1","2147483648","99999999999999999999","1.0","1e1","%31","1%0A","1/","1/extra",":parent_id",
      "0?","0?pid=1","0?uid=1","0?parent_id=0","0?owner=0","0?page=1","0?author=1","0?&","0#fragment"])
      expect(()=>parseLegacyGeographicDefinitionParent(url(prefix+bad)),bad).toThrow(ValidateException);
    for(const path of ["/adminapi/city?pid=0","/api/admin/setting/city/list/0","/adminapi/setting/city/add/0"])
      expect(()=>parseLegacyGeographicDefinitionParent(url(path))).toThrow(ValidateException);
  });

  it("routes private no-store success and failures without invoking public/shipping/store-actor services",async()=>{
    const children=vi.spyOn(AdminLegacyGeographicDefinitionService.prototype,"children").mockResolvedValue(rootDto);
    const forbidden=[vi.spyOn(PublicLocationStoreService.prototype,"city"),vi.spyOn(PublicLocationStoreService.prototype,"cityList"),
      vi.spyOn(AdminStoreSupportService.prototype,"regions"),vi.spyOn(SupplierShippingTemplateService.prototype,"cityList")];
    const app=new Hono<{Bindings:Env;Variables:AppVariables}>();
    app.use("*",async(c,next)=>{c.set("container",{} as Container);await next();});app.onError(errorHandler);app.route("/adminapi",adminapiRoutes);
    async function request(path:string,permission="config.view",method="GET"){
      const r=await app.request(path,{method,headers:{"x-fixture-permission":permission}},{} as Env);
      return {cache:r.headers.get("Cache-Control"),body:await r.json<{status:number;data:unknown}>()};
    }
    try{
      for(const rule of ["config.view","config.manage"]){
        for(const id of ["0","2147483647"])expect(await request(prefix+id,rule)).toMatchObject({cache:"private, no-store",body:{status:200,data:rootDto}});
      }
      expect(children.mock.calls).toEqual([[0],[2147483647],[0],[2147483647]]);
      for(const rule of ["","user.view","shipping.manage","store.manage","city_delivery_settings.manage"])
        expect(await request(prefix+"0",rule)).toMatchObject({cache:"private, no-store",body:{status:400011,data:null}});
      for(const bad of ["01","-1","%31","2147483648","0?uid=1","0?parent_id=0"])
        expect(await request(prefix+bad)).toMatchObject({cache:"private, no-store",body:{status:400,data:null}});
      for(const [method,path] of author)expect((await request(path,"config.manage",method)).body).toMatchObject({status:400011,data:null});
      expect((await request(removal,"config.manage","DELETE")).body).toMatchObject({status:400011,data:null});
      expect((await request(cachePath,"config.manage","GET")).body).toMatchObject({status:410000,data:null});
      for(const method of ["POST","PUT","DELETE","PATCH"])expect((await request(prefix+"0","config.manage",method)).body.status).toBe(501);
      const head=await app.request(prefix+"0",{method:"HEAD",headers:{"x-fixture-permission":"config.view"}},{} as Env);
      expect(head.status).toBe(200);expect(head.headers.get("Cache-Control")).toBe("private, no-store");expect(await head.text()).toBe("");
      expect(children.mock.calls).toEqual([[0],[2147483647],[0],[2147483647],[0]]);
      expect(await request("/adminapi/city?pid=0","shipping.manage")).toMatchObject({cache:"private, no-store",body:{status:400011,data:null}});
      expect(await request("/adminapi/city?pid=0","config.manage")).toMatchObject({
        cache:"private, no-store",body:{status:200,data:rootDto.map(row=>({...row,name:row.label}))},
      });
      expect(children).toHaveBeenCalledTimes(6);expect(children).toHaveBeenLastCalledWith(0);
      for(const spy of forbidden)expect(spy).not.toHaveBeenCalled();
    }finally{vi.restoreAllMocks();}
  });

  it("reads only one complete bounded child projection and grouped metadata in a repeatable-read read-only snapshot",async()=>{
    const f=readFixture([[rootProvince,otherProvince],[{parentId:10,minLevel:2,maxLevel:2,minId:11}]]);
    expect(await f.service.children(0)).toEqual(rootDto);
    const dialect=new PgDialect();
    expect(f.transaction).toHaveBeenCalledTimes(1);
    expect(f.execute.mock.calls.map(([sql])=>dialect.sqlToQuery(sql).sql)).toEqual([
      "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY",expect.stringContaining("statement_timeout")]);
    const deadlines=dialect.sqlToQuery(f.execute.mock.calls[1][0]).sql;expect(deadlines).toContain("lock_timeout");expect(deadlines).toContain("idle_in_transaction_session_timeout");
    const [rows,meta]=f.queries;expect(f.queries).toHaveLength(2);expect(rows.table).toBe(cityArea);expect(meta.table).toBe(cityArea);
    expect(Object.keys(rows.columns)).toEqual(["id","pid","level","label"]);expect(Object.keys(meta.columns)).toEqual(["parentId","minLevel","maxLevel","minId"]);
    expect(rows.limit).toBe(1001);expect(meta.limit).toBe(1001);expect(meta.group).toEqual([cityArea.parentId]);
    expect(dialect.sqlToQuery(rows.where!).params).toEqual([0]);expect(dialect.sqlToQuery(meta.where!).params).toEqual([10,20]);
    expect(dialect.sqlToQuery(rows.order![0] as SQL).sql).toContain('"city_area"."id" asc');
    const parent={id:12,pid:11,level:3,name:" 甲区 "},city={id:11,pid:10,level:2,name:"甲市"},province={id:10,pid:0,level:1,name:"甲省"};
    const child={id:13,pid:12,level:4,label:"甲街"};
    const leaf=readFixture([[parent],[city],[province],[child],[]]);
    expect(await leaf.service.children(12)).toEqual([{value:13,id:13,pid:12,level:4,label:"甲街",parent_name:"甲区"}]);
    expect(leaf.queries.slice(0,3).map(q=>[Object.keys(q.columns),dialect.sqlToQuery(q.where!).params,q.limit]))
      .toEqual([["id pid level name".split(" "),[12],2],["id pid level name".split(" "),[11],2],["id pid level name".split(" "),[10],2]]);
    expect(leaf.queries.every(q=>q.table===cityArea)).toBe(true);
    const terminal=readFixture([[{id:13,pid:12,level:4,name:"甲街"}],[parent],[city],[province],[]]);
    expect(await terminal.service.children(13)).toEqual([]);expect(terminal.queries).toHaveLength(5);
  });

  it("fails closed for missing/ambiguous ancestry, corrupt children or grouped metadata, and rejects excess instead of clipping",async()=>{
    const absent=readFixture([[]]);await expect(absent.service.children(1)).rejects.toThrow(NotFoundException);
    for(const sequence of [
      [[{id:11,pid:10,level:2,name:"甲市"},{id:11,pid:10,level:2,name:"重复"}]],
      [[{id:11,pid:10,level:2,name:"甲市"}],[]],
      [[{id:11,pid:10,level:2,name:"甲市"}],[{id:10,pid:11,level:2,name:"循环"}]],
      [[{id:11,pid:11,level:2,name:"自循环"}]],
      [[{id:11,pid:0,level:2,name:"错误层级"}]],
      [[{id:11,pid:10,level:2,name:" \u0001 "}]],
    ])await expect(readFixture(sequence).service.children(11)).rejects.toThrow(ValidateException);
    for(const sequence of [
      [[{...rootProvince,pid:99}]],[[{...rootProvince,level:2}]],[[{...rootProvince,id:0}]],
      [[rootProvince,{...otherProvince,label:"甲省"}]],[[rootProvince,{...otherProvince,id:rootProvince.id}]],
      [[rootProvince],[{parentId:99,minLevel:2,maxLevel:2,minId:11}]],
      [[rootProvince],[{parentId:10,minLevel:2,maxLevel:3,minId:11}]],
      [[rootProvince],[{parentId:10,minLevel:2,maxLevel:2,minId:0}]],
      [[rootProvince],[{parentId:10,minLevel:2,maxLevel:2,minId:11},{parentId:10,minLevel:2,maxLevel:2,minId:12}]],
    ])await expect(readFixture(sequence).service.children(0)).rejects.toThrow(ValidateException);
    const rows=Array.from({length:1000},(_,i)=>({id:i+1,pid:0,level:1,label:"区域"+i}));
    expect(await readFixture([rows,[]]).service.children(0)).toHaveLength(1000);
    const over=readFixture([[...rows,{id:1001,pid:0,level:1,label:"额外"}]]);
    await expect(over.service.children(0)).rejects.toThrow(ValidateException);expect(over.queries).toHaveLength(1);
    const f=readFixture([]);for(const invalid of [-1,1.1,NaN,2147483648])expect(()=>f.service.children(invalid)).toThrow(ValidateException);
    expect(f.transaction).not.toHaveBeenCalled();
  });

  it("registers the two historical pickers while preserving independent canonical readers",()=>{
    const source=readFileSync("src/routes/adminapi.ts","utf8"),routes=[...source.matchAll(/adminapiRoutes\.(\w+)\(\s*"(\/setting\/city(?:\/[^"]*)?|\/city)"/g)].map(m=>[m[1],m[2]]);
    expect(routes).toEqual([
      ["get","/setting/city/clean_cache"],["get","/setting/city/add/:parent_id"],["get","/setting/city/:id/edit"],["post","/setting/city/save"],
      ["delete","/setting/city/del/:city_id"],["get","/setting/city/list/:parent_id"],["get","/city"],
    ]);
    expect(source).toContain('adminapiRoutes.get("/shipping_template/city_list", adminAuth, AdminCrud.adminShippingTemplateCities);');
    expect(source).toContain('adminapiRoutes.get("/user/filter_regions", adminAuth, AdminCrud.adminUserRegions);');
    const publicRoutes=readFileSync("src/routes/v1/index.ts","utf8");
    expect(publicRoutes).toContain('v1Routes.get("/city", stationOpenMiddleware(), PublicController.city);');
  });
});
