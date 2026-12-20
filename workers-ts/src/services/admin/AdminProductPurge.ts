import { normalizeConfigScalar } from '@/utils/config';
import { ERP_CONFIG_LOCK } from '@/services/erp/ErpConnectionPolicy';
import { createHmac } from 'node:crypto';
import { sql, type SQL } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { productPurgeFence, productPurgeLabelBound, purgeOwned, purgeGuarded, purgeLists, purgeReferences } from '@/migrations/adminProductPurge';
import { lockBargainSourceProductChange } from '@/services/activity/BargainSourceProductLifecycle';
import { tryLockProductWrite } from '@/services/product/ProductAssociationService';
import { PRODUCT_SKU_IDENTITY_LOCK_NAMESPACE, PRODUCT_SKU_IDENTITY_LOCK_KEY } from '@/services/product/ProductSkuIdentity';
import { ApiErrorCode, ApiException, AuthException, HttpApiException, ServiceUnavailableException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { adminReadSnapshot } from './AdminReadSnapshot';

const grant='product_purge.manage';
const conflict=()=>new HttpApiException('商品状态或关联已变化，不能彻底删除',409,409);
const unavailable=()=>new ServiceUnavailableException('商品清理条件未就绪');
function authorize(live:AdminAuthorityLiveActor) {
  if (live.divisionId!==0 || (live.level!==0 && (!live.keys.has(grant) || !live.keys.has('product.manage'))))
    throw new AuthException('无权彻底删除平台商品',ApiErrorCode.ERR_AUTH);
  return [live.level,live.roles,[...live.keys].sort()];
}

async function ready(tx:DbClient) {
  const tables=[...purgeOwned,...purgeGuarded];
  const [row]=await tx.execute(sql`select
    (select count(*) from pg_catalog.pg_class c where c.relnamespace='public'::regnamespace
       and c.relname in (${sql.join(tables.map(name=>sql`${name}`),sql`,`)})
       and c.relkind='r' and c.relpersistence='p' and not (c.relrowsecurity or c.relhassubclass or c.relispartition)
       and has_table_privilege(c.oid,'SELECT')
       and not exists(select from pg_rewrite w where w.ev_class=c.oid and w.ev_type='4')
       and not exists(select from pg_constraint fk where fk.confrelid=c.oid and fk.contype='f'
         and fk.confdeltype in ('c','n','d') and c.relname in (${sql.join(purgeOwned.map(name=>sql`${name}`),sql`,`)})))=${tables.length} as sources,
    exists(select from pg_class a where a.oid=to_regclass('public.store_product_label_auxiliary')
      and a.relkind='r' and a.relpersistence='p' and not (a.relrowsecurity or a.relhassubclass or a.relispartition))
    and exists(select from pg_proc b where b.oid=to_regprocedure('cinashop_product_purge.label_bound(integer)')
      and b.proowner=n.nspowner and b.prosecdef and b.prosrc=${productPurgeLabelBound}
      and b.proconfig=array['search_path=pg_catalog, pg_temp'] and b.prorettype='boolean'::regtype
      and b.prolang=(select oid from pg_language where lanname='sql') and has_function_privilege(b.oid,'EXECUTE'))
    and n.nspowner=f.proowner and r.relowner=n.nspowner and f.prosecdef and f.prosrc=${productPurgeFence}
      and f.proconfig=array['search_path=pg_catalog, pg_temp'] and f.prorettype='void'::regtype
      and has_function_privilege(f.oid,'EXECUTE') and has_schema_privilege(n.oid,'USAGE')
      and not has_schema_privilege(n.oid,'CREATE') and r.relkind='r' and r.relpersistence='p'
      and not (r.relrowsecurity or r.relhassubclass or r.relispartition)
      and not exists(select from pg_trigger where tgrelid=r.oid and not tgisinternal)
      and has_table_privilege(r.oid,'SELECT') and has_table_privilege(r.oid,'INSERT')
      and not has_table_privilege(r.oid,'DELETE,TRUNCATE') and not has_any_column_privilege(r.oid,'UPDATE') as installed
    from pg_namespace n join pg_proc f on f.pronamespace=n.oid and f.proname='fence' and f.pronargs=0
    join pg_class r on r.relnamespace=n.oid and r.relname='receipt' where n.nspname='cinashop_product_purge'`);
  if (!row?.sources || !row.installed) throw unavailable();
}

async function excludeDependencies(tx:DbClient,id:number) {
  const erp=await tx.execute(sql`select value from only public.system_config
    where is_store=0 and lower(btrim(menu_name))='erp_open' limit 2`);
  if (erp.length>1 || (erp.length && (typeof erp[0].value!=='string' ||
      !['','0','false'].includes(normalizeConfigScalar(erp[0].value).toLowerCase())))) throw conflict();
  const tokens='(^|[^0-9])0*'+id+'([^0-9]|$)';
  const blockers:SQL[]=[
    sql`select where cinashop_product_purge.label_bound(${id}::integer) is not false`,
    ...purgeReferences.map(name=>sql`select from only public.${sql.identifier(name)} where product_id=${id}`),
    ...Object.entries(purgeLists).flatMap(([name,columns])=>columns.map(column=>
      sql`select from only public.${sql.identifier(name)} where ${sql.identifier(column)} ~ ${tokens}`)),
    sql`select from only public.store_product where pid=${id}`,
    sql`select from only public.user_relation where category='product' and relation_id=${id}`,
    sql`select from only public.community_relevance where type='community_product' and right_id=${id}`,
    sql`select from only public.store_order_outbox where aggregate_type='product' and aggregate_id=${id} and status<>'COMPLETED'`,
    sql`select from only public.store_product_attr_value where product_id=${id} and type=0 and
      (is_retired<>0 or retired_at<>0 or retired_by<>0 or retire_reason<>'' or product_type<>0
       or coalesce(disk_info,'')<>'' or sales<>0 or stock<>0 or sum_stock<>0 or quota<>0)`,
    sql`select from only public.store_product_relation where product_id=${id} and type not between 1 and 6`,
  ];
  const [row]=await tx.execute(sql`select ${sql.join(blockers.map(part=>sql`exists(${part})`),sql` or `)} as blocked`);
  if (row?.blocked!==false) throw conflict();
}

type Owned=typeof purgeOwned[number];
function scope(name:Owned,id:number) {
  if (name==='store_product') return sql`id=${id}`;
  const typed=name!=='store_product_coupon' && name!=='store_product_relation';
  return sql`product_id=${id} ${typed ? sql`and type=0` : sql``}`;
}
function digest(rows:SQL) {
  return sql`with rows as (${rows})
    select count(*)::int as n,encode(sha256(convert_to(coalesce(string_agg(hash,'' order by hash),''),'UTF8')),'hex') as digest
    from (select encode(sha256(convert_to(body::text,'UTF8')),'hex') hash from rows) h`;
}
async function snapshot(tx:DbClient,id:number) {
  const [product]=await tx.execute(sql`select store_name,spu from only public.store_product
    where id=${id} and type=0 and pid=0 and relation_id=0 and mer_id=0 and product_type=0
      and is_del=1 and is_show=0 and sales=0 and stock=0 and is_sold in (0,1)`);
  if (!product) throw conflict();
  await excludeDependencies(tx,id);
  const sets:Record<string,{n:number;digest:string;versions:string}>={};
  for (const name of purgeOwned) {
    const [state]=await tx.execute(sql`with bounded as materialized (
      select to_jsonb(t) as body,t.xmin::text as version from only public.${sql.identifier(name)} t
      where ${scope(name,id)} limit 10001)
      select facts.*,(select string_agg(version,',' order by version) from bounded) as versions
      from (${digest(sql`select body from bounded`)}) facts`);
    if (!state || Number(state.n)>10000 || (name==='store_product' && state.n!==1)) throw conflict();
    sets[name]={n:Number(state.n),digest:String(state.digest),versions:String(state.versions)};
  }
  return { name:String(product.store_name),spu:String(product.spu),sets };
}

async function absent(tx:DbClient,id:number) {
  const [r]=await tx.execute(sql`select ${sql.join(purgeOwned.map(name=>
    sql`exists(select from only public.${sql.identifier(name)} where ${scope(name,id)})`),sql` or `)} as present`);
  if (r?.present!==false) throw conflict();
}

async function lockProduct(tx:DbClient,id:number) {
  await lockBargainSourceProductChange(tx,id);
  for (const k of [id,PRODUCT_SKU_IDENTITY_LOCK_KEY])
    await tx.execute(sql`select pg_advisory_xact_lock(${PRODUCT_SKU_IDENTITY_LOCK_NAMESPACE},${k})`);
  if (!await tryLockProductWrite(tx,id)) throw conflict();
}

async function fence(tx:DbClient) {
  const [lock]=await tx.execute(sql`select pg_try_advisory_xact_lock_shared(${ERP_CONFIG_LOCK},0) as ready`);
  if (!lock?.ready) throw conflict();
  await tx.execute(sql`select cinashop_product_purge.fence()`);
  // Check the actual locked relations too. DDL may have committed
  // after the initial capability check and before the NOWAIT fence.
  await ready(tx);
}

async function removeOwned(tx:DbClient,id:number,data:Awaited<ReturnType<typeof snapshot>>) {
  const counts=purgeOwned.map(name=>data.sets[name].n);
  for (const name of purgeOwned) {
    const [removed]=await tx.execute(digest(sql`delete from only public.${sql.identifier(name)} t
      where ${scope(name,id)} returning to_jsonb(t) as body`));
    if (removed?.n!==data.sets[name].n || removed.digest!==data.sets[name].digest) throw conflict();
  }
  return counts;
}

export async function purgeProduct(container:Container,actor:AdminAuthorityActor,secret:string,id:number,key:string,revision?:string) {
  const sign=(kind:string,data:unknown)=>createHmac('sha256',secret)
    .update(JSON.stringify(['product-purge-v1',kind,id,key,actor.id,actor.authVersion,actor.expiresAt,data])).digest('hex');
  const receipt=async(tx:DbClient)=>{
    const rows=await tx.execute(sql`select product_id,actor,request_id::text,revision,seal,counts
      from cinashop_product_purge.receipt where request_id=${key} or product_id=${id} limit 2`);
    if (!rows.length) return false;
    const r=rows[0];
    if (rows.length!==1 || !revision || r.product_id!==id || r.actor!==actor.id || r.request_id!==key ||
        r.revision!==revision || r.seal!==sign('receipt',[revision,r.counts])) throw conflict();
    return true;
  };
  try {
    if (!revision) return await adminReadSnapshot(container,async({db})=>{
      const role=authorize(await loadAdminAuthorityReadActor(db,actor,grant));
      await ready(db);
      await receipt(db);
      const data=await snapshot(db,id);
      await assertAdminLegacyProductReadDeadline(db,actor);
      return {preview:true,id,request_id:key,store_name:data.name,spu:data.spu,sku_count:data.sets.store_product_attr_value.n,
        revision:sign('preview',[role,data])};
    });
    return await withAdminAuthorityWriteTx(container,actor,grant,async(tx,live)=>{
      const role=authorize(live);
      await ready(tx);
      await lockProduct(tx,id);
      await fence(tx);
      const replayed=await receipt(tx);
      if (!replayed) {
        const data=await snapshot(tx,id);
        if (revision!==sign('preview',[role,data])) throw conflict();
        const counts=await removeOwned(tx,id,data);
        await tx.execute(sql`insert into cinashop_product_purge.receipt(product_id,actor,request_id,revision,seal,counts)
          values(${id},${actor.id},${key},${revision},${sign('receipt',[revision,counts])},${JSON.stringify(counts)}::jsonb)`);
        await recordLegacyMutation(tx,{adminId:actor.id,path:'product/product/thorough/'+id,method:'DELETE',
          type:'product_purge',page:'商品回收站',action:JSON.stringify({id,key,counts})});
        if (!await receipt(tx)) throw conflict();
        await excludeDependencies(tx,id);
      }
      await absent(tx,id);
      if (JSON.stringify(role)!==JSON.stringify(authorize(await loadAdminAuthorityLiveActor(tx,actor,grant)))) throw conflict();
      await assertAdminLegacyProductReadDeadline(tx,actor);
      return {preview:false,id,request_id:key,deleted:true,replayed};
    });
  } catch(error) {
    if (error instanceof ApiException) throw error;
    throw unavailable();
  }
}

const recycleGrant = 'product_recycle_clear.manage';
const maxBatch = 10;
function batchAuthority(live: AdminAuthorityLiveActor) {
  const role = authorize(live);
  if (live.level !== 0 && (live.legacyRuleIds.length || !live.keys.has(recycleGrant) || !live.keys.has('product.view')))
    throw new AuthException('无权清空平台商品回收站',ApiErrorCode.ERR_AUTH);
  return role;
}

async function recycleIds(tx: DbClient) {
  const rows = await tx.execute(sql`select id from only public.store_product where is_del=1
    and type=0 and relation_id=0 and mer_id=0 order by id limit ${maxBatch+1}`);
  const ids = Array.from(rows,r => Number(r.id));
  if (ids.length > maxBatch || ids.some((id,i)=>!Number.isSafeInteger(id) || id<1 || id>2147483647 || (i>0 && ids[i-1]>=id)))
    throw conflict();
  return ids;
}

async function batchSnapshot(tx: DbClient, ids: number[]) {
  const result = [];
  for (const id of ids) {
    const [prior] = await tx.execute(sql`select from cinashop_product_purge.receipt where product_id=${id}`);
    if (prior) throw conflict();
    result.push({id,...await snapshot(tx,id)});
  }
  return result;
}

// A batch keeps the single-product receipt invariant. The first row owns the
// public v4 request key. Other rows get private v8 IDs derived from that key.
// Each seal binds the entire ordered membership, not just one product.
export async function clearRecycle(container:Container,actor:AdminAuthorityActor,secret:string,key:string,revision?:string) {
  const sign = (kind:string,data:unknown)=>createHmac('sha256',secret)
    .update(JSON.stringify(['product-recycle-v1',kind,key,actor.id,actor.authVersion,actor.expiresAt,data])).digest('hex');
  const requestId = (id:number,index:number)=>{
    if (!index) return key;
    const s = sign('member',id);
    return [s.slice(0,8),s.slice(8,12),'8'+s.slice(13,16),'a'+s.slice(17,20),s.slice(20,32)].join('-');
  };
  const receipt = async(tx:DbClient)=>{
    const rows = await tx.execute(sql`select product_id,actor,request_id::text,revision,seal,counts
      from cinashop_product_purge.receipt where request_id=${key} or revision=${revision??''}
      order by product_id limit ${maxBatch+1}`);
    if (!rows.length) return;
    const ids = Array.from(rows,row=>Number(row.product_id));
    if (!revision || rows.length>maxBatch || rows.some((row,i)=>row.actor!==actor.id ||
        row.request_id!==requestId(ids[i],i) || row.revision!==revision ||
        row.seal!==sign('receipt',[revision,ids,ids[i],row.counts]))) throw conflict();
    return ids;
  };
  try {
    if (!revision) return await adminReadSnapshot(container,async({db})=>{
      const role=batchAuthority(await loadAdminAuthorityReadActor(db,actor,recycleGrant));
      await ready(db);
      await receipt(db);
      const ids=await recycleIds(db), data=await batchSnapshot(db,ids);
      await assertAdminLegacyProductReadDeadline(db,actor);
      return {preview:true,request_id:key,revision:ids.length?sign('preview',[role,data]):null,
        list:data.map(row=>({id:row.id,store_name:row.name,spu:row.spu,sku_count:row.sets.store_product_attr_value.n}))};
    });
    return await withAdminAuthorityWriteTx(container,actor,recycleGrant,async(tx,live)=>{
      const role=batchAuthority(live);
      await ready(tx);
      const prior=await receipt(tx);
      const ids=prior??await recycleIds(tx);
      if (!ids.length) throw conflict();
      for (const id of ids) await lockProduct(tx,id);
      await fence(tx);
      const replay=await receipt(tx);
      if (replay) {
        if (JSON.stringify(ids)!==JSON.stringify(replay)) throw conflict();
      } else {
        if (prior || JSON.stringify(ids)!==JSON.stringify(await recycleIds(tx))) throw conflict();
        const data=await batchSnapshot(tx,ids);
        if (revision!==sign('preview',[role,data])) throw conflict();
        for (const [index,row] of data.entries()) {
          const counts=await removeOwned(tx,row.id,row);
          await tx.execute(sql`insert into cinashop_product_purge.receipt(product_id,actor,request_id,revision,seal,counts)
            values(${row.id},${actor.id},${requestId(row.id,index)},${revision},
            ${sign('receipt',[revision,ids,row.id,counts])},${JSON.stringify(counts)}::jsonb)`);
        }
        await recordLegacyMutation(tx,{adminId:actor.id,path:'system/clear/recycle',method:'GET',
          type:'product_recycle_clear',page:'平台商品回收站',action:JSON.stringify({ids,key})});
        if (JSON.stringify(await receipt(tx))!==JSON.stringify(ids) || (await recycleIds(tx)).length) throw conflict();
        for (const id of ids) await excludeDependencies(tx,id);
      }
      for (const id of ids) await absent(tx,id);
      if (JSON.stringify(role)!==JSON.stringify(batchAuthority(await loadAdminAuthorityLiveActor(tx,actor,recycleGrant)))) throw conflict();
      await assertAdminLegacyProductReadDeadline(tx,actor);
      return {preview:false,request_id:key,deleted:true,ids,replayed:!!replay};
    });
  } catch(error) {
    if (error instanceof ApiException) throw error;
    throw unavailable();
  }
}
