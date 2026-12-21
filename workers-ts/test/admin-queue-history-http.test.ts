import { transform } from "esbuild";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { queueAuxiliary as line, queueList as job, storeOrder as order } from "@/models/schema";
import { ApiErrorCode } from "@/utils/errors";
import { adminLegacyHttp } from "./helpers/adminLegacyHttp";

const {session}=vi.hoisted(()=>({session:vi.fn()}));
vi.mock("@/lib/di",async original=>({...await original<typeof import("@/lib/di")>(),createAdminDatabaseSession:session}));
const grant="legacy_runtime.view",division=grant+",order.view",prefixes=["/adminapi","/api/admin"];
const list="/queue/index", detail="/queue/delivery/log/80/5";
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;

beforeAll(async()=>{
  vi.spyOn(globalThis,"fetch").mockRejectedValue(Error("No remote calls"));
  f=await adminLegacyHttp([job,line,order],[grant,division,"order.manage"]);
  session.mockReturnValue(f.session);
  await f.exec("update system_admin set division_id=2 where id=8101; alter table queue_list add primary key(id,type,status)");
},30000);
afterAll(async()=>{try{expect(fetch).not.toHaveBeenCalled();}finally{vi.restoreAllMocks();await f?.close();}});
beforeEach(async()=>{
  await f.exec("truncate queue_list,queue_auxiliary,store_order restart identity");
  await f.db.insert(job).values([
    {id:80,source:"admin",type:9,status:3,totalNum:2,surplusNum:1,addTime:43,title:"PRIVATE-title",executeKey:"PRIVATE-key",queueInValue:"PRIVATE-parameters"},
    {id:81,source:"home",type:10,status:1,totalNum:1,addTime:42},
  ]);
  await f.db.insert(line).values([11,12].map((oid,i)=>({id:i+1,bindingId:80,type:5,status:i+1,relationId:oid,addTime:70,
    other:'{"phone":"13900000077","content":"PRIVATE-raw"}'})));
  await f.db.insert(order).values([11,12].map(id=>({id,orderId:"PRIVATE-"+id,uid:55})));
});
const state=async()=>[await f.db.select().from(job),await f.db.select().from(line),await f.db.select().from(order)];
async function read(path:string,role:string|null=grant,headers?:Record<string,string>){
  const response=await f.request(path,role,"GET",undefined,headers);
  const raw=await response.text();
  expect(raw).not.toMatch(/PRIVATE|13900000077|queue_in_value|queue_auxiliary|store_order/iu);
  const result=JSON.parse(raw);
  if(result.status===200)expect(response.headers.get("cache-control")).toContain("no-store");
  return result;
}

it.each(prefixes)("projects safe task and order history through %s in a read-only snapshot",async prefix=>{
  const before=await state();
  expect(await read(prefix+list+"?page=1&limit=1")).toMatchObject({status:200,data:{count:2,list:[
    {id:80,type:9,execute_key:"",has_payload:true,type_cn:"批量配送",is_show_log:true,success_num:1}]}});
  expect(await read(prefix+list+"?status=1&type=10")).toMatchObject({status:200,data:{count:1,list:[
    {id:81,is_show_log:false,has_payload:false}]}});
  expect(await read(prefix+detail+"?page=2&limit=1")).toMatchObject({status:200,data:{count:2,list:[
    {id:1,binding_id:80,relation_id:11,type:5,status:1,other:""}]}});
  expect(await read(prefix+detail+"?status=2")).toMatchObject({status:200,data:{count:1,list:[
    {id:2,relation_id:12,other:""}]}});
  expect(await state()).toEqual(before);
});

it.each(prefixes)("checks the actor, division and original query at %s",async prefix=>{
  for(const path of [prefix+detail,prefix+list]){
    expect((await read(path,null)).status).toBe(ApiErrorCode.ERR_LOGIN);
    for(const role of [division,"order.manage"])expect((await read(path,role)).status).toBe(ApiErrorCode.ERR_AUTH);
    for(const suffix of ["?page=1&page=2","?page=01","?limit=1e1","?limit=101","?status=","?supplier_id=9"])
      expect((await read(path+suffix)).status).toBe(400);
    expect((await read(path,grant,{"X-Store-ID":"1"})).status).toBe(400);
  }
  for(const suffix of ["?type=5","?other=1"])expect((await read(prefix+detail+suffix)).status).toBe(400);
  expect((await read(prefix+detail.slice(0,-1)+"3")).status).toBe(404);
});
it.each([
  "insert into queue_list(id,type,status) values(80,9,2)",
  "update queue_list set source='home' where id=80",
  "update queue_list set is_del=1 where id=80",
  "update queue_list set total_num=3 where id=80",
  "update queue_auxiliary set type=3 where id=1",
  "update queue_auxiliary set relation_id=12 where id=1",
  "update store_order set supplier_id=4 where id=11",
  "update store_order set division_id=4 where id=11",
  "update store_order set store_id=4 where id=11",
  "delete from store_order where id=11",
])("checks the entire job before status filtering after %s",async change=>{
  await f.exec(change);
  const before=await state();
  for(const prefix of prefixes)expect((await read(prefix+detail+"?status=2")).status).toBe(404);
  expect(await state()).toEqual(before);
});
it("rejects delegated orders including a non-displayed row",async()=>{
  await f.exec("create table store_order_fulfillment_assignment(order_id integer,root_order_id integer); insert into store_order_fulfillment_assignment values (17,11)");
  try{expect((await read(prefixes[0]+detail+"?status=2")).status).toBe(404);}
  finally{await f.exec("drop table store_order_fulfillment_assignment");}
});

it("drops stale queue detail on reselection, close and admin session change",async()=>{
  const root=resolve(import.meta.dirname,"../../view/admin-ts"),require=createRequire(resolve(root,"package.json"));
  const vue=require("vue"),compiler=require("@vue/compiler-sfc");
  const filename=resolve(root,"src/pages/operations/LegacyRuntimeHistory.vue");
  const {descriptor,errors}=compiler.parse(readFileSync(filename,"utf8"),{filename});
  expect(errors).toEqual([]);
  const script=compiler.compileScript(descriptor,{id:"queue-history"});
  expect(compiler.compileTemplate({source:descriptor.template.content,filename,id:"queue-history",
    compilerOptions:{bindingMetadata:script.bindings}}).errors).toEqual([]);
  const {code}=await transform(script.content,{format:"cjs",loader:"ts"});
  const auth=vue.reactive({token:"first"});
  type Reply={list:{binding_id:number;type:number}[]};
  const pending=new Map<number,(value:Reply)=>void>();
  const api={
    apiLegacyQueues:async()=>({list:[{id:80}],count:1}),
    apiLegacyTimers:async()=>({list:[],count:0}),
    apiLegacyQueueLogs:(id:number)=>new Promise<Reply>(resolve=>pending.set(id,resolve)),
  };
  const error=vi.fn();
  function load(name:string){
    if(name==="vue")return vue;
    if(name==="element-plus")return {ElMessage:{error}};
    if(name==="@/stores/auth")return {useAuthStore:()=>auth};
    if(name==="@/api/legacyRuntime")return api;
    if(name.startsWith("@/components/") || name.startsWith("@/api/"))return {};
    throw Error(name);
  }
  const module={exports:{}};
  new Function("require","module","exports",code)(load,module,module.exports);
  const component=(module.exports as {default:{setup(props:object,context:object):any}}).default;
  const renderer=vue.createRenderer({createComment:()=>({}),insert(){},remove(){},parentNode:()=>null,nextSibling:()=>null});
  let view:ReturnType<typeof component.setup>;
  const app=renderer.createApp({setup(){view=component.setup({},{expose(){}});return ()=>null;}});
  const open=(id:number)=>view.openLogs({id,cache_type:5,type_cn:"批量配送"});
  const finish=(id:number,actual=id)=>pending.get(id)!({list:[{binding_id:actual,type:5}]});
  try{
    app.mount({});
    const old=open(80),current=open(82);
    finish(82);await current;
    finish(80);await old;
    expect(view.logs.value).toEqual([{binding_id:82,type:5}]);
    const mismatched=open(84);finish(84,80);await mismatched;
    expect(error).toHaveBeenCalledOnce();
    expect(view.logs.value).toEqual([]);
    const closed=open(85);view.closeLogs();finish(85);await closed;
    expect(view.logs.value).toEqual([]);
    const next=open(86);auth.token="second";finish(86);await next;
    expect(view.logs.value).toEqual([]);
    expect(view.queues.value).toEqual([]);
    expect(view.logDrawer.value).toBe(false);
  }finally{app.unmount();}
});
