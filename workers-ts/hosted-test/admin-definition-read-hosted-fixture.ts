import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { expect } from "vitest";
import type { AppVariables, Env } from "../src/env";
import { errorHandler } from "../src/middleware/error";
import { adminapiRoutes } from "../src/routes/adminapi";
import { createToken, md5 } from "../src/utils/jwt";
import { openHostedQrDatabase } from "./qr-pg16-database";

type Body<T>={status:number;msg:string;data:T|null};

/** The database helper itself admits only disposable GitHub-hosted PG16.
 * This test-only fixture never creates an actual customer or provider actor. */
export async function openAdminDefinitionReadFixture() {
  const container=await openHostedQrDatabase(),db=container.db.$client,key=randomUUID(),password="definition-read-fixture";
  const prefix="d296-"+key, base=1_700_000_000+(parseInt(key.slice(0,7),16)%100_000_000);
  const env={APP_KEY:key,HYPERDRIVE_ADMIN:{connectionString:"postgresql://qr_fixture:qr_fixture@127.0.0.1:5432/cinashop_qr_hosted"}} as Env;
  const app=new Hono<{Bindings:Env;Variables:AppVariables}>();
  app.use("*",async(c,next)=>{c.set("container",container);await next();});app.onError(errorHandler);app.route("/adminapi",adminapiRoutes);
  const menus:number[]=[],roles:number[]=[],admins:number[]=[];
  async function menu(offset:number,apiUrl:string,method="GET"){
    const id=base+offset;
    await db`INSERT INTO public.system_menus(id,type,auth_type,api_url,methods,access,is_del,menu_path,unique_auth)
      VALUES (${id},1,2,${apiUrl},${method},1,0,'','')`;menus.push(id);return id;
  }
  async function identity(offset:number,rule:string,suffix:string,status=1){
    const roleId=base+offset+20,adminId=base+offset+40,account=key.replace(/-/g,"").slice(0,23)+"-"+suffix;
    expect(account.length).toBeLessThanOrEqual(32);
    await db`INSERT INTO public.system_role(id,type,relation_id,role_name,rules,level,status)
      VALUES (${roleId},1,0,${"read-"+suffix},${rule},1,1)`;roles.push(roleId);
    await db`INSERT INTO public.system_admin(id,account,pwd,roles,level,admin_type,status,is_del)
      VALUES (${adminId},${account},${password},${String(roleId)},1,1,${status},0)`;admins.push(adminId);
    return {id:adminId,roleId,token:(await createToken(adminId,"admin",md5(password),key)).token};
  }
  async function request<T>(path:string,token?:string,method="GET"){
    const r=await app.request(path,{method,headers:token?{Authorization:"Bearer "+token}:{}},env);
    return {http:r.status,cache:r.headers.get("Cache-Control"),body:await r.json<Body<T>>()};
  }
  async function same<T>(legacy:string,modern:string,token:string){
    const a=await request<T>(legacy,token),b=await request<T>(modern,token);
    expect(a.http).toBe(b.http);expect(a.body).toEqual(b.body);expect(a.http).toBe(200);
    expect(a.cache).toBe("private, no-store");expect(a.body.status,JSON.stringify(a.body)).toBe(200);
    expect(a.body.data).not.toBeNull();return a.body.data!;
  }
  async function head(path:string,token:string){
    const r=await app.request(path,{method:"HEAD",headers:{Authorization:"Bearer "+token}},env);
    expect(r.status).toBe(200);expect(r.headers.get("Cache-Control")).toBe("private, no-store");expect(await r.text()).toBe("");
  }
  async function snapshot(){
    return {
      roles:await db`SELECT row_to_json(t) AS row FROM public.system_role t WHERE id=ANY(${db.array(roles)}::int[]) ORDER BY id`,
      admins:await db`SELECT row_to_json(t) AS row FROM public.system_admin t WHERE id=ANY(${db.array(admins)}::int[]) ORDER BY id`,
      menus:await db`SELECT row_to_json(t) AS row FROM public.system_menus t WHERE id=ANY(${db.array(menus)}::int[]) ORDER BY id`,
      logs:await db`SELECT COUNT(*)::int AS count FROM public.system_log`,
    };
  }
  async function close(){
    if(admins.length)await db`DELETE FROM public.system_admin WHERE id=ANY(${db.array(admins)}::int[])`;
    if(roles.length)await db`DELETE FROM public.system_role WHERE id=ANY(${db.array(roles)}::int[])`;
    if(menus.length)await db`DELETE FROM public.system_menus WHERE id=ANY(${db.array(menus)}::int[])`;
    await db.end({timeout:5});
  }
  const wrongType=(id:number)=>createToken(id,"api",md5(password),key);
  return {container,db,app,base,prefix,menu,identity,request,same,head,snapshot,close,wrongType};
}
