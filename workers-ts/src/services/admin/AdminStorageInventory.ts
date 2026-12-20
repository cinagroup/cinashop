import { createHmac, timingSafeEqual } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { Container, DbClient } from '@/lib/di';
import { systemAttachment, systemStorage as storage, systemLog } from '@/models/schema';
import { ApiErrorCode, ApiException, AuthException, HttpApiException, ServiceUnavailableException } from '@/utils/errors';
import { listQiniuBuckets } from '@/services/system/QiniuBucketList';
import { listOssBuckets } from '@/services/system/OssBucketList';
import { listCosBuckets } from '@/services/system/CosBucketList';
import { inventoryWriter, appendInventory } from './AdminStorageInventoryWriter';
import { adminReadSnapshot } from './AdminReadSnapshot';
import { loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { hasAdminPermission } from './AdminPermissionService';

export type StorageInventoryEnv = Env & {
  QINIU_INVENTORY_ACCESS_KEY?:string; QINIU_INVENTORY_SECRET_KEY?:string;
  OSS_INVENTORY_ACCESS_KEY?:string; OSS_INVENTORY_SECRET_KEY?:string;
  COS_INVENTORY_ACCESS_KEY?:string; COS_INVENTORY_SECRET_KEY?:string;
};
type Input={provider:2|3|4; requestId:string; ticket?:string};
type Bucket={name:string;region:string};
const grant='storage_sync.manage',journal='storage_sync',page='同步历史云存储空间';
const now=()=>Math.floor(Date.now()/1000);
const unavailable=()=>new ServiceUnavailableException('云存储空间清单暂不可用');
const conflict=()=>new HttpApiException('云端清单、历史空间或确认信息冲突，请重新核对',409,409);
function authorize(live:AdminAuthorityLiveActor) {
  if(live.divisionId!==0 || (live.level!==0 && (!live.keys.has(grant) || !hasAdminPermission(live.keys,'attachment.manage'))))
    throw new AuthException('无权同步平台历史空间',ApiErrorCode.ERR_AUTH);
}

function source(env:StorageInventoryEnv,provider:Input['provider']){
  const [access,secret,list]=provider===2?[env.QINIU_INVENTORY_ACCESS_KEY,env.QINIU_INVENTORY_SECRET_KEY,listQiniuBuckets]:
    provider===3?[env.OSS_INVENTORY_ACCESS_KEY,env.OSS_INVENTORY_SECRET_KEY,listOssBuckets]:
      [env.COS_INVENTORY_ACCESS_KEY,env.COS_INVENTORY_SECRET_KEY,listCosBuckets];
  if(!access || !secret || !/^[A-Za-z0-9_-]{8,128}$/u.test(access) || !/^[!-~]{8,256}$/u.test(secret))throw unavailable();
  return {access,secret,list};
}

async function directory(account:ReturnType<typeof source>) {
  const controller=new AbortController();
  let timer:ReturnType<typeof setTimeout>|undefined;
  const deadline=new Promise<never>((_,reject)=>{
    timer=setTimeout(()=>{controller.abort();reject(unavailable());},10000);
  });
  try {
    const {access,secret,list}=account;
    const buckets=await Promise.race([list(access,secret,controller.signal),deadline]);
    if(!buckets.length || buckets.length>1000 || new Set(buckets.map(b=>b.name)).size!==buckets.length ||
      buckets.some(b=>[access,secret].some(k=>b.name.includes(k) || b.region.includes(k))))throw unavailable();
    return buckets.sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);
  } catch {throw unavailable();}
  finally {clearTimeout(timer);}
}

async function catalog(db:DbClient,provider:number) {
  const [guard]=await db.execute(sql`select count(*)=3 as ok from pg_catalog.pg_class
    where relnamespace='public'::regnamespace and relname in ('system_storage','system_attachment','system_log')
      and relkind='r' and relpersistence='p' and not relrowsecurity and not relforcerowsecurity
      and not relhassubclass and has_table_privilege(oid,'SELECT') and to_regclass(quote_ident(relname))=oid`);
  if(guard?.ok!==true)throw unavailable();
  // Historic attachments identify only a provider, never a specific bucket.
  const [used]=await db.select({id:systemAttachment.attId}).from(systemAttachment)
    .where(eq(systemAttachment.imageType,provider)).limit(1);
  if(used)throw conflict();
  const rows=await db.execute<{id:number;name:string;region:string;version:string;eligible:boolean}>(sql`
    select id,name,region,xmin::text as version,
      (status=0 and is_delete=0 and access_key='') as eligible
    from only public.system_storage where type=${provider} order by id limit 10001`);
  if(rows.length>10000)throw unavailable();
  const [digest]=await db.execute(sql`select count(*)::int as total,
    encode(sha256(convert_to(coalesce(string_agg(id::text||':'||xmin::text,',' order by id),''),'UTF8')),'hex') as other
    from (select id,xmin from only public.system_storage where type<>${provider} order by id limit 10001) s`);
  if(!digest || typeof digest.total!=='number' || typeof digest.other!=='string' || digest.total+rows.length>10000)
    throw unavailable();
  return {rows,other:digest.other,total:digest.total+rows.length};
}
type Catalog=Awaited<ReturnType<typeof catalog>>;

function plan(local:Catalog,buckets:Bucket[]){
  const found=new Map<string,Catalog['rows'][number]>();
  for(const row of local.rows) {
    const key=row.name.trim().toLowerCase();
    if(found.has(key))throw conflict();
    found.set(key,row);
  }
  const additions=buckets.filter(bucket=>{
    const prior=found.get(bucket.name);
    if(!prior)return true;
    if(!prior.eligible || prior.name!==bucket.name || prior.region!==bucket.region)throw conflict();
    return false;
  });
  if(local.total+additions.length>10000)throw conflict();
  return additions;
}

export async function syncStorageInventory(container:Container,env:StorageInventoryEnv,actor:AdminAuthorityActor,
  session:string,input:Input){
  const {provider,requestId,ticket}=input;
  const path='/setting/config/storage/synch/'+requestId;
  const base={type:provider,request_id:requestId,runtime_authority:false};
  const sign=(purpose:string,body:unknown)=>{
    const {access,secret}=source(env,provider);
    return createHmac('sha256',session).update(JSON.stringify(['storage.inventory.v1',purpose,actor,
      provider,requestId,access,secret,body])).digest('hex');
  };
  const version=(local:Catalog,buckets:Bucket[],expiry:number)=>expiry+'.'+sign('preview',[local,buckets,expiry]);
  const receipt=(local:Catalog,added:number,total:number)=>added+':'+total+':'+sign('result',[local,ticket,added,total]);
  async function prior(db:DbClient,local:Catalog){
    const logs=await db.select().from(systemLog).where(and(eq(systemLog.type,journal),eq(systemLog.path,path))).limit(2);
    if(!logs.length)return null;
    const [row]=logs;
    const parts=/^([1-9]\d{0,3}):([1-9]\d{0,3}):[0-9a-f]{64}$/u.exec(row.action);
    if(!ticket || logs.length!==1 || !parts || row.adminId!==actor.id || row.page!==page || row.method!=='PUT' ||
      row.merchantId!==0 || row.storeId!==0 || row.action!==receipt(local,Number(parts[1]),Number(parts[2])))throw conflict();
    return {...base,preview:false,added:Number(parts[1]),total:Number(parts[2]),replayed:true};
  }
  async function inspect(db:DbClient,live:AdminAuthorityLiveActor) {
    authorize(live);
    const local=await catalog(db,provider),result=await prior(db,local);
    if(!result)await inventoryWriter(db);
    await assertAdminLegacyProductReadDeadline(db,actor);
    return {local,result};
  }
  const read=()=>adminReadSnapshot(container,async ({db})=>inspect(db,await loadAdminAuthorityReadActor(db,actor,grant)));
  try {
    const before=await read();
    if(before.result)return before.result;
    const expiry=ticket?Number(ticket.split('.')[0]):Math.min(now()+300,actor.expiresAt);
    if(expiry<=now() || expiry>actor.expiresAt || expiry>now()+300)throw conflict();
    const account=source(env,provider);
    const buckets=await directory(account);
    const current=source(env,provider);
    if(current.access!==account.access || current.secret!==account.secret)throw conflict();
    const revision=version(before.local,buckets,expiry);
    if(!ticket){
      const latest=await read();
      if(now()>=expiry || version(latest.local,buckets,expiry)!==revision)throw conflict();
      const additions=plan(latest.local,buckets);
      return {...base,preview:true,revision,total:buckets.length,additions};
    }
    if(now()>=expiry || ticket.length!==revision.length ||
      !timingSafeEqual(Buffer.from(ticket),Buffer.from(revision)))throw conflict();
    return await withAdminAuthorityWriteTx(container,actor,grant,async(db,live)=>{
      authorize(live);
      const writer=await inventoryWriter(db);
      if(writer==='direct')await db.execute(sql`lock table only public.system_storage in share row exclusive mode nowait`);
      await db.execute(sql`lock table only public.system_attachment in share mode nowait`);
      const {local,result}=await inspect(db,live);
      if(result)return result;
      if(version(local,buckets,expiry)!==ticket || now()>=expiry)throw conflict();
      const additions=plan(local,buckets);
      if(!additions.length)throw conflict();
      const time=now();
      // A list response proves only name and region. Keep ACL explicitly
      // unknown and leave all runtime, domain and credential fields unset.
      const inserted=writer==='routine'?await appendInventory(db,provider,additions,time):
        await db.insert(storage).values(additions.map(({name,region})=>({
        type:provider,name,region,acl:'unknown',domain:'',cname:'',accessKey:'',isSsl:0,
        status:0,isDelete:0,addTime:time,updateTime:time,
      }))).returning({id:storage.id,name:storage.name,region:storage.region});
      if(inserted.length!==additions.length || inserted.some(row=>row.id<1))throw conflict();
      const after=await catalog(db,provider);
      const ids=new Set(inserted.map(row=>row.id));
      if(after.total!==local.total+additions.length || after.other!==local.other ||
        sign('retained',after.rows.filter(row=>!ids.has(row.id)))!==sign('retained',local.rows))throw conflict();
      const expected=receipt(after,additions.length,buckets.length);
      await recordLegacyMutation(db,{adminId:actor.id,path,method:'PUT',type:journal,page,action:expected});
      const saved=await db.select({name:storage.name,region:storage.region}).from(storage).where(and(
        sql`id in (${sql.join(inserted.map(row=>sql`${row.id}`),sql`,`)})`,eq(storage.type,provider),
        eq(storage.acl,'unknown'),eq(storage.accessKey,''),eq(storage.domain,''),eq(storage.cname,''),eq(storage.isSsl,0),
        eq(storage.status,0),eq(storage.isDelete,0),eq(storage.addTime,time),eq(storage.updateTime,time)));
      if(saved.length!==additions.length || sign('saved',saved.sort((a,b)=>a.name<b.name?-1:1))!==sign('saved',additions))
        throw conflict();
      const final=await inspect(db,await loadAdminAuthorityLiveActor(db,actor,grant));
      if(!final.result || now()>=expiry)throw conflict();
      return {...final.result,replayed:false};
    });
  } catch(error) {
    if(error instanceof ApiException)throw error;
    throw unavailable();
  }
}
