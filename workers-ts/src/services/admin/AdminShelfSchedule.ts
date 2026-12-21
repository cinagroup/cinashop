import { createHmac } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { SHELF_SCHEDULE_BODY } from '@/migrations/adminShelfSchedule';
import { ApiErrorCode, ApiException, AuthException, HttpApiException, ServiceUnavailableException } from '@/utils/errors';
import { catalogReceipt, catalogRoutineReady } from './AdminLegacyCatalogMutation';
import { adminReadSnapshot } from './AdminReadSnapshot';
import { loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityLiveActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { authorizeShelfTimer } from './AdminShelfTimer';

export type ShelfDefinition={mark:'auto_show';type:1;name:string;title:string;cycle:string;is_open:0|1};
type Edit={id:number;definition:ShelfDefinition;key:string;revision?:string;session:string};
const unavailable=()=>new ServiceUnavailableException('商品定时任务配置暂不可用');
const conflict=()=>new HttpApiException('任务已变化或与其他记录冲突，请重新核对',409,409);

async function authorize(tx:DbClient,actor:AdminAuthorityLiveActor,grant:string) {
  if (actor.level!==0 && !actor.keys.has(grant)) throw new AuthException('无权配置商品任务',ApiErrorCode.ERR_AUTH);
  await authorizeShelfTimer(tx,actor);
  if(!await catalogRoutineReady(tx,{
    body:SHELF_SCHEDULE_BODY,signature:'cinashop_shelf_schedule.define_v1(integer,text,jsonb)',
    args:['p_id','p_version','p_expected'],table:'public.system_timer',column:'shelf_definition',
  })) throw unavailable();
}

async function snapshot(tx:DbClient,{id,definition}:Edit) {
  // For creation, an existing mark may be the result of a lost receipt.
  // Never use that row as an upsert target.
  const rows=await tx.execute(sql`SELECT b.timer IS NOT NULL AS managed,b.changed_ms,to_jsonb(b)::text AS binding,
      t.id,t.name,t.title,t.cycle,t.is_open,t.xmin::text AS version,to_jsonb(t)::text AS original
    FROM ONLY cinashop_shelf_timer.binding b LEFT JOIN ONLY public.system_timer t
      ON t.is_del=0 AND (lower(btrim(t.mark))='auto_show' OR btrim(t.name)=${definition.name} OR t.id=${id})
    WHERE b.singleton AND (b.timer IS NULL OR b.timer=to_jsonb(t))
      AND (t.id IS NULL OR (t.id>0 AND t.mark='auto_show' AND t.type=1 AND t.is_open IN (0,1)
        AND t.cycle ~ '^([1-9]|[1-5][0-9])$'))
      AND NOT EXISTS(SELECT FROM ONLY public.system_timer o WHERE o.is_del=0 AND o.id<>t.id
        AND (lower(btrim(o.mark))='auto_show' OR btrim(o.name) IN (btrim(t.name),${definition.name})))
    LIMIT 2`);
  const [row]=rows;
  if(rows.length!==1 || typeof row.binding!=='string' || !Number.isSafeInteger(Number(row.changed_ms))
    || (id && row.id!==id) || (row.id!==null && (typeof row.version!=='string' || typeof row.original!=='string'
      || typeof row.name!=='string' || typeof row.title!=='string' || typeof row.cycle!=='string'))) throw conflict();
  const current=row.id===null?null:{mark:'auto_show',type:1,name:row.name,title:row.title,cycle:row.cycle,is_open:row.is_open};
  return {id:Number(row.id),current,original:row.original??'null',version:row.version??'',
    managed:row.managed===true,binding:row.binding,changed:Number(row.changed_ms)};
}

export async function defineShelfSchedule(container:Container,actor:AdminAuthorityActor,secret:string,input:Edit) {
  const {key,id,definition,revision,session}=input;
  const grant=id?'shelf_schedule.update':'shelf_schedule.create';
  const path='/system/timer/'+(id?'update/'+id:'save');
  const sign=(state:unknown)=>createHmac('sha256',secret).update(JSON.stringify([
    'shelf-definition-v1',actor.id,actor.authVersion,actor.expiresAt,session,path,key,definition,state,
  ])).digest('hex');
  type State=Awaited<ReturnType<typeof snapshot>>;
  const matches=(state:State)=>state.managed && JSON.stringify(state.current)===JSON.stringify(definition);
  const check=(state:State)=>{if(state.id!==id || matches(state))throw conflict();};
  try {
    if (!revision) return await adminReadSnapshot(container,async({db})=>{
      await authorize(db,await loadAdminAuthorityReadActor(db,actor,grant),grant);
      const state=await snapshot(db,input);
      check(state);
      await assertAdminLegacyProductReadDeadline(db,actor);
      return {preview:true,id,request_id:key,revision:sign(state),managed:state.managed,current:state.current,definition};
    });
    return await withAdminAuthorityWriteTx(container,actor,grant,async(tx,live)=>{
      await authorize(tx,live,grant);
      const [lock]=await tx.execute(sql`SELECT pg_try_advisory_xact_lock(784109,1) AS held`);
      if(!lock.held)throw conflict();
      const state=await snapshot(tx,input);
      const event=(s:State)=>({page:id?'更新商品自动上下架任务':'新增商品自动上下架任务',
        type:'shelf_schedule',method:'POST' as const,path,action:key+' '+sign([revision,s])});
      const recorded=(s:State)=>catalogReceipt(tx,actor.id,key,event(s),conflict);
      const replayed=await recorded(state);
      let saved=state;
      if(!replayed) {
        check(state);
        if(sign(state)!==revision)throw conflict();
        const [result]=await tx.execute(sql`SELECT cinashop_shelf_schedule.define_v1(${id}::integer,${state.version}::text,
          jsonb_build_object('timer',${state.original}::jsonb,'binding',${state.binding}::jsonb,
            'definition',${JSON.stringify(definition)}::jsonb)) AS applied`);
        if(result?.applied!==true)throw conflict();
        saved=await snapshot(tx,input);
        if(!matches(saved) || saved.changed<=state.changed)throw conflict();
        await recordLegacyMutation(tx,{adminId:actor.id,...event(saved)});
        if(sign(await snapshot(tx,input))!==sign(saved) || !await recorded(saved))throw conflict();
        await authorize(tx,await loadAdminAuthorityLiveActor(tx,actor,grant),grant);
      }
      if(!saved.id || !matches(saved)) throw conflict();
      await assertAdminLegacyProductReadDeadline(tx,actor);
      return {preview:false,id:saved.id,request_id:key,replayed,managed:true,definition,changed_ms:saved.changed};
    });
  } catch(error) {
    if(error instanceof ApiException)throw error;
    throw unavailable();
  }
}
