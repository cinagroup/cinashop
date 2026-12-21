import { createHmac } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { ApiErrorCode, ApiException, AuthException, HttpApiException, ServiceUnavailableException } from '@/utils/errors';
import { cityDeliverySubjectHash, dadaCityDeliveryState } from '@/services/delivery/DadaCityDeliveryCallback';
import { uuCityDeliveryState } from '@/services/delivery/UuCityDeliveryCallback';
import { adminReadSnapshot } from './AdminReadSnapshot';
import { loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityLiveActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { checkArchiveCharge } from './AdminCityCancellationFees';
import { cityDeliveryMoney } from './AdminCityDeliveryRecordInput';

const grant = 'city_delivery_archive.manage';
const conflict = () => new HttpApiException('配送记录或回调状态已变化，请重新核对', 409, 409);
const unavailable = () => new ServiceUnavailableException('同城配送归档暂不可用');
const digest = sql`encode(sha256(convert_to(to_jsonb(store_delivery_order)::text,'UTF8')),'hex')`;

async function archiveInstalled(tx: DbClient, write: boolean) {
  const [schema] = await tx.execute(sql`select n.oid, c.relkind='r' and c.relpersistence='p'
      and not (c.relrowsecurity or c.relispartition or c.relhassubclass)
      and not exists(select from pg_trigger where tgrelid=c.oid and not tgisinternal)
      and has_schema_privilege(n.oid,'USAGE') and not has_schema_privilege(n.oid,'CREATE')
      and has_table_privilege(c.oid,'SELECT') and not has_table_privilege(c.oid,'DELETE,TRUNCATE')
      and not has_any_column_privilege(c.oid,'UPDATE') as readable,
      has_table_privilege(c.oid,'INSERT') as writable
    from pg_namespace n left join pg_class c on c.relnamespace=n.oid and c.relname='removal'
    where n.nspname='cinashop_city_archive'`);
  if (!schema && !write) return false;
  if (!schema?.readable || (write && !schema.writable)) throw unavailable();
  return true;
}

// Legacy read-only installations can run without the archive. Once installed, never
// reveal archived rows on a permissions failure or hide a changed delivery attempt.
export async function visibleCityAttempts(tx: DbClient) {
  if (!await archiveInstalled(tx, false)) return sql`true`;
  return sql`not exists(select from cinashop_city_archive.removal r
    where r.delivery_id=store_delivery_order.id and r.digest=${digest})`;
}

function authorize(live: AdminAuthorityLiveActor) {
  if (live.divisionId !== 0 || (live.level !== 0 && ![grant, 'order.manage', 'city_delivery_record.view'].every(k => live.keys.has(k))))
    throw new AuthException('无权归档同城配送记录', ApiErrorCode.ERR_AUTH);
}

async function snapshot(tx: DbClient, id: number, lock: boolean) {
  if (lock) {
    await tx.execute(sql`lock table only public.store_delivery_order in share row exclusive mode nowait`);
    await tx.execute(sql`lock table only public.city_delivery_callback_event, only public.city_delivery_callback_outbox,
      only public.city_delivery_reconciliation_case in share mode nowait`);
  }
  const [row] = await tx.execute(sql`select ${digest} as digest, store_delivery_order.xmin::text as attempt_version,
      o.xmin::text as order_version, store_delivery_order.order_id, station_type, store_delivery_order.status,
      store_delivery_order.fee::text, store_delivery_order.deduct_fee::text
    from public.store_delivery_order join public.store_order o on o.id=store_delivery_order.oid
      and o.uid=store_delivery_order.uid and o.uid>0 and o.is_del=0
    where store_delivery_order.id=${id} and store_delivery_order.mer_id=0 and station_type in (1,2)
      and ((store_delivery_order.type=0 and relation_id=0 and o.store_id=0 and o.supplier_id=0)
        or (store_delivery_order.type=1 and relation_id=o.store_id and o.store_id>0
          and exists(select from public.system_store s where s.id=o.store_id and s.is_show=1 and s.is_del=0 ${lock ? sql`for share nowait` : sql``}))
        or (store_delivery_order.type=2 and relation_id=o.supplier_id and o.store_id=0 and o.supplier_id>0
          and exists(select from public.system_supplier s where s.id=o.supplier_id and s.is_show=1 and s.is_del=0 ${lock ? sql`for share nowait` : sql``})))
      and not exists(select from public.store_delivery_order d where d.id<>${id}
        and d.station_type=store_delivery_order.station_type and d.order_id=store_delivery_order.order_id)
      ${lock ? sql`for share of o nowait` : sql``}`);
  if (!row || !/^[A-Za-z0-9._:-]{1,32}$/u.test(String(row.order_id)) || !cityDeliveryMoney(String(row.fee))
    || !cityDeliveryMoney(String(row.deduct_fee))) throw conflict();
  const provider = row.station_type === 1 ? 'dada' : 'uu';
  const subject = cityDeliverySubjectHash(provider, String(row.order_id));
  // Dispatch and projection take the same delivery-table lock before writing a binding.
  // Never require a grant to update customer-work records to archive an admin entry.
  const [catalog] = await tx.execute(sql`select count(*)::int as installed from pg_class
    where relnamespace='public'::regnamespace and relname in
      ('customer_city_delivery_job','customer_city_delivery_attempt','customer_city_delivery_binding')`);
  if (catalog.installed !== 0 && catalog.installed !== 3) throw unavailable();
  const [proof] = await tx.execute(sql`select w.last_state,w.last_rank,w.last_event_key,e.provider_status,
      w.xmin::text as watermark_version,e.xmin::text as event_version
    from public.city_delivery_callback_watermark w join public.city_delivery_callback_event e
      on e.id=w.last_event_id and e.provider=w.provider and e.subject_key_hash=w.subject_key_hash
      and e.event_key=w.last_event_key and e.provider_update_time=w.provider_update_time
    where w.provider=${provider} and w.subject_key_hash=${subject} and w.terminal=1
      and e.provider_order_id=${row.order_id} and e.status in ('APPLIED','APPLIED_NOOP')
      and not exists(select from public.city_delivery_callback_event x left join public.city_delivery_callback_outbox b
        on b.event_id=x.id and b.replay_key=x.replay_key where x.provider=w.provider
        and (x.subject_key_hash=w.subject_key_hash or x.provider_order_id=e.provider_order_id)
        and (x.subject_key_hash<>w.subject_key_hash or x.provider_order_id<>e.provider_order_id
          or x.status not in ('APPLIED','APPLIED_NOOP','SUPERSEDED','IGNORED') or b.status is distinct from 'COMPLETED'))
      and not exists(select from public.city_delivery_reconciliation_case c where
        (c.delivery_order_id=${id} or (c.provider=w.provider and c.subject_key_hash=w.subject_key_hash))
        and (c.status<>'RESOLVED' or c.delivery_order_id<>${id} or c.provider<>w.provider or c.subject_key_hash<>w.subject_key_hash))
      ${catalog.installed === 0 ? sql`` : sql`and not exists(select from public.customer_city_delivery_binding b join public.store_delivery_order d on d.id=${id}
        join public.store_order o on o.id=d.oid
        where (b.delivery_order_id=d.id or (b.provider=w.provider and b.provider_order_id=e.provider_order_id))
        and (b.active<>0 or b.delivery_order_id<>d.id or b.provider<>w.provider or b.provider_order_id<>e.provider_order_id
          or b.order_id<>d.oid or b.customer_uid<>d.uid or b.store_id<>o.store_id or b.supplier_id<>o.supplier_id))`}
      ${lock ? sql`for share of w nowait` : sql``}`);
  if (!proof) throw conflict();
  const state = (provider === 'dada' ? dadaCityDeliveryState : uuCityDeliveryState)(String(proof.provider_status));
  if (!state.terminal || state.legacyStatus !== row.status || state.rank !== proof.last_rank || state.state !== proof.last_state)
    throw conflict();
  row.deduct_fee=await checkArchiveCharge(tx,id,row.deduct_fee);
  return { row, proof };
}

export async function removeCityRecord(container: Container, actor: AdminAuthorityActor, secret: string,
  id: number, key: string, revision?: string) {
  const version = (data: unknown) => createHmac('sha256', secret)
    .update(JSON.stringify(['city-archive-v1',actor.id,actor.authVersion,actor.expiresAt,id,key,data])).digest('hex');
  async function checkReceipt(tx: DbClient, hash: unknown) {
    const entries = await tx.execute(sql`select actor,delivery_id,digest,revision,request_id::text from cinashop_city_archive.removal
      where request_id=${key} or (delivery_id=${id} and digest=${hash}) limit 2`);
    if (!entries.length) return false;
    const [r] = entries;
    if (entries.length !== 1 || !revision || r.actor !== actor.id || r.delivery_id !== id || r.digest !== hash
      || r.request_id !== key || r.revision !== revision) throw conflict();
    return true;
  }
  try {
    if (!revision) return await adminReadSnapshot(container, async ({db}) => {
      authorize(await loadAdminAuthorityReadActor(db,actor,grant));
      await archiveInstalled(db,true);
      const data = await snapshot(db,id,false);
      await checkReceipt(db,data.row.digest);
      await assertAdminLegacyProductReadDeadline(db,actor);
      const {order_id,status,fee,deduct_fee} = data.row;
      return { preview:true,id,request_id:key,order_id,status,fee,deduct_fee,revision:version(data) };
    });
    return await withAdminAuthorityWriteTx(container,actor,grant,async (tx,live) => {
      authorize(live);
      await archiveInstalled(tx,true);
      const data = await snapshot(tx,id,true);
      if (revision !== version(data)) throw conflict();
      const replayed = await checkReceipt(tx,data.row.digest);
      if (!replayed) {
        await recordLegacyMutation(tx,{adminId:actor.id,path:'/order/delivery_order/'+id,method:'DELETE',
          type:'city_delivery_archive',page:'同城配送记录',action:'归档配送记录 '+id+' '+key});
        await tx.execute(sql`insert into cinashop_city_archive.removal(delivery_id,digest,request_id,actor,revision)
          values (${id},${data.row.digest},${key},${actor.id},${revision})`);
        if (!await checkReceipt(tx,data.row.digest) || version(await snapshot(tx,id,false)) !== revision) throw conflict();
        authorize(await loadAdminAuthorityLiveActor(tx,actor,grant));
      }
      await assertAdminLegacyProductReadDeadline(tx,actor);
      return {preview:false,id,request_id:key,removed:true,replayed};
    });
  } catch (error) {
    if (error instanceof ApiException) throw error;
    throw unavailable();
  }
}
