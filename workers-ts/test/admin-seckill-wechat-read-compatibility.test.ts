import { readFileSync } from "node:fs";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import type { AppVariables, Env } from "@/env";
import type { Container } from "@/lib/di";
import { errorHandler } from "@/middleware/error";
import { AdminPermissionService, canRetainOpaqueLegacyMenu, hasAdminPermission, requiredAdminPermission } from "@/services/admin/AdminPermissionService";
import { legacySeckillWechatReadRequestPermission, validateLegacySeckillWechatRead } from "@/services/admin/AdminLegacySeckillWechatReadInput";
import { AdminSeckillTimeService } from "@/services/admin/AdminSeckillTimeService";
import { AdminSeckillActivityService } from "@/services/admin/AdminSeckillActivityService";
import { WechatContentService } from "@/services/wechat/WechatContentService";
import { ValidateException } from "@/utils/errors";
import { adminapiRoutes } from "@/routes/adminapi";

vi.mock("@/middleware/admin-runtime-auth", async () => {
  const { AdminPermissionService, requiredAdminPermission, hasAdminPermission } = await import("@/services/admin/AdminPermissionService");
  return { adminRuntimeAuthMiddleware: () => async (c: import("hono").Context, next: () => Promise<void>) => {
    const required = requiredAdminPermission(c.req.method, c.req.routePath);
    const [granted] = await new AdminPermissionService({} as Container).resolveManyRulePermissionKeys([c.req.header("x-fixture-permission") ?? ""]);
    if (!required || !hasAdminPermission(new Set(granted), required)) return c.json({status:400011,msg:"fixture denied",data:null});
    await next();
  } };
});

const old="/adminapi/marketing/seckill", chat="/adminapi/app/wechat", slot="/adminapi/activity/seckill-times",
  parent="/adminapi/activity/seckill-activities", modernChat="/adminapi/wechat";
const url=(path:string)=>new URL("https://fixture.invalid"+path);
const reads=[
  [old+"/time",slot,"seckill_time.view"],[old+"/time/create/:id",slot+"/:id","seckill_time.view"],
  [old,parent,"seckill_activity.view"],[old+"/:id",parent+"/:id","seckill_activity.view"],
  [chat+"/reply",modernChat+"/reply","wechat_content.view"],[chat+"/keyword",modernChat+"/keyword","wechat_content.view"],
  [chat+"/keyword/:id",modernChat+"/keyword/:id","wechat_content.view"],
] as const;
const seckillReads=[
  [old+"/time_list",parent+"/options","seckill_activity.view"],
  [old+"/product","/adminapi/activity/seckill","activity.view"],
  [old+"/statistics/head/:id","/adminapi/activity/seckill-statistics/:id/head","seckill_statistics.view"],
  [old+"/statistics/people/:id","/adminapi/activity/seckill-statistics/:id/people","seckill_statistics.view"],
  [old+"/statistics/order/:id","/adminapi/activity/seckill-statistics/:id/orders","seckill_statistics.view"],
] as const;
const writes=[
  ["post","/marketing/seckill/time/:id"],["delete","/marketing/seckill/time/:id"],["put","/marketing/seckill/time/set_status/:id/:status"],
  ["post","/marketing/seckill/:id"],["delete","/marketing/seckill/:id"],["put","/marketing/seckill/set_status/:id/:status"],
] as const;
function appWithSyntheticActor(){
  const app=new Hono<{Bindings:Env;Variables:AppVariables}>();
  app.use("*",async(c,next)=>{c.set("container",{} as Container);await next();});
  app.onError(errorHandler);app.route("/adminapi",adminapiRoutes);
  return app;
}
async function request(app:ReturnType<typeof appWithSyntheticActor>,path:string,permission:string,method="GET"){
  const r=await app.request(path,{method,headers:{"x-fixture-permission":permission}},{} as Env);
  return {http:r.status,cache:r.headers.get("Cache-Control"),body:await r.json<{status:number;data:unknown}>()};
}

describe("exact historic seckill and stored WeChat reply definition reads",()=>{
  it("requires only existing independent permissions for exact mounted GET/HEAD paths",async()=>{
    for(const [legacy,current,permission] of [...reads,...seckillReads]){
      for(const path of [legacy,legacy.replace(":id","2147483647")]){
        for(const method of ["GET","HEAD"]){expect(legacySeckillWechatReadRequestPermission(method,path)).toBe(permission);expect(requiredAdminPermission(method,path)).toBe(permission);}
        for(const method of ["POST","PUT","PATCH","DELETE","OPTIONS"])expect(requiredAdminPermission(method,path)).toBe(
          legacy===old+"/:id" && ["POST","DELETE"].includes(method) ? "seckill_activity.manage" :
          legacy===chat+"/keyword/:id" && ["POST","DELETE"].includes(method) ? "wechat_content.manage" : null);
      }
      expect(requiredAdminPermission("GET",current)).toBe(permission);
      for(const path of [legacy.replace("/adminapi/",""),legacy.replace("/adminapi/","/api/admin/"),legacy.replace("/adminapi/","/ADMINAPI/"),legacy+"/"])
        expect(requiredAdminPermission("GET",path)).toBeNull();
    }
    for(const path of [old+"/0",old+"/01",old+"/%31",old+"/2147483648",old+"/time_list/1",old+"/product/1",old+"/statistics/head/1/extra",
      old+"/time/create/0",old+"/time/create/:other",old+"/time/create/1/extra",chat+"/keyword/0",chat+"/keyword/01",
      chat+"/keyword/set_status/1/0",chat+"/reply/extra",chat+"/code_reply/01",chat+"/code_reply/0",chat+"/keyword/:other"])
      expect(requiredAdminPermission("GET",path)).toBeNull();
    for(const [path] of seckillReads) if(path.includes(":id"))
      for(const id of ["0","01","%31","2147483648",":other","<id>","1/extra","1?uid=1"])
        expect(requiredAdminPermission("GET",path.replace(":id",id))).toBeNull();
    expect(requiredAdminPermission("GET",chat+"/news")).toBe("wechat_content.view");
    expect(requiredAdminPermission("GET",chat+"/menu")).toBe("wechat_menu.view");
    expect(requiredAdminPermission("POST",chat+"/menu")).toBe("wechat_menu.manage");
    expect(requiredAdminPermission("POST",slot)).toBe("seckill_time.manage");
    expect(requiredAdminPermission("PUT",parent+"/1")).toBe("seckill_activity.manage");
    expect(requiredAdminPermission("POST",modernChat+"/keyword/1")).toBe("wechat_content.manage");
    const service=new AdminPermissionService({} as Container);
    for(const key of ["seckill_time","seckill_activity","wechat_content"]){
      const [granted]=await service.resolveManyRulePermissionKeys([key+".manage"]);
      for(const target of ["seckill_time","seckill_activity","wechat_content"])
        expect(hasAdminPermission(new Set(granted),target+".view")).toBe(key===target);
    }
  });
  it("retains predecessor opaque numeric menu mappings and exact modern grants",async()=>{
    const base={id:1_900_000_001,pid:0,type:1,module:"",controller:"",action:"",authType:2,apiUrl:old,methods:"GET",menuPath:"",uniqueAuth:""};
    const legacy=[...reads.map(([path])=>path.replace(":id","<id>")),
      ...seckillReads.flatMap(([path])=>path.includes(":id")?[path,path.replace(":id","7"),path.replace(":id","<id>")]:[path]),
      old+"/time/set_status/<id>/1",chat+"/keyword/set_status/<id>/1"];
    const current=[slot,parent,modernChat+"/keyword"];
    const rows=[...legacy,...current].map((apiUrl,i)=>({...base,id:base.id+i,apiUrl,methods:i===legacy.length-1?"PUT":"GET"}));
    const selected=vi.fn(()=>Promise.resolve(rows));
    const service=new AdminPermissionService({db:{select:()=>({from:()=>({where:selected})})}} as unknown as Container);
    for(const row of rows.slice(0,legacy.length)){
      expect(canRetainOpaqueLegacyMenu(row)).toBe(true);
      expect(await service.resolveRulePermissionKeys(String(row.id))).toEqual([]);
    }
    for(const [i,permission] of ["seckill_time.view","seckill_activity.view","wechat_content.view"].entries()){
      const row=rows[legacy.length+i];expect(canRetainOpaqueLegacyMenu(row)).toBe(false);
      expect(await service.resolveRulePermissionKeys(String(row.id))).toEqual([permission]);
    }
    // app/wechat/menu has its existing protected special binding, not these aliases.
    const protectedMenu={...base,id:507,apiUrl:"app/wechat/menu"};
    expect(canRetainOpaqueLegacyMenu(protectedMenu)).toBe(false);
  });
  it("validates singular bounded current queries and positive detail identities, not legacy author forms",()=>{
    const valid=[["slot-list",old+"/time",["","?page=1&limit=100&status=1&title="+encodeURIComponent("秒杀"),"?page=101&limit=100&status=all","?title="+encodeURIComponent("😀".repeat(100))]],
      ["activity-list",old,["","?page=1&limit=100&phase=future&status=0&keyword=name","?page=10001&limit=1&phase=invalid","?status=&phase=&keyword="]],
      ["reply-list",chat+"/keyword",["","?page=1&limit=100&type=text&key=general","?page=10000&limit=1&type=voice","?type=&key="]]] as const;
    for(const [kind,path,queries] of valid) for(const query of queries)
      expect(()=>validateLegacySeckillWechatRead(kind,url(path+query)),query).not.toThrow();
    const common=["?page=0","?page=01","?page=1&page=2","?limit=101","?limit=0","?page=102&limit=100","?uid=1","?owner=1"];
    for(const [kind,path] of valid)for(const query of common)
      expect(()=>validateLegacySeckillWechatRead(kind,url(path+query)),query).toThrow(ValidateException);
    for(const query of ["?status=2","?title="+encodeURIComponent("😀".repeat(101)),"?title=x%00y","?title=x%C2%85y","?title=x&title=y","?keyword=x"])
      expect(()=>validateLegacySeckillWechatRead("slot-list",url(old+"/time"+query))).toThrow(ValidateException);
    for(const query of ["?status=-0","?phase=unknown","?keyword="+"x".repeat(101),"?keyword=x%00y","?category_id=1","?title=x"])
      expect(()=>validateLegacySeckillWechatRead("activity-list",url(old+query))).toThrow(ValidateException);
    for(const query of ["?type=video","?type=Text","?key="+"x".repeat(65),"?key=x%00y","?key=x&key=y","?status=1","?page=10001"])
      expect(()=>validateLegacySeckillWechatRead("reply-list",url(chat+"/keyword"+query))).toThrow(ValidateException);
    for(const key of ["subscribe","default"])expect(()=>validateLegacySeckillWechatRead("reserved-reply",url(chat+"/reply?key="+key))).not.toThrow();
    for(const query of ["","?key=","?key=other","?key=%20default","?key=subscribe&key=default","?key=default&uid=1"])
      expect(()=>validateLegacySeckillWechatRead("reserved-reply",url(chat+"/reply"+query))).toThrow(ValidateException);
    for(const [kind,path] of [["slot-detail",old+"/time/create/"],["activity-detail",old+"/"],["reply-detail",chat+"/keyword/"]] as const){
      for(const id of ["1","2147483647"])expect(()=>validateLegacySeckillWechatRead(kind,url(path+id))).not.toThrow();
      for(const id of ["0","01","%31","2147483648","1%0a","1.0",":id","create","1/extra","1?uid=1"])
        expect(()=>validateLegacySeckillWechatRead(kind,url(path+id)),id).toThrow(ValidateException);
    }
  });
  it("actual registered reads delegate exact current DTOs with private no-store and independent role enforcement",async()=>{
    const a={id:7,title:"fixture",start_time:"08:00",end_time:"09:00",pic:"/static/time.png",describe:"slot",status:1,valid:true,revision:"r",pic_preview:"/static/time.png"};
    const b={id:8,name:"fixture",time_ids:[7],products:[{child_id:4,product_id:3,skus:[{price:"12.00",cost:"5.25",stock:6}]}]};
    const reply={id:9,type:"text",data:{content:"general response"},status:1,hide:0,key:"fixture",keys:["fixture"],typeName:"文字消息"};
    const sl=vi.spyOn(AdminSeckillTimeService.prototype,"list").mockResolvedValue({list:[a],count:1,page:1,limit:20});
    const sd=vi.spyOn(AdminSeckillTimeService.prototype,"detail").mockResolvedValue(a);
    const al=vi.spyOn(AdminSeckillActivityService.prototype,"list").mockResolvedValue({list:[b],count:1,page:1,limit:15} as unknown as Awaited<ReturnType<AdminSeckillActivityService["list"]>>);
    const ad=vi.spyOn(AdminSeckillActivityService.prototype,"detail").mockResolvedValue(b as unknown as Awaited<ReturnType<AdminSeckillActivityService["detail"]>>);
    const rr=vi.spyOn(WechatContentService.prototype,"reservedReply").mockResolvedValue({info:reply,ambiguous:false});
    const rl=vi.spyOn(WechatContentService.prototype,"replyList").mockResolvedValue({list:[reply],count:1});
    const rd=vi.spyOn(WechatContentService.prototype,"replyDetail").mockResolvedValue(reply);
    const app=appWithSyntheticActor();
    try{
      const suffix=["?page=1&title=fixture","", "?page=1&phase=active&keyword=fixture","", "?key=default","?page=1&type=text&key=fixture",""];
      for(const [i,[legacy,current,key]] of reads.entries()){
        const path=legacy.replace(":id",String(i===1?7:i===3?8:9))+suffix[i],m=current.replace(":id",String(i===1?7:i===3?8:9))+suffix[i];
        const a=await request(app,path,key),b=await request(app,m,key);
        expect(a.http).toBe(b.http);expect(a.body).toEqual(b.body);expect(a.body.status).toBe(200);expect(a.cache).toBe("private, no-store");
        const denied=await request(app,path,key==="seckill_time.view"?"seckill_activity.manage":"seckill_time.manage");
        expect(denied.body.status).toBe(400011);expect(denied.cache).toContain("no-store");
      }
      expect(sl.mock.calls.map(call=>[...call[0].entries()])).toEqual([[[ "page","1"],["title","fixture"]],[["page","1"],["title","fixture"]]]);
      expect(sd.mock.calls).toEqual([["7"],["7"]]);expect(al).toHaveBeenCalledTimes(2);expect(ad.mock.calls).toEqual([["8"],["8"]]);
      expect(rr.mock.calls).toEqual([["default"],["default"]]);expect(rl.mock.calls).toEqual([[{page:"1",type:"text",key:"fixture"}],[{page:"1",type:"text",key:"fixture"}]]);
      expect(rd.mock.calls).toEqual([["9"],["9"]]);
      for(const [path,key] of [[old+"/time/create/7","seckill_time.view"],[old+"/8","seckill_activity.view"],[chat+"/keyword/9","wechat_content.view"]]){
        const head=await app.request(path,{method:"HEAD",headers:{"x-fixture-permission":key}},{} as Env);
        expect(head.status).toBe(200);expect(head.headers.get("Cache-Control")).toBe("private, no-store");expect(await head.text()).toBe("");
      }
    }finally{vi.restoreAllMocks();}
  });
  it("rejects invalid inputs and withheld operations without ever calling definition or mutating/provider handlers",async()=>{
    const spies=[
      vi.spyOn(AdminSeckillTimeService.prototype,"list"),vi.spyOn(AdminSeckillTimeService.prototype,"detail"),vi.spyOn(AdminSeckillTimeService.prototype,"mutate"),
      vi.spyOn(AdminSeckillActivityService.prototype,"list"),vi.spyOn(AdminSeckillActivityService.prototype,"detail"),vi.spyOn(AdminSeckillActivityService.prototype,"mutate"),
      vi.spyOn(AdminSeckillActivityService.prototype,"options"),vi.spyOn(AdminSeckillActivityService.prototype,"candidates"),vi.spyOn(AdminSeckillActivityService.prototype,"source"),
      vi.spyOn(WechatContentService.prototype,"replyList"),vi.spyOn(WechatContentService.prototype,"reservedReply"),vi.spyOn(WechatContentService.prototype,"replyDetail"),
      vi.spyOn(WechatContentService.prototype,"saveReply"),vi.spyOn(WechatContentService.prototype,"deleteReply"),vi.spyOn(WechatContentService.prototype,"setReplyStatus"),
      vi.spyOn(WechatContentService.prototype,"newsList"),vi.spyOn(WechatContentService.prototype,"newsDetail"),vi.spyOn(globalThis,"fetch"),
    ];
    const app=appWithSyntheticActor();
    try{
      for(const [path,key] of [[old+"/time?status=2","seckill_time.view"],[old+"/time/create/0","seckill_time.view"],[old+"/time/create/%37","seckill_time.view"],
        [old+"?phase=bad","seckill_activity.view"],[old+"/time_list?uid=1","seckill_activity.view"],[old+"/product?uid=1","activity.view"],[old+"/01","seckill_activity.view"],
        [chat+"/reply?key=other","wechat_content.view"],[chat+"/keyword?uid=1","wechat_content.view"],[chat+"/keyword/01","wechat_content.view"]])
        expect((await request(app,path,key)).body.status,path).toBe(400);
      for(const [path] of seckillReads){
        const denied=await request(app,path.replace(":id","8"),path.endsWith("/time_list")?"seckill_time.manage":"seckill_activity.view");
        expect(denied.body).toMatchObject({status:400011,data:null});expect(denied.cache).toContain("no-store");
      }
      for(const [method,template] of writes){
        const path="/adminapi"+template.replace(":id","7").replace(":status","1");
        const viewer=template.includes("/time/")?"seckill_time.view":"seckill_activity.view";
        expect((await request(app,path,viewer,method.toUpperCase())).body.status,path).toBe(400011);
      }
      for(const [path,method,key] of [[old+"/statistics/head/8","POST","seckill_activity.view"],
        [old+"/statistics/people/8","POST","seckill_activity.view"],[old+"/statistics/order/8","POST","seckill_activity.view"],
        [chat+"/card","POST","wechat_member_card.manage"],[chat+"/code_reply/9","POST","wechat_content.manage"]])
        expect((await request(app,path,key,method)).body.status,path).toBe(501);
      for(const [path,method,key] of [[chat+"/keyword/9","POST","wechat_content.view"],[chat+"/keyword/9","DELETE","wechat_content.view"],
        [chat+"/keyword/set_status/9/1","PUT","wechat_content.view"],[chat+"/code_reply/9","GET","wechat_qrcode.manage"],[chat+"/card","GET","wechat_content.manage"],[chat+"/news","GET","wechat_menu.manage"],[chat+"/news/9","GET","wechat_menu.manage"]]){
        const denied=await request(app,path,key,method);
        expect(denied.body,path).toMatchObject({status:400011,data:null});expect(denied.cache).toContain("private, no-store");
      }
      for(const spy of spies)expect(spy).not.toHaveBeenCalled();
    }finally{vi.restoreAllMocks();}
  });
  it("registers only the exact historic reads, local WeChat operations and versioned seckill writes, placing child and time paths before the parent ID",()=>{
    const source=readFileSync("src/routes/adminapi.ts","utf8"),controller=readFileSync("src/controllers/api/v1/AdminSeckillWechatReadCompatibilityController.ts","utf8");
    expect([...source.matchAll(/adminapiRoutes\.(\w+)\("(\/(?:marketing\/seckill(?:\/[^"]*)?|app\/wechat\/(?:reply|keyword|news|card|code_reply)(?:\/[^"]*)?))"/g)].map(m=>[m[1],m[2]])).toEqual([
      ["get","/app/wechat/reply"],["get","/app/wechat/keyword"],["get","/app/wechat/keyword/:id"],
      ["get","/app/wechat/code_reply/:id"],["get","/app/wechat/card"],["get","/app/wechat/news"],["get","/app/wechat/news/:id"],["post","/app/wechat/news"],["delete","/app/wechat/news/:id"],
      ["delete","/app/wechat/keyword/:id"],["put","/app/wechat/keyword/set_status/:id/:status"],["post","/app/wechat/keyword/:id"],
      ["get","/marketing/seckill/time"],["get","/marketing/seckill/time/create/:id"],["get","/marketing/seckill"],
      ...seckillReads.map(([path])=>["get",path.slice("/adminapi".length)]),["get","/marketing/seckill/:id"],...writes,
      ["post","/app/wechat/card"],
    ]);
    for(const target of ["Slot.list(c)","Slot.detail(c)","Activity.list(c)","Activity.detail(c)","Reply.reservedReply(c)","Reply.replyList(c)","Reply.replyDetail(c)"])
      expect(controller).toContain("return "+target);
    for(const target of ["Slot.create","Slot.update","Slot.status","Slot.remove","Activity.options","Activity.products","Activity.product","Activity.create","Activity.update",
      "Reply.saveReply","Reply.newsList","Reply.newsDetail","Reply.messageList","Reply.mediaList","Reply.replyQrUnavailable"])expect(controller).not.toContain(target);
  });
});
