import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { expect, it, vi } from "vitest";
import type { AppVariables, Env } from "../src/env";
import { errorHandler } from "../src/middleware/error";
import { adminapiRoutes } from "../src/routes/adminapi";
import { AdminPermissionService } from "../src/services/admin/AdminPermissionService";
import type { GeographicDefinition } from "../src/services/admin/AdminLegacyGeographicDefinitionService";
import { PublicLocationStoreService } from "../src/services/system/PublicLocationStoreService";
import { AdminStoreSupportService } from "../src/services/admin/AdminStoreSupportService";
import { SupplierShippingTemplateService } from "../src/services/supplier/SupplierShippingTemplateService";
import { createToken, md5 } from "../src/utils/jwt";
import { openHostedQrDatabase } from "./qr-pg16-database";

type Body<T>={status:number;msg:string;data:T|null};
const path="/adminapi/setting/city/list/";
it("reads the exact bounded city_area definition projection under live config authority, rejects corrupt or oversize scope, and preserves persisted state",async()=>{
  const container=await openHostedQrDatabase(),db=container.db.$client;
  // Reuse the verified disposable fixture connection. Synthetic admin
  // password, JWT signing material and invalid claims are runtime-only.
  const options=db.options, connection=new URL("postgresql://fixture.invalid"), pass=(options as unknown as {pass:unknown}).pass;
  if(typeof pass!=="string"||!pass||options.host.length!==1)throw Error("Unexpected hosted fixture connection");
  connection.hostname=options.host[0];connection.port=String(options.port[0]);connection.username=options.user;connection.password=pass;connection.pathname="/"+options.database;
  const key=randomUUID(),password=randomUUID(),prefix="d301-"+key;
  const env={APP_KEY:key,HYPERDRIVE_ADMIN:{connectionString:connection.toString()}} as Env;
  const app=new Hono<{Bindings:Env;Variables:AppVariables}>();
  app.use("*",async(c,next)=>{c.set("container",container);await next();});app.onError(errorHandler);app.route("/adminapi",adminapiRoutes);
  const base=1_700_000_000+(parseInt(key.slice(0,7),16)%100_000_000);
  const menus:number[]=[],roles:number[]=[],admins:number[]=[],regions:number[]=[];
  const publicCity=vi.spyOn(PublicLocationStoreService.prototype,"city");
  const forbidden=[vi.spyOn(PublicLocationStoreService.prototype,"cityList"),vi.spyOn(AdminStoreSupportService.prototype,"regions"),
    vi.spyOn(SupplierShippingTemplateService.prototype,"cityList"),vi.spyOn(globalThis,"fetch").mockRejectedValue(Error("External I/O is not allowed in this geographic fixture"))];
  async function menu(offset:number,apiUrl:string,method="GET",menuPath="",uniqueAuth="",access=1,deleted=0,type=1){
    const id=base+offset;await db`INSERT INTO public.system_menus(id,type,auth_type,api_url,methods,access,is_del,menu_path,unique_auth)
      VALUES (${id},${type},${menuPath?1:2},${apiUrl},${method},${access},${deleted},${menuPath},${uniqueAuth})`;
    menus.push(id);return id;
  }
  async function identity(offset:number,rule:string,suffix:string,status=1){
    const roleId=base+40+offset,adminId=base+70+offset,account=key.replace(/-/g,"").slice(0,20)+"-"+suffix;
    expect(account.length).toBeLessThanOrEqual(32);
    await db`INSERT INTO public.system_role(id,type,relation_id,role_name,rules,level,status)
      VALUES (${roleId},1,0,${"d301-"+suffix},${rule},1,1)`;roles.push(roleId);
    await db`INSERT INTO public.system_admin(id,account,pwd,roles,level,admin_type,status,is_del)
      VALUES (${adminId},${account},${password},${String(roleId)},1,1,${status},0)`;admins.push(adminId);
    return {id:adminId,roleId,token:(await createToken(adminId,"admin",md5(password),key)).token};
  }
  async function region(offset:number,name:string,level:number,pid:number,pathName="/"){
    const id=base+100+offset;
    await db`INSERT INTO public.city_area(id,name,level,parent_id,path,type,code,snum,create_time)
      VALUES (${id},${name},${level},${pid},${pathName},'fixture',${prefix+"-code"},${-offset},1700000000)`;
    regions.push(id);return id;
  }
  async function request<T>(url:string,token?:string,method="GET"){
    const r=await app.request(url,{method,headers:token?{Authorization:"Bearer "+token}:{}},env);
    return {http:r.status,cache:r.headers.get("Cache-Control"),body:await r.json<Body<T>>()};
  }
  async function ok(pid:number,token:string){
    const r=await request<GeographicDefinition[]>(path+pid,token);
    expect(r.http).toBe(200);expect(r.cache).toBe("private, no-store");expect(r.body.status,String(pid)).toBe(200);
    return r.body.data!;
  }
  async function same(pid:number,token:string){
    const expected=await new PublicLocationStoreService(container,env).city(String(pid));
    publicCity.mockClear();
    const r=await ok(pid,token);
    expect(r).toEqual(expected);expect(publicCity).not.toHaveBeenCalled();return r;
  }
  async function reject(pid:number,token:string,status=400){
    const r=await request(path+pid,token);
    expect(r.cache).toBe("private, no-store");expect(r.body.status,String(pid)).toBe(status);expect(r.body.data).toBeNull();
  }
  async function snapshot(){
    return {
      regions:await db`SELECT row_to_json(t) AS row FROM public.city_area t ORDER BY id`,
      menus:await db`SELECT row_to_json(t) AS row FROM public.system_menus t WHERE id=ANY(${db.array(menus)}::int[]) ORDER BY id`,
      roles:await db`SELECT row_to_json(t) AS row FROM public.system_role t WHERE id=ANY(${db.array(roles)}::int[]) ORDER BY id`,
      admins:await db`SELECT row_to_json(t) AS row FROM public.system_admin t WHERE id=ANY(${db.array(admins)}::int[]) ORDER BY id`,
      logs:await db`SELECT count(*)::int AS count FROM public.system_log`,
    };
  }
  try{
    const oldRead=await menu(1,"setting/city/list/<parent_id>"),oldHead=await menu(2,path+"0","HEAD"),
      oldMixed=await menu(3,"/api/admin/setting/city/list/7","GET,PUT"),oldAdd=await menu(4,"setting/city/add/<parent_id>"),
      oldEdit=await menu(5,"setting/city/<id>/edit"),oldSave=await menu(6,"setting/city/save","POST"),
      oldDelete=await menu(7,"setting/city/del/<city_id>","DELETE"),oldCache=await menu(8,"setting/city/clean_cache"),
      bare=await menu(9,"city"),bareAbsolute=await menu(10,"/adminapi/city"),
      oldPage=await menu(11,"","","/admin/setting/freight/city/list"),
      explicitOther=await menu(12,path+"0","GET","","shipping.view"),
      modernShipping=await menu(13,"shipping_template/city_list"),modernUser=await menu(14,"user/filter_regions"),
      unrelatedPage=await menu(15,"","","/admin/marketing/discount/list","marketing-discount-list"),
      blocked=await menu(16,path+"0","GET","","",0),deleted=await menu(17,path+"0","GET","","",1,1),
      otherType=await menu(18,path+"0","GET","","",1,0,2);
    const viewer=await identity(1,"config.view","viewer"),manager=await identity(2,"config.manage","manager"),
      oldNumeric=await identity(3,[oldRead,oldHead].join(","),"old-view"),
      oldMixedNumeric=await identity(4,[oldMixed,oldSave,oldCache].join(","),"old-mgr"),
      bareOnly=await identity(5,[bare,bareAbsolute].join(","),"bare"),
      oldPageOnly=await identity(6,String(oldPage),"page"),
      userViewer=await identity(7,"user.view","user"),shipping=await identity(8,"shipping.manage","shipping"),
      store=await identity(9,"store.manage","store"),delivery=await identity(10,"city_delivery_settings.manage","delivery"),
      otherMenu=await identity(11,String(explicitOther),"other"),
      disabled=await identity(12,"config.view","disabled",0);
    const permission=new AdminPermissionService(container);
    const results:Array<[number,string[]]>=[[oldRead,["config.view"]],[oldHead,["config.view"]],[oldMixed,["config.manage","config.view"]],
      [oldAdd,["config.view"]],[oldEdit,["config.view"]],[oldSave,["config.manage","config.view"]],[oldDelete,["config.manage","config.view"]],
      [oldCache,["config.view"]],[bare,[]],[bareAbsolute,[]],[oldPage,[]],[explicitOther,["shipping.view"]],
      [modernShipping,["shipping.view"]],[modernUser,["user.view"]],[unrelatedPage,["time_discount.view"]],
      [blocked,[]],[deleted,[]],[otherType,[]]];
    for(const [id,keys] of results)expect((await permission.resolveRulePermissionKeys(String(id))).sort()).toEqual(keys);
    for(const [who,keys] of [[oldNumeric,["config.view"]],[oldMixedNumeric,["config.manage","config.view"]],
      [bareOnly,[]],[oldPageOnly,[]],[otherMenu,["shipping.view"]]] as const)
      expect([...await permission.resolveAdminPermissionKeys({level:1,roles:String(who.roleId)})].sort()).toEqual(keys);

    const p=await region(1,"  "+prefix+"-省\u0001 ",1,0),p2=await region(2,prefix+"-省二",1,0),
      c=await region(3,prefix+"-市",2,p,"/"+p+"/"),c2=await region(4,prefix+"-市二",2,p,"/"+p+"/"),
      area=await region(5,prefix+"-区",3,c,`/${p}/${c}/`),
      street=await region(6,prefix+"-街",4,area,`/${p}/${c}/${area}/`);
    const before=await snapshot();
    for(const token of [viewer.token,manager.token,oldNumeric.token,oldMixedNumeric.token]){
      const top=await same(0,token),own=top.filter(row=>[p,p2].includes(row.id));
      expect(own).toEqual([
        {value:p,id:p,label:prefix+"-省",pid:0,level:1,parent_name:"中国",children:[],loading:false,_loading:false},
        {value:p2,id:p2,label:prefix+"-省二",pid:0,level:1,parent_name:"中国"},
      ]);
      const common=await request("/adminapi/city?pid=0",token);
      expect(common.cache).toBe("private, no-store");
      expect(common.body).toEqual({status:200,msg:expect.any(String),data:top.map(row=>({...row,name:row.label}))});
      const cities=await same(p,token);
      expect(cities).toEqual([
        {value:c,id:c,label:prefix+"-市",pid:p,level:2,parent_name:prefix+"-省",children:[],loading:false,_loading:false},
        {value:c2,id:c2,label:prefix+"-市二",pid:p,level:2,parent_name:prefix+"-省"},
      ]);
      expect((await same(c,token)).map(row=>[row.id,row.level,row.parent_name])).toEqual([[area,3,prefix+"-市"]]);
      expect(await same(area,token)).toEqual([{value:street,id:street,pid:area,level:4,label:prefix+"-街",parent_name:prefix+"-区"}]);
      expect(await same(street,token)).toEqual([]);expect(await same(p2,token)).toEqual([]);
    }
    const wrongType=(await createToken(viewer.id,"api",md5(password),key)).token,wrongClaim=(await createToken(viewer.id,"admin",md5(randomUUID()),key)).token;
    for(const token of [undefined,bareOnly.token,oldPageOnly.token,userViewer.token,shipping.token,store.token,delivery.token,otherMenu.token,disabled.token,wrongType,wrongClaim]){
      const common=await request("/adminapi/city?pid="+p,token);
      expect(common.cache).toBe("private, no-store");expect(common.body.status).not.toBe(200);expect(common.body.data).toBeNull();
      const r=await request(path+p,token);
      expect(r.cache).toBe("private, no-store");expect(r.body.status).not.toBe(200);expect(r.body.data).toBeNull();
    }
    for(const bad of ["01","-1","%31","2147483648","0?pid=1","0?parent_id=0","0?uid=1","0?author=1","0?&"]){
      const r=await request(path+bad,viewer.token);expect(r.cache).toBe("private, no-store");
      expect(r.body.status,bad).toBe(400);expect(r.body.data).toBeNull();
    }
    for(const [method,url] of [["GET","/adminapi/setting/city/add/0"],["GET","/adminapi/setting/city/"+p+"/edit"],
      ["POST","/adminapi/setting/city/save"],["DELETE","/adminapi/setting/city/del/"+p]])
      expect(await request(url,manager.token,method),url).toMatchObject({cache:"private, no-store",body:{status:400011,data:null}});
    const purge="/adminapi/setting/city/clean_cache";
    expect(await request(purge,manager.token)).toMatchObject({cache:"private, no-store",body:{status:400,data:null}});
    for(const token of [manager.token,oldMixedNumeric.token]){
      const id=randomUUID();
      const denied=await app.request(purge,{headers:{Authorization:"Bearer "+token,"Idempotency-Key":id,
        "X-Admin-Confirmed":"clear-city-cache:"+id}},env);
      expect(denied.headers.get("Cache-Control")).toBe("private, no-store");
      expect(await denied.json()).toMatchObject({status:400011,data:null});
    }
    for(const [method,url] of [["POST",path+p],["PUT",path+p],["DELETE",path+p],["PATCH",path+p]])
      expect((await request(url,manager.token,method)).body.status,url).toBe(501);
    const head=await app.request(path+p,{method:"HEAD",headers:{Authorization:"Bearer "+viewer.token}},env);
    expect(head.status).toBe(200);expect(head.headers.get("Cache-Control")).toBe("private, no-store");expect(await head.text()).toBe("");
    expect(publicCity).not.toHaveBeenCalled();expect(await snapshot()).toEqual(before);

    // A positive nonexistent parent must not be silently returned as a
    // valid empty child directory. Broken ancestor and grouped relationships
    // also fail before any misleading expandable DTO is emitted.
    await reject(base+990,viewer.token,404);
    const orphan=await region(10,prefix+"-orphan",2,base+991),cyclic=await region(11,prefix+"-cycle",2,base+111),
      malformed=await region(12," \u0001 ",2,p);
    await reject(orphan,viewer.token);await reject(cyclic,viewer.token);await reject(malformed,viewer.token);
    await reject(p,viewer.token);
    await db`DELETE FROM public.city_area WHERE id=ANY(${db.array([orphan,cyclic,malformed])}::int[])`;
    const duplicate=await region(13," "+prefix+"-市 ",2,p);
    await reject(p,viewer.token);await db`DELETE FROM public.city_area WHERE id=${duplicate}`;
    const wrongChild=await region(14,prefix+"-wrong-grandchild",4,c);
    await reject(p,viewer.token);await db`DELETE FROM public.city_area WHERE id=${wrongChild}`;

    // Exactly 1000 admitted children and one overflow. Use a single valid
    // isolated province so no baseline regions are erased or altered.
    const capProvince=await region(15,prefix+"-cap",1,0);
    const inserted=await db`INSERT INTO public.city_area(id,name,level,parent_id,path)
      SELECT ${base+300}+n,${prefix}||'-cap-'||n,2,${capProvince},${"/"+capProvince+"/"}
      FROM generate_series(1,1000) n RETURNING id`;
    const capIds=inserted.map(row=>row.id as number);regions.push(...capIds);
    const exactly=await same(capProvince,viewer.token);expect(exactly.length).toBe(1000);
    expect(exactly[0].id).toBe(base+301);expect(exactly.at(-1)!.id).toBe(base+1300);
    const overflow=base+1301;
    await db`INSERT INTO public.city_area(id,name,level,parent_id,path) VALUES (${overflow},${prefix+"-overflow"},2,${capProvince},${"/"+capProvince+"/"})`;regions.push(overflow);
    await reject(capProvince,viewer.token);
    await db`DELETE FROM public.city_area WHERE id=ANY(${db.array([...capIds,overflow,capProvince])}::int[])`;
    expect(await snapshot()).toEqual(before);expect(publicCity).not.toHaveBeenCalled();
    for(const spy of forbidden)expect(spy).not.toHaveBeenCalled();
  }finally{
    try{
      if(regions.length)await db`DELETE FROM public.city_area WHERE id=ANY(${db.array(regions)}::int[])`;
      if(admins.length)await db`DELETE FROM public.system_admin WHERE id=ANY(${db.array(admins)}::int[])`;
      if(roles.length)await db`DELETE FROM public.system_role WHERE id=ANY(${db.array(roles)}::int[])`;
      if(menus.length)await db`DELETE FROM public.system_menus WHERE id=ANY(${db.array(menus)}::int[])`;
    }finally{publicCity.mockRestore();for(const spy of forbidden)spy.mockRestore();await db.end({timeout:5});}
  }
},120_000);
