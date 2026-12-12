import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { AppVariables, Env } from "../src/env";
import { errorHandler } from "../src/middleware/error";
import { adminapiRoutes } from "../src/routes/adminapi";
import { AdminPermissionService } from "../src/services/admin/AdminPermissionService";
import { createToken, md5 } from "../src/utils/jwt";
import * as WriteService from "../src/services/admin/AdminShippingTemplateService";
import * as LifecycleService from "../src/services/product/ShippingTemplateLifecycleService";
import { openHostedQrDatabase } from "./qr-pg16-database";

let container: Awaited<ReturnType<typeof openHostedQrDatabase>>;
beforeAll(async()=>{container=await openHostedQrDatabase();});
afterAll(async()=>{vi.restoreAllMocks();await container?.db.$client.end({timeout:5});});

type List = {list:{id:number;ownerType:number;relationId:number;name:string;sort:number}[];
  regions:{id:number;templateId:number;regionId:number;firstPrice:string}[];count:number;limit:number;nextCursor:string|null};
type Detail = {revision:string;formData:{id:number;name:string;type:number;status:number;sort:number;appoint:number;no_delivery:number};
  region_info:Record<string,unknown>[];appoint_info:Record<string,unknown>[];no_delivery_info:Record<string,unknown>[]};
type City = {id:number;city_id:number;parent_id:number;name:string;is_show:number;children:Omit<City,"children">[]};
type Body<T>={status:number;msg:string;data:T|null};

it("uses actual Admin shipping permission and PG16 definition reads for exactly three bounded legacy aliases, preserving cursor DTO and persisted rows",async()=>{
  const db=container.db.$client,key=randomUUID(),password="shipping-read-fixture";
  const env={APP_KEY:key,HYPERDRIVE_ADMIN:{connectionString:"postgresql://qr_fixture:qr_fixture@127.0.0.1:5432/cinashop_qr_hosted"}} as Env;
  const app=new Hono<{Bindings:Env;Variables:AppVariables}>();
  app.use("*",async(c,next)=>{c.set("container",container);await next();});app.onError(errorHandler);app.route("/adminapi",adminapiRoutes);
  const network=vi.spyOn(globalThis,"fetch").mockRejectedValue(Error("No external I/O for synthetic shipping definition reads"));
  const save=vi.spyOn(WriteService,"saveAdminShippingTemplate"),remove=vi.spyOn(LifecycleService,"retireShippingTemplate");
  const base=1_700_000_000+(parseInt(key.slice(0,7),16)%100_000_000);
  const templates:number[]=[],cities:number[]=[],menus:number[]=[],roles:number[]=[],admins:number[]=[];
  const namePrefix="d294-"+key,visiblePrefix=namePrefix+"-visible-",legacy="/adminapi/setting/shipping_templates/",modern="/adminapi/shipping_template/";
  async function menu(offset:number,apiUrl:string,method:string){
    const id=base+offset;
    await db`INSERT INTO public.system_menus(id,type,auth_type,api_url,methods,access,is_del,menu_path,unique_auth)
      VALUES (${id},1,2,${apiUrl},${method},1,0,'','')`;
    menus.push(id);return id;
  }
  async function identity(offset:number,rule:string,suffix:string,status=1){
    const roleId=base+offset+20,adminId=base+offset+40,account=key.replace(/-/g,"").slice(0,23)+"-"+suffix;
    expect(account.length).toBeLessThanOrEqual(32);
    await db`INSERT INTO public.system_role(id,type,relation_id,role_name,rules,level,status)
      VALUES (${roleId},1,0,${"ship-"+suffix},${rule},1,1)`;roles.push(roleId);
    await db`INSERT INTO public.system_admin(id,account,pwd,roles,level,admin_type,status,is_del)
      VALUES (${adminId},${account},${password},${String(roleId)},1,1,${status},0)`;admins.push(adminId);
    return {id:adminId,roleId,token:(await createToken(adminId,"admin",md5(password),key)).token};
  }
  async function city(offset:number,parent:number,name:string,isShow=1){
    const id=base+offset+60,cityId=base+offset+70;
    await db`INSERT INTO public.system_city(id,city_id,level,parent_id,area_code,name,merger_name,lng,lat,is_show)
      VALUES (${id},${cityId},${parent===0?1:2},${parent},'synthetic',${namePrefix+"-"+name},'synthetic','0','0',${isShow})`;
    cities.push(id);return cityId;
  }
  async function template(offset:number,name:string,sort:number,ownerType=0,relationId=0,deleted=0){
    const id=base+offset+90;
    await db`INSERT INTO public.shipping_templates(id,owner_type,relation_id,name,type,appoint,no_delivery,sort,status,is_del,add_time)
      VALUES (${id},${ownerType},${relationId},${name},3,1,1,${sort},1,${deleted},1700000000)`;
    templates.push(id);return id;
  }
  async function region(templateId:number,regionId:number,path:string,uniqid:string,firstPrice="6.25"){
    await db`INSERT INTO public.shipping_templates_region(template_id,province_id,region_id,region_name,"first",first_price,"continue",continue_price,billing_group,value,uniqid,add_time)
      VALUES (${templateId},0,${regionId},'synthetic',1.50,${firstPrice},2.00,3.00,3,${path},${uniqid},1700000000)`;
  }
  async function request<T>(root:string,suffix:string,token?:string,method="GET"){
    const response=await app.request(root+suffix,{method,headers:token?{Authorization:"Bearer "+token}:{}},env);
    return {http:response.status,cache:response.headers.get("Cache-Control"),pragma:response.headers.get("Pragma"),body:await response.json<Body<T>>()};
  }
  async function same<T>(suffix:string,token:string){
    const current=await request<T>(modern,suffix,token),alias=await request<T>(legacy,suffix,token);
    expect(alias).toEqual(current);expect(alias.http).toBe(200);expect(alias.cache).toBe("private, no-store, max-age=0");expect(alias.pragma).toBe("no-cache");
    expect(alias.body.status,JSON.stringify(alias.body)).toBe(200);expect(alias.body.data).not.toBeNull();return alias.body.data!;
  }
  try{
    const oldRead=await menu(1,legacy+"list","GET"),oldDetail=await menu(2,"setting/shipping_templates/<id>/edit","GET"),
      oldWrite=await menu(3,"setting/shipping_templates/save/<id>","POST"),canonical=await menu(4,"shipping_template/list","GET");
    const viewer=await identity(1,"shipping.view","viewer"),manager=await identity(2,"shipping.manage","manager"),
      config=await identity(3,"config.manage","config"),ownerless=await identity(4,String(oldRead)+","+String(oldDetail)+","+String(oldWrite),"oldmenu"),
      priorShipping=await identity(5,String(canonical),"shipmenu"),disabled=await identity(6,"shipping.view","disabled",0),
      unrelated=await identity(7,"shipping_settings.view","settings");
    const root=await city(1,0,"province"),cityA=await city(2,root,"city-a"),cityB=await city(3,root,"city-b",0);
    const platform=await template(1,visiblePrefix+"platform",9),supplier=await template(2,visiblePrefix+"supplier",8,2,base+999),
      deleted=await template(3,visiblePrefix+"deleted",99,0,0,1),broken=await template(4,namePrefix+"-invalid",7);
    await region(platform,0,"[0]","default");
    await region(platform,cityA,JSON.stringify([root,cityA]),"regional","8.75");
    await region(supplier,0,"[0]","supplier","4.10");
    await region(deleted,0,"[0]","deleted");
    const missing=base+2000;
    await region(broken,missing,JSON.stringify([root,missing]),"invalid");
    await db`INSERT INTO public.shipping_templates_free(province_id,temp_id,city_id,number,price,"group",value,uniqid)
      VALUES (0,${platform},${cityA},2.00,99.50,3,${JSON.stringify([root,cityA])},'free')`;
    await db`INSERT INTO public.shipping_templates_no_delivery(province_id,temp_id,city_id,value,uniqid)
      VALUES (0,${platform},${cityB},${JSON.stringify([root,cityB])},'no-delivery')`;
    const snapshot=async()=>({
      templates:await db`SELECT row_to_json(t) AS row FROM public.shipping_templates t WHERE id=ANY(${db.array(templates)}::int[]) ORDER BY id`,
      regions:await db`SELECT row_to_json(t) AS row FROM public.shipping_templates_region t WHERE template_id=ANY(${db.array(templates)}::int[]) ORDER BY id`,
      free:await db`SELECT row_to_json(t) AS row FROM public.shipping_templates_free t WHERE temp_id=ANY(${db.array(templates)}::int[]) ORDER BY id`,
      noDelivery:await db`SELECT row_to_json(t) AS row FROM public.shipping_templates_no_delivery t WHERE temp_id=ANY(${db.array(templates)}::int[]) ORDER BY id`,
      geography:await db`SELECT row_to_json(c) AS row FROM public.system_city c WHERE id=ANY(${db.array(cities)}::int[]) ORDER BY id`,
      roles:await db`SELECT row_to_json(r) AS row FROM public.system_role r WHERE id=ANY(${db.array(roles)}::int[]) ORDER BY id`,
      admins:await db`SELECT row_to_json(a) AS row FROM public.system_admin a WHERE id=ANY(${db.array(admins)}::int[]) ORDER BY id`,
      menus:await db`SELECT row_to_json(m) AS row FROM public.system_menus m WHERE id=ANY(${db.array(menus)}::int[]) ORDER BY id`,
      logs:await db`SELECT COUNT(*)::int AS count FROM public.system_log`,
    });
    const before=await snapshot(),authority=new AdminPermissionService(container);
    expect(await authority.resolveRulePermissionKeys(String(oldRead))).toEqual(["config.view"]);
    expect(await authority.resolveRulePermissionKeys(String(oldDetail))).toEqual(["config.view"]);
    expect(new Set(await authority.resolveRulePermissionKeys(String(oldWrite)))).toEqual(new Set(["config.manage","config.view"]));
    expect([...await authority.resolveAdminPermissionKeys({level:1,roles:String(ownerless.roleId)})].sort()).toEqual(["config.manage","config.view"]);
    expect(await authority.resolveRulePermissionKeys(String(canonical))).toEqual(["shipping.view"]);
    const query="list?limit=1&name="+encodeURIComponent(visiblePrefix);
    for(const token of [viewer.token,manager.token,priorShipping.token]){
      const first=await same<List>(query,token);
      expect(Object.keys(first).sort()).toEqual(["count","limit","list","nextCursor","regions"]);
      expect(first).toMatchObject({count:2,limit:1,list:[{id:platform,ownerType:0,relationId:0}],nextCursor:"9:"+platform});
      expect(first.regions.map(r=>[r.templateId,r.regionId,r.firstPrice])).toEqual([[platform,0,"6.25"],[platform,cityA,"8.75"]]);
      const second=await same<List>(query+"&cursor="+encodeURIComponent(first.nextCursor!),token);
      expect(second).toMatchObject({count:2,limit:1,list:[{id:supplier,ownerType:2,relationId:base+999}],nextCursor:null});
      expect(second.regions.map(r=>r.firstPrice)).toEqual(["4.10"]);
      const literal=await same<List>("list?name="+encodeURIComponent(visiblePrefix+"%_"),token);expect(literal).toMatchObject({list:[],regions:[],count:0,nextCursor:null});
      const detail=await same<Detail>(platform+"/edit",token);
      expect(Object.keys(detail).sort()).toEqual(["appoint_info","formData","no_delivery_info","region_info","revision"]);
      expect(detail.revision).toMatch(/^shipping-v1:[a-f0-9]{64}$/u);
      expect(detail.formData).toEqual({id:platform,name:visiblePrefix+"platform",type:3,status:1,sort:9,appoint:1,no_delivery:1});
      expect(detail.region_info).toMatchObject([{province_id:0,city_ids:[[0]],first:"1.50",first_price:"6.25"},
        {province_id:root,city_ids:[[root,cityA]],first_price:"8.75"}]);
      expect(detail.appoint_info).toMatchObject([{province_id:root,city_ids:[[root,cityA]],number:"2.00",price:"99.50"}]);
      expect(detail.no_delivery_info).toMatchObject([{province_id:root,city_ids:[[root,cityB]]}]);
      const supplierDetail=await same<Detail>(supplier+"/edit",token);
      expect(supplierDetail.formData.id).toBe(supplier);expect(supplierDetail.region_info).toMatchObject([{city_ids:[[0]],first_price:"4.10"}]);
      const geography=await same<City[]>("city_list",token);
      const province=geography.find(c=>c.city_id===root);
      expect(province).toMatchObject({city_id:root,parent_id:0,children:[{city_id:cityA,parent_id:root,is_show:1},{city_id:cityB,parent_id:root,is_show:0}]});
      expect(Object.keys(province!).sort()).toEqual(["area_code","children","city_id","id","is_show","lat","level","lng","merger_name","name","parent_id"]);
    }
    for(const id of [deleted,broken]){
      const absent=await request(legacy,id+"/edit",viewer.token);
      expect(absent).toEqual(await request(modern,id+"/edit",viewer.token));expect(absent.body.status).toBe(400);expect(absent.body.data).toBeNull();
    }
    for(const token of [undefined,config.token,ownerless.token,unrelated.token,disabled.token,(await createToken(viewer.id,"api",md5(password),key)).token])
      for(const suffix of [query,platform+"/edit","city_list"]){
        const denied=await request(legacy,suffix,token);
        expect(denied.body.status).not.toBe(200);expect(denied.body.data).toBeNull();expect(denied.cache).toContain("no-store");
      }
    for(const suffix of ["list?page=1","list?limit=01","list?limit=1&limit=2","list?cursor=-0:1","list?cursor=1:2147483648","list?owner_type=0",
      "list?name=a&name=b","0/edit","01/edit","%31/edit",platform+"/edit?uid=1","city_list?city_id=1"]){
      const invalid=await request(legacy,suffix,viewer.token);
      expect(invalid.body.status,suffix).toBe(400);expect(invalid.body.data).toBeNull();expect(invalid.cache).toContain("no-store");
    }
    for(const [suffix,method] of [["save/"+platform,"POST"],["del/"+platform,"DELETE"]]){
      const denied=await request(legacy,suffix,viewer.token,method);
      expect(denied.body.status,suffix).toBe(400011);expect(denied.body.data).toBeNull();expect(denied.cache).toContain("no-store");
    }
    for(const [suffix,method] of [[platform+"/edit","PUT"],
      ["list","POST"],["city_list","POST"],[platform+"/edit/extra","GET"]]){
      const unavailable=await request(legacy,suffix,manager.token,method);
      expect(unavailable.body.status,suffix).toBe(501);expect(unavailable.body.data).toBeNull();
    }
    const head=await app.request(legacy+platform+"/edit",{method:"HEAD",headers:{Authorization:"Bearer "+viewer.token}},env);
    expect(head.status).toBe(200);expect(head.headers.get("Cache-Control")).toContain("no-store");expect(await head.text()).toBe("");
    expect(await snapshot()).toEqual(before);expect(save).not.toHaveBeenCalled();expect(remove).not.toHaveBeenCalled();expect(network).not.toHaveBeenCalled();
  }finally{
    if(templates.length){
      await db`DELETE FROM public.shipping_templates_no_delivery WHERE temp_id=ANY(${db.array(templates)}::int[])`;
      await db`DELETE FROM public.shipping_templates_free WHERE temp_id=ANY(${db.array(templates)}::int[])`;
      await db`DELETE FROM public.shipping_templates_region WHERE template_id=ANY(${db.array(templates)}::int[])`;
      await db`DELETE FROM public.shipping_templates WHERE id=ANY(${db.array(templates)}::int[])`;
    }
    if(cities.length)await db`DELETE FROM public.system_city WHERE id=ANY(${db.array(cities)}::int[])`;
    if(admins.length)await db`DELETE FROM public.system_admin WHERE id=ANY(${db.array(admins)}::int[])`;
    if(roles.length)await db`DELETE FROM public.system_role WHERE id=ANY(${db.array(roles)}::int[])`;
    if(menus.length)await db`DELETE FROM public.system_menus WHERE id=ANY(${db.array(menus)}::int[])`;
    network.mockRestore();save.mockRestore();remove.mockRestore();
  }
},45_000);
