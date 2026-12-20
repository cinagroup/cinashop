import { createHmac } from 'node:crypto';
import { and,eq,inArray,sql } from 'drizzle-orm';
import { PgTransaction } from 'drizzle-orm/pg-core';
import type { Env } from '@/env';
import type { Container,DbClient } from '@/lib/di';
import { systemConfig as config,systemConfigTab as tab,systemLog } from '@/models/schema';
import { normalizeConfigScalar } from '@/utils/config';
import { ApiErrorCode,AuthException,HttpApiException,ValidateException } from '@/utils/errors';
import { hasAdminPermission } from './AdminPermissionService';
import { loadAdminAuthorityLiveActor,loadAdminAuthorityReadActor,withAdminAuthorityWriteTx,adminAuthorityWriteError,
  type AdminAuthorityActor,type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { adminReadSnapshot } from './AdminReadSnapshot';
import { validHost } from './AdminStorageHistory';

const grant='storage_profile.manage',action='setting/config/storage/config',page='维护历史云存储配置';
const profiles=[
  {type:2,id:33,title:'qiniu_uplaods',prefix:'qiniu_'},
  {type:3,id:32,title:'aliyun_uploads',prefix:''},
  {type:4,id:34,title:'tengxun_uploads',prefix:'tengxun_'},
];
const invalid=()=>new ValidateException('请核对历史空间和配置表单');
const conflict=()=>new HttpApiException('存储分类、引用、空间或配置已变化，请重新核对',409,409);
const now=()=>Math.floor(Date.now()/1000);
function profile(type:unknown) {
  const value=profiles.find(row=>row.type===type);
  if (!value) throw invalid();
  return {...value,keys:['uploadUrl','storage_name','storage_region'].map(k=>value.prefix+k)};
}
function authorize(live:AdminAuthorityLiveActor) {
  if (live.divisionId!==0 || (live.level!==0 && (!live.keys.has(grant) || !hasAdminPermission(live.keys,'attachment.manage'))))
    throw new AuthException('无权维护历史云存储配置',ApiErrorCode.ERR_AUTH);
}
const sign=(key:string,data:unknown)=>createHmac('sha256',key).update(JSON.stringify(['storage.profile.v1',data])).digest('hex');
function valid(index:number,value:string) {
  if (index===0) return value.startsWith('https://') && validHost(value.slice(8));
  if (index===1) return /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/u.test(value);
  return /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$/u.test(value);
}

// Keep access keys and secret keys out of both SQL projections and response data.
async function read(db:DbClient,p:ReturnType<typeof profile>) {
  const [guard]=await db.execute(sql`select count(*)=5 as ok from pg_catalog.pg_class c
    where relnamespace='public'::regnamespace and relname in
    ('system_config','system_config_tab','system_storage','system_attachment','system_log')
    and relkind='r' and relpersistence='p' and not relhassubclass and not relispartition and not relrowsecurity
    and not relforcerowsecurity and not relhasrules and to_regclass(quote_ident(relname))=c.oid
    and not exists(select from pg_trigger where tgrelid=c.oid and not tgisinternal)`);
  if (guard?.ok!==true) throw conflict();
  const parents=await db.select({id:tab.id,title:tab.engTitle,version:sql<string>`xmin::text`}).from(tab)
    .where(and(inArray(tab.id,[31,p.id]),eq(tab.isStore,0),eq(tab.pid,17),eq(tab.type,0),eq(tab.status,1))).orderBy(tab.id);
  if (parents.length!==2 || parents[0].title!=='base_config' || parents[1].title!==p.title) throw conflict();
  const fields=await db.select({id:config.id,name:config.menuName,tab:config.configTabId,status:config.status,
    kind:config.type,raw:config.value,version:sql<string>`xmin::text`,
    meta:sql<string>`encode(sha256(convert_to((to_jsonb(${config})-'value')::text,'UTF8')),'hex')`})
    .from(config).where(and(eq(config.isStore,0),inArray(config.menuName,['upload_type',...p.keys]))).limit(5);
  const mode=fields.find(row=>row.name==='upload_type');
  if (fields.length!==4 || !mode || mode.tab!==31 || mode.kind!=='radio' || mode.status!==1
    || !/^[1-6]$/u.test(normalizeConfigScalar(mode.raw)) || Number(normalizeConfigScalar(mode.raw))===p.type) throw conflict();
  const rows=p.keys.map((name,i)=>{
    const row=fields.find(item=>item.name===name);
    if (!row || row.tab!==p.id || row.status!==1 || row.kind!=='text' || row.id<1) throw conflict();
    const value=normalizeConfigScalar(row.raw);
    if (value && !valid(i,value)) throw conflict();
    return {...row,value};
  });
  const [usage]=await db.execute(sql`select exists(select from only public.system_attachment where image_type=${p.type})
    or exists(select from only public.system_storage where type=${p.type} and status<>0 and is_delete=0) as busy`);
  if (!usage || usage.busy!==false) throw conflict();
  const options=await db.execute(sql`select id,name,domain,region,xmin::text as version from only public.system_storage
    where type=${p.type} and is_delete=0 and status=0 and is_ssl=1 and acl='private' order by id limit 101`);
  if (!options.length || options.length>100) throw conflict();
  const choices=options.map(({id,name,domain,region,version})=>{
    if (typeof id!=='number' || id<=0 || typeof name!=='string' || !valid(1,name) || typeof domain!=='string'
      || !validHost(domain) || typeof region!=='string' || !valid(2,region)) throw conflict();
    return {id,name,domain:'https://'+domain,region,version};
  });
  return {parents,mode,rows,choices};
}
export function storageProfileForm(container:Container,actor:AdminAuthorityActor,key:string,type:number) {
  const p=profile(type);
  return adminReadSnapshot(container,async({db})=>{
    authorize(await loadAdminAuthorityReadActor(db,actor,grant));
    const source=await read(db,p);
    const request_id=crypto.randomUUID(),expires_at=Math.min(now()+600,actor.expiresAt);
    const revision=sign(key,[actor,type,request_id,expires_at,source]);
    await assertAdminLegacyProductReadDeadline(db,actor);
    return {title:page,method:'POST',action,type,runtime_authority:false,request_id,expires_at,revision,
      fields:source.rows.map(({name,value})=>({field:name,value})),
      choices:source.choices.map(({id,name,domain,region})=>({id,name,domain,region}))};
  }).catch(adminAuthorityWriteError);
}

export async function saveStorageProfile(container:Container,actor:AdminAuthorityActor,key:string,env:Env,body:Record<string,unknown>) {
  const {type,id,request_id,expires_at,revision}=body,p=profile(type);
  if (container.db instanceof PgTransaction || Object.keys(body).length!==5 || typeof id!=='number'
    || !Number.isSafeInteger(id) || id<1 || id>2147483647 || typeof expires_at!=='number' || !Number.isSafeInteger(expires_at)
    || typeof revision!=='string' || !/^[a-f0-9]{64}$/u.test(revision) || typeof request_id!=='string'
    || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(request_id)) throw invalid();
  const check=()=>{if (expires_at<=now() || expires_at>actor.expiresAt || expires_at>now()+600) throw conflict();};
  const path='/'+action+'/'+request_id,category='storage_profile';
  const payload=sign(key,[actor,type,id,request_id,expires_at,revision]);
  const result=await withAdminAuthorityWriteTx(container,actor,grant,async(tx,live)=>{
    authorize(live);
    check();
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('admin-commerce-settings'))`);
    await tx.execute(sql`lock table only public.system_config in share row exclusive mode nowait`);
    await tx.execute(sql`lock table only public.system_config_tab,only public.system_storage,only public.system_attachment in share mode nowait`);
    const receipt=()=>tx.select().from(systemLog).where(and(eq(systemLog.path,path),eq(systemLog.type,category))).limit(2);
    const logs=await receipt(),before=await read(tx,p);
    const choice=before.choices.find(row=>row.id===id);
    if (!choice) throw conflict();
    const values=[choice.domain,choice.name,choice.region];
    const expected=async()=>{
      const after=await read(tx,p);
      if (after.rows.some((row,i)=>row.value!==values[i] || row.meta!==before.rows[i].meta)
        || sign(key,{...after,rows:[]})!==sign(key,{...before,rows:[]})) throw conflict();
      return 'v1:'+payload+':'+sign(key,after);
    };
    if (!logs.length) {
      if (sign(key,[actor,type,request_id,expires_at,before])!==revision || before.rows.every((r,i)=>r.value===values[i]))
        throw conflict();
      for (const [index,row] of before.rows.entries()) {
        if (row.value===values[index]) continue;
        const updated=await tx.update(config).set({value:JSON.stringify(values[index])}).where(and(eq(config.id,row.id),
          eq(config.isStore,0),eq(config.configTabId,p.id),eq(config.menuName,row.name),sql`xmin::text=${row.version}`))
          .returning({id:config.id});
        if (updated.length!==1 || updated[0].id!==row.id) throw conflict();
      }
      await recordLegacyMutation(tx,{adminId:actor.id,type:category,page,path,method:'POST',action:await expected()});
    }
    const saved=await receipt();
    if (saved.length!==1 || saved[0].adminId!==actor.id || saved[0].method!=='POST' || saved[0].page!==page
      || saved[0].storeId || saved[0].merchantId || saved[0].action!==await expected()) throw conflict();
    authorize(await loadAdminAuthorityLiveActor(tx,actor,grant));
    await assertAdminLegacyProductReadDeadline(tx,actor);
    check();
    return {type:p.type,id,request_id,replayed:logs.length>0,runtime_authority:false};
  });
  const cleared=await Promise.allSettled(p.keys.map(async name=>env.CONFIG_KV.delete('cfg_'+name)));
  return {...result,cache_status:cleared.every(r=>r.status==='fulfilled')?'cleared':'pending'};
}
