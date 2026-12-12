import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { afterAll,beforeAll,expect,it,vi } from "vitest";
import type {AppVariables,Env} from "../src/env";
import {errorHandler} from "../src/middleware/error";
import {adminapiRoutes} from "../src/routes/adminapi";
import {AdminPermissionService} from "../src/services/admin/AdminPermissionService";
import {AdminIntegralCategoryService} from "../src/services/admin/AdminIntegralCategoryService";
import {createToken,md5} from "../src/utils/jwt";
import {openHostedQrDatabase} from "./qr-pg16-database";

let container:Awaited<ReturnType<typeof openHostedQrDatabase>>;
beforeAll(async()=>{container=await openHostedQrDatabase();});
afterAll(async()=>{vi.restoreAllMocks();await container?.db.$client.end({timeout:5});});
type Row={id:number;name:string;integral_min:number;integral_max:number;is_show:number;sort:number;add_time:string;revision:string};
type List={list:Row[];count:number;page:number;limit:number};
type Body<T>={status:number;msg:string;data:T|null};

it("reads only group-5 integral definitions through exact historic Admin aliases and immutable current counted/single-row DTOs without writes",async()=>{
  const db=container.db.$client,key=randomUUID(),password="integral-definition-fixture";
  const env={APP_KEY:key,HYPERDRIVE_ADMIN:{connectionString:"postgresql://qr_fixture:qr_fixture@127.0.0.1:5432/cinashop_qr_hosted"}} as Env;
  const app=new Hono<{Bindings:Env;Variables:AppVariables}>();app.use("*",async(c,next)=>{c.set("container",container);await next();});app.onError(errorHandler);app.route("/adminapi",adminapiRoutes);
  const network=vi.spyOn(globalThis,"fetch").mockRejectedValue(Error("No external I/O for synthetic category definition reads"));
  const mutate=vi.spyOn(AdminIntegralCategoryService.prototype,"mutate");
  const base=1_700_000_000+(parseInt(key.slice(0,7),16)%100_000_000),ids:number[]=[],menus:number[]=[],roles:number[]=[],admins:number[]=[];
  const prefix="d295-"+key,legacy="/adminapi/marketing/integral/category",modern="/adminapi/marketing/integral-categories";
  async function menu(offset:number,apiUrl:string,method:string){
    const id=base+offset;await db`INSERT INTO public.system_menus(id,type,auth_type,api_url,methods,access,is_del,menu_path,unique_auth)
      VALUES (${id},1,2,${apiUrl},${method},1,0,'','')`;menus.push(id);return id;
  }
  async function identity(offset:number,rule:string,suffix:string,status=1){
    const roleId=base+offset+20,adminId=base+offset+40,account=key.replace(/-/g,"").slice(0,23)+"-"+suffix;
    expect(account.length).toBeLessThanOrEqual(32);
    await db`INSERT INTO public.system_role(id,type,relation_id,role_name,rules,level,status)
      VALUES (${roleId},1,0,${"integ-"+suffix},${rule},1,1)`;roles.push(roleId);
    await db`INSERT INTO public.system_admin(id,account,pwd,roles,level,admin_type,status,is_del)
      VALUES (${adminId},${account},${password},${String(roleId)},1,1,${status},0)`;admins.push(adminId);
    return {id:adminId,roleId,token:(await createToken(adminId,"admin",md5(password),key)).token};
  }
  async function category(offset:number,group:number,name:string,show:number,sort:number,min:number,max:number){
    const id=base+offset+60;
    await db`INSERT INTO public.category(id,"group",name,is_show,sort,integral_min,integral_max,add_time)
      VALUES (${id},${group},${prefix+"-"+name},${show},${sort},${min},${max},1700000000)`;ids.push(id);return id;
  }
  async function request<T>(root:string,suffix:string,token?:string,method="GET"){
    const r=await app.request(root+suffix,{method,headers:token?{Authorization:"Bearer "+token}:{}},env);
    return {http:r.status,cache:r.headers.get("Cache-Control"),body:await r.json<Body<T>>()};
  }
  async function same<T>(suffix:string,token:string){
    const a=await request<T>(legacy,suffix,token),b=await request<T>(modern,suffix,token);
    expect(a).toEqual(b);expect(a.http).toBe(200);expect(a.cache).toBe("private, no-store");
    expect(a.body.status,JSON.stringify(a.body)).toBe(200);expect(a.body.data).not.toBeNull();return a.body.data!;
  }
  try{
    const oldRead=await menu(1,legacy,"GET"),oldDetail=await menu(2,"marketing/integral/category/<id>","GET"),
      oldWrite=await menu(3,"marketing/integral/category/<id>","POST"),canonical=await menu(4,"marketing/integral-categories","GET");
    const view=await identity(1,"integral_category.view","viewer"),manager=await identity(2,"integral_category.manage","manager"),
      numeric=await identity(3,[oldRead,oldDetail,oldWrite].join(","),"oldmenu"),prior=await identity(4,String(canonical),"newmenu"),
      unrelated=await identity(5,"activity.manage","activity"),disabled=await identity(6,"integral_category.view","disabled",0);
    const active=await category(1,5,"active",1,10,0,99),hidden=await category(2,5,"hidden",0,10,100,199),
      other=await category(3,4,"other",1,99,200,299);
    const snapshot=async()=>({
      categories:await db`SELECT row_to_json(t) AS row FROM public.category t WHERE id=ANY(${db.array(ids)}::int[]) ORDER BY id`,
      roles:await db`SELECT row_to_json(t) AS row FROM public.system_role t WHERE id=ANY(${db.array(roles)}::int[]) ORDER BY id`,
      admins:await db`SELECT row_to_json(t) AS row FROM public.system_admin t WHERE id=ANY(${db.array(admins)}::int[]) ORDER BY id`,
      menus:await db`SELECT row_to_json(t) AS row FROM public.system_menus t WHERE id=ANY(${db.array(menus)}::int[]) ORDER BY id`,
      logs:await db`SELECT COUNT(*)::int AS count FROM public.system_log`,
    });
    const before=await snapshot(),service=new AdminPermissionService(container);
    expect(await service.resolveRulePermissionKeys([oldRead,oldDetail,oldWrite].map(String))).toEqual([]);
    expect([...await service.resolveAdminPermissionKeys({level:1,roles:String(numeric.roleId)})]).toEqual([]);
    expect(await service.resolveRulePermissionKeys(String(canonical))).toEqual(["integral_category.view"]);
    const query="?page=1&limit=15&name="+encodeURIComponent(prefix);
    for(const token of [view.token,manager.token,prior.token]){
      const page=await same<List>(query,token);expect(Object.keys(page).sort()).toEqual(["count","limit","list","page"]);
      expect(page).toMatchObject({count:2,page:1,limit:15,list:[{id:hidden,is_show:0,integral_min:100,integral_max:199},{id:active,is_show:1,integral_min:0,integral_max:99}]});
      for(const row of page.list){expect(Object.keys(row).sort()).toEqual(["add_time","id","integral_max","integral_min","is_show","name","revision","sort"]);expect(row.revision).toMatch(/^[a-f0-9]{64}$/u);}
      expect((await same<List>(query+"&is_show=1",token)).list.map(row=>row.id)).toEqual([active]);
      expect((await same<List>("?name="+encodeURIComponent(prefix+"%_"),token)).count).toBe(0);
      const detail=await same<Row>("/"+active,token);expect(detail).toEqual(page.list[1]);
      const hiddenDetail=await same<Row>("/"+hidden,token);expect(hiddenDetail).toEqual(page.list[0]);
    }
    const absent=await request(legacy,"/"+other,view.token);expect(absent).toEqual(await request(modern,"/"+other,view.token));expect(absent.body.status).toBe(404);
    for(const token of [undefined,numeric.token,unrelated.token,disabled.token,(await createToken(view.id,"api",md5(password),key)).token])
      for(const suffix of [query,"/"+active]){const denied=await request(legacy,suffix,token);expect(denied.body.status).not.toBe(200);expect(denied.body.data).toBeNull();expect(denied.cache).toContain("no-store");}
    for(const suffix of ["?page=01","?page=1&page=2","?limit=101","?page=10002&limit=1","?group=4","?name=a&name=b","/01","/%31","/"+active+"?uid=1"]){
      const invalid=await request(legacy,suffix,view.token);expect(invalid.body.status,suffix).toBe(400);expect(invalid.body.data).toBeNull();expect(invalid.cache).toContain("no-store");
    }
    for(const token of [view.token,prior.token,numeric.token,unrelated.token]){
      const denied=await request(legacy,"/create",token);
      expect(denied.body).toMatchObject({status:400011,data:null});expect(denied.cache).toBe("private, no-store");
    }
    const form=await request(legacy,"/create",manager.token);
    expect(form.body).toMatchObject({status:200,data:{action:"marketing/integral/category",method:"POST",rules:[
      {field:"name",value:""},{field:"integral_min",value:0},{field:"integral_max",value:0},
      {field:"is_show",value:1},{field:"sort",value:0},{field:"request_id",type:"hidden"},
    ]}});
    expect(form.cache).toBe("private, no-store");
    expect((await request(legacy,"/create?group=4",manager.token)).body.status).toBe(400);
    for(const [suffix,method] of [["","POST"],["/"+active,"POST"],["/"+active,"DELETE"],["/set_show/"+active+"/1","PUT"]]){
      expect((await request(legacy,suffix,manager.token,method)).body.status).toBe(400);
      for(const token of [view.token,numeric.token,unrelated.token])
        expect((await request(legacy,suffix,token,method)).body.status).toBe(400011);
    }
    expect((await request(legacy,"/"+active+"/extra",manager.token)).body.status).toBe(501);
    const head=await app.request(legacy+"/"+active,{method:"HEAD",headers:{Authorization:"Bearer "+view.token}},env);
    expect(head.status).toBe(200);expect(head.headers.get("Cache-Control")).toBe("private, no-store");expect(await head.text()).toBe("");
    expect(await snapshot()).toEqual(before);expect(mutate).not.toHaveBeenCalled();expect(network).not.toHaveBeenCalled();
  }finally{
    if(ids.length)await db`DELETE FROM public.category WHERE id=ANY(${db.array(ids)}::int[])`;
    if(admins.length)await db`DELETE FROM public.system_admin WHERE id=ANY(${db.array(admins)}::int[])`;
    if(roles.length)await db`DELETE FROM public.system_role WHERE id=ANY(${db.array(roles)}::int[])`;
    if(menus.length)await db`DELETE FROM public.system_menus WHERE id=ANY(${db.array(menus)}::int[])`;
    network.mockRestore();mutate.mockRestore();
  }
},45_000);
