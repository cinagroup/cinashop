import { readFileSync } from "node:fs";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import type { AppVariables, Env } from "@/env";
import type { Container } from "@/lib/di";
import { errorHandler } from "@/middleware/error";
import { AdminPermissionService, canRetainOpaqueLegacyMenu, requiredAdminPermission } from "@/services/admin/AdminPermissionService";
import { legacyFormDefinitionRequestPermission, validateLegacyFormDefinitionRequest } from "@/services/admin/AdminLegacyFormDefinitionInput";
import { SystemMetadataService } from "@/services/system/SystemMetadataService";
import { ApiErrorCode, ValidateException } from "@/utils/errors";
import { adminapiRoutes } from "@/routes/adminapi";

// This portable route witness exercises the actual mounted registry and
// required permission resolver without opening a database or authenticating
// real accounts. A separate hosted PG16 case runs the actual admin auth.
vi.mock("@/middleware/admin-runtime-auth", async () => {
  const { requiredAdminPermission } = await import("@/services/admin/AdminPermissionService");
  return { adminRuntimeAuthMiddleware: () => async (c: import("hono").Context, next: () => Promise<void>) => {
    const permission=requiredAdminPermission(c.req.method,c.req.routePath);
    if (!permission || c.req.header("x-fixture-permission") !== permission)
      return c.json({ status: 400011, msg: "fixture denied", data: null });
    await next();
  } };
});

const prefix="/adminapi/system/form/", modern="/adminapi/form/";
const url=(path:string)=>new URL("https://fixture.invalid"+path);
describe("exact legacy Admin form definition reads",()=>{
  it("requires only the existing config.view on the three absolute registered read paths",()=>{
    for(const path of ["index","all_system_form","info/:id","info/1","info/2147483647"]){
      for(const method of ["GET","HEAD"]){
        expect(legacyFormDefinitionRequestPermission(method,prefix+path)).toBe("config.view");
        expect(requiredAdminPermission(method,prefix+path)).toBe("config.view");
      }
      for(const method of ["POST","PUT","PATCH","DELETE","OPTIONS"])expect(requiredAdminPermission(method,prefix+path)).toBeNull();
    }
    expect(requiredAdminPermission("GET",prefix+"data/1")).toBe("config.manage");
    for(const path of ["set_show/1/1","set_show/2147483647/0","set_show/:id/:is_show"]){
      expect(requiredAdminPermission("GET",prefix+path)).toBe("config.manage");
      for(const method of ["HEAD","POST","PUT","DELETE","OPTIONS"]) expect(requiredAdminPermission(method,prefix+path)).toBeNull();
    }
    for(const path of ["data/0","data/01","set_show/1/2","set_show/0/1","set_show/01/1","set_show/1/00",
      "set_show/:id/0","set_show/1/:is_show","set_show/:id/:status","set_show/1/1/extra","save/1","update_name/1","del/1","unknown","index/extra","all_system_form/",
      "info/0","info/01","info/2147483648","info/%31","info/1.0","info/:other","info/1/extra","info/1\n"])
      expect(requiredAdminPermission("GET",prefix+path),path).toBeNull();
    for(const path of ["system/form/index","/system/form/index","/api/admin/system/form/index","/ADMINAPI/system/form/index",
      "/adminapi/system/form/Index"," /adminapi/system/form/index","/adminapi//system/form/index","/adminapi/system/form/index/"])
      expect(requiredAdminPermission("GET",path),path).toBeNull();
    expect(requiredAdminPermission("GET",modern+"index")).toBe("config.view");
    expect(requiredAdminPermission("GET",modern+"info/1")).toBe("config.view");
    expect(requiredAdminPermission("GET",modern+"all_system_form")).toBe("config.view");
    expect(requiredAdminPermission("GET",modern+"data/1")).toBe("config.view");
    expect(requiredAdminPermission("GET",modern+"set_show/1/1")).toBe("config.manage");
  });

  it("keeps previous opaque numeric menu API metadata from becoming new config grants",async()=>{
    const menu={id:1_900_000_001,pid:0,type:1,module:"",controller:"",action:"",authType:2,apiUrl:prefix+"index",methods:"GET",menuPath:"",uniqueAuth:""};
    const relative={...menu,id:1_900_000_002,apiUrl:"system/form/info/:id"};
    const unrelated={...menu,id:1_900_000_003,apiUrl:"form/index"};
    const selected=vi.fn(()=>Promise.resolve([menu,relative,unrelated]));
    const db={select:()=>({from:()=>({where:selected})})};
    const service=new AdminPermissionService({db} as unknown as Container);
    expect(canRetainOpaqueLegacyMenu(menu)).toBe(true);
    expect(canRetainOpaqueLegacyMenu(relative)).toBe(true);
    expect(canRetainOpaqueLegacyMenu(unrelated)).toBe(false);
    expect(await service.resolveRulePermissionKeys(String(menu.id))).toEqual([]);
    expect(await service.resolveRulePermissionKeys(String(relative.id))).toEqual([]);
    expect(await service.resolveRulePermissionKeys(String(unrelated.id))).toContain("config.view");
    expect(await service.resolveRulePermissionKeys(["config.view",String(menu.id)])).toEqual(["config.view"]);
    expect(selected).toHaveBeenCalled();
  });

  it("admits only bounded, singular current definition query shape",()=>{
    for(const p of ["index","index?page=1&limit=100&name=%E8%A1%A8%E5%8D%95&status=0","index?limit=1&page=10000&status=255&name=",
      "index?status="])
      expect(()=>validateLegacyFormDefinitionRequest("index",url(prefix+p))).not.toThrow();
    for(const p of ["info/1","info/2147483647?type=1","info/3?type=0"])
      expect(()=>validateLegacyFormDefinitionRequest("info",url(prefix+p))).not.toThrow();
    expect(()=>validateLegacyFormDefinitionRequest("all",url(prefix+"all_system_form"))).not.toThrow();
    for(const q of ["page=0","page=01","page=10001","page=1.0","page=1%0a","page=","limit=0","limit=101","limit=010",
      "status=-1","status=01","status=256","name="+"x".repeat(256),"name=x%00y","name=a&name=b","page=1&page=2",
      "uid=1","relation_id=1","type=1","view=submissions"])
      expect(()=>validateLegacyFormDefinitionRequest("index",url(prefix+"index?"+q)),q).toThrow(ValidateException);
    for(const p of ["info/0","info/01","info/2147483648","info/%31","info/:id","info/1.0","info/1?type=2","info/1?type=",
      "info/1?type=1&type=0","info/1?uid=1"])
      expect(()=>validateLegacyFormDefinitionRequest("info",url(prefix+p)),p).toThrow(ValidateException);
    expect(()=>validateLegacyFormDefinitionRequest("all",url(prefix+"all_system_form?limit=1"))).toThrow(ValidateException);
    expect(()=>validateLegacyFormDefinitionRequest("index",url(modern+"index"))).toThrow(ValidateException);
  });

  it("actual registered route delegates the unchanged list/info/all DTOs after permission and strict validation",async()=>{
    const base={id:7,version:"v1",name:"fixture",cover_image:"/static/form.png",status:1,update_time:2,add_time:1};
    const list=vi.spyOn(SystemMetadataService.prototype,"formList").mockResolvedValue({list:[base],count:1,page:1,limit:15});
    const info=vi.spyOn(SystemMetadataService.prototype,"formInfo").mockResolvedValue({...base,value:[],default_value:null,is_del:0});
    const all=vi.spyOn(SystemMetadataService.prototype,"allSystemForms").mockResolvedValue([{id:7,name:"fixture"}]);
    const data=vi.spyOn(SystemMetadataService.prototype,"formDataList").mockRejectedValue(Error("No submission data in compatibility fixture"));
    const app=new Hono<{Bindings:Env;Variables:AppVariables}>();
    app.use("*",async(c,next)=>{c.set("container",{} as Container);await next();});app.onError(errorHandler);app.route("/adminapi",adminapiRoutes);
    const read=async(path:string,permission="config.view",method="GET")=>{
      const r=await app.request(path,{method,headers:{"x-fixture-permission":permission}},{} as Env);
      return {status:r.status,cache:r.headers.get("Cache-Control"),pragma:r.headers.get("Pragma"),body:await r.json<{status:number;data:unknown}>()};
    };
    try{
      for(const suffix of ["index?page=1&limit=15","info/7?type=1","all_system_form"]){
        const previous=await read(modern+suffix),current=await read(prefix+suffix);
        expect(current).toEqual(previous);expect(current.body.status).toBe(200);
        expect(current.cache).toBe("private, no-store, max-age=0");expect(current.pragma).toBe("no-cache");
      }
      expect(list.mock.calls).toEqual([[{page:"1",limit:"15"}],[{page:"1",limit:"15"}]]);
      expect(info.mock.calls).toEqual([[7,true],[7,true]]);expect(all).toHaveBeenCalledTimes(2);
      for(const suffix of ["index","info/7","all_system_form"]){
        const denied=await read(prefix+suffix,"product.view");expect(denied.body.status).toBe(400011);expect(denied.cache).toContain("no-store");
      }
      for(const suffix of ["index?page=1&page=2","index?uid=1","info/01","info/%37","info/7?type=2","all_system_form?limit=10"]){
        const invalid=await read(prefix+suffix);expect(invalid.body.status,suffix).toBe(400);expect(invalid.cache).toContain("no-store");
      }
      for(const [suffix,method] of [["save/7","POST"],["update_name/7","POST"],["del/7","DELETE"],["data/7","GET"]]){
        expect((await read(prefix+suffix,"config.view",method)).body.status).toBe(400011);
        expect((await read(prefix+suffix+"?uid=1&uid=2","config.manage",method)).body.status).toBe(400);
      }
      expect((await read(prefix+"set_show/7/0","config.view")).body).toMatchObject({status:ApiErrorCode.ERR_LOGIN,data:null});
      for(const [suffix,method] of [["save/7","GET"],["update_name/7","GET"],["del/7","GET"],["index","POST"]])
        expect((await read(prefix+suffix,"config.view",method)).body.status).toBe(501);
      expect(list).toHaveBeenCalledTimes(2);expect(info).toHaveBeenCalledTimes(2);expect(all).toHaveBeenCalledTimes(2);expect(data).not.toHaveBeenCalled();
    } finally {vi.restoreAllMocks();}
  });

  it("keeps the new route registry closed and delegates only the immutable modern definitions",()=>{
    const source=readFileSync("src/routes/adminapi.ts","utf8"),controller=readFileSync("src/controllers/api/v1/AdminFormDefinitionCompatibilityController.ts","utf8");
    expect([...source.matchAll(/adminapiRoutes\.(\w+)\("\/system\/form\/([^\"]+)"[^\n]+/g)].map(m=>[m[1],m[2]])).toEqual([
      ["get","index"],["get","info/:id"],["get","all_system_form"],
      ["post","update_name/:id"],["post","save/:id"],["delete","del/:id"],["get","data/:id"],["get","set_show/:id/:is_show"]]);
    for(const target of ["adminSystemFormList","adminSystemFormInfo","adminSystemFormAll"])expect(controller).toContain("return AdminCrud."+target+"(c)");
    for(const forbidden of ["adminSystemFormData","adminSystemFormStatus","adminSystemFormSave","adminSystemFormDelete","adminSystemFormRename"])
      expect(controller).not.toContain(forbidden);
  });
});
