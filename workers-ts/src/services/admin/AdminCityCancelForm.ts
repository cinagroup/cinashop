import { and, eq, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { Container, DbClient } from '@/lib/di';
import { storeDeliveryOrder as deliveries } from '@/models/schema';
import { customerCityDeliveryJob as jobs, customerCityDeliveryAttempt as attempts,
  customerCityDeliveryBinding as bindings } from '@/models/schema/customer_city_delivery';
import { CustomerCityDeliveryService } from '@/services/customer-work/CustomerCityDeliveryService';
import { cityDeliverySubjectHash, dadaCityDeliveryState } from '@/services/delivery/DadaCityDeliveryCallback';
import { uuCityDeliveryState } from '@/services/delivery/UuCityDeliveryCallback';
import { dadaCancellationReasons } from '@/services/delivery/DadaCancellationReasons';
import { ApiErrorCode, AuthException, HttpApiException, ServiceUnavailableException } from '@/utils/errors';
import { loadAdminAuthorityReadActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { adminReadSnapshot } from './AdminReadSnapshot';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { visibleCityAttempts } from './AdminCityDeliveryRemoval';

const grant = 'city_delivery_cancel_form.view';
const conflict = () => new HttpApiException('无法确认当前配送尝试，请刷新配送记录', 409, 409);

async function checkProgress(db: DbClient, delivery: typeof deliveries.$inferSelect, provider: 'uu'|'dada') {
  const subject = cityDeliverySubjectHash(provider, delivery.orderId);
  const [row] = await db.execute(sql`select w.last_event_id, w.last_state, w.last_rank, w.terminal, e.provider_status,
      (select count(*) from public.city_delivery_callback_event x
        where x.provider=${provider} and x.provider_order_id=${delivery.orderId})::int as events
    from (values(1)) as anchor(id)
    left join public.city_delivery_callback_watermark w on w.provider=${provider} and w.subject_key_hash=${subject}
    left join public.city_delivery_callback_event e on e.id=w.last_event_id and e.provider=w.provider
      and e.subject_key_hash=w.subject_key_hash and e.event_key=w.last_event_key and e.provider_update_time=w.provider_update_time
      and e.status in ('APPLIED','APPLIED_NOOP') and e.provider_order_id=${delivery.orderId}
    where not exists(select from public.city_delivery_callback_event x left join public.city_delivery_callback_outbox b
        on b.event_id=x.id and b.replay_key=x.replay_key where x.provider=${provider}
        and (x.subject_key_hash=${subject} or x.provider_order_id=${delivery.orderId})
        and (x.subject_key_hash<>${subject} or x.provider_order_id<>${delivery.orderId}
          or x.status not in ('APPLIED','APPLIED_NOOP','SUPERSEDED','IGNORED') or b.status is distinct from 'COMPLETED'))
      and not exists(select from public.city_delivery_reconciliation_case c where
        (c.delivery_order_id=${delivery.id} or (c.provider=${provider} and c.subject_key_hash=${subject}))
        and (c.status<>'RESOLVED' or c.delivery_order_id<>${delivery.id} or c.provider<>${provider} or c.subject_key_hash<>${subject}))`);
  if (!row) throw conflict();
  if (row.last_event_id === null && row.events === 0 && delivery.status === 0) return null;
  const state = (provider === 'uu' ? uuCityDeliveryState : dadaCityDeliveryState)(String(row.provider_status));
  if (row.terminal !== 0 || state.terminal || state.legacyStatus !== delivery.status ||
    state.rank !== row.last_rank || state.state !== row.last_state) throw conflict();
  return row.last_event_id;
}

async function readSource(container: Container, env: Env, actor: AdminAuthorityActor, id: number) {
  return adminReadSnapshot(container, async scoped => {
    const db = scoped.db, live = await loadAdminAuthorityReadActor(db,actor,grant);
    if (live.divisionId !== 0 || (live.level !== 0 &&
      ![grant, 'city_delivery_record.view', 'order.manage'].every(key => live.keys.has(key))))
      throw new AuthException('无权查看配送取消原因', ApiErrorCode.ERR_AUTH);
    return cityCancellationSourceInTx(scoped,env,actor,id);
  });
}

/** Caller must have authenticated the actor inside this very transaction. */
export async function cityCancellationSourceInTx(scoped:Container,env:Env,actor:AdminAuthorityActor,id:number) {
    const db=scoped.db;
    const visible = await visibleCityAttempts(db);
    // The provider order, the local shipment and the accepted request must all
    // identify the same physical attempt. Never pick the last row for an oid.
    const rows = await db.select({ delivery: deliveries, job: jobs, attempt: attempts,
      tracking: sql<string>`(select o.delivery_id from public.store_order o where o.id=store_delivery_order.oid)`,
      revision: sql<string>`concat_ws(':',store_delivery_order.xmin,customer_city_delivery_job.xmin,
        customer_city_delivery_attempt.xmin,customer_city_delivery_binding.xmin,
        (select o.xmin from public.store_order o where o.id=store_delivery_order.oid),
        (select root.xmin from public.store_order root where root.id=customer_city_delivery_job.root_order_id))` })
      .from(deliveries).innerJoin(bindings,eq(bindings.deliveryOrderId,deliveries.id))
      .innerJoin(jobs,eq(jobs.id,bindings.jobId)).innerJoin(attempts,eq(attempts.id,bindings.attemptId))
      .where(and(eq(deliveries.id,id), visible, eq(bindings.active,1), eq(bindings.provider,jobs.provider),
        eq(bindings.providerOrderId,deliveries.orderId), eq(bindings.orderId,deliveries.oid),
        eq(bindings.customerUid,deliveries.uid), eq(bindings.customerUid,jobs.customerUid),
        eq(bindings.storeId,jobs.storeId), eq(bindings.supplierId,jobs.supplierId), eq(bindings.rootOrderId,jobs.rootOrderId),
        sql`store_delivery_order.mer_id=0 and store_delivery_order.status in (0,2,100)
          and store_delivery_order.deduct_fee=0 and store_delivery_order.reason=''
          and not exists(select from public.store_delivery_order d where d.id<>${id} and
            ((d.station_type=store_delivery_order.station_type and (d.order_id=store_delivery_order.order_id
              or d.delivery_no=store_delivery_order.delivery_no)) or (d.oid=store_delivery_order.oid and d.status<>-1)))
          and exists(select from public.store_order o join public.store_order root on root.id=${jobs.rootOrderId}
            where o.id=store_delivery_order.oid and o.uid=store_delivery_order.uid and o.uid>0
            and root.id=case when o.pid>0 then o.pid else o.id end and root.uid=o.uid and root.pid=0
            and root.paid=1 and root.is_del=0 and root.is_system_del=0 and root.refund_status=0
            and o.is_del=0 and o.is_system_del=0 and o.paid=1 and o.status=1 and o.refund_status=0
            and o.delivery_type='city_delivery' and o.delivery_code=${jobs.provider} and o.mer_id=0
            and o.store_id=${jobs.storeId} and o.supplier_id=${jobs.supplierId}
            and ((store_delivery_order.type=0 and relation_id=0 and o.store_id=0 and o.supplier_id=0)
              or (store_delivery_order.type=1 and relation_id=o.store_id and o.store_id>0
                and exists(select from public.system_store s where s.id=o.store_id and s.is_show=1 and s.is_del=0))
              or (store_delivery_order.type=2 and relation_id=o.supplier_id and o.store_id=0 and o.supplier_id>0
                and exists(select from public.system_supplier s where s.id=o.supplier_id and s.is_show=1 and s.is_del=0))))`))
      .limit(2);
    if (rows.length !== 1) throw conflict();
    const { delivery, job, attempt, revision } = rows[0];
    const event = await checkProgress(db, delivery, job.provider);
    // Before the first callback this is the admitted tracking number.
    // After pickup assignment it can contain the rider's phone instead.
    if (event === null && rows[0].tracking !== delivery.deliveryNo) throw conflict();
    const account = await new CustomerCityDeliveryService(scoped,env).cancellationFormSource(db,job,attempt,delivery);
    await assertAdminLegacyProductReadDeadline(db,actor);
    return { account, revision: JSON.stringify([revision,event,job.intentHash]), provider: job.provider,
      deliveryNo: delivery.deliveryNo, status: delivery.status, providerOrderId:delivery.orderId,
      jobId:job.id, attemptId:attempt.id, orderId:delivery.oid, rootId:job.rootOrderId, uid:delivery.uid,
      storeId:job.storeId, supplierId:job.supplierId, intentHash:job.intentHash };
}

export async function cityCancelForm(container: Container, env: Env, actor: AdminAuthorityActor, id: number) {
  try {
    const source = await readSource(container,env,actor,id);
    const options = source.account ? await dadaCancellationReasons(source.account) : null;
    // External work is always outside the read transaction. A changed role,
    // attempt, callback or account invalidates the entire catalog response.
    if (options && (await readSource(container,env,actor,id)).revision !== source.revision) throw conflict();
    const fields = options ? [
      { field: 'cancel_reason_id', type: 'select', required: true, options },
      { field: 'cancel_reason', type: 'textarea', required: false, maxLength: 255 },
    ] : [{ field: 'cancel_reason', type: 'textarea', required: true, maxLength: 255 }];
    return { id, provider: source.provider, delivery_no: source.deliveryNo, status: source.status,
      fields, deduct_fee: null, can_submit: false };
  } catch (error) {
    if (error instanceof AuthException || error instanceof HttpApiException || error instanceof ServiceUnavailableException) throw error;
    throw new ServiceUnavailableException('无法读取配送取消表单');
  }
}
