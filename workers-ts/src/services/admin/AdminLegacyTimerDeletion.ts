import { createHmac } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { TIMER_DELETE_BODY } from '@/migrations/adminLegacyTimerDeletion';
import { ApiErrorCode, ApiException, AuthException, HttpApiException, ServiceUnavailableException } from '@/utils/errors';
import { adminReadSnapshot } from './AdminReadSnapshot';
import { loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityLiveActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { recordLegacyMutation } from './AdminLegacyMutationLog';

const grant='timer_delete.manage', page='删除已关闭的旧定时任务', type='legacy_timer_delete';
const unavailable=()=>new ServiceUnavailableException('旧定时任务删除暂不可用');
const conflict=()=>new HttpApiException('定时任务或确认请求已变化，请重新核对',409,409);

function authorize(live: AdminAuthorityLiveActor) {
  if (live.divisionId!==0 || (live.level!==0 && ![grant,'legacy_runtime.view','system.manage'].every(k=>live.keys.has(k))))
    throw new AuthException('无权删除旧定时任务',ApiErrorCode.ERR_AUTH);
}

async function installation(tx:DbClient) {
  const [proof]=await tx.execute(sql`SELECT p.prosecdef AND p.proisstrict AND p.provolatile='v' AND NOT p.proleakproof
    AND p.proconfig=array['search_path=pg_catalog, pg_temp'] AND l.lanname='plpgsql' AND p.prosrc=${TIMER_DELETE_BODY}
    AND p.prorettype='boolean'::regtype AND p.proargnames=array['p_id','p_version','p_expected'] AND NOT p.proretset
    AND n.nspowner=p.proowner AND NOT r.rolsuper AND NOT r.rolcanlogin AND NOT r.rolbypassrls
    AND NOT pg_has_role(current_user,p.proowner,'MEMBER') AND NOT has_schema_privilege(n.oid,'CREATE')
    AND has_function_privilege(p.oid,'EXECUTE')
    AND NOT EXISTS(SELECT FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl WHERE acl.grantee=0)
    AND NOT has_table_privilege('public.system_timer','INSERT,DELETE,UPDATE,TRUNCATE,TRIGGER')
    AND NOT has_any_column_privilege('public.system_timer','INSERT,UPDATE')
    AND has_column_privilege(p.proowner,'public.system_timer','is_del','UPDATE')
    AND NOT has_table_privilege(p.proowner,'public.system_timer','INSERT,DELETE,UPDATE,TRUNCATE,TRIGGER')
    AND NOT EXISTS(SELECT FROM pg_attribute a WHERE attrelid='public.system_timer'::regclass AND attnum>0
      AND NOT attisdropped AND attname<>'is_del' AND has_column_privilege(p.proowner,a.attrelid,a.attnum,'UPDATE'))
    AS ready FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    JOIN pg_roles r ON r.oid=p.proowner JOIN pg_language l ON l.oid=p.prolang
    WHERE p.oid=to_regprocedure('cinashop_timer.remove_closed_v1(integer,text,jsonb)')`);
  if (!proof?.ready) throw unavailable();
}

async function target(tx:DbClient,id:number) {
  const rows=await tx.execute(sql`SELECT xmin::text AS version,to_jsonb(t)::text AS original, name,mark,is_del,
    (to_jsonb(t)-'is_del')::text AS identity FROM ONLY public.system_timer t WHERE id=${id} AND is_open=0 LIMIT 2`);
  const [row]=rows;
  if(rows.length!==1 || typeof row.name!=='string' || !row.name.trim() || typeof row.mark!=='string'
    || !/^[A-Za-z0-9_.:-]{1,50}$/u.test(row.mark)) throw conflict();
  return row;
}

export async function deleteLegacyTimer(container:Container,actor:AdminAuthorityActor,secret:string,
  id:number,key:string,revision?:string) {
  const sign=(value:unknown)=>createHmac('sha256',secret)
    .update(JSON.stringify(['timer-del-v1',actor.id,actor.authVersion,actor.expiresAt,id,key,value])).digest('hex');
  try {
    if(!revision) return await adminReadSnapshot(container,async({db})=>{
      authorize(await loadAdminAuthorityReadActor(db,actor,grant));
      await installation(db);
      const row=await target(db,id);
      if(row.is_del!==0) throw conflict();
      await assertAdminLegacyProductReadDeadline(db,actor);
      return {preview:true,id,request_id:key,name:row.name,mark:row.mark,revision:sign([row.version,row.original])};
    });
    return await withAdminAuthorityWriteTx(container,actor,grant,async(tx,live)=>{
      authorize(live);
      await installation(tx);
      const [lock]=await tx.execute(sql`select pg_try_advisory_xact_lock(hashtextextended(${type+key},0)) as held`);
      if(!lock.held) throw conflict();
      const row=await target(tx,id), path='/system/timer/del/'+id;
      const action=key+' '+sign([revision,row.identity]);
      const recorded=async()=>{
        const entries=await tx.execute(sql`select admin_id,action,path,page,method,store_id,merchant_id from public.system_log
          where type=${type} and left(action,36)=${key} limit 2`);
        const [log]=entries;
        if(!log) return false;
        if(entries.length!==1 || log.admin_id!==actor.id || log.action!==action || log.path!==path || log.page!==page
          || log.method!=='GET' || log.store_id!==0 || log.merchant_id!==0) throw conflict();
        return true;
      };
      const replayed=await recorded();
      if(replayed) {
        if(row.is_del!==1) throw conflict();
      } else {
        if(row.is_del!==0 || revision!==sign([row.version,row.original])) throw conflict();
        const [result]=await tx.execute(sql`select cinashop_timer.remove_closed_v1(
          ${id}::integer,${row.version}::text,${row.original}::jsonb) as removed`);
        if(!result.removed) throw conflict();
        await recordLegacyMutation(tx,{adminId:actor.id,path,method:'GET',type,page,action});
        const after=await target(tx,id);
        if(after.identity!==row.identity || after.is_del!==1 || !await recorded()) throw conflict();
        authorize(await loadAdminAuthorityLiveActor(tx,actor,grant));
      }
      await assertAdminLegacyProductReadDeadline(tx,actor);
      return {preview:false,id,request_id:key,removed:true,replayed};
    });
  } catch(error) {
    if(error instanceof ApiException) throw error;
    throw unavailable();
  }
}
