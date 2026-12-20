import { createHmac } from 'node:crypto';
import { and,eq,sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { Container,DbClient } from '@/lib/di';
import { FINISH_MANUAL_RETRY } from '@/migrations/adminManualQueueRetry';
import { storeOrder as order,systemLog } from '@/models/schema';
import { ApiErrorCode,ApiException,AuthException,HttpApiException,ServiceUnavailableException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor,withAdminAuthorityWriteTx,type AdminAuthorityActor,
  type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { excludeDelegatedOrders,selfOperatedOrderScope,verifySelfOperatedOrderContents } from './AdminSelfOperatedOrderScope';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { executeQueueParcels } from './AdminManualBatchDispatch';
import { recordLegacyMutation } from './AdminLegacyMutationLog';

const grant='queue_retry.manage', type='manual_queue_retry',page='重试旧手动发货任务';
const conflict=()=>new HttpApiException('请重新核对任务、订单和发货记录',409,409);
const unavailable=()=>new ServiceUnavailableException('旧手动发货重试暂不可用');
const now=()=>Math.floor(Date.now()/1000);
type Input={id:number;key:string;items:{id:number;code:string;number:string}[];tag?:string};
function authorize(live:AdminAuthorityLiveActor){
  if(live.divisionId!==0 || (live.level!==0 && ![grant,'legacy_runtime.view','system.manage','manual_dispatch.manage',
    'order_dispatch.manage','order.manage'].every(key=>live.keys.has(key))))
    throw new AuthException('无权重试平台手动发货任务',ApiErrorCode.ERR_AUTH);
}

async function installation(db:DbClient){
  const [proof]=await db.execute(sql`select p.prosecdef and p.proisstrict and p.provolatile='v' and not p.proleakproof
    and p.proconfig=array['search_path=pg_catalog, pg_temp'] and l.lanname='plpgsql' and p.prosrc=${FINISH_MANUAL_RETRY}
    and not p.proretset and p.prorettype='boolean'::regtype and p.pronargdefaults=0 and p.prokind='f'
    and p.proargnames=array['p_id','p_version','p_lines','p_orders','p_now']
    and n.nspowner=p.proowner and not r.rolsuper and not r.rolcanlogin and not r.rolbypassrls and not r.rolcreaterole
    and not pg_has_role(current_user,p.proowner,'MEMBER') and has_schema_privilege(n.oid,'USAGE')
    and not has_schema_privilege(n.oid,'CREATE') and has_function_privilege(p.oid,'EXECUTE')
    and not exists(select from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl where acl.grantee=0)
    and not exists(select from aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) acl
      where acl.privilege_type='CREATE' and acl.grantee<>n.nspowner)
    and has_table_privilege(p.proowner,'public.store_order','SELECT')
    and not has_any_column_privilege(p.proowner,'public.store_order','UPDATE,INSERT')
    and not has_table_privilege(p.proowner,'public.store_order','DELETE,TRIGGER,TRUNCATE')
    and (select count(*) from pg_class c where c.oid in ('public.queue_list'::regclass,'public.queue_auxiliary'::regclass)
      and c.relkind='r' and c.relpersistence='p' and not c.relispartition and not c.relhassubclass and not c.relrowsecurity
      and not c.relhasrules and not c.relhastriggers and has_table_privilege(p.proowner,c.oid,'UPDATE')
      and has_table_privilege(p.proowner,c.oid,'SELECT') and not has_table_privilege(p.proowner,c.oid,'DELETE,TRIGGER,TRUNCATE')
      and not has_any_column_privilege(p.proowner,c.oid,'INSERT')
      and not has_table_privilege(c.oid,'DELETE,TRIGGER,TRUNCATE') and not has_any_column_privilege(c.oid,'UPDATE,INSERT'))=2
    as ready from pg_proc p join pg_namespace n on n.oid=p.pronamespace join pg_roles r on r.oid=p.proowner
    join pg_language l on l.oid=p.prolang
    where p.oid=to_regprocedure('cinashop_manual_retry.finish_v1(integer,text,text,integer[],integer)')`);
  if(proof?.ready!==true)throw unavailable();
}

async function snapshot(db:DbClient,env:Env,id:number){
  const jobs=await db.execute(sql`select type,source,status,is_del,total_num,surplus_num,add_time,first_time,again_time,
    finish_time,xmin::text as version,encode(sha256(convert_to((to_jsonb(q)-array['status','again_time','finish_time',
      'surplus_num'])::text,'UTF8')),'hex') as stable from only public.queue_list q where id=${id} limit 2`);
  const [job]=jobs, count=Number(job?.total_num),remaining=Number(job?.surplus_num);
  if(jobs.length!==1 || job.source!=='admin' || job.type!==7 || job.is_del!==0 || ![2,3].includes(Number(job.status))
    || count<1 || count>1000 || remaining<0 || remaining>10 || (job.status===3)!==(remaining>0)
    || Number(job.add_time)<0 || [job.first_time,job.again_time,job.finish_time].some(t=>Number(t)!==0 &&
      (Number(t)<Number(job.add_time) || Number(t)>now())))throw conflict();
  const rows=await db.execute<{id:number;oid:number;kind:number;status:number;created:number;updated:number;version:string;stable:string}>(
    sql`select id,relation_id as oid,type as kind,status,add_time as created,update_time as updated,xmin::text as version,
      encode(sha256(convert_to((to_jsonb(a)-array['status','update_time'])::text,'UTF8')),'hex') as stable
      from only public.queue_auxiliary a where binding_id=${id} order by id limit 1001`);
  const ids=rows.map(row=>row.oid),pending=rows.filter(row=>row.status!==1).map(row=>row.oid).sort((a,b)=>a-b);
  if(rows.length!==count || remaining!==pending.length || new Set(ids).size!==count ||
    rows.some(row=>row.id<=0 || row.oid<=0 || row.kind!==3 || ![0,1,2].includes(row.status)
      || row.created<0 || row.created>now() || row.updated<0 || row.updated>now()))throw conflict();
  const orders=await db.select({id:order.id,number:order.orderId,total:order.totalNum,uid:order.uid,
    paid:order.paid,status:order.status,delivery:order.deliveryType,version:sql<string>`xmin::text`})
    .from(order).where(selfOperatedOrderScope(ids)).orderBy(order.id).for('share',{noWait:true});
  if(orders.length!==count || orders.some(row=>!row.paid || !/^[A-Za-z0-9_-]{1,64}$/u.test(row.number) ||
    (pending.includes(row.id)?row.status!==0 || row.delivery!=='':row.status<1 || row.delivery!=='express')))throw conflict();
  await excludeDelegatedOrders(db,ids,env.ADMIN_FULFILLMENT_ASSIGNMENT_RUNTIME!==undefined ||
    env.MANAGER_FULFILLMENT_ASSIGNMENT_RUNTIME!==undefined,conflict);
  const selected=orders.filter(row=>pending.includes(row.id));
  for(const row of selected)await verifySelfOperatedOrderContents(db,row,conflict);
  return {job,rows,orders,pending,selected};
}

export async function retryManualQueue(container:Container,env:Env,actor:AdminAuthorityActor,input:Input){
  const {id,key,items,tag}=input;
  const path='/queue/again/do_queue/'+key;
  if(!env.APP_KEY)throw unavailable();
  const sign=(purpose:string,value:unknown)=>createHmac('sha256',env.APP_KEY)
    .update(JSON.stringify([type,actor,id,key,items,purpose,value])).digest('hex');
  try {
    return await withAdminAuthorityWriteTx(container,actor,grant,async(tx,live)=>{
      authorize(live);
      await installation(tx);
      const before=await snapshot(tx,env,id);
      const replay=before.job.status===2;
      const logs=()=>tx.select().from(systemLog).where(and(eq(systemLog.path,path),eq(systemLog.type,type))).limit(2)
        .for('share',{noWait:true});
      const prior=await logs();
      function verify(entries:typeof prior,state:typeof before){
        const [row]=entries;
        if(entries.length!==1 || row.adminId!==actor.id || row.merchantId || row.storeId || row.page!==page ||
          row.method!=='GET' || row.action!==sign('committed',[tag,state]))throw conflict();
      }
      if(replay){
        if(!tag || !items.length)throw conflict();
        verify(prior,before);
      } else if(prior.length || (items.length && JSON.stringify(before.pending)!==JSON.stringify(items.map(item=>item.id))))
        throw conflict();
      const recheck=async()=>{
        authorize(await loadAdminAuthorityLiveActor(tx,actor,grant));
        await assertAdminLegacyProductReadDeadline(tx,actor);
      };
      const common={queue_id:id,type:7,request_id:key};
      if(!items.length){
        if(tag)throw conflict();
        await recheck();
        return {...common,stage:'pending',orders:before.selected.map(row=>({id:row.id,order_id:row.number}))};
      }
      const [existing]=await tx.execute(sql`select id from only public.store_order where delivery_type='express'
        and upper(delivery_id) in ${items.map(item=>item.number.toUpperCase())}
        and id not in ${items.map(item=>item.id)} limit 1`);
      if(existing)throw conflict();
      const retry={id,revision:sign('snapshot',before),replay};
      const result=await executeQueueParcels(tx,env,actor,items,tag?{key,tag}:undefined,retry);
      if(result.tag!==undefined){
        await recheck();
        return {...common,stage:'review',revision:result.tag.slice(1,-1),orders:result.preview.orders};
      }
      if(!tag || result.idempotent!==replay)throw conflict();
      if(!replay){
        const time=now(),lineVersions=before.rows.map(r=>r.id+':'+r.version).join(',');
        const [saved]=await tx.execute(sql`select cinashop_manual_retry.finish_v1(${id}::integer,
          ${before.job.version}::text,${lineVersions}::text,array[${sql.join(before.pending.map(pk=>sql`${pk}`),sql`,`)}]::integer[],
          ${time}::integer) as ok`);
        if(saved?.ok!==true)throw conflict();
        const after=await snapshot(tx,env,id);
        if(after.job.status!==2 || after.job.stable!==before.job.stable || after.job.again_time!==time ||
          after.job.finish_time!==time || after.rows.some((row,i)=>{
            const prior=before.rows[i];
            return row.stable!==prior.stable || (prior.status===1 ? row.version!==prior.version : row.updated!==time);
          }) || after.orders.some((row,i)=>!before.pending.includes(row.id) && row.version!==before.orders[i].version))throw conflict();
        await recordLegacyMutation(tx,{adminId:actor.id,page,path,method:'GET',type,action:sign('committed',[tag,after])});
        verify(await logs(),await snapshot(tx,env,id));
        await executeQueueParcels(tx,env,actor,items,{tag,key},{...retry,replay:true});
      }
      await recheck();
      return {...common,stage:'complete',order_ids:result.order_ids,idempotent:replay};
    });
  }catch(error){
    if(error instanceof ApiException)throw error;
    throw unavailable();
  }
}
