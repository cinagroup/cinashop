import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { AppVariables, Env } from "../src/env";
import { errorHandler } from "../src/middleware/error";
import { adminapiRoutes } from "../src/routes/adminapi";
import { AdminPermissionService } from "../src/services/admin/AdminPermissionService";
import { SystemMetadataService } from "../src/services/system/SystemMetadataService";
import { createToken, md5 } from "../src/utils/jwt";
import { openHostedQrDatabase } from "./qr-pg16-database";

let container: Awaited<ReturnType<typeof openHostedQrDatabase>>;
beforeAll(async()=>{container=await openHostedQrDatabase();});
afterAll(async()=>{vi.restoreAllMocks();await container?.db.$client.end({timeout:5});});
type FormListRow={id:number;version:string;name:string;cover_image:string;status:number;update_time:number;add_time:number};
type List={list:FormListRow[];count:number;page:number;limit:number};
type Info={info:FormListRow&{value:unknown[];default_value:string|null;is_del:number}};
type Options={id:number;name:string}[];
type ResponseBody<T>={status:number;msg:string;data:T|null};

it("preserves three definition reads on actual Admin auth and disposable PG16 while denying write and submission access to viewers",async()=>{
  const db=container.db.$client,key=randomUUID(),password="form-definition-fixture";
  // Independent actual Admin session reader on the same verified disposable
  // hosted service, not a mocked production session or a real tenant/account.
  const env={APP_KEY:key,HYPERDRIVE_ADMIN:{connectionString:"postgresql://qr_fixture:qr_fixture@127.0.0.1:5432/cinashop_qr_hosted"}} as Env;
  const app=new Hono<{Bindings:Env;Variables:AppVariables}>();
  app.use("*",async(c,next)=>{c.set("container",container);await next();});app.onError(errorHandler);app.route("/adminapi",adminapiRoutes);
  const network=vi.spyOn(globalThis,"fetch").mockRejectedValue(Error("No external I/O for synthetic form-definition compatibility"));
  const submissions=vi.spyOn(SystemMetadataService.prototype,"formDataList"),save=vi.spyOn(SystemMetadataService.prototype,"saveForm"),
    setStatus=vi.spyOn(SystemMetadataService.prototype,"setFormStatus"),remove=vi.spyOn(SystemMetadataService.prototype,"deleteForm"),rename=vi.spyOn(SystemMetadataService.prototype,"renameForm");
  const base=1_700_000_000+(parseInt(key.slice(0,7),16)%100_000_000),forms:number[]=[],roles:number[]=[],admins:number[]=[],menus:number[]=[];
  const namePrefix="d291-"+key;const newPath="/adminapi/system/form/",oldPath="/adminapi/form/";
  async function menu(offset:number,apiUrl:string){
    const id=base+offset;
    await db`INSERT INTO public.system_menus(id,type,auth_type,api_url,methods,access,is_del,menu_path,unique_auth)
      VALUES (${id},1,2,${apiUrl},'GET',1,0,'','')`;
    menus.push(id);return id;
  }
  async function identity(offset:number,rule:string,suffix:string,status=1){
    const roleId=base+offset+20,adminId=base+offset+40,account=key.replace(/-/g,"").slice(0,23)+"-"+suffix;
    expect(account.length).toBeLessThanOrEqual(32);
    await db`INSERT INTO public.system_role(id,type,relation_id,role_name,rules,level,status)
      VALUES (${roleId},1,0,${'form-'+suffix},${rule},1,1)`;roles.push(roleId);
    await db`INSERT INTO public.system_admin(id,account,pwd,roles,level,admin_type,status,is_del)
      VALUES (${adminId},${account},${password},${String(roleId)},1,1,${status},0)`;admins.push(adminId);
    return {id:adminId,roleId,token:(await createToken(adminId,"admin",md5(password),key)).token};
  }
  const component={id:"template-field",timestamp:10,name:"texts",titleConfig:{value:"模板字段"},titleShow:{val:"1"},
    tipConfig:{value:"模板提示"},valConfig:{tabVal:0},defaultValConfig:{value:"定义默认值"},value:""};
  async function form(offset:number,name:string,status:number,deleted=0){
    const id=base+offset+60,value=JSON.stringify({10:component});
    await db`INSERT INTO public.system_form(id,version,name,cover_image,value,default_value,status,is_del,update_time,add_time)
      VALUES (${id},'fixture-v1',${namePrefix+'-'+name},'/static/template.png',${value},NULL,${status},${deleted},1700000000,1699999999)`;
    forms.push(id);return id;
  }
  async function request<T>(root:string,suffix:string,token?:string,method="GET"){
    const response=await app.request(root+suffix,{method,headers:token?{Authorization:"Bearer "+token}:{}},env);
    return {http:response.status,cache:response.headers.get("Cache-Control"),pragma:response.headers.get("Pragma"),body:await response.json<ResponseBody<T>>()};
  }
  async function same<T>(suffix:string,token:string){
    const modern=await request<T>(oldPath,suffix,token),legacy=await request<T>(newPath,suffix,token);
    expect(legacy).toEqual(modern);expect(legacy.http).toBe(200);expect(legacy.cache).toBe("private, no-store, max-age=0");expect(legacy.pragma).toBe("no-cache");
    expect(legacy.body.status,JSON.stringify(legacy.body)).toBe(200);expect(legacy.body.data).not.toBeNull();return legacy.body.data!;
  }
  try{
    const absolute=await menu(1,newPath+"index"),relative=await menu(2,"system/form/info/:id");
    const viewer=await identity(1,"config.view","viewer"),manager=await identity(2,"config.manage","manager"),
      unrelated=await identity(3,"product.view","product"),numeric=await identity(4,String(absolute)+","+String(relative),"numeric"),
      disabled=await identity(5,"config.view","disabled",0);
    const active=await form(1,"active",1),inactive=await form(2,"inactive",0),deleted=await form(3,"deleted",1,1);
    const before=async()=>({
      forms:await db`SELECT row_to_json(f) AS row FROM public.system_form f WHERE id=ANY(${db.array(forms)}::int[]) ORDER BY id`,
      roles:await db`SELECT row_to_json(r) AS row FROM public.system_role r WHERE id=ANY(${db.array(roles)}::int[]) ORDER BY id`,
      admins:await db`SELECT row_to_json(a) AS row FROM public.system_admin a WHERE id=ANY(${db.array(admins)}::int[]) ORDER BY id`,
      menus:await db`SELECT row_to_json(m) AS row FROM public.system_menus m WHERE id=ANY(${db.array(menus)}::int[]) ORDER BY id`,
      submissions:await db`SELECT COUNT(*)::int AS count FROM public.system_form_data`,logs:await db`SELECT COUNT(*)::int AS count FROM public.system_log`,
    });
    const snapshot=await before();
    const service=new AdminPermissionService(container);
    expect(await service.resolveRulePermissionKeys([String(absolute),String(relative)])).toEqual([]);
    expect([...await service.resolveAdminPermissionKeys({level:1,roles:String(numeric.roleId)})]).toEqual([]);
    const query="index?page=1&limit=15&name="+encodeURIComponent(namePrefix);
    for(const token of [viewer.token,manager.token]){
      const data=await same<List>(query,token);expect(Object.keys(data).sort()).toEqual(["count","limit","list","page"]);
      expect(data).toMatchObject({count:2,page:1,limit:15,list:[{id:inactive,status:0},{id:active,status:1}]});
      for(const row of data.list)expect(Object.keys(row).sort()).toEqual(["add_time","cover_image","id","name","status","update_time","version"]);
      const filtered=await same<List>(query+"&status=1",token);expect(filtered.count).toBe(1);expect(filtered.list.map(row=>row.id)).toEqual([active]);
      const detail=await same<Info>("info/"+active,token);expect(Object.keys(detail)).toEqual(["info"]);
      expect(Object.keys(detail.info).sort()).toEqual(["add_time","cover_image","default_value","id","is_del","name","status","update_time","value","version"]);
      expect(detail.info).toMatchObject({id:active,value:[component],default_value:null,is_del:0});
      const normalized=await same<Info>("info/"+active+"?type=1",token);expect(normalized.info.value).toMatchObject([{require:true}]);
      const entries=await same<Options>("all_system_form",token);
      expect(entries).toEqual(expect.arrayContaining([{id:active,name:namePrefix+"-active"},{id:inactive,name:namePrefix+"-inactive"}]));
      expect(entries.some(row=>row.id===deleted)).toBe(false);expect(entries.length).toBeLessThanOrEqual(500);
      for(const row of entries)expect(Object.keys(row).sort()).toEqual(["id","name"]);
    }
    for(const token of [undefined,unrelated.token,numeric.token,disabled.token,(await createToken(viewer.id,"api",md5(password),key)).token])
      for(const suffix of [query,"info/"+active,"all_system_form"]){
        const denied=await request(newPath,suffix,token);expect(denied.body.status).not.toBe(200);expect(denied.body.data).toBeNull();expect(denied.cache).toContain("no-store");
      }
    for(const suffix of ["index?page=01","index?page=1&page=2","index?uid=1","index?limit=101","info/0","info/01","info/2147483648",
      "info/%31","info/"+active+"?type=2","info/"+active+"?type=1&type=0","all_system_form?limit=1"]){
      const denied=await request(newPath,suffix,viewer.token);expect(denied.body.status,suffix).toBe(400);expect(denied.body.data).toBeNull();expect(denied.cache).toContain("no-store");
    }
    expect((await request(newPath,"info/"+deleted,viewer.token)).body.status).toBe(404);
    for(const [suffix,method] of [["save/"+active,"POST"],["update_name/"+active,"POST"],["del/"+active,"DELETE"],["data/"+active,"GET"]]){
      for(const token of [viewer.token,numeric.token,unrelated.token]){
        const denied=await request(newPath,suffix,token,method);
        expect(denied.body.status).toBe(400011);expect(denied.body.data).toBeNull();expect(denied.cache).toContain("no-store");
      }
      const malformed=await request(newPath,suffix+"?uid=1&uid=2",manager.token,method);
      expect(malformed.body.status).toBe(400);expect(malformed.body.data).toBeNull();expect(malformed.cache).toContain("no-store");
    }
    const statusPath="set_show/"+active+"/0";
    const missingConfirmation=await request(newPath,statusPath,manager.token);
    expect(missingConfirmation.body).toMatchObject({status:400,data:null});expect(missingConfirmation.cache).toContain("no-store");
    const confirm={"X-Confirm-System-Form-Status":active+":0"};
    for(const token of [viewer.token,numeric.token,unrelated.token]){
      const denied=await app.request(newPath+statusPath,{headers:{Authorization:"Bearer "+token,...confirm}},env);
      expect(await denied.json()).toMatchObject({status:400011,data:null});expect(denied.headers.get("Cache-Control")).toContain("no-store");
    }
    const statusHead=await app.request(newPath+statusPath,{method:"HEAD",headers:{Authorization:"Bearer "+manager.token,...confirm}},env);
    expect(await statusHead.text()).toBe("");expect(statusHead.headers.get("Cache-Control")).toContain("no-store");
    for(const [suffix,method] of [["save/"+active,"GET"],
      ["update_name/"+active,"GET"],["del/"+active,"GET"],["index","POST"],["info/"+active+"/extra","GET"]]){
      const response=await request(newPath,suffix,manager.token,method);expect(response.body.status,suffix).toBe(501);expect(response.body.data).toBeNull();
    }
    const head=await app.request(newPath+"info/"+active,{method:"HEAD",headers:{Authorization:"Bearer "+viewer.token}},env);
    expect(head.status).toBe(200);expect(head.headers.get("Cache-Control")).toContain("no-store");expect(await head.text()).toBe("");
    expect(await before()).toEqual(snapshot);expect(submissions).not.toHaveBeenCalled();expect(save).not.toHaveBeenCalled();expect(rename).not.toHaveBeenCalled();expect(setStatus).not.toHaveBeenCalled();expect(remove).not.toHaveBeenCalled();expect(network).not.toHaveBeenCalled();
  }finally{
    if(forms.length)await db`DELETE FROM public.system_form WHERE id=ANY(${db.array(forms)}::int[])`;
    if(admins.length)await db`DELETE FROM public.system_admin WHERE id=ANY(${db.array(admins)}::int[])`;
    if(roles.length)await db`DELETE FROM public.system_role WHERE id=ANY(${db.array(roles)}::int[])`;
    if(menus.length)await db`DELETE FROM public.system_menus WHERE id=ANY(${db.array(menus)}::int[])`;
    network.mockRestore();submissions.mockRestore();save.mockRestore();rename.mockRestore();setStatus.mockRestore();remove.mockRestore();
  }
});
