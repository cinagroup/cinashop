import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { expect, it, vi } from "vitest";
import type { AppVariables, Env } from "../src/env";
import { errorHandler } from "../src/middleware/error";
import { adminapiRoutes } from "../src/routes/adminapi";
import { AdminPermissionService } from "../src/services/admin/AdminPermissionService";
import { LegacyOrderCompatibilityService } from "../src/services/order/LegacyOrderCompatibilityService";
import { SupplierAfterSaleService } from "../src/services/supplier/SupplierAfterSaleService";
import { SystemConfigService } from "../src/services/system/SystemConfigService";
import { createToken, md5 } from "../src/utils/jwt";
import { openHostedQrDatabase } from "./qr-pg16-database";

type Body<T> = {status:number;msg:string;data:T|null};
const path = "/adminapi/refund/reason";

it("reads only the bounded fresh stor_reason definition list behind actual refund authority, preserving stored data and all other permissions",async()=>{
  const container=await openHostedQrDatabase(),db=container.db.$client;
  // Existing verified disposable fixture connection only. Auth material for
  // synthetic accounts, claims and signing is generated at runtime.
  const options=db.options,connection=new URL("postgresql://fixture.invalid"),pass=(options as unknown as {pass:unknown}).pass;
  if(typeof pass!=="string"||!pass||options.host.length!==1)throw Error("Unexpected hosted fixture connection");
  connection.hostname=options.host[0];connection.port=String(options.port[0]);connection.username=options.user;connection.password=pass;connection.pathname="/"+options.database;
  const key=randomUUID(),password=randomUUID(),prefix="d302-"+key;
  const env={APP_KEY:key,HYPERDRIVE_ADMIN:{connectionString:connection.toString()}} as Env;
  const app=new Hono<{Bindings:Env;Variables:AppVariables}>();
  app.use("*",async(c,next)=>{c.set("container",container);await next();});app.onError(errorHandler);app.route("/adminapi",adminapiRoutes);
  const base=1_700_000_000+(parseInt(key.slice(0,7),16)%100_000_000);
  const menus:number[]=[],roles:number[]=[],admins:number[]=[],configs:number[]=[];
  const forbidden=[vi.spyOn(SystemConfigService.prototype,"get"),vi.spyOn(LegacyOrderCompatibilityService.prototype,"refundReasons"),
    vi.spyOn(SupplierAfterSaleService.prototype,"reasons"),vi.spyOn(globalThis,"fetch").mockRejectedValue(Error("No external I/O in definition fixture"))];
  async function menu(offset:number,apiUrl:string,method="GET",menuPath="",uniqueAuth="",access=1,deleted=0,type=1) {
    const id=base+offset;await db`INSERT INTO public.system_menus(id,type,auth_type,api_url,methods,access,is_del,menu_path,unique_auth)
      VALUES (${id},${type},${menuPath?1:2},${apiUrl},${method},${access},${deleted},${menuPath},${uniqueAuth})`;
    menus.push(id);return id;
  }
  async function identity(offset:number,rule:string,suffix:string,status=1) {
    const roleId=base+40+offset,adminId=base+70+offset,account=key.replace(/-/g,"").slice(0,20)+"-"+suffix;
    expect(account.length).toBeLessThanOrEqual(32);
    await db`INSERT INTO public.system_role(id,type,relation_id,role_name,rules,level,status)
      VALUES (${roleId},1,0,${"d302-"+suffix},${rule},1,1)`;roles.push(roleId);
    await db`INSERT INTO public.system_admin(id,account,pwd,roles,level,admin_type,status,is_del)
      VALUES (${adminId},${account},${password},${String(roleId)},1,1,${status},0)`;admins.push(adminId);
    return {id:adminId,roleId,token:(await createToken(adminId,"admin",md5(password),key)).token};
  }
  async function config(offset:number,menuName:string,isStore:number,sort:number,value:string) {
    const id=base+100+offset;
    await db`INSERT INTO public.system_config(id,is_store,menu_name,sort,value) VALUES (${id},${isStore},${menuName},${sort},${value})`;
    configs.push(id);return id;
  }
  async function request<T>(url:string,token?:string,method="GET") {
    const r=await app.request(url,{method,headers:token?{Authorization:"Bearer "+token}:{}},env);
    return {http:r.status,cache:r.headers.get("Cache-Control"),body:await r.json<Body<T>>()};
  }
  async function ok(token:string,expected:string[]) {
    const r=await request<string[]>(path,token);
    expect(r.http).toBe(200);expect(r.cache).toBe("private, no-store");expect(r.body.status).toBe(200);expect(r.body.data).toEqual(expected);
  }
  async function rejected(token?:string,url=path,status?:number) {
    const r=await request(url,token);
    expect(r.cache).toBe("private, no-store");expect(r.body.status).not.toBe(200);
    if(status!==undefined)expect(r.body.status).toBe(status);
    expect(r.body.data).toBeNull();
  }
  async function snapshot() {
    return {
      config:await db`SELECT row_to_json(t) AS row FROM public.system_config t WHERE menu_name='stor_reason' OR id=ANY(${db.array(configs)}::int[]) ORDER BY id`,
      menus:await db`SELECT row_to_json(t) AS row FROM public.system_menus t WHERE id=ANY(${db.array(menus)}::int[]) ORDER BY id`,
      roles:await db`SELECT row_to_json(t) AS row FROM public.system_role t WHERE id=ANY(${db.array(roles)}::int[]) ORDER BY id`,
      admins:await db`SELECT row_to_json(t) AS row FROM public.system_admin t WHERE id=ANY(${db.array(admins)}::int[]) ORDER BY id`,
      logs:await db`SELECT count(*)::int AS count FROM public.system_log`,
    };
  }
  try {
    const oldRead=await menu(1,"refund/reason"),oldHead=await menu(2,path,"HEAD"),
      oldList=await menu(3,"refund/list"),oldWrite=await menu(4,"refund/refund/<id>","PUT"),
      oldMixed=await menu(5,"refund/reason","GET,POST"),orderMenu=await menu(6,"order/list"),
      configMenu=await menu(7,"setting/city/list/<parent_id>"),otherExplicit=await menu(8,path,"GET","","order.view"),
      oldPage=await menu(9,"","","/admin/setting/freight/city/list"),unrelatedPage=await menu(10,"","","/admin/marketing/discount/list","marketing-discount-list"),
      blocked=await menu(11,path,"GET","","",0),deleted=await menu(12,path,"GET","","",1,1),otherType=await menu(13,path,"GET","","",1,0,2);
    const viewer=await identity(1,"refund.view","viewer"),manager=await identity(2,"refund.manage","manager"),
      numericView=await identity(3,[oldRead,oldHead,oldList].join(","),"old-v"),numericManage=await identity(4,[oldWrite,oldMixed].join(","),"old-m"),
      order=await identity(5,"order.manage","order"),configuration=await identity(6,"config.manage","config"),
      user=await identity(7,"user.view","user"),system=await identity(8,"system.manage","system"),
      otherMenu=await identity(9,[orderMenu,otherExplicit].join(","),"other"),excluded=await identity(10,[oldPage,blocked,deleted,otherType].join(","),"excluded"),
      disabled=await identity(11,"refund.view","disabled",0);
    const permission=new AdminPermissionService(container);
    const outcomes:Array<[number,string[]]>=[[oldRead,["refund.view"]],[oldHead,["refund.view"]],[oldList,["refund.view"]],
      [oldWrite,["refund.manage","refund.view"]],[oldMixed,["refund.manage","refund.view"]],[orderMenu,["order.view"]],
      [configMenu,["config.view"]],[otherExplicit,["order.view"]],[oldPage,[]],[unrelatedPage,["time_discount.view"]],[blocked,[]],[deleted,[]],[otherType,[]]];
    for(const [id,keys] of outcomes)expect((await permission.resolveRulePermissionKeys(String(id))).sort()).toEqual(keys);
    for(const [who,keys] of [[numericView,["refund.view"]],[numericManage,["refund.manage","refund.view"]],[otherMenu,["order.view"]],[excluded,[]]] as const)
      expect([...await permission.resolveAdminPermissionKeys({level:1,roles:String(who.roleId)})].sort()).toEqual(keys);

    // Leave any baseline config untouched; only synthetic rows are created
    // or updated. Deterministic high-sort/id winner and store/key distractors.
    const baseline=await db`SELECT id FROM public.system_config WHERE is_store=0 AND menu_name='stor_reason' AND sort=2147483647`;
    expect(baseline).toHaveLength(0);
    const beforeConfig=await snapshot();
    if((await db`SELECT id FROM public.system_config WHERE is_store=0 AND menu_name='stor_reason' LIMIT 1`).length===0)await ok(viewer.token,[]);
    const initial=JSON.stringify(" "+prefix+"-甲\r\n "+prefix+"-乙\n\n"+prefix+"-甲 ");
    await config(1,"stor_reason",0,2147483647,"tie older");
    const winner=await config(2,"stor_reason",0,2147483647,initial);
    await config(3,"stor_reason",0,2147483646,"newer lower sort");
    await config(4,"stor_reason",1,2147483647,"other store");
    await config(5,prefix+"-scope",0,2147483647,"other key");
    const expected=[prefix+"-甲",prefix+"-乙",prefix+"-甲"],before=await snapshot();
    for(const token of [viewer.token,manager.token,numericView.token,numericManage.token])await ok(token,expected);
    const wrongType=(await createToken(viewer.id,"api",md5(password),key)).token,wrongClaim=(await createToken(viewer.id,"admin",md5(randomUUID()),key)).token;
    for(const token of [undefined,order.token,configuration.token,user.token,system.token,otherMenu.token,excluded.token,disabled.token,wrongType,wrongClaim])await rejected(token);
    for(const bad of ["?key=stor_reason","?is_store=1","?uid=17","?page=1","?&"])await rejected(viewer.token,path+bad,400);
    for(const verb of ["POST","PUT","PATCH","DELETE"])expect((await request(path,manager.token,verb)).body.status).toBe(501);
    expect((await request("/adminapi/file/category/17",manager.token)).body.status).toBe(501);
    const head=await app.request(path,{method:"HEAD",headers:{Authorization:"Bearer "+viewer.token}},env);
    expect(head.status).toBe(200);expect(head.headers.get("Cache-Control")).toBe("private, no-store");expect(await head.text()).toBe("");
    expect(await snapshot()).toEqual(before);

    // A fresh DB winner is observed without a cache or a write. Each rejected
    // malformed/oversize value is retained as-is in the disposable fixture.
    const exact=Array.from({length:25},(_,i)=>"x".repeat(i===0?200:199));
    await db`UPDATE public.system_config SET value=${exact.join("\n")} WHERE id=${winner}`;
    let stable=await snapshot();await ok(viewer.token,exact);expect(await snapshot()).toEqual(stable);
    const exactLines=Array.from({length:100},(_,i)=>String(i));
    await db`UPDATE public.system_config SET value=${exactLines.join("\n")} WHERE id=${winner}`;
    stable=await snapshot();await ok(viewer.token,exactLines);expect(await snapshot()).toEqual(stable);
    for(const malformed of ["甲\r乙",JSON.stringify("甲\r乙"),"x".repeat(201),Array.from({length:101},(_,i)=>String(i)).join("\n"),"😀".repeat(2501)]) {
      await db`UPDATE public.system_config SET value=${malformed} WHERE id=${winner}`;
      stable=await snapshot();await rejected(viewer.token,path,400);expect(await snapshot()).toEqual(stable);
    }
    await db`DELETE FROM public.system_config WHERE id=ANY(${db.array(configs)}::int[])`;
    expect(await snapshot()).toEqual(beforeConfig);
    for(const spy of forbidden)expect(spy).not.toHaveBeenCalled();
  } finally {
    try {
      if(configs.length)await db`DELETE FROM public.system_config WHERE id=ANY(${db.array(configs)}::int[])`;
      if(admins.length)await db`DELETE FROM public.system_admin WHERE id=ANY(${db.array(admins)}::int[])`;
      if(roles.length)await db`DELETE FROM public.system_role WHERE id=ANY(${db.array(roles)}::int[])`;
      if(menus.length)await db`DELETE FROM public.system_menus WHERE id=ANY(${db.array(menus)}::int[])`;
    } finally {for(const spy of forbidden)spy.mockRestore();await db.end({timeout:5});}
  }
},120_000);
