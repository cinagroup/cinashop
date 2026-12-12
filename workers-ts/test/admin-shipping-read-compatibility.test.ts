import { readFileSync } from "node:fs";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import type { AppVariables, Env } from "@/env";
import type { Container } from "@/lib/di";
import { errorHandler } from "@/middleware/error";
import { AdminPermissionService, canRetainOpaqueLegacyMenu, requiredAdminPermission, hasAdminPermission } from "@/services/admin/AdminPermissionService";
import { legacyShippingReadRequestPermission, validateLegacyShippingReadRequest } from "@/services/admin/AdminLegacyShippingReadInput";
import * as ListService from "@/services/admin/AdminShippingTemplateListService";
import * as DetailService from "@/services/admin/AdminShippingTemplateSnapshot";
import * as WriteService from "@/services/admin/AdminShippingTemplateService";
import * as LifecycleService from "@/services/product/ShippingTemplateLifecycleService";
import { SupplierShippingTemplateService } from "@/services/supplier/SupplierShippingTemplateService";
import { ValidateException } from "@/utils/errors";
import { adminapiRoutes } from "@/routes/adminapi";

// The portable route registry and real permission resolver are exercised with
// synthetic permission and service fixtures, not live credentials or a DB.
// The separate hosted PG16 witness uses actual Admin auth and SQL readers.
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

const legacy = "/adminapi/setting/shipping_templates/", modern = "/adminapi/shipping_template/";
const url = (path: string) => new URL("https://fixture.invalid" + path);

describe("exact legacy Admin shipping definitions", () => {
  it("admits only absolute exact GET/HEAD aliases under existing shipping.view, not the generic config capability", async () => {
    for (const path of ["list", "city_list", ":id/edit", "1/edit", "2147483647/edit"]) {
      for (const method of ["GET", "HEAD"]) {
        expect(legacyShippingReadRequestPermission(method, legacy + path)).toBe("shipping.view");
        expect(requiredAdminPermission(method, legacy + path)).toBe("shipping.view");
      }
      for (const method of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"])
        expect(requiredAdminPermission(method, legacy + path)).toBeNull();
    }
    for (const path of ["", "save/1", "del/1", "unknown", "list/extra", "city_list/", "0/edit", "01/edit", "%31/edit",
      "2147483648/edit", "1.0/edit", "1/edit/extra", "1/edit\n", ":other/edit"])
      expect(requiredAdminPermission("GET", legacy + path), path).toBeNull();
    for (const path of ["setting/shipping_templates/list", "/setting/shipping_templates/list", "/api/admin/setting/shipping_templates/list",
      "/ADMINAPI/setting/shipping_templates/list", "/adminapi/setting/shipping_templates/List", " /adminapi/setting/shipping_templates/list"])
      expect(requiredAdminPermission("GET", path), path).toBeNull();
    for (const path of ["list", "city_list", "1/edit"])
      expect(requiredAdminPermission("GET", modern + path)).toBe("shipping.view");
    expect(requiredAdminPermission("POST", modern + "save")).toBe("shipping.manage");
    expect(requiredAdminPermission("GET", "/adminapi/setting/ordinary_config")).toBe("config.view");
    const [manager] = await new AdminPermissionService({} as Container).resolveManyRulePermissionKeys(["shipping.manage"]);
    expect(hasAdminPermission(new Set(manager), "shipping.view")).toBe(true);
    expect(hasAdminPermission(new Set(["config.view", "config.manage", "shipping_settings.view"]), "shipping.view")).toBe(false);
  });

  it("retains the baseline config grants from existing plural numeric menu API rules without reinterpreting them as shipping grants", async () => {
    const menu = { id: 1_900_000_001, pid: 0, type: 1, module: "", controller: "", action: "", authType: 2,
      apiUrl: legacy+"list", methods: "GET", menuPath: "", uniqueAuth: "" };
    const relative = { ...menu, id: 1_900_000_002, apiUrl: "setting/shipping_templates/<id>/edit" };
    const oldWrite = { ...menu, id: 1_900_000_003, apiUrl: "setting/shipping_templates/save/<id>", methods: "POST" };
    const canonical = { ...menu, id: 1_900_000_004, apiUrl: "shipping_template/list" };
    const selected = vi.fn(() => Promise.resolve([menu, relative, oldWrite, canonical]));
    const service = new AdminPermissionService({ db: { select: () => ({ from: () => ({ where: selected }) }) } } as unknown as Container);
    for (const row of [menu, relative]) {
      expect(canRetainOpaqueLegacyMenu(row)).toBe(false);
      expect(await service.resolveRulePermissionKeys(String(row.id))).toEqual(["config.view"]);
    }
    expect(new Set(await service.resolveRulePermissionKeys(String(oldWrite.id)))).toEqual(new Set(["config.manage","config.view"]));
    expect(await service.resolveRulePermissionKeys(String(canonical.id))).toEqual(["shipping.view"]);
    expect(await service.resolveRulePermissionKeys(["shipping.view", String(menu.id)])).toEqual(["shipping.view","config.view"]);
    expect(selected).toHaveBeenCalled();
  });

  it("adopts only the bounded modern cursor contract; refuses old unproved page query and noncanonical path/identity", () => {
    for (const path of ["list", "list?limit=1&name=%E8%BF%90%E8%B4%B9&cursor=-2147483648%3A1",
      "list?limit=50&name=&cursor=2147483647:2147483647", "list?name="+"x".repeat(255), "list?cursor=0:1"])
      expect(()=>validateLegacyShippingReadRequest("list",url(legacy+path))).not.toThrow();
    for (const path of ["1/edit", "2147483647/edit"])
      expect(()=>validateLegacyShippingReadRequest("detail",url(legacy+path))).not.toThrow();
    expect(()=>validateLegacyShippingReadRequest("cities",url(legacy+"city_list"))).not.toThrow();
    const bad = ["limit=0","limit=01","limit=51","limit=1%0a","limit=","limit=1&limit=2",
      "page=1","page=1&limit=20","name=a&name=b","name="+"x".repeat(256),"name=x%00y","name=x%C2%85y",
      "cursor=0:0","cursor=01:1","cursor=-0:1","cursor=%2B1:1","cursor=2147483648:1","cursor=-2147483649:1",
      "cursor=1:01","cursor=1:2147483648","cursor=1:1:2","cursor=1%0a:1","cursor=1:1&cursor=2:1","cursor=",
      "owner_type=0","relation_id=1","uid=1","is_del=1"];
    for (const q of bad) expect(()=>validateLegacyShippingReadRequest("list",url(legacy+"list?"+q)),q).toThrow(ValidateException);
    for (const path of ["0/edit","01/edit","%31/edit","2147483648/edit","1%0a/edit",":id/edit","1.0/edit","1/edit/extra","1/edit?uid=1"])
      expect(()=>validateLegacyShippingReadRequest("detail",url(legacy+path)),path).toThrow(ValidateException);
    expect(()=>validateLegacyShippingReadRequest("cities",url(legacy+"city_list?city_id=1"))).toThrow(ValidateException);
    expect(()=>validateLegacyShippingReadRequest("list",url(modern+"list"))).toThrow(ValidateException);
  });

  it("actual mounted reads delegate unchanged DTOs only after permission and validation; no writing or page fallback", async () => {
    const list = vi.spyOn(ListService,"listAdminShippingTemplates").mockResolvedValue({
      list:[{id:7,name:"fixture",sort:9}],regions:[{id:8,templateId:7,firstPrice:"6.25"}],count:2,limit:1,nextCursor:"9:7",
    } as unknown as Awaited<ReturnType<typeof ListService.listAdminShippingTemplates>>);
    const detail = vi.spyOn(DetailService,"detailAdminShippingTemplate").mockResolvedValue({
      revision:"shipping-v1:"+"a".repeat(64),formData:{id:7,name:"fixture",type:1,status:1,sort:9,appoint:1,no_delivery:1},
      region_info:[{city_ids:[[0]],first_price:"6.25"}],appoint_info:[],no_delivery_info:[],
    } as unknown as Awaited<ReturnType<typeof DetailService.detailAdminShippingTemplate>>);
    const cities = vi.spyOn(SupplierShippingTemplateService.prototype,"cityList").mockResolvedValue([
      {id:1,city_id:9,level:1,parent_id:0,area_code:"fixture",name:"fixture",merger_name:"",lng:"",lat:"",is_show:1,children:[]},
    ]);
    const save = vi.spyOn(WriteService,"saveAdminShippingTemplate").mockRejectedValue(Error("unexpected write"));
    const remove = vi.spyOn(LifecycleService,"retireShippingTemplate").mockRejectedValue(Error("unexpected write"));
    const app=new Hono<{Bindings:Env;Variables:AppVariables}>();
    const container={} as Container;
    app.use("*",async(c,next)=>{c.set("container",container);await next();});app.onError(errorHandler);app.route("/adminapi",adminapiRoutes);
    const read=async(path:string,permission="shipping.view",method="GET")=>{
      const response=await app.request(path,{method,headers:{"x-fixture-permission":permission}},{} as Env);
      return {http:response.status,cache:response.headers.get("Cache-Control"),pragma:response.headers.get("Pragma"),body:await response.json<{status:number;data:unknown}>()};
    };
    try{
      for(const suffix of ["list?limit=1&name=fixture&cursor=0%3A8","7/edit","city_list"]){
        const current=await read(modern+suffix),alias=await read(legacy+suffix);
        expect(alias).toEqual(current);expect(alias.body.status).toBe(200);
        expect(alias.cache).toBe("private, no-store, max-age=0");expect(alias.pragma).toBe("no-cache");
      }
      expect(list.mock.calls).toEqual([[container,{limit:"1",name:"fixture",cursor:"0:8"}],[container,{limit:"1",name:"fixture",cursor:"0:8"}]]);
      expect(detail.mock.calls).toEqual([[container,7],[container,7]]);expect(cities).toHaveBeenCalledTimes(2);
      for(const permission of ["","config.view","config.manage","shipping_settings.view","product.manage"])
        for(const path of ["list","7/edit","city_list"]){
          const denied=await read(legacy+path,permission);expect(denied.body.status).toBe(400011);expect(denied.cache).toContain("no-store");
        }
      for(const path of ["list?page=1","list?limit=01","list?cursor=0:01","list?owner_type=0","list?name=a&name=b",
        "01/edit","%37/edit","7/edit?uid=1","city_list?city_id=1"]){
        const invalid=await read(legacy+path);expect(invalid.body.status,path).toBe(400);expect(invalid.cache).toContain("no-store");
      }
      for(const [suffix,method] of [["save/7","POST"],["del/7","DELETE"]])
        expect((await read(legacy+suffix,"shipping.view",method)).body.status).toBe(400011);
      for(const [suffix,method] of [["7/edit","PUT"],["list","POST"],["city_list","POST"],["7/edit/extra","GET"]])
        expect((await read(legacy+suffix,"shipping.manage",method)).body.status).toBe(501);
      expect(list).toHaveBeenCalledTimes(2);expect(detail).toHaveBeenCalledTimes(2);expect(cities).toHaveBeenCalledTimes(2);
      expect(save).not.toHaveBeenCalled();expect(remove).not.toHaveBeenCalled();
      const head=await app.request(legacy+"7/edit",{method:"HEAD",headers:{"x-fixture-permission":"shipping.view"}},{} as Env);
      expect(head.status).toBe(200);expect(head.headers.get("Cache-Control")).toContain("no-store");expect(await head.text()).toBe("");
    }finally{vi.restoreAllMocks();}
  });

  it("isolates the exact three read aliases from the two write actions",()=>{
    const route=readFileSync("src/routes/adminapi.ts","utf8"),controller=readFileSync("src/controllers/api/v1/AdminShippingReadCompatibilityController.ts","utf8");
    expect([...route.matchAll(/adminapiRoutes\.(\w+)\("\/setting\/shipping_templates\/([^\"]+)"/g)].map(m=>[m[1],m[2]])).toEqual([
      ["get","list"],["get",":id/edit"],["get","city_list"],["post","save/:id"],["delete","del/:id"],
    ]);
    for(const name of ["adminShippingTemplateList","adminShippingTemplateDetail","adminShippingTemplateCities"])expect(controller).toContain("return AdminCrud."+name+"(c)");
    for(const name of ["adminShippingTemplateSave","adminShippingTemplateDel","ShippingCreation"])expect(controller).not.toContain(name);
  });
});
