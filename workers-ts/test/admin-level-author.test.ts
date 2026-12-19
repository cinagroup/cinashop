import {afterAll,beforeAll,beforeEach,describe,expect,it,vi} from 'vitest';
import {Hono} from 'hono';
import {createHash} from 'node:crypto';
import {eq,sql} from 'drizzle-orm';
import type {AppVariables,Env} from '@/env';
import {createContainerFromDb} from '@/lib/di';
import {systemAdmin,systemRole,systemMenus,systemUserLevel,user,userLevel,systemAttachment} from '@/models/schema';
import {AdminLevelAuthorService} from '@/services/admin/AdminLevelAuthorService';
import {levelActionHash} from '@/services/admin/AdminLevelAuthorInput';
import {adminapiRoutes} from '@/routes/adminapi';
import {v1Routes} from '@/routes/v1';
import {requiredAdminPermission,isAdminLevelRecoveryRoute} from '@/services/admin/AdminPermissionService';
import {errorHandler} from '@/middleware/error';
import {createToken,md5} from '@/utils/jwt';
import {newLevelValues,type LevelAction,type LevelOperation} from '../../view/common/levelAuthor';
import {createAdminLevelFixture} from './helpers/adminLevelFixture';
const wiring=vi.hoisted(()=>({open:vi.fn(),close:vi.fn(async()=>{})}));
vi.mock('@/lib/di',async original=>({...await original<typeof import('@/lib/di')>(),createAdminDatabaseSession:wiring.open}));
const env={APP_KEY:'owned-level-author-local-key',UPSTASH_REDIS_URL:'',UPSTASH_REDIS_TOKEN:''} as Env,pwd='owned-level-author-password';
const actor=(id=1)=>({id,authVersion:md5(pwd),expiresAt:Math.floor(Date.now()/1000)+3600});
const values=(patch:Record<string,unknown>={})=>({name:'新增等级',grade:4,discount:'95.5',exp_num:2000,icon:'/api/assets/1',image:'/api/assets/2',color:'#336699',is_show:0,explain:'等级说明',...patch});
describe('ordinary member-level complete author actual restricted SQL and Hono/JWT',()=>{
 let f:Awaited<ReturnType<typeof createAdminLevelFixture>>,s:AdminLevelAuthorService;
 const app=new Hono<{Bindings:Env;Variables:AppVariables}>();app.onError(errorHandler);app.use('*',async(c,next)=>{c.set('container',f.container);await next();});app.route('/adminapi',adminapiRoutes);app.route('/api',v1Routes);
 beforeAll(async()=>{f=await createAdminLevelFixture();s=new AdminLevelAuthorService(f.container,env);wiring.open.mockImplementation(()=>({container:createContainerFromDb(f.db),close:wiring.close}));vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('Local metadata author must not fetch external resources'));},30000);
 beforeEach(async()=>{await f.reset();await f.db.insert(systemRole).values([{id:1,rules:'level.view'},{id:2,rules:'level.manage'},{id:3,rules:'attachment.manage'}]);await f.db.insert(systemAdmin).values([{id:1,account:'root',pwd,level:0},{id:2,account:'reader',pwd,level:1,roles:'1'},{id:3,account:'writer',pwd,level:1,roles:'2'},{id:4,account:'unrelated',pwd,level:1,roles:'3'},{id:5,account:'supplier',pwd,level:0,adminType:4},{id:6,account:'scoped',pwd,level:0,relationId:7}]);await f.db.insert(systemAttachment).values([1,2].map(attId=>({attId,type:1,relationId:0,moduleType:1,fileType:1,imageType:8,attDir:`/api/assets/${attId}`,sattDir:`/api/assets/${attId}`,name:`attachments/admin/1/2026/10/level-${attId}.png`,attType:'image/png'})));await f.db.insert(systemUserLevel).values([{id:10,name:'一级',grade:1,expNum:10,discount:'95.50',icon:'/api/assets/1',image:'/api/assets/2',color:'#336699',explain:'原说明',money:'9.80',validDate:30,isForever:1,isPay:1,isShow:1},{id:11,name:'二级',grade:2,expNum:100,discount:'0.00',icon:'http://legacy.example/icon.png',image:'javascript:bad',color:'legacy-color',explain:null},{id:12,merId:9,name:'外部历史级',grade:3,expNum:1000,discount:'100.00'}]);await f.exec("SELECT setval('public.system_user_level_id_seq',100,false)");});
 afterAll(async()=>{expect(fetch).not.toHaveBeenCalled();vi.restoreAllMocks();await f?.close();},30000);
 const catalog=(id=1)=>f.asAdmin(()=>s.catalog(new URLSearchParams(),actor(id)));
 async function intent(operation:LevelOperation,target_id=10,payload:Record<string,unknown>={},id=1){const revision=(await catalog()).revision,a:LevelAction={operation_id:crypto.randomUUID(),actor_id:id,operation,target_id,revision,payload,payload_hash:''};a.payload_hash=createHash('sha256').update(JSON.stringify({domain:'level-author-v1',actor_id:a.actor_id,operation_id:a.operation_id,operation:a.operation,target_id:a.target_id,revision:a.revision,payload:a.payload})).digest('hex');return a;}
 const mutate=(a:LevelAction,id=a.actor_id)=>f.asAdmin(()=>s.mutate(a,actor(id)));
 async function draft(id=10,patch:Record<string,unknown>={}){return {...newLevelValues((await catalog()).list.find(r=>r.id===id)),...patch};}
 async function snapshot(){return {definitions:await f.db.select().from(systemUserLevel).orderBy(systemUserLevel.id),users:await f.db.select().from(user).orderBy(user.uid),history:await f.db.select().from(userLevel).orderBy(userLevel.id),attachments:await f.db.select().from(systemAttachment).orderBy(systemAttachment.attId),receipts:Array.from(await f.db.execute(sql`SELECT * FROM public.admin_level_operation ORDER BY operation_id`))};}
 async function unchanged(work:()=>Promise<unknown>){const before=await snapshot();try{return await work();}finally{expect(await snapshot()).toEqual(before);}}
 async function request(path:string,method='GET',body?:unknown,id=1,auth=md5(pwd)){const token=id?(await createToken(id,'admin',auth,env.APP_KEY)).token:'';return f.asAdmin(async()=>{const r=await app.request(path,{method,headers:{...(token?{'Authori-zation':`Bearer ${token}`} : {}),'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)},env);return {status:r.status,headers:r.headers,body:await r.json() as {status:number;data:any;msg:string}};});}
 it('reads all seventeen original columns, safe two previews, foreign readonly rows and full references without writes',async()=>{await f.db.insert(user).values([{uid:7,level:10},{uid:8,level:10,isDel:1}]);await unchanged(async()=>{const c=await catalog();expect(c.write_ready).toBe(true);expect(c.list.map(r=>r.id)).toEqual([10,11,12]);expect(c.list[0]).toMatchObject({money:'9.80',validDate:30,isForever:1,isPay:1,in_use:2,discount:'95.50',icon:'/api/assets/1'});expect(c.list[0].icon_preview).toMatch(/^\/api\/assets\/1\?expires=/);expect(c.list[1].icon_preview).toBe('https://legacy.example/icon.png');expect(c.list[1].image_preview).toBe('');});});
 for(const change of ["NEW.name := 'trigger changed';","NEW.mer_id := 7;","NEW.discount := 1;","NEW.is_forever := 0;"])it('create rejects INSERT trigger field replacement '+change,async()=>{await f.exec(`CREATE FUNCTION public.owned_level_insert_change() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN ${change} RETURN NEW; END$$; CREATE TRIGGER owned_level_insert_change BEFORE INSERT ON public.system_user_level FOR EACH ROW EXECUTE FUNCTION public.owned_level_insert_change()`);try{const a=await intent('create',0,values());await unchanged(()=>expect(mutate(a)).rejects.toThrow(/新增字段回读/));}finally{await f.exec('DROP TRIGGER owned_level_insert_change ON public.system_user_level; DROP FUNCTION public.owned_level_insert_change()');}});
 it('historical long UTF8 explanation can commit and resolve the original full action through Hono',async()=>{const explain='汉'.repeat(45000);await f.db.update(systemUserLevel).set({explain}).where(eq(systemUserLevel.id,10));const a=await intent('update',10,await draft(10,{name:'长说明保留'}));expect(Buffer.byteLength(JSON.stringify(a))).toBeGreaterThan(128*1024);expect((await request('/adminapi/level/author/commit','POST',a)).body.status).toBe(200);const b=await intent('update',10,await draft(10,{name:'待封存'}));expect((await request('/api/admin/level/author/resolve','POST',b)).body.data.state).toBe('not_applied');expect((await f.db.select().from(systemUserLevel).where(eq(systemUserLevel.id,10)))[0].explain).toBe(explain);});
 it('creates all nine fields, preserves inactive metadata on edit, shows and soft deletes with same-transaction receipts',async()=>{const a=await intent('create',0,values()),made=await mutate(a);expect(made.result.id).toBe(100);expect((await f.db.select().from(systemUserLevel).where(eq(systemUserLevel.id,100)))[0]).toMatchObject({merId:0,money:'0.00',validDate:0,isForever:1,isPay:0,isDel:0});const [original]=await f.db.select().from(systemUserLevel).where(eq(systemUserLevel.id,10));await mutate(await intent('update',10,await draft(10,{name:'更名',discount:'95.5'})));const [updated]=await f.db.select().from(systemUserLevel).where(eq(systemUserLevel.id,10));expect(updated).toEqual({...original,name:'更名'});await mutate(await intent('show',100,{is_show:1}));await mutate(await intent('delete',100));expect((await f.db.select().from(systemUserLevel).where(eq(systemUserLevel.id,100)))[0].isDel).toBe(1);expect(await f.asAdmin(()=>s.receipt(a.operation_id,new URLSearchParams(),actor()))).toEqual(made);});
 for(const discount of ['0','95.5','100'])it(`stores discount ${discount} without changing pricing consumers`,async()=>{await mutate(await intent('update',10,await draft(10,{discount})));expect((await f.db.select().from(systemUserLevel).where(eq(systemUserLevel.id,10)))[0].discount).toBe(Number(discount).toFixed(2));});
 for(const patch of [{name:'二级'},{grade:2},{exp_num:100},{grade:0},{exp_num:0},{grade:1.5},{discount:'1e2'},{discount:'100.01'},{discount:''},{name:''},{explain:''},{color:'red'},{icon:''},{image:''},{icon:'/api/assets/1?expires=1&signature=old'},{image:'javascript:bad'},{is_show:2},{money:'0.00'},{mer_id:9}])it(`rejects new invalid or duplicate ${JSON.stringify(patch)} without any partial write`,async()=>{await unchanged(async()=>{await expect(mutate(await intent('create',0,values(patch)))).rejects.toThrow();});});
 for(const exp_num of [10,1000,9,1001])it(`checks strict adjacent experience ${exp_num}`,async()=>{await unchanged(async()=>{await expect(mutate(await intent('update',11,await draft(11,{exp_num})))).rejects.toThrow();});});
 it('historical grade/experience zero and unknown values stay unchanged during a cosmetic edit',async()=>{await f.db.update(systemUserLevel).set({grade:0,expNum:0,color:'bad history',icon:'javascript:old',discount:'0.00',explain:null}).where(eq(systemUserLevel.id,10));const [before]=await f.db.select().from(systemUserLevel).where(eq(systemUserLevel.id,10));await mutate(await intent('update',10,await draft(10,{discount:'0'})));expect((await f.db.select().from(systemUserLevel).where(eq(systemUserLevel.id,10)))[0]).toEqual(before);});
 it('same UUID exact replay precedes stale catalog check; modified payload or foreign owner conflicts',async()=>{const a=await intent('update',10,await draft(10,{name:'原请求'})),r=await mutate(a);await f.db.update(systemUserLevel).set({color:'#ffffff'}).where(eq(systemUserLevel.id,11));expect(await mutate(a)).toEqual(r);const altered={...a,payload:{...a.payload,name:'不同'}};altered.payload_hash=levelActionHash(altered);await unchanged(()=>expect(mutate(altered)).rejects.toThrow(/标识/));await unchanged(()=>expect(mutate(a,3)).rejects.toThrow(/归属/));});
 it('stale catalog refuses and explicit resolve terminally seals the missing operation',async()=>{const a=await intent('update',10,await draft());await f.db.update(systemUserLevel).set({grade:7}).where(eq(systemUserLevel.id,12));await unchanged(()=>expect(mutate(a)).rejects.toThrow(/目录已变化/));expect((await f.asAdmin(()=>s.resolve(a,actor()))).state).toBe('not_applied');await unchanged(()=>expect(mutate(a)).rejects.toThrow(/封存/));});
 it('owner receipt and terminal resolution survive grant revocation while other owners cannot read it',async()=>{const a=await intent('show',10,{is_show:0},3),r=await mutate(a);await f.db.update(systemRole).set({rules:''}).where(eq(systemRole.id,2));expect(await f.asAdmin(()=>s.receipt(a.operation_id,new URLSearchParams(),actor(3)))).toEqual(r);expect(await f.asAdmin(()=>s.resolve(a,actor(3)))).toEqual(r);await unchanged(()=>expect(f.asAdmin(()=>s.receipt(a.operation_id,new URLSearchParams(),actor(2)))).rejects.toThrow());});
 for(const id of [2,4,5,6])it(`live actor ${id} cannot author from stale UI`,async()=>{const a=await intent('create',0,values(),id);await unchanged(()=>expect(mutate(a)).rejects.toThrow());});
 it('foreign scope and deleted definitions are never revived through modern or legacy writes',async()=>{await unchanged(async()=>{await expect(mutate(await intent('show',12,{is_show:1}))).rejects.toThrow(/非平台/);await expect(mutate(await intent('delete',12))).rejects.toThrow(/非平台/);});await f.db.update(systemUserLevel).set({isDel:1}).where(eq(systemUserLevel.id,10));await unchanged(()=>expect(f.asAdmin(()=>s.legacy('update',10,{name:'revive'},actor()))).rejects.toThrow(/不存在/));});
 for(const account of [{uid:9,level:10},{uid:9,level:10,isDel:1},{uid:9,level:10,status:0}])it(`any user.level reference blocks deletion ${JSON.stringify(account)}`,async()=>{await f.db.insert(user).values(account);await unchanged(async()=>{await expect(mutate(await intent('delete'))).rejects.toThrow(/用户正在使用/);});});
 it('unreferenced definition/history soft-delete together preserving every other history field',async()=>{await f.db.insert(userLevel).values([{id:1,uid:7,levelId:10,grade:1,mark:'历史',status:0,validTime:30},{id:2,uid:8,levelId:10,isDel:1,discount:80},{id:3,uid:7,levelId:11,grade:2,status:1}]);const history=await f.db.select().from(userLevel).orderBy(userLevel.id);await mutate(await intent('delete'));expect(await f.db.select().from(userLevel).orderBy(userLevel.id)).toEqual(history.map(r=>r.levelId===10?{...r,isDel:1}:r));});
 it('history update failure rolls back the definition and receipt',async()=>{await f.db.insert(userLevel).values({id:1,uid:7,levelId:10});await f.exec("CREATE FUNCTION public.owned_level_history_reject() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'owned reject'; END$$; CREATE TRIGGER owned_level_history_reject BEFORE UPDATE ON public.user_level FOR EACH ROW EXECUTE FUNCTION public.owned_level_history_reject()");try{await unchanged(async()=>{await expect(mutate(await intent('delete'))).rejects.toThrow();});}finally{await f.exec('DROP TRIGGER owned_level_history_reject ON public.user_level; DROP FUNCTION public.owned_level_history_reject()');}});
 it('changed asset metadata invalidates both the author and public preview without rewriting old raw references',async()=>{const a=await intent('create',0,values());await f.db.update(systemAttachment).set({relationId:7}).where(eq(systemAttachment.attId,2));await unchanged(()=>expect(mutate(a)).rejects.toThrow(/图片|附件/));expect((await catalog()).list[0].image).toBe('/api/assets/2');expect((await catalog()).list[0].image_preview).toBe('');});
 it('catalog readiness and writes use actual restricted runtime receipt grants',async()=>{await f.exec(`REVOKE INSERT ON public.admin_level_operation FROM ${f.names.admin}`);try{expect((await catalog()).write_ready).toBe(false);const a=await intent('show',10,{is_show:0});await unchanged(()=>expect(mutate(a)).rejects.toThrow(/就绪/));}finally{await f.exec(`GRANT INSERT ON public.admin_level_operation TO ${f.names.admin}`);}});
 it('credential, deadline and array-operation forgeries cannot mutate or create a journal',async()=>{const a=await intent('show',10,{is_show:0});for(const auth of [{...actor(),authVersion:'a'.repeat(32)},{...actor(),expiresAt:1}])await unchanged(()=>expect(f.asAdmin(()=>s.mutate(a,auth))).rejects.toThrow());await unchanged(()=>expect(f.asAdmin(()=>s.mutate({...a,operation:['show']},actor()))).rejects.toThrow(/操作类型/));});
 for(const prefix of ['/adminapi','/api/admin'])it(`actual Hono/JWT ${prefix} complete modern/legacy routes, two pictures and recovery`,async()=>{const c=await request(prefix+'/level/catalog');expect(c.body.status).toBe(200);expect(c.headers.get('cache-control')).toContain('no-store');const form=(await request(prefix+'/user/user_level/create?id=10')).body.data;expect(form.rules.filter((r:any)=>r.type==='frameImage').map((r:any)=>r.field)).toEqual(['icon','image']);expect((await request(prefix+'/user/user_level/vip_list?is_show=0&page=1&limit=20')).body.data.count).toBe(2);const a=await intent('update',10,await draft(10,{name:'HTTP新名'}),3),r=await request(prefix+'/level/author/commit','POST',a,3);expect(r.body.status).toBe(200);expect(r.body.data.state).toBe('committed');expect((await request(prefix+'/level/author/receipt/'+a.operation_id,'GET',undefined,3)).body.data).toEqual(r.body.data);expect((await request(prefix+'/level/attachment-options','GET',undefined,2)).body.status).not.toBe(200);expect((await request(prefix+'/level/catalog','GET',undefined,0)).body.status).not.toBe(200);});
 it('legacy partial edits preserve omitted values while hidden-column and arbitrary updates refuse',async()=>{const [before]=await f.db.select().from(systemUserLevel).where(eq(systemUserLevel.id,10));expect((await request('/adminapi/level/save','POST',{id:10,discount:75})).body.status).toBe(200);expect((await f.db.select().from(systemUserLevel).where(eq(systemUserLevel.id,10)))[0]).toEqual({...before,discount:'75.00'});for(const data of [{id:10,is_pay:0},{id:10,money:0},{id:10,valid_date:0},{id:10,isDel:1}])expect((await request('/api/admin/level/save','POST',data)).body.status).not.toBe(200);expect((await request('/adminapi/user/user_level/set_show/10/0','PUT',{})).body.status).toBe(200);expect((await request('/adminapi/user/user_level/set_value/10','PUT',{field:'money',value:0},3)).body.status).not.toBe(200);});
 const fieldPath = '/adminapi/user/user_level/set_value/';
 async function fieldEdit(input: unknown, revision: string, operation = crypto.randomUUID() as string,
   account = 1, path = fieldPath + '10', headers: Record<string, string> = {}) {
  const token = (await createToken(account, 'admin', md5(pwd), env.APP_KEY)).token;
  return f.asAdmin(async () => {
   const response = await app.request(path, { method: 'PUT', headers: {
    Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', 'If-Match': '"' + revision + '"',
    'Idempotency-Key': operation, ...headers,
   }, body: typeof input === 'string' ? input : JSON.stringify(input) }, env);
   expect(response.headers.get('Cache-Control')).toContain('no-store');
   return response.json<{ status: number; msg: string; data: unknown }>();
  });
 }

 it('edits each active PHP control through the complete author and recovers the original receipt', async () => {
  const grant = 'level_field.manage';
  expect(requiredAdminPermission('PUT', fieldPath + '10')).toBe(grant);
  await f.db.update(systemRole).set({ rules: 'level.manage,' + grant }).where(eq(systemRole.id, 2));
  const changes: [string, string | number, Partial<typeof systemUserLevel.$inferSelect>][] = [
   ['name', '白银', { name: '白银' }], ['discount', 88.25, { discount: '88.25' }],
   ['exp_num', '25', { expNum: 25 }], ['is_show', 0, { isShow: 0 }], ['color', '#102090', { color: '#102090' }],
   ['icon', 'https://outside.invalid/icon', { icon: 'https://outside.invalid/icon' }],
   ['icon', '/api/assets/2', { icon: '/api/assets/2' }], ['image', '/api/assets/1', { image: '/api/assets/1' }],
   ['explain', '已核对规则', { explain: '已核对规则' }],
  ];
  for (const [field, value, patch] of changes) {
   const before = await snapshot(), key = crypto.randomUUID(), { revision } = await catalog(3);
   const input = { field, value };
   const result = await fieldEdit(input, revision, key, 3);
   expect(result, result.msg).toMatchObject({ status: 200, data: { operation_id: key, state: 'committed',
     actor_id: 3, operation: 'update', target_id: 10, result: { updated: 1 } } });
   const after = await snapshot();
   expect(after.definitions).toEqual(before.definitions.map(row => row.id === 10 ? { ...row, ...patch } : row));
   expect(after.receipts).toHaveLength(before.receipts.length + 1);
   expect(await fieldEdit(input, revision, key, 3)).toEqual(result);
   expect((await request('/adminapi/level/author/receipt/' + key, 'GET', undefined, 3)).body.data).toEqual(result.data);
   expect(await snapshot()).toEqual(after);
  }
  await f.db.update(systemUserLevel).set({ grade: 5 }).where(eq(systemUserLevel.id, 12));
  const revision = (await catalog()).revision;
  expect((await fieldEdit({ field: 'grade', value: 3 }, revision, crypto.randomUUID(), 3, fieldPath + '11')).status).toBe(200);
  expect((await catalog()).list.find(row => row.id === 11)?.grade).toBe(3);
 });

 it('rejects unconfirmed edits, unknown or hidden columns, foreign levels and stale or reused requests', async () => {
  const { revision } = await catalog(), key = crypto.randomUUID(), input = { field: 'name', value: '新名' };
  await f.db.insert(systemMenus).values({ id: 8821, type: 1, access: 1, methods: 'PUT', authType: 2,
   uniqueAuth: 'level_field.manage', apiUrl: 'user/user_level/set_value/<id>' });
  await f.db.update(systemRole).set({ rules: 'level.manage,8821' }).where(eq(systemRole.id, 2));
  await f.db.update(systemRole).set({ rules: 'level.view,level_field.manage' }).where(eq(systemRole.id, 1));
  await unchanged(async () => {
   for (const account of [2, 3, 4, 5, 6]) expect((await fieldEdit(input, revision, key, account)).status).not.toBe(200);
   for (const field of ['money', 'is_pay', 'is_forever', 'valid_date', 'mer_id', 'isDel', 'id', 'add_time', '__proto__'])
    expect((await fieldEdit({ field, value: 1 }, revision)).status).toBe(400);
   for (const body of [undefined, {}, { ...input, id: 10 }, { field: 'discount', value: 105 },
     { field: 'name', value: '' }, { field: 'grade', value: 2 }, { field: 'exp_num', value: 100 },
     { field: 'is_show', value: true }, { field: 'icon', value: 'http://outside.invalid/icon' },
     { field: 'icon', value: 'https://name:pass@outside.invalid/icon' }, { field: 'image', value: 'javascript:bad' },
     { field: 'icon', value: '/api/assets/1?token=temporary' }, { field: 'image', value: '/api/assets/999' },
     '{"field":"name","field":"money","value":"1"}'])
    expect((await fieldEdit(body, revision)).status).not.toBe(200);
   for (const path of ['010', '10?field=name', '12', '0', '99'])
    expect((await fieldEdit(input, revision, key, 1, fieldPath + path)).status).not.toBe(200);
   for (const header of ['If-Match', 'Idempotency-Key', 'X-Store-Id', 'X-HTTP-Method-Override'])
    expect((await fieldEdit(input, revision, key, 1, fieldPath + '10', { [header]: '*' })).status).not.toBe(200);
  });
  expect((await fieldEdit(input, revision, key)).status).toBe(200);
  await unchanged(async () => {
   expect((await fieldEdit({ ...input, value: '篡改' }, revision, key)).status).toBe(409);
   expect((await fieldEdit(input, revision)).status).toBe(409);
  });
 });
 it('exact permissions reject unknown level children while granting only narrow owner recovery',()=>{expect(requiredAdminPermission('GET','level/attachment-options')).toBe('level.manage');expect(requiredAdminPermission('GET','user/user_level/vip_list')).toBe('level.view');expect(isAdminLevelRecoveryRoute('POST','/adminapi/level/author/resolve')).toBe(true);for(const [method,path]of [['POST','level/author/receipt/a'],['GET','level/author/resolve'],['PUT','user/user_level/set_value/10'],['GET','level/unknown']])expect(requiredAdminPermission(method,path)).toBeNull();});
});
