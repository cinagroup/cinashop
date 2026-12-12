import { readFileSync } from "node:fs";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import type { AppVariables, Env } from "@/env";
import type { Container } from "@/lib/di";
import { errorHandler } from "@/middleware/error";
import { AdminPermissionService, canRetainOpaqueLegacyMenu, hasAdminPermission, requiredAdminPermission } from "@/services/admin/AdminPermissionService";
import { legacyIntegralDiscountReadRequestPermission, validateLegacyIntegralDiscountRead } from "@/services/admin/AdminLegacyIntegralDiscountReadInput";
import { AdminIntegralCategoryService } from "@/services/admin/AdminIntegralCategoryService";
import { AdminDiscountPackageService } from "@/services/activity/AdminDiscountPackageService";
import { ValidateException } from "@/utils/errors";
import { adminapiRoutes } from "@/routes/adminapi";

// Actual route registry and permission inference, with synthetic actor and
// service boundaries. Independent hosted PG16 cases exercise live auth/SQL.
vi.mock("@/middleware/admin-runtime-auth", async () => {
  const { AdminPermissionService, requiredAdminPermission, hasAdminPermission } = await import("@/services/admin/AdminPermissionService");
  return { adminRuntimeAuthMiddleware: () => async (c: import("hono").Context, next: () => Promise<void>) => {
    const required=requiredAdminPermission(c.req.method,c.req.routePath);
    const [granted]=await new AdminPermissionService({} as Container).resolveManyRulePermissionKeys([c.req.header("x-fixture-permission")??""]);
    if(!required||!hasAdminPermission(new Set(granted),required))return c.json({status:400011,msg:"fixture denied",data:null});
    await next();
  } };
});

const integral="/adminapi/marketing/integral/category", discount="/adminapi/marketing/discounts/";
const currentIntegral="/adminapi/marketing/integral-categories", currentDiscount="/adminapi/discounts/";
const url=(path:string)=>new URL("https://fixture.invalid"+path);
describe("exact historic integral-category and discount-package definition reads",()=>{
  it("requires only the existing independent permissions on four exact absolute GET/HEAD requests",async()=>{
    const reads=[[integral,"integral_category.view"],[integral+"/:id","integral_category.view"],[integral+"/1","integral_category.view"],
      [discount+"list","activity.view"],[discount+"info/:id","activity.view"],[discount+"info/2147483647","activity.view"]];
    for(const [path,key] of reads){
      for(const method of ["GET","HEAD"]){expect(legacyIntegralDiscountReadRequestPermission(method,path)).toBe(key);expect(requiredAdminPermission(method,path)).toBe(key);}
      for(const method of ["POST","PUT","PATCH","DELETE","OPTIONS"]){
        const admitted=path.startsWith(integral) && (method==="POST" || method==="DELETE" && path!==integral);
        expect(requiredAdminPermission(method,path)).toBe(admitted?"integral_category.manage":null);
      }
    }
    for(const method of ["GET","HEAD"]){
      expect(requiredAdminPermission(method,integral+"/create")).toBe("integral_category.manage");
      expect(legacyIntegralDiscountReadRequestPermission(method,integral+"/create")).toBeNull();
    }
    for(const suffix of ["/0","/01","/%31","/2147483648","/1.0","/1/extra","/:other","/1\n","/set_show/1/1","/"])
      expect(requiredAdminPermission("GET",integral+suffix)).toBeNull();
    expect(requiredAdminPermission("GET",discount+"set_status/1/0")).toBe("activity.manage");
    expect(legacyIntegralDiscountReadRequestPermission("GET",discount+"set_status/1/0")).toBeNull();
    for(const suffix of ["save","del/1","set_status/1/2","info/0","info/01","info/%31","info/2147483648","info/1/extra","info/:other","list/extra","list/"])
      expect(requiredAdminPermission("GET",discount+suffix)).toBeNull();
    for(const path of ["marketing/integral/category","/marketing/integral/category","/api/admin/marketing/integral/category",
      "/ADMINAPI/marketing/integral/category","/adminapi/marketing/integral/Category","marketing/discounts/list","/api/admin/marketing/discounts/list"])
      expect(requiredAdminPermission("GET",path)).toBeNull();
    expect(requiredAdminPermission("GET",currentIntegral)).toBe("integral_category.view");
    expect(requiredAdminPermission("POST",currentIntegral)).toBe("integral_category.manage");
    expect(requiredAdminPermission("GET",currentDiscount+"list")).toBe("activity.view");
    expect(requiredAdminPermission("GET",currentDiscount+"set_status/7/1")).toBe("activity.manage");
    const service=new AdminPermissionService({} as Container);
    const [a,b]=await service.resolveManyRulePermissionKeys(["integral_category.manage","activity.manage"]);
    expect(hasAdminPermission(new Set(a),"integral_category.view")).toBe(true);expect(hasAdminPermission(new Set(a),"activity.view")).toBe(false);
    expect(hasAdminPermission(new Set(b),"activity.view")).toBe(true);expect(hasAdminPermission(new Set(b),"integral_category.view")).toBe(false);
  });
  it("preserves previously opaque numeric menu rules in both namespaces and existing canonical grants",async()=>{
    const base={id:1_900_000_001,pid:0,type:1,module:"",controller:"",action:"",authType:2,apiUrl:integral,methods:"GET",menuPath:"",uniqueAuth:""};
    const rows=[base,{...base,id:base.id+1,apiUrl:"marketing/integral/category/<id>"},{...base,id:base.id+2,apiUrl:discount+"list"},
      {...base,id:base.id+3,apiUrl:"marketing/discounts/info/<id>"},{...base,id:base.id+4,apiUrl:"marketing/discounts/set_status/<id>/0"},
      {...base,id:base.id+5,apiUrl:"marketing/integral/category/<id>",methods:"POST"},
      {...base,id:base.id+6,apiUrl:"marketing/integral-categories"},
      {...base,id:base.id+7,apiUrl:"discounts/list"}];
    const selected=vi.fn(()=>Promise.resolve(rows));
    const service=new AdminPermissionService({db:{select:()=>({from:()=>({where:selected})})}} as unknown as Container);
    for(const row of rows.slice(0,6)){expect(canRetainOpaqueLegacyMenu(row)).toBe(true);expect(await service.resolveRulePermissionKeys(String(row.id))).toEqual([]);}
    expect(await service.resolveRulePermissionKeys(String(rows[6].id))).toEqual(["integral_category.view"]);
    expect(await service.resolveRulePermissionKeys(String(rows[7].id))).toEqual(["activity.view"]);
    expect(selected).toHaveBeenCalled();
  });
  it("admits only canonical bounded query/IDs and does not interpret integral author forms",()=>{
    for(const q of ["","?page=1&limit=100&name=%E7%A7%AF%E5%88%86&is_show=1","?page=101&limit=100&is_show=all","?name=&is_show=",
      "?page=10001&limit=1&name="+encodeURIComponent("😀".repeat(100))])
      expect(()=>validateLegacyIntegralDiscountRead("integral-list",url(integral+q))).not.toThrow();
    for(const q of ["?page=0","?page=01","?page=1%0a","?limit=101","?page=102&limit=100","?page=10002&limit=1",
      "?name="+"x".repeat(101),"?name="+encodeURIComponent("😀".repeat(101)),"?name=a%00b","?name=a%C2%85b","?is_show=2",
      "?name=a&name=b","?page=1&page=2","?group=1","?uid=1","?status=1"])
      expect(()=>validateLegacyIntegralDiscountRead("integral-list",url(integral+q)),q).toThrow(ValidateException);
    for(const q of ["","?page=1&limit=100&title=fixture&type=1&status=0","?page=1001&limit=100&status=&type=","?page=10000&limit=1"])
      expect(()=>validateLegacyIntegralDiscountRead("discount-list",url(discount+"list"+q))).not.toThrow();
    for(const q of ["?page=10001","?page=01","?limit=0","?limit=101","?page=1002&limit=100","?type=2","?type=01",
      "?status=-0","?title="+"x".repeat(101),"?title=x%00y","?title=a&title=b","?page=1&page=2","?uid=1","?owner=1","?is_del=1"])
      expect(()=>validateLegacyIntegralDiscountRead("discount-list",url(discount+"list"+q)),q).toThrow(ValidateException);
    for(const [kind,path] of [["integral-detail",integral+"/"],["discount-detail",discount+"info/"]] as const){
      for(const id of ["1","2147483647"])expect(()=>validateLegacyIntegralDiscountRead(kind,url(path+id))).not.toThrow();
      for(const id of ["0","01","%31","2147483648","1%0a","1.0",":id","create","1/extra","1?type=1"])
        expect(()=>validateLegacyIntegralDiscountRead(kind,url(path+id)),id).toThrow(ValidateException);
    }
  });
  it("actual mounted aliases delegate the current DTOs and never reach author/selection methods",async()=>{
    const category={id:7,name:"fixture",integral_min:0,integral_max:10,is_show:1,sort:5,add_time:"",revision:"fixture"};
    const ilist=vi.spyOn(AdminIntegralCategoryService.prototype,"list").mockResolvedValue({list:[category],count:1,page:1,limit:15});
    const idetail=vi.spyOn(AdminIntegralCategoryService.prototype,"detail").mockResolvedValue(category);
    const dlist=vi.spyOn(AdminDiscountPackageService.prototype,"list").mockResolvedValue({list:[{id:8,title:"fixture",product_count:0}],count:1} as unknown as Awaited<ReturnType<AdminDiscountPackageService["list"]>>);
    const ddetail=vi.spyOn(AdminDiscountPackageService.prototype,"detail").mockResolvedValue({id:8,title:"fixture",products:[],link_ids:[]} as unknown as Awaited<ReturnType<AdminDiscountPackageService["detail"]>>);
    const imutate=vi.spyOn(AdminIntegralCategoryService.prototype,"mutate").mockRejectedValue(Error("no writes"));
    const dsave=vi.spyOn(AdminDiscountPackageService.prototype,"save").mockRejectedValue(Error("no writes"));
    const dstatus=vi.spyOn(AdminDiscountPackageService.prototype,"setStatus").mockRejectedValue(Error("no writes"));
    const dremove=vi.spyOn(AdminDiscountPackageService.prototype,"remove").mockRejectedValue(Error("no writes"));
    const dproducts=vi.spyOn(AdminDiscountPackageService.prototype,"productOptions").mockRejectedValue(Error("no options alias"));
    const dlabels=vi.spyOn(AdminDiscountPackageService.prototype,"labelOptions").mockRejectedValue(Error("no options alias"));
    const app=new Hono<{Bindings:Env;Variables:AppVariables}>();app.use("*",async(c,next)=>{c.set("container",{} as Container);await next();});app.onError(errorHandler);app.route("/adminapi",adminapiRoutes);
    const read=async(path:string,permission:string,method="GET")=>{
      const response=await app.request(path,{method,headers:{"x-fixture-permission":permission}},{} as Env);
      return {http:response.status,cache:response.headers.get("Cache-Control"),body:await response.json<{status:number;data:unknown}>()};
    };
    try{
      const reads=[[integral+"?page=1&limit=15&is_show=1",currentIntegral+"?page=1&limit=15&is_show=1","integral_category.view"],
        [integral+"/7",currentIntegral+"/7","integral_category.view"],[discount+"list?page=1&title=fixture",currentDiscount+"list?page=1&title=fixture","activity.view"],
        [discount+"info/8",currentDiscount+"info/8","activity.view"]];
      for(const [old,current,key] of reads){
        const a=await read(old,key),b=await read(current,key);
        expect(a.http).toBe(b.http);expect(a.body).toEqual(b.body);expect(a.body.status).toBe(200);expect(a.cache).toBe("private, no-store");
        const denied=await read(old,key==="activity.view"?"integral_category.manage":"activity.manage");expect(denied.body.status).toBe(400011);expect(denied.cache).toContain("no-store");
      }
      expect(ilist.mock.calls.map(c=>[...c[0].entries()])).toEqual([[["page","1"],["limit","15"],["is_show","1"]],[["page","1"],["limit","15"],["is_show","1"]]]);
      expect(idetail.mock.calls).toEqual([["7"],["7"]]);expect(dlist.mock.calls).toEqual([[{page:"1",title:"fixture"}],[{page:"1",title:"fixture"}]]);
      expect(ddetail.mock.calls).toEqual([[8],[8]]);
      expect((await read(integral+"/create","integral_category.view")).body).toMatchObject({status:400011,data:null});
      for(const path of [integral+"?page=01",integral+"?group=1",integral+"/01",integral+"/%37",integral+"/7?type=1"])
        expect((await read(path,"integral_category.view")).body.status,path).toBe(400);
      for(const path of [discount+"list?page=10001",discount+"list?type=2",discount+"list?uid=1",discount+"info/01",discount+"info/%38",discount+"info/8?uid=1"])
        expect((await read(path,"activity.view")).body.status,path).toBe(400);
      for(const [path,method,key] of [[integral,"POST","integral_category.manage"],[integral+"/7","POST","integral_category.manage"],
        [integral+"/7","DELETE","integral_category.manage"],[integral+"/set_show/7/1","PUT","integral_category.manage"]]){
        expect((await read(path,key,method)).body.status).toBe(400);
        expect((await read(path,"integral_category.view",method)).body.status).toBe(400011);
      }
      for(const [path,method] of [[discount+"save","POST"],[discount+"del/8","DELETE"]]){
        expect((await read(path,"activity.view",method)).body.status).toBe(400011);
        expect((await read(path+"?owner=1","activity.manage",method)).body.status).toBe(400);
      }
      const unconfirmed=await read(discount+"set_status/8/1","activity.manage","GET");
      expect(unconfirmed.body).toMatchObject({status:410000,data:null});expect(unconfirmed.cache).toContain("no-store");
      for(const path of [discount+"save",discount+"del/8"])
        expect((await read(path,"activity.manage","GET")).body.status).toBe(501);
      expect(ilist).toHaveBeenCalledTimes(2);expect(idetail).toHaveBeenCalledTimes(2);expect(dlist).toHaveBeenCalledTimes(2);expect(ddetail).toHaveBeenCalledTimes(2);
      for(const spy of [imutate,dsave,dstatus,dremove,dproducts,dlabels])expect(spy).not.toHaveBeenCalled();
      for(const [path,key] of [[integral+"/7","integral_category.view"],[discount+"info/8","activity.view"]]){
        const head=await app.request(path,{method:"HEAD",headers:{"x-fixture-permission":key}},{} as Env);
        expect(head.status).toBe(200);expect(head.headers.get("Cache-Control")).toBe("private, no-store");expect(await head.text()).toBe("");
      }
    }finally{vi.restoreAllMocks();}
  });
  it("keeps the four historic readers isolated from the versioned category and transactional package writes",()=>{
    const source=readFileSync("src/routes/adminapi.ts","utf8"),controller=readFileSync("src/controllers/api/v1/AdminIntegralDiscountReadCompatibilityController.ts","utf8");
    expect([...source.matchAll(/adminapiRoutes\.(\w+)\("(\/marketing\/(?:integral\/category|discounts\/)[^\"]*)"/g)].map(m=>[m[1],m[2]])).toEqual([
      ["get","/marketing/integral/category"],["get","/marketing/integral/category/create"],["get","/marketing/integral/category/:id"],
      ["post","/marketing/integral/category"],["post","/marketing/integral/category/:id"],
      ["delete","/marketing/integral/category/:id"],["put","/marketing/integral/category/set_show/:id/:is_show"],
      ["get","/marketing/discounts/list"],["get","/marketing/discounts/info/:id"],
      ["post","/marketing/discounts/save"],["delete","/marketing/discounts/del/:id"],
      ["get","/marketing/discounts/set_status/:id/:status"],
    ]);
    for(const target of ["Integral.list(c)","Integral.detail(c)","Discount.list(c)","Discount.detail(c)"])expect(controller).toContain("return "+target);
    for(const target of ["Integral.create","Integral.update","Integral.status","Integral.remove","Discount.save","Discount.setStatus","Discount.remove","Discount.productOptions","Discount.labelOptions"])expect(controller).not.toContain(target);
  });
});
