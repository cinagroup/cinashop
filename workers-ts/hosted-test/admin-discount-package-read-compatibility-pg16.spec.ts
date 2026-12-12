import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { afterAll,beforeAll,expect,it,vi } from "vitest";
import type {AppVariables,Env} from "../src/env";
import {errorHandler} from "../src/middleware/error";
import {adminapiRoutes} from "../src/routes/adminapi";
import {AdminPermissionService} from "../src/services/admin/AdminPermissionService";
import {AdminDiscountPackageService} from "../src/services/activity/AdminDiscountPackageService";
import {createToken,md5} from "../src/utils/jwt";
import {openHostedQrDatabase} from "./qr-pg16-database";

let container:Awaited<ReturnType<typeof openHostedQrDatabase>>;
beforeAll(async()=>{container=await openHostedQrDatabase();});
afterAll(async()=>{vi.restoreAllMocks();await container?.db.$client.end({timeout:5});});
type Row={id:number;title:string;type:number;status:number;product_count:number;available:boolean;min_price:string;invalid_reason:string;effective_status:number};
type List={list:Row[];count:number};
type Detail=Row&{link_ids:{id:number;name:string}[];link_id_values:number[];products:unknown[]};
type Body<T>={status:number;msg:string;data:T|null};

it("serves exact historic package definition reads with existing activity scope and current PG16 DTOs, never the old GET status mutation",async()=>{
  const db=container.db.$client,key=randomUUID(),password="discount-definition-fixture";
  const env={APP_KEY:key,HYPERDRIVE_ADMIN:{connectionString:"postgresql://qr_fixture:qr_fixture@127.0.0.1:5432/cinashop_qr_hosted"}} as Env;
  const app=new Hono<{Bindings:Env;Variables:AppVariables}>();app.use("*",async(c,next)=>{c.set("container",container);await next();});app.onError(errorHandler);app.route("/adminapi",adminapiRoutes);
  const network=vi.spyOn(globalThis,"fetch").mockRejectedValue(Error("No external I/O for synthetic discount definition reads"));
  const save=vi.spyOn(AdminDiscountPackageService.prototype,"save"),status=vi.spyOn(AdminDiscountPackageService.prototype,"setStatus"),
    remove=vi.spyOn(AdminDiscountPackageService.prototype,"remove"),products=vi.spyOn(AdminDiscountPackageService.prototype,"productOptions"),
    labels=vi.spyOn(AdminDiscountPackageService.prototype,"labelOptions");
  const base=1_700_000_000+(parseInt(key.slice(0,7),16)%100_000_000),ids:number[]=[],labelIds:number[]=[],menus:number[]=[],roles:number[]=[],admins:number[]=[];
  const prefix="d295-"+key,legacy="/adminapi/marketing/discounts/",modern="/adminapi/discounts/";
  async function menu(offset:number,apiUrl:string,method:string){
    const id=base+offset;await db`INSERT INTO public.system_menus(id,type,auth_type,api_url,methods,access,is_del,menu_path,unique_auth)
      VALUES (${id},1,2,${apiUrl},${method},1,0,'','')`;menus.push(id);return id;
  }
  async function identity(offset:number,rule:string,suffix:string,active=1){
    const roleId=base+offset+20,adminId=base+offset+40,account=key.replace(/-/g,"").slice(0,23)+"-"+suffix;
    expect(account.length).toBeLessThanOrEqual(32);
    await db`INSERT INTO public.system_role(id,type,relation_id,role_name,rules,level,status)
      VALUES (${roleId},1,0,${"disc-"+suffix},${rule},1,1)`;roles.push(roleId);
    await db`INSERT INTO public.system_admin(id,account,pwd,roles,level,admin_type,status,is_del)
      VALUES (${adminId},${account},${password},${String(roleId)},1,1,${active},0)`;admins.push(adminId);
    return {id:adminId,roleId,token:(await createToken(adminId,"admin",md5(password),key)).token};
  }
  async function label(offset:number,name:string,sort:number){
    const id=base+offset+60;await db`INSERT INTO public.user_label(id,name,sort) VALUES (${id},${prefix+"-"+name},${sort})`;labelIds.push(id);return id;
  }
  async function definition(offset:number,name:string,type:number,enabled:number,sort:number,deleted=0,linkIds=""){
    const id=base+offset+80;await db`INSERT INTO public.store_discounts(id,title,image,type,status,sort,is_del,link_ids,add_time)
      VALUES (${id},${prefix+"-"+name},'/static/package.png',${type},${enabled},${sort},${deleted},${linkIds},1700000000)`;ids.push(id);return id;
  }
  async function request<T>(root:string,suffix:string,token?:string,method="GET"){
    const response=await app.request(root+suffix,{method,headers:token?{Authorization:"Bearer "+token}:{}},env);
    return {http:response.status,cache:response.headers.get("Cache-Control"),body:await response.json<Body<T>>()};
  }
  async function same<T>(suffix:string,token:string){
    const a=await request<T>(legacy,suffix,token),b=await request<T>(modern,suffix,token);
    expect(a.http).toBe(b.http);expect(a.body).toEqual(b.body);expect(a.http).toBe(200);expect(a.cache).toBe("private, no-store");
    expect(a.body.status,JSON.stringify(a.body)).toBe(200);expect(a.body.data).not.toBeNull();return a.body.data!;
  }
  try{
    const oldRead=await menu(1,legacy+"list","GET"),oldDetail=await menu(2,"marketing/discounts/info/<id>","GET"),
      oldMutation=await menu(3,"marketing/discounts/set_status/<id>/1","GET"),canonical=await menu(4,"discounts/list","GET");
    const viewer=await identity(1,"activity.view","viewer"),manager=await identity(2,"activity.manage","manager"),
      numeric=await identity(3,[oldRead,oldDetail,oldMutation].join(","),"oldmenu"),prior=await identity(4,String(canonical),"newmenu"),
      unrelated=await identity(5,"integral_category.manage","integral"),disabled=await identity(6,"activity.view","disabled",0);
    const firstLabel=await label(1,"label-a",1),secondLabel=await label(2,"label-b",2);
    const fixed=await definition(1,"fixed",0,1,10,0,[secondLabel,firstLabel].join(",")),
      mix=await definition(2,"mix",1,0,10),deleted=await definition(3,"deleted",0,1,99,1);
    // This deliberately exercises stored package definitions and label metadata
    // without creating order/payment/customer rows or asserting child capacity.
    const snapshot=async()=>({
      packages:await db`SELECT row_to_json(t) AS row FROM public.store_discounts t WHERE id=ANY(${db.array(ids)}::int[]) ORDER BY id`,
      entries:await db`SELECT row_to_json(t) AS row FROM public.store_discounts_products t WHERE discount_id=ANY(${db.array(ids)}::int[]) ORDER BY id`,
      labels:await db`SELECT row_to_json(t) AS row FROM public.user_label t WHERE id=ANY(${db.array(labelIds)}::int[]) ORDER BY id`,
      roles:await db`SELECT row_to_json(t) AS row FROM public.system_role t WHERE id=ANY(${db.array(roles)}::int[]) ORDER BY id`,
      admins:await db`SELECT row_to_json(t) AS row FROM public.system_admin t WHERE id=ANY(${db.array(admins)}::int[]) ORDER BY id`,
      menus:await db`SELECT row_to_json(t) AS row FROM public.system_menus t WHERE id=ANY(${db.array(menus)}::int[]) ORDER BY id`,
      logs:await db`SELECT COUNT(*)::int AS count FROM public.system_log`,
    });
    const before=await snapshot(),authority=new AdminPermissionService(container);
    expect(await authority.resolveRulePermissionKeys([oldRead,oldDetail,oldMutation].map(String))).toEqual([]);
    expect([...await authority.resolveAdminPermissionKeys({level:1,roles:String(numeric.roleId)})]).toEqual([]);
    expect(await authority.resolveRulePermissionKeys(String(canonical))).toEqual(["activity.view"]);
    const query="list?page=1&limit=15&title="+encodeURIComponent(prefix);
    for(const token of [viewer.token,manager.token,prior.token]){
      const result=await same<List>(query,token);expect(Object.keys(result).sort()).toEqual(["count","list"]);
      expect(result).toMatchObject({count:2,list:[{id:mix,type:1,status:0,product_count:0,available:false,min_price:"0.00",effective_status:0},
        {id:fixed,type:0,status:1,product_count:0,available:false,min_price:"0.00",effective_status:0}]});
      const filter=await same<List>(query+"&type=0&status=1",token);expect(filter.count).toBe(1);expect(filter.list.map(row=>row.id)).toEqual([fixed]);
      const detail=await same<Detail>("info/"+fixed,token);
      expect(detail).toMatchObject({id:fixed,type:0,status:1,products:[],available:false,min_price:"0.00",
        link_ids:[{id:firstLabel,name:prefix+"-label-a"},{id:secondLabel,name:prefix+"-label-b"}],link_id_values:[firstLabel,secondLabel]});
      expect(detail.link_ids.every(row=>Object.keys(row).sort().join(",")==="id,name")).toBe(true);
    }
    const missing=await request(legacy,"info/"+deleted,viewer.token),modernMissing=await request(modern,"info/"+deleted,viewer.token);
    expect(missing.body).toEqual(modernMissing.body);expect(missing.body.status).toBe(404);expect(missing.cache).toBe("private, no-store");
    for(const token of [undefined,numeric.token,unrelated.token,disabled.token,(await createToken(viewer.id,"api",md5(password),key)).token])
      for(const suffix of [query,"info/"+fixed]){const denied=await request(legacy,suffix,token);expect(denied.body.status).not.toBe(200);expect(denied.body.data).toBeNull();expect(denied.cache).toContain("no-store");}
    for(const suffix of ["list?page=01","list?page=1&page=2","list?limit=101","list?page=10001","list?type=2","list?title=a&title=b",
      "list?uid=1","info/0","info/01","info/%31","info/"+fixed+"?uid=1"]){
      const invalid=await request(legacy,suffix,viewer.token);expect(invalid.body.status,suffix).toBe(400);expect(invalid.body.data).toBeNull();expect(invalid.cache).toContain("no-store");
    }
    for(const [suffix,method] of [["save","POST"],["del/"+fixed,"DELETE"]]){
      for(const token of [viewer.token,numeric.token,unrelated.token,prior.token]){
        const denied=await request(legacy,suffix,token,method);
        expect(denied.body.status).toBe(400011);expect(denied.body.data).toBeNull();expect(denied.cache).toContain("no-store");
      }
      const invalid=await request(legacy,suffix+"?owner=1",manager.token,method);
      expect(invalid.body.status).toBe(400);expect(invalid.body.data).toBeNull();expect(invalid.cache).toContain("no-store");
    }
    const unconfirmed=await request(legacy,"set_status/"+fixed+"/1",manager.token);
    expect(unconfirmed.body.status).toBe(400);expect(unconfirmed.body.data).toBeNull();expect(unconfirmed.cache).toContain("no-store");
    for(const [suffix,method] of [["save","GET"],["del/"+fixed,"GET"],["list","POST"],["info/"+fixed,"PUT"],
      ["products","GET"],["labels","GET"],["info/"+fixed+"/extra","GET"]])
      expect((await request(legacy,suffix,manager.token,method)).body.status).toBe(501);
    const head=await app.request(legacy+"info/"+fixed,{method:"HEAD",headers:{Authorization:"Bearer "+viewer.token}},env);
    expect(head.status).toBe(200);expect(head.headers.get("Cache-Control")).toBe("private, no-store");expect(await head.text()).toBe("");
    expect(await snapshot()).toEqual(before);
    for(const spy of [save,status,remove,products,labels])expect(spy).not.toHaveBeenCalled();expect(network).not.toHaveBeenCalled();
  }finally{
    if(ids.length){await db`DELETE FROM public.store_discounts_products WHERE discount_id=ANY(${db.array(ids)}::int[])`;await db`DELETE FROM public.store_discounts WHERE id=ANY(${db.array(ids)}::int[])`;}
    if(labelIds.length)await db`DELETE FROM public.user_label WHERE id=ANY(${db.array(labelIds)}::int[])`;
    if(admins.length)await db`DELETE FROM public.system_admin WHERE id=ANY(${db.array(admins)}::int[])`;
    if(roles.length)await db`DELETE FROM public.system_role WHERE id=ANY(${db.array(roles)}::int[])`;
    if(menus.length)await db`DELETE FROM public.system_menus WHERE id=ANY(${db.array(menus)}::int[])`;
    for(const spy of [save,status,remove,products,labels,network])spy.mockRestore();
  }
},45_000);
