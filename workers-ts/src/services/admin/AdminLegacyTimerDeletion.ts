import { shelfTimerInstalled } from '@/services/product/ProductShelfTimer';
import { catalogReceipt, catalogRoutineReady } from './AdminLegacyCatalogMutation';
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
  if (!await catalogRoutineReady(tx, {
    body:TIMER_DELETE_BODY, signature:'cinashop_timer.remove_closed_v1(integer,text,jsonb)',
    args:['p_id','p_version','p_expected'], table:'public.system_timer', column:'is_del',
  })) throw unavailable();
}

async function target(tx:DbClient,id:number) {
  const rows=await tx.execute(sql`SELECT xmin::text AS version,to_jsonb(t)::text AS original, name,mark,is_del,
    (to_jsonb(t)-'is_del')::text AS identity FROM ONLY public.system_timer t WHERE id=${id} AND is_open=0 LIMIT 2`);
  const [row]=rows;
  if(rows.length!==1 || typeof row.name!=='string' || !row.name.trim() || typeof row.mark!=='string'
    || !/^[A-Za-z0-9_.:-]{1,50}$/u.test(row.mark)) throw conflict();
  if (await shelfTimerInstalled(tx)) {
    // The catalog mark can drift. Protect the adopted ID even if it was renamed,
    // without invalidating deletion receipts for other historical auto_show rows.
    const [binding]=await tx.execute(sql`SELECT timer IS NULL OR (
      jsonb_typeof(timer->'id')='number' AND timer->>'id'<>${String(id)}
    ) AS unrelated FROM ONLY cinashop_shelf_timer.binding WHERE singleton`);
    if (binding?.unrelated!==true) throw conflict();
  }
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
      const recorded=()=>catalogReceipt(tx,actor.id,key,{type,path,page,action},conflict);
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
