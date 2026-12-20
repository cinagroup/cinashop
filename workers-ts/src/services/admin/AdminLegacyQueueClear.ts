import { createHmac } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { QUEUE_CLEAR_BODY } from '@/migrations/adminLegacyQueueClear';
import { ApiErrorCode, ApiException, AuthException, HttpApiException, ServiceUnavailableException } from '@/utils/errors';
import { adminReadSnapshot } from './AdminReadSnapshot';
import { loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityLiveActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { catalogReceipt, catalogRoutineReady } from './AdminLegacyCatalogMutation';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { excludeDelegatedOrders } from './AdminSelfOperatedOrderScope';

const grant='queue_clear.manage', page='清除旧异常队列', type='legacy_queue_clear';
const unavailable=()=>new ServiceUnavailableException('旧异常队列清除暂不可用');
const conflict=()=>new HttpApiException('队列身份、归属或任务状态有变化，请核对原记录',409,409);
type Input={id:number; kind:number; key:string; revision?:string; assignments:boolean};

function authorize(live: AdminAuthorityLiveActor,kind:number) {
  const grants=[grant,'legacy_runtime.view','system.manage'];
  if(kind>=7) grants.push('order.manage');
  if(live.divisionId!==0 || (live.level!==0 && !grants.every(k=>live.keys.has(k))))
    throw new AuthException('无权清除旧异常队列',ApiErrorCode.ERR_AUTH);
}

async function installation(tx:DbClient) {
  if(!await catalogRoutineReady(tx,{
    body:QUEUE_CLEAR_BODY, signature:'cinashop_queue.clear_failed_v1(integer,integer,text,text)',
    args:['p_id','p_type','p_version','p_digest'], table:'public.queue_list', column:'status',
  })) throw unavailable();
}

async function snapshot(tx:DbClient,{id,kind,assignments}:Input,lock:boolean) {
  // Do not pre-filter by source, type or status. The original composite key
  // allows two jobs with the same id, but the details bind by id alone.
  const rows=await tx.execute(sql`select type, source, status, is_del, total_num, surplus_num, add_time, finish_time,
    xmin::text as version, encode(sha256(convert_to((to_jsonb(q)-'status')::text,'UTF8')),'hex') as digest
    from only public.queue_list q where id=${id} limit 2`);
  const [job]=rows;
  const total=Number(job?.total_num), remaining=Number(job?.surplus_num), finish=Number(job?.finish_time);
  if(rows.length!==1 || job.type!==kind || job.source!=='admin' || job.is_del!==0 || ![3,4].includes(Number(job.status))
    || finish<0 || Number(job.add_time)<0 || (finish>0 && finish<Number(job.add_time))
    || total<0 || remaining<0 || remaining>total) throw conflict();
  const lines=await tx.execute(sql`select id,type,relation_id,status,add_time,xmin::text as version
    from only public.queue_auxiliary where binding_id=${id} order by id limit 1001`);
  if(kind<7) {
    if(lines.length) throw conflict();
  } else {
    // For delivery tasks the detail type is 3..6, not the task's 7..10.
    const ids=lines.map(r=>Number(r.relation_id));
    if(!total || total>1000 || total!==lines.length || new Set(ids).size!==total
      || lines.some(r=>Number(r.id)<1 || Number(r.relation_id)<1 || r.type!==kind-4 || ![1,2].includes(Number(r.status))
        || Number(r.add_time)<0 || (finish>0 && Number(r.add_time)>finish))
      || lines.filter(r=>r.status===2).length!==remaining) throw conflict();
    const orders=await tx.execute(sql`select id from only public.store_order where id in ${ids} and uid>0
      and store_id=0 and supplier_id=0 and mer_id=0 and staff_id=0 and clerk_id=0 and pid=0
      and is_del=0 and is_system_del=0 order by id ${lock ? sql`for share nowait` : sql``}`);
    if(orders.length!==total) throw conflict();
    await excludeDelegatedOrders(tx,ids,assignments,conflict);
  }
  return {version:job.version,digest:job.digest,lines,status:job.status,total,remaining,finish};
}

export async function clearLegacyQueue(container:Container,actor:AdminAuthorityActor,secret:string,input:Input) {
  const {id,kind,key,revision}=input;
  const sign=(...values:unknown[])=>createHmac('sha256',secret)
    .update(JSON.stringify(['queue-clear-v1',actor.id,actor.authVersion,actor.expiresAt,id,kind,key,...values])).digest('hex');
  try {
    if(!revision) return await adminReadSnapshot(container,async({db})=>{
      authorize(await loadAdminAuthorityReadActor(db,actor,grant),kind);
      await installation(db);
      const job=await snapshot(db,input,false);
      if(job.status!==3) throw conflict();
      await assertAdminLegacyProductReadDeadline(db,actor);
      return {preview:true,id,type:kind,request_id:key,total_num:job.total,surplus_num:job.remaining,finish_time:job.finish,
        revision:sign(job)};
    });
    return await withAdminAuthorityWriteTx(container,actor,grant,async(tx,live)=>{
      authorize(live,kind);
      await installation(tx);
      const [lock]=await tx.execute(sql`select pg_try_advisory_xact_lock(hashtextextended(${type+key},0)) as held`);
      if(!lock.held) throw conflict();
      const job=await snapshot(tx,input,true);
      const event={type,page,path:'/queue/del/wrong_queue/'+id+'/'+kind,action:key+' '+sign(revision,job.digest,job.lines)};
      const recorded=()=>catalogReceipt(tx,actor.id,key,event,conflict);
      const replayed=await recorded();
      if(replayed) {
        if(job.status!==4) throw conflict();
      } else {
        if(job.status!==3 || revision!==sign(job)) throw conflict();
        const [result]=await tx.execute(sql`select cinashop_queue.clear_failed_v1(
          ${id}::integer,${kind}::integer,${job.version}::text,${job.digest}::text) as cleared`);
        if(!result.cleared) throw conflict();
        await recordLegacyMutation(tx,{adminId:actor.id,method:'GET',...event});
        const updated=await snapshot(tx,input,false);
        if(updated.status!==4 || sign(updated.digest,updated.lines)!==sign(job.digest,job.lines) || !await recorded()) throw conflict();
        authorize(await loadAdminAuthorityLiveActor(tx,actor,grant),kind);
      }
      await assertAdminLegacyProductReadDeadline(tx,actor);
      return {preview:false,id,type:kind,request_id:key,status:4,replayed};
    });
  } catch(error) {
    if(error instanceof ApiException) throw error;
    throw unavailable();
  }
}
