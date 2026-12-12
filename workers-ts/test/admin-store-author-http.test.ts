import {afterAll,beforeAll,beforeEach,describe,expect,it,vi} from 'vitest';
import {Hono} from 'hono';
import {eq,sql} from 'drizzle-orm';
import type {AppVariables,Env} from '@/env';
import {createContainerFromDb} from '@/lib/di';
import {systemAdmin,systemRole,systemStore,systemStoreStaff,systemConfig,cityArea} from '@/models/schema';
import {AdminStoreAuthorService} from '@/services/admin/AdminStoreAuthorService';
import {storeActionHash} from '@/services/admin/AdminStoreAuthorInput';
import {requiredAdminPermission,isAdminStoreRecoveryRoute} from '@/services/admin/AdminPermissionService';
import {adminapiRoutes} from '@/routes/adminapi';
import {v1Routes} from '@/routes/v1';
import {errorHandler} from '@/middleware/error';
import {createToken,md5,type TokenType} from '@/utils/jwt';
import {newStoreValues,type StoreAction,type StoreOperation} from '../../view/common/storeAuthor';
import {createAdminStoreFixture} from './helpers/adminStoreFixture';
const wiring=vi.hoisted(()=>({open:vi.fn(),close:vi.fn(async()=>{})}));
vi.mock('@/lib/di',async original=>({...await original<typeof import('@/lib/di')>(),createAdminDatabaseSession:wiring.open}));
const pwd='owned-store-http-password',env={APP_KEY:'owned-store-http-application-key',UPSTASH_REDIS_URL:'',UPSTASH_REDIS_TOKEN:''} as Env;
const actor=(id=1)=>({id,authVersion:md5(pwd),expiresAt:Math.floor(Date.now()/1000)+3600});
type Reply={status:number;headers:Headers;body:{status:number;data:any;msg:string}};
describe('pickup-store full author actual dual-prefix Hono/JWT and restricted SQL',()=>{
 let f:Awaited<ReturnType<typeof createAdminStoreFixture>>,service:AdminStoreAuthorService;
 const app=new Hono<{Bindings:Env;Variables:AppVariables}>();app.onError(errorHandler);app.use('*',async(c,next)=>{c.set('container',f.container);await next();});app.route('/adminapi',adminapiRoutes);app.route('/api',v1Routes);
 beforeAll(async()=>{f=await createAdminStoreFixture();service=new AdminStoreAuthorService(f.container,env);wiring.open.mockImplementation(()=>({container:createContainerFromDb(f.db),close:wiring.close}));vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('HTTP store author must not call providers'));},30000);
 afterAll(async()=>{expect(fetch).not.toHaveBeenCalled();vi.restoreAllMocks();await f?.close();},30000);
 beforeEach(async()=>{await f.reset();wiring.open.mockClear();wiring.close.mockClear();await f.db.insert(systemRole).values([{id:1,rules:'store.view'},{id:2,rules:'store.manage'},{id:3,rules:'attachment.manage'}]);await f.db.insert(systemAdmin).values([{id:1,account:'root',pwd,level:0},{id:2,account:'reader',pwd,level:1,roles:'1'},{id:3,account:'writer',pwd,level:1,roles:'2'},{id:4,account:'other',pwd,level:1,roles:'3'},{id:5,account:'supplier',pwd,level:0,adminType:4},{id:6,account:'foreign',pwd,level:0,relationId:7}]);await f.db.insert(systemStore).values([{id:10,name:'原提货点',phone:'13800000001',address:'历史地址',detailedAddress:'原详细地址',latitude:'原纬度',longitude:'原经度',dayTime:'历史营业值',image:'http://legacy.test/logo.png',erpShopId:9,province:8,oblongImage:'原推荐图',bankCode:'private-bank',isShow:1,isStore:1},{id:20,name:'回收站提货点',isDel:1,isShow:0}]);await f.db.insert(systemStoreStaff).values({id:11,storeId:10,uid:7,pwd:'private-staff-credential',status:1,isManager:1});await f.db.insert(cityArea).values([{id:1,level:1,name:'省'},{id:2,parentId:1,level:2,name:'市'},{id:3,parentId:2,level:3,name:'区'}]);await f.exec("SELECT setval('public.system_store_id_seq',100,false)");});
 const catalogue=()=>f.asAdmin(()=>service.catalog(new URLSearchParams(),actor()));
 async function intent(op:StoreOperation='update',id=10,patch:Record<string,unknown>={},owner=3):Promise<StoreAction>{const c=await catalogue(),r=c.list.find(r=>r.id===id),payload=op==='create'||op==='update'?{...newStoreValues(r),...patch}:op==='show'?{is_show:0}:{};const a:StoreAction={operation_id:crypto.randomUUID(),actor_id:owner,operation:op,target_id:id,payload,revision:c.revision,payload_hash:''};a.payload_hash=storeActionHash(a);return a;}
 async function request(path:string,method='GET',body?:unknown,id=1,options:{type?:TokenType;auth?:string;raw?:string;headers?:Record<string,string>}={}):Promise<Reply>{const token=id?(await createToken(id,options.type??'admin',options.auth??md5(pwd),env.APP_KEY)).token:'';return f.asAdmin(async()=>{const r=await app.request(path,{method,headers:{...options.headers,...(token?{'Authori-zation':`Bearer ${token}`} : {}),'Content-Type':'application/json'},body:options.raw??(body===undefined?undefined:JSON.stringify(body))},env);return{status:r.status,headers:r.headers,body:await r.json() as Reply['body']};});}
 async function snapshot(){const tables=['system_store','system_store_staff','system_admin','system_role','system_config','city_area','admin_store_operation'],rows:Record<string,unknown>={};for(const t of tables)rows[t]=Array.from(await f.db.execute(sql.raw(`SELECT * FROM public.${t} ORDER BY 1`)));return{rows,sequences:Array.from(await f.db.execute(sql`SELECT sequencename,last_value FROM pg_sequences WHERE schemaname='public' ORDER BY sequencename`))};}
 async function unchanged(work:()=>Promise<unknown>){const b=await snapshot();try{return await work();}finally{expect(await snapshot()).toEqual(b);}}
 for(const prefix of ['/adminapi','/api/admin']){
  it(prefix+' uses actual Admin JWT and independent role for a safe complete read including recycle',()=>unchanged(async()=>{const r=await request(prefix+'/merchant/store/author/catalog','GET',undefined,2);expect(r.status).toBe(200);expect(r.headers.get('Cache-Control')).toBe('private, no-store');expect(r.body.data.list.map((r:any)=>r.id)).toEqual([10,20]);expect(JSON.stringify(r.body)).not.toMatch(/private-bank|private-staff-credential/);expect(wiring.open).toHaveBeenCalled();expect(wiring.close).toHaveBeenCalled();}));
  it(prefix+' commits once, replays original result, and reads owner receipt after revoke',async()=>{const a=await intent('update',10,{name:'HTTP编辑'}),first=await request(prefix+'/merchant/store/author/commit','POST',a,3);expect(first.status).toBe(200);expect(first.body.data.state).toBe('committed');expect((await request(prefix+'/merchant/store/author/commit','POST',a,3)).body.data).toEqual(first.body.data);await f.db.update(systemRole).set({rules:''}).where(eq(systemRole.id,2));const r=await request(prefix+'/merchant/store/author/receipt/'+a.operation_id,'GET',undefined,3);expect(r.status).toBe(200);expect(r.body.data).toEqual(first.body.data);});
  it(prefix+' exposes scoped read-only support and legacy map key only to store.manage',async()=>{await f.db.insert(systemConfig).values({menuName:'tengxun_map_key',value:'"owned-browser-key"'});await unchanged(async()=>{for(const path of ['regions','map-config','attachment-categories','attachment-options']){expect((await request(prefix+'/merchant/store/author/'+path,'GET',undefined,3)).status).toBe(200);expect((await request(prefix+'/merchant/store/author/'+path,'GET',undefined,2)).body.status).not.toBe(200);expect((await request(prefix+'/merchant/store/author/'+path,'GET',undefined,4)).body.status).not.toBe(200);}const r=await request(prefix+'/merchant/store/address','GET',undefined,3);expect(r.body.data).toEqual({key:'owned-browser-key'});expect(JSON.stringify(r.body)).not.toContain(env.APP_KEY);});});
  it(prefix+' keeps legacy detail/header/list/options and full unchanged metadata with latlng editing',async()=>{const detail=await request(prefix+'/merchant/store/get_info/10'),info=detail.body.data.info;expect((await request(prefix+'/merchant/store?type=2')).body.data.list.map((r:any)=>r.id)).toEqual([20]);expect((await request(prefix+'/merchant/store/get_header')).body.data.count.recycle.num).toBe(1);expect((await request(prefix+'/merchant/store_list')).body.data).toEqual([{id:10,name:'原提货点'}]);const r=await request(prefix+'/merchant/store/10','POST',{...info,name:'旧页面保存',latlng:'31,121'},3);expect(r.status,r.body.msg).toBe(200);expect(r.body.data).toEqual({id:10});expect((await f.db.select().from(systemStore).where(eq(systemStore.id,10)))[0]).toMatchObject({name:'旧页面保存',province:8,erpShopId:9,bankCode:'private-bank',latitude:'31'.padEnd(25),longitude:'121'.padEnd(25)});});
  it(prefix+' uses legacy explicit show, recycle and restore with source staff cascade',async()=>{const shown=await request(prefix+'/merchant/store/set_show/10/0','PUT',undefined,3);expect(shown.body.status,shown.body.msg).toBe(200);expect(shown.body.data).toEqual({id:10,is_show:0});expect((await f.db.select().from(systemStoreStaff))[0].status).toBe(0);expect((await request(prefix+'/merchant/store/del/10','DELETE',undefined,3)).body.data).toEqual({id:10,is_del:1});expect((await request(prefix+'/merchant/store/del/10','DELETE',undefined,3)).body.data).toEqual({id:10,is_del:0});expect((await f.db.select().from(systemStore).where(eq(systemStore.id,10)))[0].isShow).toBe(0);});
 }
 it('rejects anonymous/App JWT/foreign scope and stale credential before author SQL',async()=>{for(const [id,options]of [[0,{}],[3,{type:'api'}],[5,{}],[6,{}],[3,{auth:md5('changed')}]] as const)await unchanged(async()=>{const r=await request('/adminapi/merchant/store/author/catalog','GET',undefined,id,options);expect(r.body.status).not.toBe(200);});});
 it('404 is unknown until same-owner resolve seals before late delivery',async()=>{const a=await intent();expect((await request('/adminapi/merchant/store/author/receipt/'+a.operation_id,'GET',undefined,3)).body.status).toBe(404);await f.db.update(systemRole).set({rules:'store.view'}).where(eq(systemRole.id,2));expect((await request('/adminapi/merchant/store/author/resolve','POST',a,3)).body.data.state).toBe('not_applied');await f.db.update(systemRole).set({rules:'store.manage'}).where(eq(systemRole.id,2));await unchanged(async()=>expect((await request('/adminapi/merchant/store/author/commit','POST',a,3)).body.status).not.toBe(200));});
 it('another authenticated owner cannot read or seal the same operation UUID',async()=>{const a=await intent();await request('/adminapi/merchant/store/author/resolve','POST',a,3);await unchanged(async()=>{expect((await request('/adminapi/merchant/store/author/receipt/'+a.operation_id,'GET',undefined,1)).body.status).toBe(404);expect((await request('/adminapi/merchant/store/author/resolve','POST',a,1)).body.status).not.toBe(200);});});
 it('strict keys, changed hash, malformed/oversized body and duplicate queries never mutate',async()=>{const a=await intent();for(const value of [{...a,payload_hash:'0'.repeat(64)},{...a,extra:1},{...a,payload:{...a.payload,bank_code:'new'}}])await unchanged(async()=>expect((await request('/adminapi/merchant/store/author/commit','POST',value,3)).body.status).not.toBe(200));for(const raw of ['[1]','{bad',' '.repeat(65537)])await unchanged(async()=>expect((await request('/adminapi/merchant/store/author/commit','POST',undefined,3,{raw})).body.status).not.toBe(200));await unchanged(async()=>expect((await request('/adminapi/merchant/store?page=1&page=2','GET',undefined,3)).body.status).not.toBe(200));});
 it('matches exact route methods and does not grant unknown store children or general attachment management',()=>{for(const prefix of ['/adminapi','/api/admin']){expect(requiredAdminPermission('GET',prefix+'/merchant/store/author/catalog')).toBe('store.view');expect(requiredAdminPermission('GET',prefix+'/merchant/store/author/map-config')).toBe('store.manage');expect(requiredAdminPermission('POST',prefix+'/merchant/store/author/commit')).toBe('store.manage');expect(requiredAdminPermission('PUT',prefix+'/merchant/store/set_show/:id/:isShow')).toBe('store.manage');expect(requiredAdminPermission('PUT',prefix+'/merchant/store/set_show/10/0')).toBe('store.manage');expect(isAdminStoreRecoveryRoute('POST',prefix+'/merchant/store/author/resolve')).toBe(true);for(const [verb,path]of [['GET','author/commit'],['POST','author/map-config'],['GET','unknown/child'],['DELETE','author/catalog']])expect(requiredAdminPermission(verb,prefix+'/merchant/store/'+path)).toBeNull();}});
 const legacy = '/adminapi/store/store';
 async function versioned() {
   const result = await request(legacy + '/get_info/10', 'GET', undefined, 2);
   expect(result.body.data.revision).toMatch(/^[a-f0-9]{64}$/);
   return { headers: { 'Idempotency-Key': crypto.randomUUID(), 'X-Store-Revision': String(result.body.data.revision) } };
 }
 it('uses the store viewer projection and reserves the browser map configuration for managers', async () => {
   await f.db.insert(systemConfig).values({ menuName: 'tengxun_map_key', value: '"owned-browser-key"' });
   await unchanged(async () => {
     for (const suffix of ['?type=1&keywords=原', '?type=2', '/get_info/10']) {
       const r = await request(legacy + suffix, 'GET', undefined, 2);
       expect(r.headers.get('cache-control')).toContain('no-store');
       expect(r.body.status).toBe(200);
       expect(JSON.stringify(r.body)).not.toMatch(/private-bank|private-staff-credential/);
       expect(r.body.data.revision).toMatch(/^[a-f0-9]{64}$/);
       expect(r.body.data.info?.id ?? r.body.data.list[0].id).toBe(suffix === '?type=2' ? 20 : 10);
       for (const role of [0, 4, 5, 6]) expect((await request(legacy + suffix, 'GET', undefined, role)).body.status).not.toBe(200);
     }
     expect((await request(legacy + '/address', 'GET', undefined, 2)).body.status).toBe(400011);
     expect((await request(legacy + '/address', 'GET', undefined, 3)).body.data).toEqual({ key: 'owned-browser-key' });
     for (const bad of ['?type=3', '?limit=101', '?keyword=a&keywords=b', '?keyword=%25', '/get_info/01', '/get_info/10?id=2'])
       expect((await request(legacy + bad, 'GET', undefined, 2)).body.status).toBe(400);
   });
 });
 it('rejects wrong roles, conflicting ids, unversioned operations, duplicate fields and nonempty toggle bodies', async () => {
   const intent = await versioned();
   await unchanged(async () => {
     for (const [path, method] of [['/10', 'POST'], ['/del/10', 'DELETE'], ['/set_show/10/0', 'PUT']] as const) {
       const body = method === 'POST' ? { name: '修改' } : undefined;
       expect((await request(legacy + path, method, body, 2, intent)).body.status).toBe(400011);
       expect((await request(legacy + path, method, body, 3)).body.status).toBe(412);
       if (method !== 'POST') expect((await request(legacy + path, method, { id: 10 }, 3, intent)).body.status).toBe(400);
     }
     for (const body of [{ id: 11, name: '改名' }, { bank_code: '入参' }, { erp_shop_id: 7 }, {}])
       expect((await request(legacy + '/10', 'POST', body, 3, intent)).body.status).toBe(400);
     expect((await request(legacy + '/10', 'POST', undefined, 3, { ...intent, raw: '{"name":"A","name":"B"}' })).body.status).toBe(400);
     expect((await request(legacy + '/set_show/10/2', 'PUT', undefined, 3, intent)).body.status).toBe(400);
   });
 });
 it('creates once with platform media and preserves uneditable historical metadata on edits', async () => {
   const data = { ...newStoreValues(), name: '新提货点', phone: '13900000001', address: '省,市,区', detailed_address: '新详细地址',
     latitude: '0', longitude: '121.5', image: 'https://static.test/new.png' };
   const create = await versioned();
   const created = await request(legacy + '/0', 'POST', data, 3, create);
   expect(created.body.status, created.body.msg).toBe(200);
   expect(created.body.data.id).toBe(100);
   await unchanged(async () => {
     expect((await request(legacy + '/0', 'POST', data, 3, create)).body.status).toBe(409);
     expect((await request(legacy + '/0', 'POST', data, 3, { headers: { ...(await versioned()).headers,
       'Idempotency-Key': create.headers['Idempotency-Key'] } })).body.status).toBe(409);
   });
   const update = await request(legacy + '/10', 'POST', { name: '修改', latlng: '31,121' }, 3, await versioned());
   expect(update.body.status, update.body.msg).toBe(200);
   expect((await f.db.select().from(systemStore).where(eq(systemStore.id, 10)))[0])
     .toMatchObject({ name: '修改', erpShopId: 9, bankCode: 'private-bank', latitude: '31'.padEnd(25), longitude: '121'.padEnd(25) });
 });
 it('updates active staff and refuses replay before selecting recycle or restore', async () => {
   const stale = await versioned();
   const show = await request(legacy + '/set_show/10/0', 'PUT', undefined, 3, await versioned());
   expect(show.body.data).toEqual({ id: 10, is_show: 0 });
   expect((await f.db.select().from(systemStoreStaff))[0].status).toBe(0);
   const recycle = (options: Awaited<ReturnType<typeof versioned>>) => request(legacy + '/del/10', 'DELETE', undefined, 3, options);
   expect((await recycle(stale)).body.status).toBe(409);
   const pending = await versioned();
   expect((await recycle(pending)).body.data).toEqual({ id: 10, is_del: 1 });
   await unchanged(async () => expect((await recycle(pending)).body.status).toBe(409));
   expect((await recycle(await versioned())).body.data).toEqual({ id: 10, is_del: 0 });
 });
});
