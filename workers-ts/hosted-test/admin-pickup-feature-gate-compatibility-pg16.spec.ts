import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { expect,it,vi } from "vitest";
import type { AppVariables,Env } from "../src/env";
import { errorHandler } from "../src/middleware/error";
import { adminapiRoutes } from "../src/routes/adminapi";
import { AdminPermissionService } from "../src/services/admin/AdminPermissionService";
import { V2PublicCompatibilityService } from "../src/services/content/V2PublicCompatibilityService";
import * as pickup from "../src/services/order/CheckoutPickupPolicy";
import { SystemConfigService } from "../src/services/system/SystemConfigService";
import { createToken,md5 } from "../src/utils/jwt";
import { openHostedQrDatabase } from "./qr-pg16-database";

type Body<T>={status:number;msg:string;data:T|null};
const path="/adminapi/diy/get_store_status";

it("reads only the fresh fixed public pickup feature flags under actual dise authority, preserving every observed fixture row",async()=>{
  const container=await openHostedQrDatabase(),db=container.db.$client;
  // Reuse only the verified disposable DB fixture connection. Generate all
  // synthetic account and claim signing material at runtime.
  const options=db.options,connection=new URL("postgresql://fixture.invalid"),pass=(options as unknown as {pass:unknown}).pass;
  if(typeof pass!=="string"||!pass||options.host.length!==1)throw Error("Unexpected hosted fixture connection");
  connection.hostname=options.host[0];connection.port=String(options.port[0]);connection.username=options.user;connection.password=pass;connection.pathname="/"+options.database;
  const key=randomUUID(),password=randomUUID(),prefix="d303-"+key;
  const env={APP_KEY:key,HYPERDRIVE_ADMIN:{connectionString:connection.toString()}} as Env;
  const app=new Hono<{Bindings:Env;Variables:AppVariables}>();app.use("*",async(c,next)=>{c.set("container",container);await next();});app.onError(errorHandler);app.route("/adminapi",adminapiRoutes);
  const base=1_700_000_000+(parseInt(key.slice(0,7),16)%100_000_000),menus:number[]=[],roles:number[]=[],admins:number[]=[],configs:number[]=[];
  const publicStatus=vi.spyOn(V2PublicCompatibilityService.prototype,"storeStatus");
  const forbidden=[vi.spyOn(pickup,"readCheckoutPickupPolicy"),vi.spyOn(pickup,"lockCheckoutPickupStore"),vi.spyOn(SystemConfigService.prototype,"get"),
    vi.spyOn(SystemConfigService.prototype,"getMany"),vi.spyOn(globalThis,"fetch").mockRejectedValue(Error("No external I/O in pickup feature fixture"))];
  async function menu(offset:number,apiUrl:string,method="GET",menuPath="",uniqueAuth="",access=1,deleted=0,type=1){
    const id=base+offset;await db`INSERT INTO public.system_menus(id,type,auth_type,api_url,methods,access,is_del,menu_path,unique_auth)
      VALUES (${id},${type},${menuPath?1:2},${apiUrl},${method},${access},${deleted},${menuPath},${uniqueAuth})`;
    menus.push(id);return id;
  }
  async function identity(offset:number,rule:string,suffix:string,status=1){
    const roleId=base+40+offset,adminId=base+70+offset,account=key.replace(/-/g,"").slice(0,20)+"-"+suffix;
    expect(account.length).toBeLessThanOrEqual(32);
    await db`INSERT INTO public.system_role(id,type,relation_id,role_name,rules,level,status)
      VALUES (${roleId},1,0,${"d303-"+suffix},${rule},1,1)`;roles.push(roleId);
    await db`INSERT INTO public.system_admin(id,account,pwd,roles,level,admin_type,status,is_del)
      VALUES (${adminId},${account},${password},${String(roleId)},1,1,${status},0)`;admins.push(adminId);
    return {id:adminId,roleId,token:(await createToken(adminId,"admin",md5(password),key)).token};
  }
  async function config(offset:number,menuName:string,isStore:number,sort:number,value:string,status=0){
    const id=base+100+offset;await db`INSERT INTO public.system_config(id,is_store,menu_name,sort,value,status) VALUES (${id},${isStore},${menuName},${sort},${value},${status})`;
    configs.push(id);return id;
  }
  async function request<T>(url:string,token?:string,method="GET"){
    const r=await app.request(url,{method,headers:token?{Authorization:"Bearer "+token}:{}},env);return {http:r.status,cache:r.headers.get("Cache-Control"),body:await r.json<Body<T>>()};
  }
  async function ok(token:string,expected:0|1){
    const r=await request<{store_status:0|1}>(path,token);expect(r.http).toBe(200);expect(r.cache).toBe("private, no-store");
    expect(r.body.status).toBe(200);expect(r.body.data).toEqual({store_status:expected});
  }
  async function same(token:string,expected:0|1){
    const current=await new V2PublicCompatibilityService(container,env).storeStatus();expect(current).toEqual({store_status:expected});publicStatus.mockClear();
    await ok(token,expected);expect(publicStatus).not.toHaveBeenCalled();
  }
  async function reject(token?:string,url=path,status?:number){
    const r=await request(url,token);expect(r.cache).toBe("private, no-store");expect(r.body.status).not.toBe(200);
    if(status!==undefined)expect(r.body.status).toBe(status);expect(r.body.data).toBeNull();
  }
  async function snapshot(){
    return {
      config:await db`SELECT row_to_json(t) AS row FROM public.system_config t WHERE menu_name IN ('store_func_status','store_self_mention') OR id=ANY(${db.array(configs)}::int[]) ORDER BY id`,
      menus:await db`SELECT row_to_json(t) AS row FROM public.system_menus t WHERE id=ANY(${db.array(menus)}::int[]) ORDER BY id`,
      roles:await db`SELECT row_to_json(t) AS row FROM public.system_role t WHERE id=ANY(${db.array(roles)}::int[]) ORDER BY id`,
      admins:await db`SELECT md5(row_to_json(t)::text) AS row FROM public.system_admin t WHERE id=ANY(${db.array(admins)}::int[]) ORDER BY id`,
      logs:await db`SELECT count(*)::int AS count FROM public.system_log`,
    };
  }
  try{
    const oldRead=await menu(1,"diy/get_store_status"),oldHead=await menu(2,path,"HEAD"),oldCategory=await menu(3,"diy/get_page_category"),
      oldWrite=await menu(4,"diy/get_store_status","POST"),oldMixed=await menu(5,"diy/get_page_link/<id>","GET,PUT"),
      themeMenu=await menu(6,"setting/theme-style"),configMenu=await menu(7,"setting/city/list/<parent_id>"),otherExplicit=await menu(8,path,"GET","","store.view"),
      oldPage=await menu(9,"","","/admin/setting/freight/city/list"),unrelatedPage=await menu(10,"","","/admin/marketing/discount/list","marketing-discount-list"),
      blocked=await menu(11,path,"GET","","",0),deleted=await menu(12,path,"GET","","",1,1),otherType=await menu(13,path,"GET","","",1,0,2);
    const viewer=await identity(1,"dise.view","viewer"),manager=await identity(2,"dise.manage","manager"),
      oldNumeric=await identity(3,[oldRead,oldHead,oldCategory].join(","),"old-v"),oldMixedNumeric=await identity(4,[oldWrite,oldMixed].join(","),"old-m"),
      configAdmin=await identity(5,"config.manage","config"),theme=await identity(6,"theme_settings.manage","theme"),shipping=await identity(7,"shipping_settings.manage","shipping"),
      store=await identity(8,"store.manage","store"),order=await identity(9,"order.manage","order"),product=await identity(10,"product.view","product"),
      otherMenu=await identity(11,String(otherExplicit),"other"),excluded=await identity(12,[oldPage,themeMenu,blocked,deleted,otherType].join(","),"excluded"),
      disabled=await identity(13,"dise.view","disabled",0);
    const permission=new AdminPermissionService(container),outcomes:Array<[number,string[]]>=[[oldRead,["dise.view"]],[oldHead,["dise.view"]],[oldCategory,["dise.view"]],
      [oldWrite,["dise.manage","dise.view"]],[oldMixed,["dise.manage","dise.view"]],[themeMenu,[]],[configMenu,["config.view"]],[otherExplicit,["store.view"]],
      [oldPage,[]],[unrelatedPage,["time_discount.view"]],[blocked,[]],[deleted,[]],[otherType,[]]];
    for(const [id,keys] of outcomes)expect((await permission.resolveRulePermissionKeys(String(id))).sort()).toEqual(keys);
    for(const [who,keys] of [[oldNumeric,["dise.view"]],[oldMixedNumeric,["dise.manage","dise.view"]],[otherMenu,["store.view"]],[excluded,[]]] as const)
      expect([...await permission.resolveAdminPermissionKeys({level:1,roles:String(who.roleId)})].sort()).toEqual(keys);

    // No existing global definition row is modified. The synthetic hidden
    // winners sort first; other-store and other-key distractors must not
    // change the two public flags. No actual system_store fixture is read.
    const baseline=await db`SELECT menu_name FROM public.system_config WHERE is_store=0 AND menu_name IN ('store_func_status','store_self_mention')`;
    expect(await db`SELECT id FROM public.system_config WHERE is_store=0 AND menu_name IN ('store_func_status','store_self_mention') AND sort=2147483647`).toHaveLength(0);
    const beforeConfig=await snapshot();
    if(!baseline.some(r=>r.menu_name==="store_self_mention")){
      // Existing func value might be malformed; only test both missing in
      // this baseline. The portable exact helper test covers each missing flag.
      if(!baseline.length)await same(viewer.token,0);
    }
    const funcOlder=await config(1,"store_func_status",0,2147483647,"0",1),funcWinner=await config(2,"store_func_status",0,2147483647,'"1"');
    const funcLower=await config(3,"store_func_status",0,2147483646,"0",1);
    const selfOlder=await config(4,"store_self_mention",0,2147483647,"0",1),selfWinner=await config(5,"store_self_mention",0,2147483647,'"1"');
    const selfLower=await config(6,"store_self_mention",0,2147483646,"0",1);
    await config(7,"store_func_status",1,2147483647,"0",1);await config(8,"store_self_mention",1,2147483647,"0",1);
    await config(9,prefix+"-other",0,2147483647,"0",1);
    const before=await snapshot();for(const token of [viewer.token,manager.token,oldNumeric.token,oldMixedNumeric.token])await same(token,1);
    const wrongType=(await createToken(viewer.id,"api",md5(password),key)).token,wrongClaim=(await createToken(viewer.id,"admin",md5(randomUUID()),key)).token;
    for(const token of [undefined,configAdmin.token,theme.token,shipping.token,store.token,order.token,product.token,otherMenu.token,excluded.token,disabled.token,wrongType,wrongClaim])await reject(token);
    for(const bad of ["?is_store=1","?store_id=17","?uid=17","?key=store_self_mention","?&"])await reject(viewer.token,path+bad,400);
    for(const method of ["POST","PUT","PATCH","DELETE"])expect((await request(path,manager.token,method)).body.status).toBe(501);
    expect((await request(path+"/17",manager.token)).body.status).toBe(501);
    await reject(manager.token,"/adminapi/file/category/17",400011);
    for(const alias of ["/adminapi/diy/get_color_change/color_change","/adminapi/diy/get_suspended_window"])
      for(const token of [manager.token,oldMixedNumeric.token])await reject(token,alias,400011);
    const head=await app.request(path,{method:"HEAD",headers:{Authorization:"Bearer "+viewer.token}},env);expect(head.status).toBe(200);
    expect(head.headers.get("Cache-Control")).toBe("private, no-store");expect(await head.text()).toBe("");expect(await snapshot()).toEqual(before);

    for(const [func,self,expected] of [["0","1",0],["1","0",0],["","1",0],["1","",0],['"1"','"0"',0],[" 1 ",'"1"',1]] as const){
      await db`UPDATE public.system_config SET value=${func} WHERE id=${funcWinner}`;await db`UPDATE public.system_config SET value=${self} WHERE id=${selfWinner}`;
      const stable=await snapshot();await same(viewer.token,expected);expect(await snapshot()).toEqual(stable);
    }
    for(const [func,self] of [["invalid","0"],["0","invalid"],["2","1"],["1","true"],["0",'"2"']] as const){
      await db`UPDATE public.system_config SET value=${func} WHERE id=${funcWinner}`;await db`UPDATE public.system_config SET value=${self} WHERE id=${selfWinner}`;
      const stable=await snapshot();await reject(viewer.token,path,400);expect(await snapshot()).toEqual(stable);
    }
    await db`UPDATE public.system_config SET value='1' WHERE id IN (${funcWinner},${selfWinner})`;
    // Where the original disposable fixture had missing flags, remove only
    // our rows and test the exact pre-existing missing defaults as well.
    if(!baseline.some(r=>r.menu_name==="store_func_status")){
      await db`DELETE FROM public.system_config WHERE id IN (${funcOlder},${funcWinner},${funcLower})`;
      const stable=await snapshot();await same(viewer.token,1);expect(await snapshot()).toEqual(stable);
    }
    if(!baseline.some(r=>r.menu_name==="store_self_mention")){
      await db`DELETE FROM public.system_config WHERE id IN (${selfOlder},${selfWinner},${selfLower})`;
      const stable=await snapshot();await same(viewer.token,0);expect(await snapshot()).toEqual(stable);
    }
    await db`DELETE FROM public.system_config WHERE id=ANY(${db.array(configs)}::int[])`;
    expect(await snapshot()).toEqual(beforeConfig);expect(publicStatus).not.toHaveBeenCalled();for(const spy of forbidden)expect(spy).not.toHaveBeenCalled();
  }finally{
    try{
      if(configs.length)await db`DELETE FROM public.system_config WHERE id=ANY(${db.array(configs)}::int[])`;
      if(admins.length)await db`DELETE FROM public.system_admin WHERE id=ANY(${db.array(admins)}::int[])`;
      if(roles.length)await db`DELETE FROM public.system_role WHERE id=ANY(${db.array(roles)}::int[])`;
      if(menus.length)await db`DELETE FROM public.system_menus WHERE id=ANY(${db.array(menus)}::int[])`;
    }finally{publicStatus.mockRestore();for(const spy of forbidden)spy.mockRestore();await db.end({timeout:5});}
  }
},120_000);
