import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { afterAll,beforeAll,beforeEach,expect,it,vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { systemLog,systemMenus,systemTimer } from '@/models/schema';
import { ADMIN_TIMER_DELETE_SQL } from '@/migrations/adminLegacyTimerDeletion';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const {open}=vi.hoisted(()=>({open:vi.fn()}));
vi.mock('@/lib/di',async orig=>({...await orig<typeof import('@/lib/di')>(),createAdminDatabaseSession:open}));
const base='/adminapi/system/timer/', path=base+'del/3';
const grant='timer_delete.manage', view='legacy_runtime.view', both=view+',system.manage', full=both+','+grant;
const denied=[view,grant,both,both+',992',view+','+grant,'system.manage,'+grant,full+',config.view'];
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async()=>{
  vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('Unexpected external request'));
  f=await adminLegacyHttp([systemTimer,systemLog],[full,...denied]);
  open.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values({id:992,apiUrl:'system/timer/del/:id',access:1,authType:2,methods:'GET',uniqueAuth:grant});
  const [db]=await f.db.execute(sql`select current_database() as name`);
  await f.exec(`update system_admin set division_id=1 where id=8107;
    create role timer_owner nologin; create role timer_admin nologin;
    grant create on database "${db.name}" to timer_owner;
    grant select,update(is_del) on system_timer to timer_owner;
    grant select,update on system_admin,system_role to timer_admin;
    grant select on system_timer,system_menus to timer_admin;
    grant select,insert on system_log to timer_admin;
    grant usage on sequence system_log_id_seq to timer_admin;
    set role timer_owner;
    ${ADMIN_TIMER_DELETE_SQL}
    grant usage on schema cinashop_timer to timer_admin;
    grant execute on function cinashop_timer.remove_closed_v1(integer,text,jsonb) to timer_admin;
    reset role;`);
},30000);
afterAll(async()=>{try{expect(fetch).not.toHaveBeenCalled();}finally{vi.restoreAllMocks();await f?.close();}});
beforeEach(async()=>{
  await f.exec(`reset role; truncate system_timer,system_log restart identity;
    update system_role set rules='${full}' where id=8100;
    insert into system_timer(id,name,mark,is_open,is_del,cycle) values
      (3,'自动确认收货','auto_take',0,0,'30'),(4,'自动确认收货','auto_take',1,0,'20'),(5,'旧目录','old',0,1,'1');`);
});
function headers(key:string,revision?:string,id=3) {
  return {'Idempotency-Key':key,'X-Admin-Confirmed':['timer-delete',id,revision??'preview',key].join(':'),
    ...(revision?{'If-Match':'"'+revision+'"'}:{})};
}
async function call(url=path,h:Record<string,string>=headers(crypto.randomUUID()),role:string|null=full) {
  await f.exec('set role timer_admin');
  try {
    const response=await f.request(url,role,'GET',undefined,h);
    if(url.includes('/del/')) expect(response.headers.get('cache-control')).toContain('private, no-store');
    const result=await response.text();
    expect(result).not.toMatch(/cinashop_timer|system_log|system_timer|timer_owner/i);
    return JSON.parse(result);
  } finally {await f.exec('reset role');}
}
async function preview() {
  const key=crypto.randomUUID(), r=await call(path,headers(key));
  expect(r).toMatchObject({status:200,data:{preview:true,request_id:key,id:3,name:'自动确认收货',mark:'auto_take',revision:expect.stringMatching(/^[a-f0-9]{64}$/)}});
  return headers(key,r.data.revision);
}
const rows=()=>f.db.select().from(systemTimer).orderBy(systemTimer.id);
const logs=()=>f.db.select().from(systemLog);

it('removes exactly one closed historical row from both directories and leaves the live Worker mapping alone',async()=>{
  const original=await rows(), h=await preview();
  expect(await rows()).toEqual(original);
  expect(await logs()).toHaveLength(0);
  expect((await call(base+'index',{},view)).data.count).toBe(2);
  for (const replayed of [false,true]) expect(await call(path,h)).toMatchObject({status:200,data:{preview:false,id:3,removed:true,replayed}});
  expect(await rows()).toEqual([{...original[0],isDel:1},...original.slice(1)]);
  expect(await logs()).toMatchObject([{path:'/system/timer/del/3',adminId:8100,type:'legacy_timer_delete',method:'GET'}]);
  for(const prefix of [base,'/api/admin/system/timer/']) {
    expect((await call(prefix+'index',{},view)).data).toMatchObject({list:[{id:4,is_open:1,worker_job:'auto_receipt'}],count:1});
    expect((await call(prefix+'one/3',{},view)).status).toBe(400);
    expect((await call(prefix+'one/4',{},view)).data.id).toBe(4);
  }
  expect((await call()).status).toBe(409);
});
it('requires explicit same-origin GET confirmation and independent live platform rights',async()=>{
  expect(requiredAdminPermission('GET',path)).toBe(grant);
  for(const role of [...denied,'customer',null]) expect((await call(path,undefined,role)).status).not.toBe(200);
  const h=headers(crypto.randomUUID());
  for(const url of [base+'del/03',base+'del/%33',path+'?id=3']) expect((await call(url,h)).status).toBe(400);
  for(const [name,value] of [['X-Admin-Confirmed',''],['Sec-Fetch-Dest','document'],['Sec-Purpose','prefetch'],
    ['Origin','https://other.invalid'],['Range','bytes=1-2'],['X-Store-Id','8'],['If-Match','*']])
    expect((await call(path,{...h,[name]:value})).status).toBe(400);
  expect((await f.request(path,full,'HEAD',undefined,h)).status).toBe(405);
  for(const id of [4,5,6]) expect((await call(base+'del/'+id,headers(crypto.randomUUID(),undefined,id))).status).toBe(409);
  const commit=await preview();
  await f.exec(`update system_role set rules='${both}' where id=8100`);
  expect((await call(path,commit)).status).toBe(400011);
  expect(await logs()).toHaveLength(0);
});
it('rejects stale versions, privileges outside the single column, and rolls back failed receipts',async()=>{
  const h=await preview();
  await f.exec("update system_timer set cycle='31' where id=3");
  expect((await call(path,h)).status).toBe(409);
  const commit=await preview(), original=await rows();
  await f.exec('grant update(is_open) on system_timer to timer_owner');
  try {expect((await call(path,commit)).status).not.toBe(200);}
  finally {await f.exec('revoke update(is_open) on system_timer from timer_owner');}
  await f.exec('alter table system_log add constraint no_log check(false)');
  try {expect((await call(path,commit)).status).not.toBe(200);}
  finally {await f.exec('alter table system_log drop constraint no_log');}
  expect(await logs()).toHaveLength(0);
  expect(await rows()).toEqual(original);
  expect((await call(path,commit)).status).toBe(200);
});

it('mounts the admin form, requires the exact task mark and retries a lost receipt once',async()=>{
  const record={id:3,mark:'auto_take',name:'自动确认收货',is_open:0};
  const admin = resolve(import.meta.dirname, '../../view/admin-ts');
  const require = createRequire(resolve(admin, 'package.json'));
  const { parse, compileScript, compileTemplate } = require('@vue/compiler-sfc');
  const filename = resolve(admin, 'src/components/LegacyTimerDeletion.vue');
  const { descriptor, errors } = parse(readFileSync(filename, 'utf8'), { filename });
  expect(errors).toEqual([]);
  const script = compileScript(descriptor, { id: 'timer-del' });
  expect(compileTemplate({ source: descriptor.template.content, filename, id: 'timer-del',
    compilerOptions: { bindingMetadata: script.bindings } }).errors).toEqual([]);
  const bundle = await build({ absWorkingDir: admin, bundle: true, platform: 'node', format: 'cjs',
    alias: { '@': resolve(admin, 'src') }, write: false, external: ['axios', 'vue'],
    define: { 'import.meta.env.DEV': 'false' },
    stdin: { loader: 'ts', resolveDir: resolve(filename, '..'), contents: script.content + "\nexport { default as http } from '@/utils/request';" } });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', bundle.outputFiles[0].text)(require, module, module.exports);
  const { default: component, http } = module.exports as {
    default: { setup(props: object, context: object): any };
    http: { getUri(config: unknown): string; defaults: { adapter?: (config: any) => Promise<unknown> } };
  };
  const { createRenderer } = require('vue');
  const renderer = createRenderer({
    createComment: () => ({}), insert() {}, remove() {}, parentNode: () => null, nextSibling: () => null,
  });

  let view: ReturnType<typeof component.setup>;
  const emit = vi.fn();
  const app = renderer.createApp({ setup() { view = component.setup({row:record}, { expose() {}, emit }); return () => null; } });
  const token = 'fixture-session';
  vi.stubGlobal('localStorage',{ getItem:(key:string) => key==='admin_token' ? token : JSON.stringify({
    userInfo:{ id:8100, level:1, division_id:0 }, uniqueAuth:full.split(','), menus:[],
  }) });

  vi.stubGlobal('window',new EventTarget());
  const sent:string[]=[];
  http.defaults.adapter=async config=>{
    const h=config.headers;
    expect(config.method).toBe('get');
    expect(config.data).toBeUndefined();
    expect(http.getUri(config)).toBe(path);
    sent.push(h['Idempotency-Key']);
    const data=await call(path,{
      'Idempotency-Key':h['Idempotency-Key'],'X-Admin-Confirmed':h['X-Admin-Confirmed'],
      ...(h['If-Match']?{'If-Match':h['If-Match']}:{}),
    });
    if(sent.length===2) throw Error('simulated lost receipt');
    return {config,data,status:200,headers:{}};
  };
  try {
    app.mount({});
    await view.submit();
    expect(view.review.value.mark).toBe(record.mark);
    view.typed.value='wrong';
    await view.submit();
    expect(sent).toHaveLength(1);
    view.typed.value=record.mark;
    await Promise.all([view.submit(),view.submit()]);
    expect(view.error.value).toContain('暂未确认');
    expect(emit).not.toHaveBeenCalled();
    expect(await logs()).toHaveLength(1);
    await view.submit();
    expect(emit).toHaveBeenCalledWith('removed');
    expect(sent).toEqual([sent[0],sent[0],sent[0]]);
    expect(await logs()).toHaveLength(1);
    app.unmount();
    await view.submit();
    expect(sent).toHaveLength(3);
  } finally {vi.unstubAllGlobals();}
});
