import { createHmac } from 'node:crypto';
import { and, eq, like, or, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import type { Env } from '@/env';
import { systemLog, systemConfig, storeOrder } from '@/models/schema';
import { kuaidi100TaskSubjectHash } from '@/services/shipping/Kuaidi100MerchantShipmentCallback';
import { openShipmentCancellation } from '@/services/shipping/OnePassShipmentCancellation';
import { normalizeConfigScalar } from '@/utils/config';
import { ApiErrorCode, ApiException, AuthException, HttpApiException, ServiceUnavailableException } from '@/utils/errors';
import { adminReadSnapshot } from './AdminReadSnapshot';
import { loadAdminAuthorityReadActor, loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx,
  type AdminAuthorityLiveActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { excludeDelegatedOrders, selfOperatedOrderScope, verifySelfOperatedOrderContents } from './AdminSelfOperatedOrderScope';
import { recordLegacyMutation } from './AdminLegacyMutationLog';

const grant='shipment_cancel.manage', type='shipment_cancel', page='取消商家寄件';
const conflict=()=>new HttpApiException('订单、寄件任务或取消记录已变化，请重新核对',409,409);
const unavailable=()=>new ServiceUnavailableException('暂时无法核实寄件结果，请查询原请求');
type Input={id:number; orderNo:string; reason:string; key:string; revision?:string};
type Stage='dispatch'|'accepted'|'rejected'|'cancelled';

function authorize(live:AdminAuthorityLiveActor) {
  if (live.divisionId!==0 || (live.level!==0 && ![grant,'order.manage','waybill.manage'].every(k=>live.keys.has(k))))
    throw new AuthException('无权取消商家寄件',ApiErrorCode.ERR_AUTH);
}

async function scope(db:DbClient, input:Input, lock:boolean, env:Env) {
  if (lock) await db.execute(sql`lock table only public.system_config, only public.merchant_shipment_callback_event,
    only public.merchant_shipment_callback_watermark in share mode nowait`);
  const switches=await db.select({id:systemConfig.id,version:sql<string>`xmin::text`,value:systemConfig.value})
    .from(systemConfig).where(and(eq(systemConfig.isStore,0),eq(systemConfig.menuName,'config_shippment_open'))).limit(2);
  if (switches.length!==1 || !['1','true','on','yes'].includes(normalizeConfigScalar(switches[0].value).toLowerCase()))
    throw unavailable();
  const query=db.select({id:storeOrder.id,uid:storeOrder.uid,total:storeOrder.totalNum,version:sql<string>`xmin::text`,task:storeOrder.kuaidiTaskId,
    external:storeOrder.kuaidiOrderId,tracking:storeOrder.deliveryId,stock:storeOrder.isStockUp})
    .from(storeOrder).where(and(selfOperatedOrderScope([input.id]),eq(storeOrder.orderId,input.orderNo),
      eq(storeOrder.paid,1),eq(storeOrder.status,0),eq(storeOrder.refundStatus,0),eq(storeOrder.refundType,0)));
  const [row]=await (lock ? query.for('update',{noWait:true}) : query);
  if (!row || row.external<=0 || !/^[a-zA-Z0-9_.:-]{1,128}$/u.test(row.task)
    || !/^[A-Za-z0-9._:-]{0,64}$/u.test(row.tracking) || ![0,1].includes(row.stock)) throw conflict();
  await excludeDelegatedOrders(db,[row.id],env.ADMIN_FULFILLMENT_ASSIGNMENT_RUNTIME!==undefined ||
    env.MANAGER_FULFILLMENT_ASSIGNMENT_RUNTIME!==undefined,conflict);
  await verifySelfOperatedOrderContents(db,row,conflict);
  const subject=kuaidi100TaskSubjectHash(row.task);
  const [proof]=await db.execute(sql`select
    not exists(select from store_order where id<>${row.id}
      and (kuaidi_task_id=${row.task} or kuaidi_order_id=${row.external} )) as unique_order,
    not exists(select from store_order_refund where store_order_id=${row.id})
      and not exists(select from store_order_refund_payment where store_order_id=${row.id})
      and not exists(select from store_order_fulfillment_branch where ${row.id} in (payment_order_id,source_order_id,child_order_id))
      and not exists(select from order_waybill_job where ${row.id} in (root_order_id,order_id,fulfilled_order_id,remaining_order_id)
        or order_no=${input.orderNo})
      and not exists(select from store_delivery_order where oid=${row.id} or order_id=${input.orderNo})
      and not exists(select from customer_city_delivery_job where ${row.id} in (requested_order_id,root_order_id,order_id))
      and not exists(select from customer_city_delivery_binding where ${row.id} in (root_order_id,order_id)) as standalone,
    (select string_agg(id::text||':'||xmin::text,',' order by id) from store_order_cart_info where oid=${row.id}) as contents,
    not exists(select from merchant_shipment_callback_event where task_id=${row.task}
      and (status not in ('APPLIED','APPLIED_NOOP','SUPERSEDED','IGNORED')
        or (provider_order_id<>'' and provider_order_id<>${String(row.external)}))) as settled,
    (select last_state from merchant_shipment_callback_watermark where provider='kuaidi100'
      and projection_type='order_state' and subject_key_hash=${subject}) as state`);
  if (!proof?.unique_order || !proof.standalone || !proof.contents || !proof.settled) throw conflict();
  const state=String(proof.state??'');
  const localCancelled=['CANCELLED','CANCEL_REQUESTED'].includes(state) && row.stock===0;
  if (!localCancelled && (row.stock!==1 || !['','ORDER_CREATED','ACCEPTED','COLLECTING'].includes(state))) throw conflict();
  return {...row,contents:proof.contents,localCancelled,state,switchVersion:switches[0].id+':'+switches[0].version,
    path:'/order/shipment_cancel_order/'+row.id+'/'+subject};
}

export async function cancelShipment(container:Container,actor:AdminAuthorityActor,env:Env,input:Input) {
  const {orderNo,id,revision,key,reason}=input;
  const sign=(value:unknown)=>createHmac('sha256',env.APP_KEY).update(JSON.stringify(['shipment-cancel-v1',value])).digest('hex');
  const read=()=>adminReadSnapshot(container,async({db})=>{
    authorize(await loadAdminAuthorityReadActor(db,actor,grant));
    const snapshot=await scope(db,input,false,env);
    await assertAdminLegacyProductReadDeadline(db,actor);
    return snapshot;
  });
  try {
    const observed=await read();
    const provider=await openShipmentCancellation(env);
    if (sign(await read())!==sign(observed)) throw conflict();
    const remote=await provider.lookup(observed);
    const target=sign([env.CRMEB_ONEPASS_ACCESS_KEY,id,orderNo,observed.task,observed.external,observed.tracking]);
    const binding=sign([target,actor.id,key,reason,revision]);
    const version=sign([target,actor.id,actor.authVersion,actor.expiresAt,key,reason,observed,remote]);
    const base={id,order_id:orderNo,request_id:key};
    const terminal=remote.status===99;
    // A durable dispatch receipt precedes the only outbound mutation. Lost
    // acknowledgements and new browser sessions can only query that task.
    async function checkpoint(after?:Stage) {
      return withAdminAuthorityWriteTx(container,actor,grant,async(tx,live)=>{
        authorize(live);
        const current=await scope(tx,input,true,env);
        if (current.path!==observed.path || current.external!==observed.external || current.tracking!==observed.tracking
          || current.switchVersion!==observed.switchVersion || (!after && sign(current)!==sign(observed))) throw conflict();
        const {path}=current;
        const logs=await tx.select().from(systemLog).where(and(eq(systemLog.type,type),
          or(eq(systemLog.path,path),like(systemLog.action,'v1:'+key+':%')))).orderBy(systemLog.id).limit(4);
        let stage:Stage|undefined;
        const receipt=(who:number,k:string,b:string,s:Stage)=>['v1',k,s,b,sign([who,path,target,k,b,s])].join(':');
        let originalKey=key, owner=actor.id, intent=binding;
        for (const log of logs) {
          const [,k,s,b]=log.action.split(':');
          if (!stage) {originalKey=k; owner=log.adminId; intent=b;}
          if (stage==='cancelled' || log.path!==path || log.page!==page || log.method!=='POST' || log.storeId || log.merchantId ||
            log.adminId!==owner || !['dispatch','accepted','rejected','cancelled'].includes(s) ||
            log.action!==receipt(owner,originalKey,intent,s as Stage) ||
            (!stage ? s!=='dispatch' : stage==='dispatch' ? s==='dispatch' : s!=='cancelled')) throw conflict();
          stage=s as Stage;
        }
        if (revision && stage && (owner!==actor.id || originalKey!==key || intent!==binding)) throw conflict();
        const append=async(s:Stage)=>{
          await recordLegacyMutation(tx,{adminId:actor.id,path,page,type,method:'POST',
            action:receipt(actor.id,originalKey,intent,s)});
          authorize(await loadAdminAuthorityLiveActor(tx,actor,grant));
          if (sign(await scope(tx,input,false,env))!==sign(current)) throw conflict();
          await assertAdminLegacyProductReadDeadline(tx,actor);
        };
        await assertAdminLegacyProductReadDeadline(tx,actor);
        if (stage) {
          if ((stage==='cancelled' && !terminal) || ![0,1,2,9,99].includes(remote.status)) throw conflict();
          if (stage!=='cancelled' && owner===actor.id && terminal) {
            stage='cancelled';
            await append(stage);
          } else if (stage==='dispatch' && (after==='accepted' || after==='rejected')) {
            stage=after;
            await append(stage);
          }
          return { ...base,preview:false as const,local_cancelled:current.localCancelled,
            state:terminal?'cancelled':stage==='accepted'||remote.status===9?'accepted':stage==='rejected'?'rejected':'uncertain',replayed:!after };
        }
        if (after || !reason || current.localCancelled || ![0,1,2].includes(remote.status)) throw conflict();
        if (!revision) return {...base,preview:true as const,amount:remote.amount,revision:version};
        if (revision!==version) throw conflict();
        await append('dispatch');
        return null;
      });
    }
    const result=await checkpoint();
    if (result) return result;
    let status:Stage;
    try { status=await provider.cancel(observed,reason); }
    catch { status='dispatch'; }
    return await checkpoint(status);
  } catch (error) {
    if (error instanceof ApiException) throw error;
    throw unavailable();
  }
}
