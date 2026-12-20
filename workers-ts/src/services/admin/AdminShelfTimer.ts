import { createHmac } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { SHELF_TIMER_BODY } from '@/migrations/adminShelfTimer';
import { ApiErrorCode, ApiException, AuthException, HttpApiException, ServiceUnavailableException } from '@/utils/errors';
import { catalogReceipt, catalogRoutineReady } from './AdminLegacyCatalogMutation';
import { adminReadSnapshot } from './AdminReadSnapshot';
import { loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityLiveActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { recordLegacyMutation } from './AdminLegacyMutationLog';

const grant='shelf_timer.manage', page='切换商品自动上下架任务', type='shelf_timer_switch';
const unavailable=()=>new ServiceUnavailableException('自动上下架开关暂不可用');
const conflict=()=>new HttpApiException('任务或绑定状态已变化，请重新核对',409,409);

export async function authorizeShelfTimer(tx:DbClient,live:AdminAuthorityLiveActor) {
  if (live.divisionId!==0 || (live.level!==0 && ![grant,'legacy_runtime.view','system.manage','product.manage'].every(k=>live.keys.has(k))))
    throw new AuthException('无权切换自动上下架任务',ApiErrorCode.ERR_AUTH);
  if (!await catalogRoutineReady(tx,{
    body:SHELF_TIMER_BODY,signature:'cinashop_shelf_timer.set_open_v1(integer,text,jsonb)',
    args:['p_id','p_version','p_expected'],table:'public.system_timer',column:'is_open',
  })) throw unavailable();
  const [binding]=await tx.execute(sql`SELECT c.relowner=n.nspowner AND c.relkind='r' AND c.relpersistence='p'
    AND NOT c.relispartition AND NOT c.relhassubclass AND NOT c.relrowsecurity AND NOT c.relhasrules AND NOT c.relhastriggers
    AND NOT has_table_privilege(c.oid,'INSERT,DELETE,UPDATE,TRUNCATE,TRIGGER')
    AND NOT has_any_column_privilege(c.oid,'INSERT,UPDATE') AS ready
    FROM pg_class c JOIN pg_namespace n ON c.relnamespace=n.oid WHERE c.oid='cinashop_shelf_timer.binding'::regclass`);
  if(binding?.ready!==true) throw unavailable();
}

async function target(tx:DbClient,id:number) {
  const rows=await tx.execute(sql`SELECT t.xmin::text AS version,t.name,t.is_open,t.cycle,
    to_jsonb(t)::text AS original,(to_jsonb(t)-'is_open')::text AS identity,
    to_jsonb(b)::text AS binding,b.changed_ms,b.timer IS NOT NULL AS managed
    FROM ONLY public.system_timer t CROSS JOIN ONLY cinashop_shelf_timer.binding b
    WHERE b.singleton AND (b.timer IS NULL OR b.timer=to_jsonb(t)) AND t.id=${id} AND t.is_del=0
      AND t.mark='auto_show' AND t.type=1 AND (t.cycle='1' OR (b.timer IS NOT NULL
        AND t.cycle ~ '^([1-9]|[1-5][0-9])$')) AND t.is_open IN (0,1)
      AND NOT EXISTS(SELECT FROM ONLY public.system_timer other WHERE other.is_del=0 AND other.id<>t.id AND
        (lower(btrim(other.mark))='auto_show' OR btrim(other.name)=btrim(t.name))) LIMIT 2`);
  const [row]=rows;
  if(rows.length!==1 || typeof row.name!=='string' || !row.name.trim() || typeof row.version!=='string'
    || typeof row.original!=='string' || typeof row.binding!=='string' || !Number.isSafeInteger(Number(row.changed_ms))) throw conflict();
  return {name:row.name,cycle:row.cycle,version:row.version,original:row.original,identity:row.identity,binding:row.binding,
    managed:row.managed===true,open:Number(row.is_open),changed:Number(row.changed_ms)};
}

export async function setShelfTimer(container:Container,actor:AdminAuthorityActor,secret:string,
  id:number,open:number,key:string,revision?:string) {
  const sign=(value:unknown)=>createHmac('sha256',secret)
    .update(JSON.stringify(['shelf-timer-v1',actor.id,actor.authVersion,actor.expiresAt,id,open,key,value])).digest('hex');
  const common={id,request_id:key,mark:'auto_show',is_open:open};
  try {
    if(!revision) return await adminReadSnapshot(container,async({db})=>{
      await authorizeShelfTimer(db,await loadAdminAuthorityReadActor(db,actor,grant));
      const row=await target(db,id);
      if(row.managed && row.open===open) throw conflict();
      await assertAdminLegacyProductReadDeadline(db,actor);
      return {...common,preview:true,name:row.name,cycle:row.cycle,was_open:row.open,managed:row.managed,revision:sign(row)};
    });
    return await withAdminAuthorityWriteTx(container,actor,grant,async(tx,live)=>{
      await authorizeShelfTimer(tx,live);
      const [lock]=await tx.execute(sql`SELECT pg_try_advisory_xact_lock(784109,1) AS held`);
      if(!lock.held) throw conflict();
      const row=await target(tx,id), path='/system/timer/set_show/'+id+'/'+open;
      const event=(state:typeof row)=>({type,path,page,action:key+' '+sign([revision,state])});
      const recorded=(state:typeof row)=>catalogReceipt(tx,actor.id,key,event(state),conflict);
      const replayed=await recorded(row);
      let saved=row;
      if(!replayed) {
        if(revision!==sign(row) || (row.managed && row.open===open)) throw conflict();
        const [result]=await tx.execute(sql`SELECT cinashop_shelf_timer.set_open_v1(
          ${id}::integer,${row.version}::text,jsonb_build_object('timer',${row.original}::jsonb,
            'binding',${row.binding}::jsonb,'open',${open}::integer)) AS applied`);
        if(result?.applied!==true) throw conflict();
        saved=await target(tx,id);
        if(saved.identity!==row.identity || saved.changed<=row.changed) throw conflict();
        await recordLegacyMutation(tx,{adminId:actor.id,method:'GET',...event(saved)});
        if(sign(await target(tx,id))!==sign(saved) || !await recorded(saved)) throw conflict();
        await authorizeShelfTimer(tx,await loadAdminAuthorityLiveActor(tx,actor,grant));
      }
      if(!saved.managed || saved.open!==open) throw conflict();
      await assertAdminLegacyProductReadDeadline(tx,actor);
      return {...common,preview:false,managed:true,replayed,changed_ms:saved.changed};
    });
  } catch(error) {
    if(error instanceof ApiException) throw error;
    throw unavailable();
  }
}
