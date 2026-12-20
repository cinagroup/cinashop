import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { systemLog, systemMenus } from '@/models/schema';
import { ADMIN_SYSTEM_LOG_ARCHIVE_SQL } from '@/migrations/adminSystemLogArchive';
import { AdminPermissionService, assertDelegablePermissions, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { open } = vi.hoisted(() => ({open:vi.fn()}));
vi.mock('@/lib/di', async original => ({...await original<typeof import('@/lib/di')>(),createAdminDatabaseSession:open}));
const path='/adminapi/system/refresh_cache/log', grant='system_log_archive.manage';
const base='log.view,system.manage', full=base+','+grant, other=full+',user.view', division=full+',config.view';
const numeric=base+',57,491', denied=[base,grant,grant+',system.manage',grant+',log.view',numeric,base+',system_cache.manage',division];
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async()=>{
  vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('Unexpected external access'));
  f=await adminLegacyHttp([systemLog],[full,other,...denied]);
  open.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values({id:491,apiUrl:'system/refresh_cache/log',access:1,authType:2,methods:'GET',uniqueAuth:grant});
  const [db]=await f.db.execute(sql`select current_database() as name`);
  await f.exec(`update system_admin set division_id=1 where id=${8102+denied.indexOf(division)};
    insert into system_admin(id,account,pwd,level) values (9100,'root_fixture','synthetic',0);
    update system_admin set level=2 where id=8101;
    create role archive_owner nologin; create role log_admin nologin;
    grant create on database "${db.name}" to archive_owner;
    grant select on system_admin to archive_owner;
    grant select,insert,delete on system_log to archive_owner;
    grant usage on sequence system_log_id_seq to archive_owner;
    grant select,update on system_admin,system_role to log_admin;
    grant select on system_menus,system_log to log_admin;
    set role archive_owner;
    ${ADMIN_SYSTEM_LOG_ARCHIVE_SQL}
    grant usage on schema cinashop_log_archive to log_admin;
    grant execute on function cinashop_log_archive.clear_v1(uuid,integer,integer) to log_admin;
    reset role;`);
},30000);
beforeEach(async()=>{
  await f.exec(`reset role; truncate cinashop_log_archive.entry,cinashop_log_archive.batch,system_log restart identity;
    update system_role set rules='${full}' where id=8100;
    update system_admin set level=1 where id=8100`);
});
afterAll(async()=>{try{expect(fetch).not.toHaveBeenCalled();}finally{vi.restoreAllMocks();await f?.close();}});
const headers=(id:string)=>({'Idempotency-Key':id,'X-Admin-Confirmed':'archive-platform-logs:90:200:'+id});
async function send(id:string,role:string|null=full,extra:Record<string,string>={},suffix='') {
  await f.exec('set role log_admin');
  try {
    const response=await f.request(path+suffix,role,'GET',undefined,{...headers(id),...extra});
    expect(response.headers.get('cache-control')).toContain('private, no-store');
    const raw=await response.text();
    expect(raw).not.toMatch(/private-marker|10\.0\.0\.1|system_log|cinashop_log_archive|select |delete from/iu);
    return JSON.parse(raw);
  } finally {await f.exec('reset role');}
}
const rows=()=>f.db.select().from(systemLog).orderBy(systemLog.id);
const counts=async()=> (await f.db.execute(sql`select (select count(*)::int from cinashop_log_archive.entry) as entries,
  (select count(*)::int from cinashop_log_archive.batch) as batches`))[0];
const old={adminId:8100,type:'admin',adminName:'private-marker',ip:'10.0.0.1',addTime:10,path:'/old',page:'历史记录',method:'GET'};
it('separates the signed menu from cache grants, scope, authentication and prefetch',async()=>{
  const archive=JSON.parse(readFileSync('audit/product-unit-author-source-binding-20261026.json','utf8'));
  const source=archive.PHP_sources.find((row:{file:string})=>row.file==='public/install/crmeb.sql').raw_utf8;
  expect(createHash('sha256').update(source).digest('hex')).toBe('0096d86464b81935106311e4bb4092b647ab3acaf2bab0febe5695f8f66c593a');
  expect(source.split('\n')[9022]).toContain("(491, 57, 1, '', '清除日志', 'admin', '', '', 'system/refresh_cache/log', 'GET'");
  expect(requiredAdminPermission('GET',path)).toBe(grant);
  for (const method of ['POST','PUT','DELETE','HEAD']) expect(requiredAdminPermission(method,path)).toBeNull();
  expect(()=>assertDelegablePermissions(new Set(base.split(',')),[grant])).toThrow();
  expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys(numeric)).not.toContain(grant);
  const key=crypto.randomUUID();
  await f.db.insert(systemLog).values(old);
  const before=await rows();
  for (const role of [null,'customer',...denied]) expect((await send(key,role)).status,role??'anon').not.toBe(200);
  for (const name of ['x-tenant-id','x-store-id','x-admin-id','x-method-override','sec-purpose','sec-fetch-site','sec-fetch-mode',
    'origin','referer','idempotency-key','x-admin-confirmed','content-encoding','range'])
    expect((await send(key,full,{[name]:'bad'})).status,name).toBe(400);
  expect((await send(key,full,{},'?all=1')).status).toBe(400);
  expect((await send(key,full,{'X-Admin-Confirmed':'clear-system-cache:'+key})).status).toBe(400);
  const preflight=await f.request(path,full,'HEAD',undefined,headers(key));
  expect(preflight.status).toBe(405);
  expect(await preflight.text()).toBe('');
  expect(await rows()).toEqual(before);
  expect(await counts()).toEqual({entries:0,batches:0});
});
it('archives only old platform rows in the visible level range, preserving worker receipts',async()=>{
  const now=Math.floor(Date.now()/1000);
  await f.db.insert(systemLog).values([old,{...old,adminId:8101},
    {...old,adminId:9100},{...old,adminId:8102+denied.indexOf(division)},{...old,adminId:42},
    {...old,merchantId:1},{...old,storeId:1},{...old,type:'recharge_delete'},
    {...old,action:'Worker receipt'},{...old,addTime:0},{...old,addTime:now-89*86400}]);
  const before=await rows(), key=crypto.randomUUID();
  const data={request_id:key,cleared:2,more:false,replayed:false};
  expect(await send(key)).toMatchObject({status:200,data});
  expect((await rows()).slice(0,-1)).toEqual(before.slice(2));
  expect((await rows()).at(-1)).toMatchObject({type:'legacy_log_archive',adminId:8100,method:'GET'});
  const stored=await f.db.execute(sql`select original from cinashop_log_archive.entry order by log_id`);
  expect(stored.map(r=>r.original)).toMatchObject([{id:1,admin_name:'private-marker',ip:'10.0.0.1'},{id:2,admin_id:8101}]);
  expect(await send(key)).toMatchObject({status:200,data:{...data,replayed:true}});
  expect((await send(key,other)).status).toBe(409);
  expect((await send(crypto.randomUUID())).data).toMatchObject({cleared:0,more:false,replayed:false});
  expect(await counts()).toEqual({entries:2,batches:2});
});
it('moves at most 200 rows in stable order per confirmation and rechecks the session before replay',async()=>{
  await f.db.insert(systemLog).values(Array.from({length:201},(_,i)=>({...old,addTime:i===0?20:10})));
  const key=crypto.randomUUID();
  expect((await send(key)).data).toMatchObject({cleared:200,more:true,replayed:false});
  expect((await rows()).map(r=>r.id)).toEqual([1,202]);
  expect((await send(key)).data).toMatchObject({cleared:200,more:true,replayed:true});
  await f.exec("update system_role set rules='system.manage,log.view' where id=8100");
  expect((await send(key)).status).not.toBe(200);
  expect((await send(crypto.randomUUID())).status).not.toBe(200);
  expect(await counts()).toEqual({entries:200,batches:1});
  await f.exec("update system_role set rules='"+full+"' where id=8100");
  expect((await send(crypto.randomUUID())).data).toMatchObject({cleared:1,more:false});
  expect(await counts()).toEqual({entries:201,batches:2});
});
it('fails closed on storage drift and rolls back the entire transfer on a failed audit',async()=>{
  await f.db.insert(systemLog).values(old);
  const before=await rows(), key=crypto.randomUUID();
  for(const [change,undo] of [
    ['grant delete on system_log to log_admin','revoke delete on system_log from log_admin'],
    ['grant select on cinashop_log_archive.entry to log_admin','revoke select on cinashop_log_archive.entry from log_admin'],
    ['alter table system_log enable row level security','alter table system_log disable row level security'],
    ["alter table system_log add constraint no_receipt check(type<>'legacy_log_archive')",'alter table system_log drop constraint no_receipt'],
    ['revoke execute on function cinashop_log_archive.clear_v1(uuid,integer,integer) from log_admin',
     'grant execute on function cinashop_log_archive.clear_v1(uuid,integer,integer) to log_admin'],
  ]) {
    await f.exec(change);
    try {
      expect((await send(key)).status,change).toBe(503);
      expect(await rows()).toEqual(before);
      expect(await counts()).toEqual({entries:0,batches:0});
    } finally {await f.exec(undo);}
  }
  expect((await send(key)).status).toBe(200);
  await f.exec("update cinashop_log_archive.entry set original=jsonb_set(original,'{page}',to_jsonb('modified'::text))");
  expect((await send(key)).status).toBe(503);
  await f.exec("update cinashop_log_archive.entry set original=jsonb_set(original,'{page}',to_jsonb('历史记录'::text))");
  expect((await send(key)).data).toMatchObject({cleared:1,replayed:true});
  await f.exec("update system_log set action='changed' where type='legacy_log_archive'");
  expect((await send(key)).status).toBe(503);
  expect(await counts()).toEqual({entries:1,batches:1});
});
