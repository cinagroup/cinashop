import { sql } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { HttpApiException } from '@/utils/errors';

// Read the immutable charge evidence in the same snapshot as the shipment.
// Never overwrite the operational default zero or infer a refund from a charge.
export async function cancellationFees(tx:DbClient,ids:number[]) {
  const fees=new Map<number,string|null>();
  if(!ids.length)return fees;
  const [schema]=await tx.execute(sql`select 1 from pg_namespace where nspname='cinashop_city_cancel'`);
  if(!schema)return fees;
  const rows=await tx.execute(sql`select i.delivery_id,case when
      d.station_type=1 and d.status=-1 and d.oid=i.order_id and d.uid=i.uid and d.order_id=i.provider_order_id
      and d.delivery_no=i.delivery_no and o.uid=d.uid and o.store_id=i.store_id and o.supplier_id=i.supplier_id
      and (case when o.pid>0 then o.pid else o.id end)=i.root_id
      and j.id=i.job_id and j.intent_hash=i.intent_hash and j.status='CANCELLED'
      and b.attempt_id=i.attempt_id and b.order_id=i.order_id and b.root_order_id=i.root_id
      and b.customer_uid=i.uid and b.store_id=i.store_id and b.supplier_id=i.supplier_id and b.active=0 and b.provider='dada' and b.provider_order_id=i.provider_order_id
      and (r.fee is null or q.fee is null or r.fee=q.fee)
      and (d.deduct_fee=0 or d.deduct_fee=coalesce(q.fee,r.fee))
      and exists(select from public.city_delivery_callback_watermark w join public.city_delivery_callback_event e
        on e.id=w.last_event_id and e.provider=w.provider and e.subject_key_hash=w.subject_key_hash and e.event_key=w.last_event_key
        where w.provider='dada' and w.terminal=1 and w.last_state='CANCELLED' and w.last_rank=90
          and e.provider_update_time=w.provider_update_time and e.provider_status='5'
          and e.provider_order_id=i.provider_order_id and e.status in ('APPLIED','APPLIED_NOOP'))
    then coalesce(q.fee,r.fee)::text end as fee
    from cinashop_city_cancel.intent i
    left join cinashop_city_cancel.receipt r using(request_id)
    left join cinashop_city_cancel.observation q using(request_id)
    left join public.store_delivery_order d on d.id=i.delivery_id
    left join public.store_order o on o.id=d.oid
    left join public.customer_city_delivery_binding b on b.delivery_order_id=i.delivery_id and b.job_id=i.job_id
    left join public.customer_city_delivery_job j on j.id=b.job_id
    where i.delivery_id in (${sql.join(ids.map(id=>sql`${id}`),sql`,`)})`);
  for(const row of rows) {
    const id=Number(row.delivery_id);
    fees.set(id,!fees.has(id) && typeof row.fee==='string' && /^(0|[1-9]\d{0,5})\.\d{2}$/u.test(row.fee)?row.fee:null);
  }
  return fees;
}

export async function checkArchiveCharge(tx:DbClient,id:number,legacy:unknown) {
  const fees=await cancellationFees(tx,[id]);
  if(!fees.has(id))return legacy;
  const fee=fees.get(id);
  if(!fee)throw new HttpApiException('取消状态或扣费尚未核对，不能归档',409,409);
  return fee;
}
