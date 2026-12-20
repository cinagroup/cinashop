import { createHmac } from 'node:crypto';
import { and,eq,sql } from 'drizzle-orm';
import { PgTransaction } from 'drizzle-orm/pg-core';
import type { Env } from '@/env';
import type { Container,DbClient } from '@/lib/di';
import { systemConfig,systemLog } from '@/models/schema';
import { ApiErrorCode,AuthException,HttpApiException,ServiceUnavailableException } from '@/utils/errors';
import { adminReadSnapshot } from './AdminReadSnapshot';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { adminAuthorityWriteError,loadAdminAuthorityLiveActor,loadAdminAuthorityReadActor,withAdminAuthorityWriteTx,
  type AdminAuthorityActor,type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';

const grant='storage_type.manage', category='storage_direct', page='恢复平台直传配置';
const conflict=()=>new HttpApiException('上传配置已变化或还有历史空间和附件引用，请重新核对',409,409);
const now=()=>Math.floor(Date.now()/1000);
function authorize(live:AdminAuthorityLiveActor) {
  if (live.divisionId!==0 || (live.level!==0 &&
    ![grant,'storage_profile.manage','attachment.manage'].every(key=>live.keys.has(key))))
    throw new AuthException('无权恢复平台直传配置',ApiErrorCode.ERR_AUTH);
}

// Upload type 1 is the API's direct upload mode. R2 object rows have image_type
// 8. No cloud credentials, bucket keys or file paths enter this transaction.
async function snapshot(db:DbClient) {
  const [guard]=await db.execute(sql`select count(*)=5 as ok from pg_catalog.pg_class c
    where relnamespace='public'::regnamespace and relname in
      ('system_config','system_config_tab','system_storage','system_attachment','system_log')
      and relkind='r' and relpersistence='p' and not relhassubclass and not relispartition and not relrowsecurity
      and not relforcerowsecurity and not relhasrules and to_regclass(quote_ident(relname))=c.oid
      and not exists(select from pg_trigger where tgrelid=c.oid and not tgisinternal)`);
  if (guard?.ok!==true) throw conflict();
  const rows=await db.execute(sql`select c.id,c.xmin::text as version,t.xmin::text as parent,
    encode(sha256(convert_to((to_jsonb(c)-'value')::text,'UTF8')),'hex') as fingerprint,
    case when c.value ~ '^([1-7]|"[1-7]")$' then c.value end as raw
    from only public.system_config c join only public.system_config_tab t on t.id=c.config_tab_id
    where c.menu_name='upload_type' and c.is_store=0 and c.type='radio' and c.status=1
      and t.id=31 and t.pid=17 and t.eng_title='base_config' and t.status=1 and t.type=0 and t.is_store=0
      and not exists (select from only public.system_config x where x.is_store=0 and x.menu_name=c.menu_name and x.id<>c.id)
      and not exists (select from only public.system_storage where is_delete=0 and status<>0)
      and not exists (select from only public.system_attachment where image_type<>8)
    limit 2`);
  const row=rows[0];
  if (rows.length!==1 || typeof row?.id!=='number' || row.id<1 || typeof row.raw!=='string'
    || ['0','1','2'].includes(String(row.version))) throw conflict();
  return {id:row.id,version:row.version,parent:row.parent,fingerprint:row.fingerprint,raw:row.raw,
    mode:Number(JSON.parse(row.raw))};
}

export async function directStorage(container:Container,env:Env,actor:AdminAuthorityActor,sessionKey:string,
  request_id:string,commit?:{previous:number;expires_at:number;revision:string}) {
  if (container.db instanceof PgTransaction || !env.ASSETS_BUCKET || typeof env.ASSETS_BUCKET.put!=='function'
    || typeof env.ASSETS_BUCKET.get!=='function' || !env.CONFIG_KV?.delete)
    throw new ServiceUnavailableException('直传配置暂不可用');
  const path='setting/config/storage/save_type/1/'+request_id;
  const sign=(data:unknown)=>createHmac('sha256',sessionKey)
    .update(JSON.stringify(['admin-direct-storage-v1',actor,request_id,data])).digest('hex');
  const receipt=(db:DbClient)=>db.select().from(systemLog).where(and(eq(systemLog.type,category),eq(systemLog.path,path))).limit(2);
  if (!commit) return adminReadSnapshot(container,async({db})=>{
    authorize(await loadAdminAuthorityReadActor(db,actor,grant));
    const state=await snapshot(db);
    if (state.mode===1 || (await receipt(db)).length) throw conflict();
    const expires_at=Math.min(now()+300,actor.expiresAt);
    await assertAdminLegacyProductReadDeadline(db,actor);
    return {preview:true,previous:state.mode,type:1,request_id,expires_at,revision:sign([expires_at,state]),binding:'ASSETS_BUCKET'};
  }).catch(adminAuthorityWriteError);
  const {expires_at,previous,revision}=commit;
  const check=()=>{if (expires_at<=now() || expires_at>actor.expiresAt || expires_at>now()+300) throw conflict();};
  const result=await withAdminAuthorityWriteTx(container,actor,grant,async(tx,live)=>{
    authorize(live);
    check();
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('admin-commerce-settings'))`);
    await tx.execute(sql`lock table only public.system_config in share row exclusive mode nowait`);
    await tx.execute(sql`lock table only public.system_config_tab,only public.system_storage,only public.system_attachment in share mode nowait`);
    const before=await snapshot(tx), prior=await receipt(tx);
    const action=(state:typeof before)=>JSON.stringify({previous,type:1,proof:sign([previous,expires_at,revision,state])});
    if (!prior.length) {
      if (before.mode!==previous || previous===1 || revision!==sign([expires_at,before])) throw conflict();
      const raw=before.raw.startsWith('"')?'"1"':'1';
      const changed=await tx.update(systemConfig).set({value:raw}).where(and(eq(systemConfig.id,before.id),
        eq(systemConfig.menuName,'upload_type'),eq(systemConfig.isStore,0),sql`xmin::text=${before.version}`))
        .returning({id:systemConfig.id});
      const after=await snapshot(tx);
      if (changed.length!==1 || changed[0].id!==before.id || after.id!==before.id || after.raw!==raw
        || after.parent!==before.parent || after.fingerprint!==before.fingerprint) throw conflict();
      await recordLegacyMutation(tx,{adminId:actor.id,type:category,method:'GET',path,page,action:action(after)});
    }
    const logs=await receipt(tx), after=await snapshot(tx);
    if (after.mode!==1 || logs.length!==1 || logs[0].adminId!==actor.id || logs[0].storeId || logs[0].merchantId
      || logs[0].method!=='GET' || logs[0].page!==page || logs[0].action!==action(after)) throw conflict();
    authorize(await loadAdminAuthorityLiveActor(tx,actor,grant));
    await assertAdminLegacyProductReadDeadline(tx,actor);
    check();
    return {preview:false,previous,type:1,request_id,binding:'ASSETS_BUCKET',replayed:prior.length===1};
  });
  try {await env.CONFIG_KV.delete('cfg_upload_type');}
  catch {return {...result,cache_status:'pending'};}
  return {...result,cache_status:'cleared'};
}
