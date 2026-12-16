import { readFileSync } from "node:fs";
import { Hono } from "hono";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import type { AppVariables, Env } from "@/env";
import type { Container } from "@/lib/di";
import { errorHandler } from "@/middleware/error";
import { legacyCategory } from "@/models/schema";
import { AdminPermissionService, canRetainOpaqueLegacyMenu, hasAdminPermission, requiredAdminPermission } from "@/services/admin/AdminPermissionService";
import { legacySpeechcraftCategoryReadRequestPermission, validateLegacySpeechcraftCategoryRead } from "@/services/admin/AdminLegacySpeechcraftCategoryReadInput";
import { AdminPlatformSpeechcraftCategoryReadService } from "@/services/admin/AdminPlatformSpeechcraftCategoryReadService";
import { CustomerServiceCatalogService } from "@/services/message/CustomerServiceCatalogService";
import { WechatQrcodeAdminService } from "@/services/wechat/WechatQrcodeAdminService";
import { NotFoundException, ValidateException } from "@/utils/errors";
import { adminapiRoutes } from "@/routes/adminapi";

vi.mock("@/middleware/admin-runtime-auth",async()=>{
  const {AdminPermissionService,requiredAdminPermission,hasAdminPermission}=await import("@/services/admin/AdminPermissionService");
  return {adminRuntimeAuthMiddleware:()=>async(c:import("hono").Context,next:()=>Promise<void>)=>{
    const required=requiredAdminPermission(c.req.method,c.req.routePath);
    const [granted]=await new AdminPermissionService({} as Container).resolveManyRulePermissionKeys([c.req.header("x-fixture-permission")??""]);
    if(!required || !hasAdminPermission(new Set(granted),required))return c.json({status:400011,msg:"fixture denied",data:null});
    await next();
  }};
});

const speech="/adminapi/app/wechat/speechcraft",category=speech+"cate",qr="/adminapi/app/wechat_qrcode/cate";
const current="/adminapi/wechat/speechcraft",currentQr="/adminapi/wechat_qrcode/cate";
const url=(path:string)=>new URL("https://fixture.invalid"+path);
const reads=[
  [speech,current,"speechcraft.view"],[speech+"/:id",current+"/:id","speechcraft.view"],
  [speech+"/:id/edit",current+"/:id","speechcraft.view"],[category,current+"/categories","speechcraft.view"],
  [category+"/:id",null,"speechcraft.view"],[qr+"/list",currentQr+"/list","wechat_qrcode.view"],
  [qr+"/create/:id",currentQr+"/create/:id","wechat_qrcode.view"],
] as const;
const writes=[
  [speech,"POST"],[speech+"/:id","PUT"],[speech+"/:id","DELETE"],
  [category,"POST"],[category+"/:id","PUT"],[category+"/:id","DELETE"],
] as const;
function appWithSyntheticActor(){
  const app=new Hono<{Bindings:Env;Variables:AppVariables}>();
  app.use("*",async(c,next)=>{c.set("container",{} as Container);await next();});app.onError(errorHandler);app.route("/adminapi",adminapiRoutes);
  return app;
}
async function request(app:ReturnType<typeof appWithSyntheticActor>,path:string,permission:string,method="GET"){
  const r=await app.request(path,{method,headers:{"x-fixture-permission":permission}},{} as Env);
  return {http:r.status,cache:r.headers.get("Cache-Control"),body:await r.json<{status:number;data:unknown}>()};
}

describe("exact historic platform speechcraft and local WeChat category definition reads",()=>{
  it("requires only independent existing read permissions for seven exact mounted routes, preserving prior aliases",async()=>{
    for(const [legacy,modern,permission] of reads){
      for(const path of [legacy,legacy.replace(":id","2147483647")]){
        for(const method of ["GET","HEAD"]){
          expect(legacySpeechcraftCategoryReadRequestPermission(method,path)).toBe(permission);expect(requiredAdminPermission(method,path)).toBe(permission);
        }
        for(const method of ["POST","PUT","PATCH","DELETE","OPTIONS"]){
          const supported=writes.some(([route,verb])=>route===legacy && method===verb);
          expect(requiredAdminPermission(method,path)).toBe(supported?"speechcraft.manage":null);
        }
      }
      if(modern)expect(requiredAdminPermission("GET",modern)).toBe(permission);
      for(const path of [legacy.replace("/adminapi/",""),legacy.replace("/adminapi/","/api/admin/"),legacy.replace("/adminapi/","/ADMINAPI/"),legacy+"/"])
        expect(requiredAdminPermission("GET",path)).toBeNull();
    }
    for(const path of [speech+"/create",category+"/create",category+"/1/edit",category+"/:id/edit"]){
      for(const method of ["GET","HEAD"]){
        expect(legacySpeechcraftCategoryReadRequestPermission(method,path)).toBe("speechcraft.manage");
        expect(requiredAdminPermission(method,path)).toBe("speechcraft.manage");
      }
      for(const method of ["POST","PUT","PATCH","DELETE","OPTIONS"])expect(requiredAdminPermission(method,path)).toBeNull();
    }
    for(const path of [speech+"/0",speech+"/01",speech+"/%31",speech+"/2147483648",speech+"/create/1",speech+"/0/edit",speech+"/1/edit/extra",
      category+"/create/1",category+"/0/edit",category+"/01/edit",category+"/%31/edit",category+"/1/edit/extra",qr+"/save",qr+"/del/1",qr+"/create/0",qr+"/create/:other","/adminapi/app/wechat_qrcode/list/1","/adminapi/app/wechat_qrcode/user_list/0"])
      expect(requiredAdminPermission("GET",path)).toBeNull();
    expect(requiredAdminPermission("GET","/adminapi/app/wechat/reply")).toBe("wechat_content.view");
    expect(requiredAdminPermission("GET","/adminapi/app/wechat/menu")).toBe("wechat_menu.view");
    expect(requiredAdminPermission("POST",current)).toBe("speechcraft.manage");
    expect(requiredAdminPermission("POST",currentQr+"/save")).toBe("wechat_qrcode.manage");
    const service=new AdminPermissionService({} as Container);
    for(const key of ["speechcraft","wechat_qrcode","wechat_content"]){
      const [granted]=await service.resolveManyRulePermissionKeys([key+".manage"]);
      for(const target of ["speechcraft","wechat_qrcode","wechat_content"])
        expect(hasAdminPermission(new Set(granted),target+".view")).toBe(key===target);
    }
  });
  it("keeps all predecessor numeric API menus opaque and current permissions intact",async()=>{
    const base={id:1_900_000_001,pid:0,type:1,module:"",controller:"",action:"",authType:2,apiUrl:speech,methods:"GET",menuPath:"",uniqueAuth:""};
    const legacy=[...reads.map(([path])=>path.replace(":id","<id>")),speech+"/create",category+"/create",category+"/<id>/edit",qr+"/save",qr+"/del/<id>"];
    const modern=[current,current+"/categories",currentQr+"/list"];
    const rows=[...legacy,...modern].map((apiUrl,i)=>({...base,id:base.id+i,apiUrl,methods:i===legacy.length-2?"POST":"GET"}));
    const selected=vi.fn(()=>Promise.resolve(rows));
    const service=new AdminPermissionService({db:{select:()=>({from:()=>({where:selected})})}} as unknown as Container);
    for(const row of rows.slice(0,legacy.length)){
      expect(canRetainOpaqueLegacyMenu(row)).toBe(true);expect(await service.resolveRulePermissionKeys(String(row.id))).toEqual([]);
    }
    for(const [i,permission] of ["speechcraft.view","speechcraft.view","wechat_qrcode.view"].entries()){
      const row=rows[legacy.length+i];expect(canRetainOpaqueLegacyMenu(row)).toBe(false);
      expect(await service.resolveRulePermissionKeys(String(row.id))).toEqual([permission]);
    }
  });
  it("admits only bounded canonical list inputs and exact positive-ID/no-query definition reads",()=>{
    for(const query of ["","?page=1&limit=100&cate_id=0&title=fixture&message=general","?cate_id=&title=&message=","?page=10001&limit=1",
      "?title="+encodeURIComponent("😀".repeat(100)),"?message="+encodeURIComponent("😀".repeat(255))])
      expect(()=>validateLegacySpeechcraftCategoryRead("speech-list",url(speech+query)),query).not.toThrow();
    for(const query of ["?page=0","?page=01","?page=1&page=2","?limit=101","?limit=0","?page=102&limit=100","?cate_id=01","?cate_id=-1",
      "?cate_id=2147483648","?cate_id=1&cate_id=2","?title="+encodeURIComponent("😀".repeat(101)),"?message="+encodeURIComponent("😀".repeat(256)),
      "?title=x%00y","?message=x%C2%85y","?title=x&title=y","?kefu_id=1","?uid=1","?owner=1"])
      expect(()=>validateLegacySpeechcraftCategoryRead("speech-list",url(speech+query)),query).toThrow(ValidateException);
    for(const [kind,path] of [["category-list",category],["qr-category-list",qr+"/list"]] as const){
      expect(()=>validateLegacySpeechcraftCategoryRead(kind,url(path))).not.toThrow();
      for(const query of ["?page=1","?owner=0","?uid=1","?type=0"])expect(()=>validateLegacySpeechcraftCategoryRead(kind,url(path+query))).toThrow(ValidateException);
    }
    for(const [kind,prefix,suffix] of [["speech-detail",speech+"/",""],["speech-edit-detail",speech+"/","/edit"],["category-detail",category+"/",""],["qr-category-detail",qr+"/create/",""]] as const){
      for(const id of ["1","2147483647"])expect(()=>validateLegacySpeechcraftCategoryRead(kind,url(prefix+id+suffix))).not.toThrow();
      for(const id of ["0","01","%31","2147483648","1%0a","1.0",":id","create","1/extra"])
        expect(()=>validateLegacySpeechcraftCategoryRead(kind,url(prefix+id+suffix)),id).toThrow(ValidateException);
      expect(()=>validateLegacySpeechcraftCategoryRead(kind,url(prefix+"7"+suffix+"?uid=1"))).toThrow(ValidateException);
    }
  });
  it("actual registered reads preserve current DTOs and call only fixed platform owner, not caller-selected Kefu scope",async()=>{
    const phrase={id:7,kefu_id:0,cate_id:8,title:"fixture",message:"generic",sort:2,add_time:1};
    const cat={id:8,name:"category",sort:3},q={id:9,cateName:"channel category",addTime:10,isDel:0,cate_name:"channel category",add_time:10};
    const sl=vi.spyOn(CustomerServiceCatalogService.prototype,"speechcraftList").mockResolvedValue({list:[phrase],count:1,page:1,limit:20});
    const sd=vi.spyOn(CustomerServiceCatalogService.prototype,"speechcraftDetail").mockResolvedValue(phrase);
    const cl=vi.spyOn(CustomerServiceCatalogService.prototype,"speechcraftCategories").mockResolvedValue([cat]);
    const cd=vi.spyOn(AdminPlatformSpeechcraftCategoryReadService.prototype,"detail").mockResolvedValue(cat);
    const ql=vi.spyOn(WechatQrcodeAdminService.prototype,"categoryList").mockResolvedValue({data:[q],count:1});
    const qd=vi.spyOn(WechatQrcodeAdminService.prototype,"categoryDetail").mockResolvedValue({id:q.id,cate_name:q.cate_name});
    const network=vi.spyOn(globalThis,"fetch").mockRejectedValue(Error("No provider access for local definitions"));
    const app=appWithSyntheticActor();
    try{
      const suffix=["?page=1&title=fixture&cate_id=8","","","","","",""],ids=[7,7,7,8,8,9,9];
      for(const [i,[legacy,modern,key]] of reads.entries()){
        const path=legacy.replace(":id",String(ids[i]))+suffix[i],a=await request(app,path,key);
        expect(a.body.status).toBe(200);expect(a.cache).toBe("private, no-store");
        if(modern){
          const b=await request(app,modern.replace(":id",String(ids[i]))+suffix[i],key);
          expect(a.http).toBe(b.http);expect(a.body).toEqual(b.body);
        }else expect(a.body.data).toEqual(cat);
        const denied=await request(app,path,key==="speechcraft.view"?"wechat_qrcode.manage":"speechcraft.manage");
        expect(denied.body.status).toBe(400011);expect(denied.cache).toContain("no-store");
      }
      expect(sl.mock.calls).toEqual([[0,{page:"1",title:"fixture",cate_id:"8"}],[0,{page:"1",title:"fixture",cate_id:"8"}]]);
      expect(sd.mock.calls).toEqual([[0,7],[0,7],[0,7],[0,7]]);
      expect(cl.mock.calls).toEqual([[0],[0]]);expect(cd.mock.calls).toEqual([[8]]);
      expect(ql).toHaveBeenCalledTimes(2);expect(qd.mock.calls).toEqual([["9"],["9"]]);expect(network).not.toHaveBeenCalled();
      for(const [path,key] of [[speech+"/7/edit","speechcraft.view"],[category+"/8","speechcraft.view"],[qr+"/create/9","wechat_qrcode.view"]]){
        const head=await app.request(path,{method:"HEAD",headers:{"x-fixture-permission":key}},{} as Env);
        expect(head.status).toBe(200);expect(head.headers.get("Cache-Control")).toBe("private, no-store");expect(await head.text()).toBe("");
      }
    }finally{vi.restoreAllMocks();}
  });
  it("new category detail uses actual bounded read-only query with the platform type/group/owner predicates and exact projection",async()=>{
    const dialect=new PgDialect(),row={id:8,name:"fixture",sort:7},limit=vi.fn(async(n:number)=>n===1?[row]:[]);
    const where=vi.fn((_predicate:SQL)=>({limit})),from=vi.fn((_table:unknown)=>({where})),
      select=vi.fn((_columns:unknown)=>({from})),execute=vi.fn(async(_query:SQL)=>[]);
    const tx={select,execute},transaction=vi.fn(async(fn:(value:typeof tx)=>Promise<unknown>)=>fn(tx));
    const service=new AdminPlatformSpeechcraftCategoryReadService({db:{transaction}} as unknown as Container);
    await expect(service.detail(0)).rejects.toBeInstanceOf(ValidateException);
    await expect(service.detail(2_147_483_648)).rejects.toBeInstanceOf(ValidateException);
    expect(transaction).not.toHaveBeenCalled();
    expect(await service.detail(8)).toEqual(row);
    expect(transaction).toHaveBeenCalledTimes(1);expect(dialect.sqlToQuery(execute.mock.calls[0][0]).sql).toBe("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
    expect(select.mock.calls).toEqual([[{id:legacyCategory.id,name:legacyCategory.name,sort:legacyCategory.sort}]]);
    expect(from.mock.calls).toEqual([[legacyCategory]]);expect(limit.mock.calls).toEqual([[1]]);
    const predicate=dialect.sqlToQuery(where.mock.calls[0][0]);
    expect(predicate.params).toEqual([8,0,0,1]);expect(predicate.sql).toMatch(/"category"\."id"/u);
    for(const key of ["owner_id","type","group"])expect(predicate.sql).toContain('"category"."'+key+'"');
    limit.mockResolvedValueOnce([]);await expect(service.detail(9)).rejects.toBeInstanceOf(NotFoundException);
  });
  it("unauthorized forms, writes and unadmitted channel/customer/provider requests never reach any definition or mutation method",async()=>{
    const spies=[
      vi.spyOn(CustomerServiceCatalogService.prototype,"speechcraftList"),vi.spyOn(CustomerServiceCatalogService.prototype,"speechcraftDetail"),
      vi.spyOn(CustomerServiceCatalogService.prototype,"speechcraftCategories"),vi.spyOn(AdminPlatformSpeechcraftCategoryReadService.prototype,"detail"),
      vi.spyOn(CustomerServiceCatalogService.prototype,"saveSpeechcraft"),vi.spyOn(CustomerServiceCatalogService.prototype,"deleteSpeechcraft"),
      vi.spyOn(CustomerServiceCatalogService.prototype,"saveSpeechcraftCategory"),vi.spyOn(CustomerServiceCatalogService.prototype,"deleteSpeechcraftCategory"),
      vi.spyOn(CustomerServiceCatalogService.prototype,"feedbackList"),vi.spyOn(CustomerServiceCatalogService.prototype,"feedbackDetail"),
      vi.spyOn(WechatQrcodeAdminService.prototype,"categoryList"),vi.spyOn(WechatQrcodeAdminService.prototype,"categoryDetail"),
      vi.spyOn(WechatQrcodeAdminService.prototype,"saveCategory"),vi.spyOn(WechatQrcodeAdminService.prototype,"deleteCategory"),
      vi.spyOn(WechatQrcodeAdminService.prototype,"channelList"),vi.spyOn(WechatQrcodeAdminService.prototype,"channelDetail"),
      vi.spyOn(WechatQrcodeAdminService.prototype,"userList"),vi.spyOn(WechatQrcodeAdminService.prototype,"statistics"),
      vi.spyOn(WechatQrcodeAdminService.prototype,"provisionChannel"),vi.spyOn(globalThis,"fetch"),
    ];
    const app=appWithSyntheticActor();
    try{
      for(const [path,key] of [[speech+"?kefu_id=1","speechcraft.view"],[speech+"?page=01","speechcraft.view"],[speech+"/create?kefu_id=0","speechcraft.manage"],
        [speech+"/01/edit","speechcraft.view"],[category+"?owner=0","speechcraft.view"],[category+"/create?owner_id=0","speechcraft.manage"],[category+"/%31","speechcraft.view"],
        [category+"/8/edit?group=1","speechcraft.manage"],
        [qr+"/list?page=1","wechat_qrcode.view"],[qr+"/create/0","wechat_qrcode.view"],[qr+"/create/01","wechat_qrcode.view"]])
        expect((await request(app,path,key)).body.status,path).toBe(400);
      for(const [route,method] of [...writes,[speech+"/create","GET"],[category+"/create","GET"],[category+"/8/edit","GET"]]){
        const path=route.replace(":id","7");
        for(const key of ["speechcraft.view","service.manage","wechat_content.manage"]){
          const denied=await request(app,path,key,method);
          expect(denied.body,path).toMatchObject({status:400011,data:null});
          expect(denied.cache).toBe("private, no-store");
        }
      }
      for(const [path,method,key] of [[speech,"DELETE","speechcraft.manage"],[speech+"/7","POST","speechcraft.manage"],
        [category,"PUT","speechcraft.manage"],[category+"/8","PATCH","speechcraft.manage"],[category+"/8/edit","POST","speechcraft.manage"],
        [qr+"/save","PUT","wechat_qrcode.manage"],[qr+"/del/9","POST","wechat_qrcode.manage"],
        ["/adminapi/app/wechat_qrcode/list","POST","wechat_qrcode.manage"],
        ["/adminapi/app/wechat_qrcode/user_list/9","PUT","wechat_qrcode.manage"],["/adminapi/app/wechat_qrcode/statistic/9","DELETE","wechat_qrcode.manage"],
        ["/adminapi/app/wechat_qrcode/del/9","GET","wechat_qrcode.manage"],["/adminapi/app/wechat_qrcode/set_status/9/1","POST","wechat_qrcode.manage"]])
        expect((await request(app,path,key,method)).body.status,path).toBe(501);
      const channelSave="/adminapi/app/wechat_qrcode/save/9";
      expect(requiredAdminPermission("POST",channelSave)).toBe("wechat_channel_text.manage");
      expect((await request(app,channelSave,"wechat_qrcode.manage","POST")).body).toMatchObject({status:400011,data:null});
      const channelInfo="/adminapi/app/wechat_qrcode/info/9";
      for(const method of ["GET","HEAD"])expect(requiredAdminPermission(method,channelInfo)).toBe("wechat_qrcode.manage");
      for(const key of ["wechat_qrcode.view","speechcraft.manage","wechat_content.manage"]){
        const denied=await request(app,channelInfo,key);
        expect(denied.body).toMatchObject({status:400011,data:null});expect(denied.cache).toBe("private, no-store");
      }
      expect((await request(app,channelInfo+"?uid=1","wechat_qrcode.manage")).body).toMatchObject({status:400,data:null});
      expect((await request(app,channelInfo,"wechat_qrcode.manage","POST")).body.status).toBe(501);
      for(const [path,method] of [[qr+"/save","POST"],[qr+"/del/9","DELETE"],["/adminapi/app/wechat_qrcode/list","GET"],
        ["/adminapi/app/wechat_qrcode/user_list/9","GET"],["/adminapi/app/wechat_qrcode/statistic/9","GET"],
        ["/adminapi/app/wechat_qrcode/del/9","DELETE"],["/adminapi/app/wechat_qrcode/set_status/9/1","PUT"]]){
        const key=method==="GET"?"speechcraft.manage":"wechat_qrcode.view";
        expect((await request(app,path,key,method)).body,path).toMatchObject({status:400011,data:null});
      }
      for(const spy of spies)expect(spy).not.toHaveBeenCalled();
      const source=readFileSync("src/routes/adminapi.ts","utf8");
      expect([...source.matchAll(/adminapiRoutes\.(\w+)\("(\/app\/wechat(?:\/speechcraft(?:cate)?|_qrcode)(?:\/[^"]*)?)"/g)].map(m=>[m[1],m[2]])).toEqual([
        ["get","/app/wechat/speechcraft"],["get","/app/wechat/speechcraft/create"],["get","/app/wechat/speechcraft/:id"],["get","/app/wechat/speechcraft/:id/edit"],
        ["get","/app/wechat/speechcraftcate"],["get","/app/wechat/speechcraftcate/create"],["get","/app/wechat/speechcraftcate/:id/edit"],["get","/app/wechat/speechcraftcate/:id"],
        ["post","/app/wechat/speechcraft"],["put","/app/wechat/speechcraft/:id"],["delete","/app/wechat/speechcraft/:id"],
        ["post","/app/wechat/speechcraftcate"],["put","/app/wechat/speechcraftcate/:id"],["delete","/app/wechat/speechcraftcate/:id"],
        ["get","/app/wechat_qrcode/cate/list"],["get","/app/wechat_qrcode/cate/create/:id"],
        ["post","/app/wechat_qrcode/cate/save"],["delete","/app/wechat_qrcode/cate/del/:id"],
        ["post","/app/wechat_qrcode/save/:id"],["get","/app/wechat_qrcode/info/:id"],["get","/app/wechat_qrcode/list"],
        ["get","/app/wechat_qrcode/user_list/:qid"],["get","/app/wechat_qrcode/statistic/:qid"],
        ["delete","/app/wechat_qrcode/del/:id"],["put","/app/wechat_qrcode/set_status/:id/:status"],
      ]);
    }finally{vi.restoreAllMocks();}
  });
});
