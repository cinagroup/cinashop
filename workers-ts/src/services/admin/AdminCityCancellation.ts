import { CITY_CANCELLATION_LOCK_BODY } from '@/migrations/adminCityCancellation';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Env } from '@/env';
import { createContainerFromDb, withTx, type Container, type DbClient } from '@/lib/di';
import { DadaCityDeliveryProvider } from '@/services/delivery/DadaCityDeliveryProvider';
import { dadaCancellationReasons } from '@/services/delivery/DadaCancellationReasons';
import { CityDeliveryCallbackService } from '@/services/delivery/CityDeliveryCallbackService';
import { ApiErrorCode, ApiException, AuthException, HttpApiException, ServiceUnavailableException } from '@/utils/errors';
import { loadAdminAuthorityReadActor, loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { adminReadSnapshot } from './AdminReadSnapshot';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { cityCancellationSourceInTx } from './AdminCityCancelForm';
import type { CityCancellationInput } from './AdminCityCancellationInput';

const grant='city_delivery_cancel.manage';
const conflict=()=>new HttpApiException('配送取消信息已变化或已有请求，请核对原单',409,409);
const unavailable=()=>new ServiceUnavailableException('无法核实配送取消信息，请按原请求核对');
const now=()=>Math.floor(Date.now()/1000);
type Source=Awaited<ReturnType<typeof cityCancellationSourceInTx>>;

function authorize(live:AdminAuthorityLiveActor) {
  if(live.divisionId!==0 || (live.level!==0 && ![grant,'order.manage','city_delivery_cancel_form.view',
    'city_delivery_record.view'].every(key=>live.keys.has(key))))
    throw new AuthException('无权取消配送',ApiErrorCode.ERR_AUTH);
}

async function installation(db:DbClient) {
  const [row]=await db.execute(sql`select count(*)::int as ready
    from pg_namespace n join pg_roles r on r.oid=n.nspowner
    join pg_class c on c.relnamespace=n.oid and c.relowner=r.oid
    where n.nspname='cinashop_city_cancel' and not (r.rolcanlogin or r.rolsuper or r.rolbypassrls)
    and not pg_has_role(r.oid,'MEMBER') and has_schema_privilege(n.oid,'USAGE')
    and not has_schema_privilege(n.oid,'CREATE')
    and c.relname in ('intent','receipt','observation') and c.relkind='r' and c.relpersistence='p'
    and not (c.relrowsecurity or c.relispartition or c.relhassubclass or c.relhasrules)
    and not exists(select from pg_trigger where tgrelid=c.oid and not tgisinternal)
    and has_table_privilege(c.oid,'SELECT') and has_table_privilege(c.oid,'INSERT')
    and not has_table_privilege(c.oid,'DELETE,TRUNCATE,TRIGGER')
    and not has_any_column_privilege(c.oid,'UPDATE')
    and exists(select from pg_proc p where p.pronamespace=n.oid and p.proowner=r.oid
      and p.proname='lock_sources' and p.pronargs=0 and p.prosecdef and has_function_privilege(p.oid,'EXECUTE')
      and p.prosrc=${CITY_CANCELLATION_LOCK_BODY} and p.proconfig=array['search_path=pg_catalog']
      and p.prolang=(select oid from pg_language where lanname='sql') and p.provolatile='v'
      and not exists(select from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
        where a.grantee=0 and a.privilege_type='EXECUTE'))
    and (select count(distinct a.attname) from pg_index i join pg_attribute a on a.attrelid=c.oid and a.attnum=i.indkey[0]
      where i.indrelid=c.oid and i.indisunique and i.indisvalid and i.indisready and i.indimmediate
        and i.indnkeyatts=1 and i.indpred is null and a.attnotnull
        and (a.attname='request_id' or (c.relname='intent' and a.attname in
          ('delivery_id','provider_order_id','job_id','attempt_id'))))=case when c.relname='intent' then 5 else 1 end`);
  if(row?.ready!==3)throw unavailable();
}

// A committed intent is a spent submission right, even when the worker
// terminated before recording a receipt. Never send it to the provider again.
async function previous(db:DbClient,actor:AdminAuthorityActor,id:number,input:CityCancellationInput) {
  const rows=await db.execute(sql`select i.request_id::text,i.actor,i.delivery_id,i.delivery_no,i.reason_id,
    i.reason,i.revision,i.expires_at::text,r.digest is not null as accepted,r.fee::text,
    o.fee::text as queried_fee,o.request_id is not null as verified
    from cinashop_city_cancel.intent i left join cinashop_city_cancel.receipt r using(request_id)
    left join cinashop_city_cancel.observation o using(request_id)
    where i.request_id=${input.key} or i.delivery_id=${id} limit 2`);
  if(!rows.length)return null;
  const [row]=rows;
  if(rows.length!==1 || !input.confirmation || row.request_id!==input.key || row.actor!==actor.id ||
    row.delivery_id!==id || row.delivery_no!==input.deliveryNo || row.reason_id!==input.reasonId ||
    row.reason!==input.reason || row.revision!==input.confirmation.revision ||
    row.expires_at!==String(input.confirmation.expires))throw conflict();
  const disputed=row.fee!=null && row.queried_fee!=null && row.fee!==row.queried_fee;
  return {id,request_id:input.key,preview:false as const,replayed:true,may_retry:false,
    submission:row.accepted?'ACCEPTED':'UNKNOWN',provider_cancelled:row.verified===true,fee_disputed:disputed,
    deduct_fee:disputed?null:(row.fee??row.queried_fee) as string|null};
}

function stamp(env:Env,actor:AdminAuthorityActor,source:Source,id:number,input:CityCancellationInput,label:string,expires:number) {
  return createHmac('sha256',env.APP_KEY).update('admin-dada-cancel-v1\0'+JSON.stringify([
    actor.id,actor.authVersion,actor.expiresAt,id,source.revision,source.providerOrderId,source.jobId,source.attemptId,
    source.status,input.key,input.deliveryNo,input.reasonId,label,input.reason,'accept_actual_fee',expires,
  ])).digest('hex');
}

export async function cancelCityDelivery(container:Container,env:Env,actor:AdminAuthorityActor,id:number,input:CityCancellationInput) {
  async function inspect(scoped:Container,live:AdminAuthorityLiveActor) {
    authorize(live);
    await installation(scoped.db);
    const replay=await previous(scoped.db,actor,id,input);
    await assertAdminLegacyProductReadDeadline(scoped.db,actor);
    if(replay)return {replay} as const;
    const source=await cityCancellationSourceInTx(scoped,env,actor,id);
    if(source.provider!=='dada'||!source.account || !env.DADA_CLIENT_ID ||
      source.deliveryNo!==input.deliveryNo || ![0,2].includes(source.status))throw conflict();
    return {source,account:{...source.account,clientId:env.DADA_CLIENT_ID.trim()}} as const;
  }
  const read=()=>adminReadSnapshot(container,async scoped=>
    inspect(scoped,await loadAdminAuthorityReadActor(scoped.db,actor,grant)));
  try {
    const first=await read();
    if(first.replay)return first.replay;
    const {source,account}=first;
    const confirmation=input.confirmation;
    const expires=confirmation?.expires??Math.min(now()+90,actor.expiresAt);
    if(expires<=now())throw conflict();
    const choice=(await dadaCancellationReasons(account)).find(item=>item.id===input.reasonId);
    if(!choice)throw conflict();
    const revision=stamp(env,actor,source,id,input,choice.reason,expires);
    if(confirmation && !timingSafeEqual(Buffer.from(confirmation.revision),Buffer.from(revision)))throw conflict();
    const provider=new DadaCityDeliveryProvider(env,async()=>account);
    const detail=await provider.queryDetail(source.providerOrderId);
    if(!detail.cancellable || detail.event.state.legacyStatus!==source.status)throw conflict();
    if(!confirmation){
      const checked=await read();
      if(checked.replay || checked.source.revision!==source.revision || now()>=expires)throw conflict();
      return {id,request_id:input.key,preview:true as const,revision,expires_at:expires,delivery_no:source.deliveryNo,
        status:source.status,reason_label:choice.reason,deduct_fee:null,fee_locked:false};
    }
    const prior=await withAdminAuthorityWriteTx(container,actor,grant,async(tx,live)=>{
      authorize(live);
      await installation(tx);
      await tx.execute(sql`select cinashop_city_cancel.lock_sources()`);
      const fresh=await inspect(createContainerFromDb(tx),live);
      if(fresh.replay)return fresh.replay;
      if(now()>=expires || fresh.source.revision!==source.revision ||
        stamp(env,actor,fresh.source,id,input,choice.reason,expires)!==revision)throw conflict();
      await recordLegacyMutation(tx,{adminId:actor.id,path:'/order/delivery_order/cancel/'+id,method:'POST',
        type:'city_delivery_cancel',page:'同城配送记录',action:'确认达达取消及实际扣费 '+id+' '+input.key});
      // An audit hook runs in our own transaction, so even the source
      // table locks cannot protect against changes made by that hook.
      const afterLog=await cityCancellationSourceInTx(createContainerFromDb(tx),env,actor,id);
      if(stamp(env,actor,afterLog,id,input,choice.reason,expires)!==revision)throw conflict();
      const saved=await tx.execute(sql`insert into cinashop_city_cancel.intent
        (request_id,actor,delivery_id,provider_order_id,delivery_no,job_id,attempt_id,order_id,root_id,uid,
         store_id,supplier_id,intent_hash,query_digest,revision,reason_id,reason_label,reason,accepts_actual_fee,expires_at)
        values (${input.key},${actor.id},${id},${source.providerOrderId},${source.deliveryNo},${source.jobId},
          ${source.attemptId},${source.orderId},${source.rootId},${source.uid},${source.storeId},${source.supplierId},
          ${source.intentHash},${detail.digest},${revision},${choice.id},${choice.reason},${input.reason},true,${expires})
        on conflict do nothing returning request_id`);
      if(saved.length!==1 || !await previous(tx,actor,id,input))throw conflict();
      authorize(await loadAdminAuthorityLiveActor(tx,actor,grant));
      await assertAdminLegacyProductReadDeadline(tx,actor);
      return null;
    });
    if(prior)return prior;
    const receipt=now()<expires ? await provider.cancelOnce(source.providerOrderId,input.reasonId,input.reason)
      .catch(()=>null) : null;
    // Capture the fact even if the actor has since lost permission. All
    // subsequent disclosures require live authorization again.
    await withTx(container,async tx=>{
      await installation(tx);
      await tx.execute(sql`insert into cinashop_city_cancel.receipt(request_id,digest,fee)
        values (${input.key},${receipt?.digest??null},${receipt?.fee??null})`);
    });
    const result=await read();
    if(!result.replay)throw unavailable();
    // The provider's reply is not a terminal status. Submit only an
    // independently verified cancellation query to the normal outbox.
    try {
      const follow=await provider.queryDetail(source.providerOrderId);
      if(follow.event.providerStatus==='5'){
        await new CityDeliveryCallbackService(container,env).receive(follow.event);
        await withTx(container,async tx=>{
          await installation(tx);
          await tx.execute(sql`insert into cinashop_city_cancel.observation(request_id,digest,event_key,fee)
            values (${input.key},${follow.digest},${follow.event.eventKey},${follow.cancellationFee})`);
        });
      }
    } catch { /* Existing scheduled reconciliation also queries active attempts. */ }
    const current=await read();
    if(!current.replay)throw unavailable();
    return {...current.replay,replayed:false};
  } catch(error) {
    if(error instanceof ApiException)throw error;
    throw unavailable();
  }
}
