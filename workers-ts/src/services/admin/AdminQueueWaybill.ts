import { createHmac } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import { createContainerFromDb, type Container, type DbClient } from '@/lib/di';
import { LINK_WAYBILL, SETTLE_WAYBILL } from '@/migrations/adminQueueWaybill';
import { expressCompany, orderWaybillJob as job, orderWaybillJobAction as decision,
  storeOrderCartInfo as cart, systemConfig, systemLog } from '@/models/schema';
import { queueEvent, queueJobIdentity as identity, queueJobSeal } from '@/services/waybill/QueueWaybillBinding';
import { OrderWaybillJobService } from '@/services/waybill/OrderWaybillJobService';
import { normalizeConfigScalar } from '@/utils/config';
import { ApiErrorCode, ApiException, AuthException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx, type AdminAuthorityActor,
  type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { dispatchInput } from './AdminLegacyDispatchInput';
import { changed, lockDispatchParcel, verifyPendingParcel } from './AdminLegacyDispatchScope';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { queueSnapshot, verifyManualRetryInstallation } from './AdminManualQueueRetry';

type State = Awaited<ReturnType<typeof queueSnapshot>>;
type Input = { id: number; key: string; tag?: string; stop: boolean };
type Link = { queue_id: number; line_id: number; order_id: number; job_id: number; actor_id: number;
  request_id: string; job_key: string; terminal: string | null };
type Job = typeof job.$inferSelect;
const unavailable = () => new ServiceUnavailableException('电子面单批处理暂不可用');
const pathFor = (stop: boolean, key: string) => (stop ? '/queue/stop/wrong_queue/' : '/queue/again/do_queue/') + key;
const pageFor = (stop: boolean) => stop ? '停止旧电子面单任务' : '重试旧电子面单任务';
const typeFor = (stop: boolean) => stop ? 'waybill_queue_stop' : 'waybill_queue_retry';
const grantFor = (stop: boolean) => stop ? 'queue_stop.manage' : 'queue_retry.manage';

function authorize(live: AdminAuthorityLiveActor, stop: boolean) {
  if (live.divisionId || (live.level !== 0 && ![grantFor(stop), 'legacy_runtime.view', 'system.manage',
    'order.manage','order_dispatch.manage','order_batch_dispatch.manage','waybill.manage'].every(k=>live.keys.has(k))))
    throw new AuthException('无权操作平台电子面单任务', ApiErrorCode.ERR_AUTH);
}

async function installation(db: DbClient) {
  await verifyManualRetryInstallation(db);
  const [proof] = await db.execute(sql`select
    p.prosrc=${LINK_WAYBILL} and p.proisstrict and p.prorettype='boolean'::regtype
    and p.proargnames=array['p_queue','p_actor','p_key','p_version','p_lines','p_jobs','p_seals']
    and t.prosrc=${SETTLE_WAYBILL} and t.prorettype='trigger'::regtype
    and t.pronamespace=n.oid and c.relnamespace=n.oid and c.relowner=n.nspowner
    and c.relkind='r' and c.relpersistence='p' and not c.relrowsecurity and not c.relhasrules
    and not c.relispartition and not c.relhassubclass and not c.relhastriggers
    and has_table_privilege(c.oid,'SELECT') and not has_any_column_privilege(c.oid,'UPDATE,INSERT')
    and not has_table_privilege(c.oid,'DELETE,TRUNCATE,TRIGGER')
    and not has_table_privilege('public.order_waybill_job','TRIGGER,DELETE,TRUNCATE')
    and has_table_privilege(n.nspowner,'public.order_waybill_job','SELECT')
    and not has_any_column_privilege(n.nspowner,'public.order_waybill_job','UPDATE,INSERT')
    and not has_table_privilege(n.nspowner,'public.order_waybill_job','DELETE,TRUNCATE,TRIGGER')
    and has_function_privilege(p.oid,'EXECUTE') and not has_function_privilege(t.oid,'EXECUTE')
    and (select count(*) from pg_proc f join pg_language l on l.oid=f.prolang
      where f.oid in (p.oid,t.oid) and f.proowner=n.nspowner and f.prosecdef and not f.proleakproof
      and not f.proretset and f.prokind='f' and f.pronargdefaults=0 and f.provolatile='v'
      and f.proconfig=array['search_path=pg_catalog, pg_temp'] and l.lanname='plpgsql'
      and not exists(select from aclexplode(coalesce(f.proacl,acldefault('f',f.proowner))) a where a.grantee=0))=2
    and (select count(*) from pg_trigger g join pg_attribute a on a.attrelid=g.tgrelid and a.attname='status'
      where g.tgrelid='public.order_waybill_job'::regclass and g.tgfoid=t.oid and g.tgtype=17
      and g.tgenabled='O' and g.tgqual is null and g.tgnargs=0 and g.tgattr::text=a.attnum::text
      and not g.tgisinternal and not g.tgdeferrable)=1
    as ready from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    join pg_proc t on t.oid=to_regprocedure('cinashop_manual_retry.settle_v1()')
    join pg_class c on c.oid='cinashop_manual_retry.waybill'::regclass
    where p.oid=to_regprocedure('cinashop_manual_retry.link_v1(integer,integer,uuid,text,text,integer[],text[])')`);
  if (proof?.ready !== true) throw unavailable();
}

// Snapshot only the existing platform settings, never the old serialized task.
async function prepare(tx: DbClient, env: Env, state: State, key: string) {
  const names=['open','id','temp_id','to_name','to_tel','to_address','siid'].map(k=>'config_export_'+k);
  const settings=await tx.select({name:systemConfig.menuName,value:systemConfig.value,version:sql<string>`xmin::text`})
    .from(systemConfig).where(and(eq(systemConfig.isStore,0),inArray(systemConfig.menuName,names)))
    .orderBy(systemConfig.id).limit(8);
  const values=new Map(settings.map(s=>[s.name,normalizeConfigScalar(s.value).trim()]));
  const carrier=Number(values.get('config_export_id'));
  if (settings.length!==values.size || !['1','true','yes','on'].includes(values.get('config_export_open')?.toLowerCase()??'')
    || !Number.isInteger(carrier) || carrier<1 || carrier>2147483647 ||
    names.slice(2,6).some(k=>!values.get(k))) throw new ValidateException('请先核对默认电子面单配置');
  const [company]=await tx.select().from(expressCompany).where(and(eq(expressCompany.id,carrier),
    eq(expressCompany.status,1),eq(expressCompany.isShow,1))).for('share',{noWait:true});
  if (!company?.name.trim() || !company.code.trim()) throw new ValidateException('请核对默认承运商');
  const command=dispatchInput({type:1,express_record_type:2,carrier_id:carrier},key,false,false);
  const evidence=[];
  for (const id of state.pending) {
    const {rootId,row}=await lockDispatchParcel(tx,env,id,command);
    if (rootId!==id || row.type || row.productType || row.divisionId) throw changed();
    await verifyPendingParcel(tx,row,rootId,command);
    const versions=await tx.select({id:cart.id,version:sql<string>`xmin::text`}).from(cart)
      .where(eq(cart.oid,id)).orderBy(cart.id).limit(201);
    evidence.push([row,versions]);
  }
  return { settings, company, evidence, carrier };
}

async function loadBatch(tx:DbClient, state:State, id:number, key:string) {
  const links=await tx.execute<Link>(sql`select * from cinashop_manual_retry.waybill
    where request_id=${key}::uuid order by order_id limit 11`);
  if (!links.length || links.length>10) throw changed();
  const jobs=await tx.select().from(job).where(inArray(job.id,links.map(r=>r.job_id)))
    .orderBy(job.orderId).for('update',{noWait:true});
  if (jobs.length!==links.length || jobs.some((j,i)=>{
    const l=links[i],line=state.rows.find(r=>r.oid===j.orderId),order=state.orders.find(r=>r.id===j.orderId);
    return !line || !order || l.queue_id!==id || l.job_id!==j.id || l.line_id!==line.id || l.order_id!==j.orderId
      || l.job_key!==j.requestKey || j.eventKey!==queueEvent+j.requestKey || l.actor_id!==j.actorId
      || l.actor_id!==links[0].actor_id || j.actorType!=='admin' || j.actorServiceId || j.supplierId || j.storeId
      || j.fulfillmentMode!=='whole' || j.rootOrderId!==j.orderId || order.number!==j.orderNo
      || l.terminal!==(['SENT','CLOSED'].includes(j.status)?j.status:null)
      || (l.terminal==='SENT' && line.status!==1) || (!l.terminal && line.status!==0);
  })) throw changed();
  return jobs;
}

async function receipt(tx:DbClient,stop:boolean,key:string) {
  const rows=await tx.select().from(systemLog).where(and(eq(systemLog.type,typeFor(stop)),eq(systemLog.path,pathFor(stop,key))))
    .limit(2).for('share',{noWait:true});
  if (rows.length>1 || rows.some(r=>r.page!==pageFor(stop) || r.method!=='GET' || r.storeId || r.merchantId)) throw changed();
  return rows[0];
}

const signWith=(env:Env,id:number)=>(...values:unknown[])=>createHmac('sha256',env.APP_KEY)
  .update(JSON.stringify(['waybill-queue-v1',id,...values])).digest('hex');
type Sign=ReturnType<typeof signWith>;

function binding(state:State,jobs:Job[]) {
  return [state.job.stable,state.rows.map(row=>row.stable),state.orders.map(row=>[row.id,row.uid,row.number,row.total]),jobs.map(identity)];
}
async function verifyAdmission(tx:DbClient,sign:Sign,state:State,id:number,key:string) {
  const jobs=await loadBatch(tx,state,id,key),log=await receipt(tx,false,key);
  const [session,revision]=log?.action.split(':')??[];
  if (!log || log.adminId!==jobs[0].actorId || !session || !revision ||
    log.action!==[session,revision,sign('admitted',key,session,revision,binding(state,jobs))].join(':')) throw changed();
  return {jobs,session,revision};
}

async function admit(tx:DbClient,env:Env,actor:AdminAuthorityActor,input:Input,state:State,sign:Sign) {
  const {id,key,tag}=input,session=sign('session',actor);
  const result=(jobs:Job[],duplicate:boolean)=>({stage:'queued',idempotent:duplicate,
    jobs:jobs.map(j=>({order_id:j.orderId,job_id:j.id,status:j.status}))});
  if (await receipt(tx,false,key)) {
    const saved=await verifyAdmission(tx,sign,state,id,key);
    if (session!==saved.session || tag!==saved.revision) throw changed();
    return result(saved.jobs,true);
  }
  if (state.job.status!==3 || !state.pending.length) throw changed();
  // A provider reconciliation closed with CLOSE_NO_RETRY is terminal.
  // Only our never-issued stops may be followed by a new application.
  const [blocked]=await tx.execute(sql`select 1 from only public.order_waybill_job j
    where (j.order_id in ${state.pending} or j.root_order_id in ${state.pending})
      and not (j.status='CLOSED' and j.response_code='QUEUE_STOP' and j.attempt_count=0 and j.replay_count=0
        and j.tracking_number='' and j.provider_reference='' and j.sent_time=0
        and exists(select from cinashop_manual_retry.waybill b where b.job_id=j.id and b.job_key::text=j.request_key
          and b.queue_id=${id} and b.order_id=j.order_id and b.terminal='CLOSED')) limit 1`);
  if (blocked) throw changed();
  const plan=await prepare(tx,env,state,key);
  const revision=sign('preview',key,session,state,plan);
  if (!tag) return {stage:'review',revision,carrier:plan.company.name.trim(),
    orders:state.selected.map(o=>({id:o.id,order_id:o.number,total_num:o.total}))};
  if (tag!==revision) throw changed();
  const service=new OrderWaybillJobService(createContainerFromDb(tx),env);
  const ids:number[]=[];
  for (const orderId of state.pending) {
    const created=await service.admitAdminDispatch(tx,actor.id,{id:orderId,rootId:orderId,supplierId:0,queueRetry:true},
      {request_key:crypto.randomUUID(),carrier_id:plan.carrier,fulfillment_mode:'whole'});
    if (created.duplicate || created.job.status!=='PENDING') throw changed();
    ids.push(created.job.id);
  }
  const fresh=await tx.select().from(job).where(inArray(job.id,ids)).orderBy(job.orderId);
  if(fresh.length!==ids.length)throw changed();
  const seals:string[]=[];
  for(const row of fresh)seals.push(await queueJobSeal(tx,env,row));
  const versions=state.rows.map(r=>r.id+':'+r.version).join(',');
  const [linked]=await tx.execute(sql`select cinashop_manual_retry.link_v1(${id}::integer,${actor.id}::integer,${key}::uuid,
    ${state.job.version}::text,${versions}::text,array[${sql.join(ids.map(i=>sql`${i}`),sql`,`)}]::integer[],
    array[${sql.join(seals.map(i=>sql`${i}`),sql`,`)}]::text[]) as ok`);
  if (!linked?.ok) throw changed();
  const jobs=await loadBatch(tx,await queueSnapshot(tx,env,id,8),id,key);
  const settings=new Map(plan.settings.map(s=>[s.name,normalizeConfigScalar(s.value).trim()]));
  if (jobs.some((j,i)=>j.id!==ids[i] || j.actorId!==actor.id || j.orderId!==state.pending[i] || j.status!=='PENDING'
    || j.attemptCount || j.replayCount || j.dispatchCount || j.trackingNumber || j.providerReference || j.cartSelection!=='[]'
    || j.templateId!==settings.get('config_export_temp_id') || j.senderName!==settings.get('config_export_to_name')
    || j.senderPhone!==settings.get('config_export_to_tel') || j.senderAddress!==settings.get('config_export_to_address')
    || j.cloudPrinterId!==(settings.get('config_export_siid')??'') || j.carrierId!==plan.carrier || j.carrierCode!==plan.company.code.trim() || j.carrierName!==plan.company.name.trim())) throw changed();
  const action=[session,tag,sign('admitted',key,session,tag,binding(state,jobs))].join(':');
  await recordLegacyMutation(tx,{type:typeFor(false),page:pageFor(false),adminId:actor.id,method:'GET',path:pathFor(false,key),action});
  const after=await queueSnapshot(tx,env,id,8);
  const saved=await verifyAdmission(tx,sign,after,id,key);
  if (after.job.status!==1 || after.job.finish_time!==0 || after.job.surplus_num!==state.job.surplus_num ||
    after.orders.some((o,i)=>o.version!==state.orders[i].version) || saved.jobs.some(j=>j.status!=='PENDING') ||
    sign('preview',key,session,state,await prepare(tx,env,after,key))!==revision) throw changed();
  return result(jobs,false);
}

// Only the linked, never-attempted jobs may be stopped. Lock exactly the
// rows claimed by the scheduled dispatcher and consumer, then recheck them.
async function stopBatch(tx:DbClient,env:Env,actor:AdminAuthorityActor,input:Input,state:State,sign:Sign) {
  const {id,key,tag}=input;
  const prior=await receipt(tx,true,key);
  const active=await tx.execute<{request_id:string}>(sql`select distinct request_id from cinashop_manual_retry.waybill
    where queue_id=${id} and terminal is null limit 2`);
  const batch=prior?.action.split(':')[0]??active[0]?.request_id;
  if (!batch || (prior ? !tag || prior.adminId!==actor.id || state.job.status!==3 || active.length :
    active.length!==1 || state.job.status!==1)) throw changed();
  const saved=await verifyAdmission(tx,sign,state,id,batch);
  const rest=saved.jobs.filter(j=>j.status!=='SENT' && j.status!=='CLOSED');
  const reason='平台停止尚未请求签发的电子面单任务';
  const operation=async(current:State)=>{
    const checked=await verifyAdmission(tx,sign,current,id,batch);
    const closed=checked.jobs.filter(j=>j.status==='CLOSED' && j.responseCode==='QUEUE_STOP');
    if (!closed.length || closed.some(j=>j.attemptCount || j.replayCount || j.trackingNumber || j.providerReference ||
      j.sentTime || j.leaseToken || j.leaseUntil || !current.pending.includes(j.orderId))) throw changed();
    const rows=await tx.select().from(decision).where(inArray(decision.jobId,closed.map(j=>j.id))).orderBy(decision.jobId);
    if (rows.length!==closed.length || rows.some((row,i)=>row.actorId!==actor.id || row.actorType!=='admin' || row.actorServiceId ||
      row.action!=='CLOSE_NO_RETRY' || row.supplierId || row.reason!==reason || row.nextStatus!=='CLOSED' ||
      !['PENDING','ENQUEUED','RETRYABLE'].includes(row.previousStatus) ||
      row.jobId!==closed.map(j=>j.id).sort((a,b)=>a-b)[i])) throw changed();
    return {action:batch+':'+sign('stopped',key,tag,actor,current,checked.jobs,rows),ids:closed.map(j=>j.orderId)};
  };
  if (prior) {
    const replay=await operation(state);
    if (rest.length || prior.action!==replay.action) throw changed();
    return {stage:'stopped',idempotent:true,order_ids:replay.ids};
  }
  if (!rest.length || rest.some(j=>!['PENDING','ENQUEUED','RETRYABLE'].includes(j.status) || j.attemptCount ||
    j.replayCount || j.leaseToken || j.providerReference || j.trackingNumber || j.labelUrl || j.sentTime ||
    j.payloadHash || j.fulfilledOrderId || j.remainingOrderId || j.responseCode)) throw changed();
  const revision=sign('stop',key,batch,actor,state,saved.jobs);
  if (!tag) return {stage:'review',revision,orders:rest.map(j=>({id:j.orderId,order_id:j.orderNo,job_id:j.id,status:j.status}))};
  if (tag!==revision) throw changed();
  const time=Math.floor(Date.now()/1000);
  for (const j of rest) {
    const [closed]=await tx.update(job).set({status:'CLOSED',availableTime:0,leaseUntil:0,leaseToken:'',
      responseCode:'QUEUE_STOP',lastError:reason,updateTime:time})
      .where(and(eq(job.id,j.id),eq(job.status,j.status),eq(job.attemptCount,0))).returning();
    const expected={...j,status:'CLOSED',availableTime:0,leaseUntil:0,leaseToken:'',responseCode:'QUEUE_STOP',lastError:reason,updateTime:time};
    if (JSON.stringify(closed)!==JSON.stringify(expected)) throw changed();
    await tx.insert(decision).values({jobId:j.id,requestKey:crypto.randomUUID(),action:'CLOSE_NO_RETRY',
      previousStatus:j.status,nextStatus:'CLOSED',actorType:'admin',actorId:actor.id,supplierId:0,reason,addTime:time});
  }
  const after=await queueSnapshot(tx,env,id,8);
  if (after.job.status!==3 || after.job.surplus_num!==state.job.surplus_num || !after.job.finish_time
    || after.orders.some((o,i)=>o.version!==state.orders[i].version) ||
    after.rows.some((line,i)=>rest.some(j=>j.orderId===line.oid)?line.status!==2:line.version!==state.rows[i].version)) throw changed();
  const done=await operation(after);
  if (JSON.stringify(done.ids)!==JSON.stringify(rest.map(j=>j.orderId))) throw changed();
  await recordLegacyMutation(tx,{adminId:actor.id,method:'GET',type:typeFor(true),page:pageFor(true),
    path:pathFor(true,key),action:done.action});
  if ((await receipt(tx,true,key))?.action!==done.action ||
    (await operation(await queueSnapshot(tx,env,id,8))).action!==done.action) throw changed();
  return {stage:'stopped',idempotent:false,order_ids:done.ids};
}

export async function queueWaybill(container:Container,env:Env,actor:AdminAuthorityActor,input:Input) {
  const {id,key,stop}=input,grant=grantFor(stop);
  if (!env.APP_KEY) throw unavailable();
  try {
    return await withAdminAuthorityWriteTx(container,actor,grant,async(tx,live)=>{
      authorize(live,stop);
      await installation(tx);
      const state=await queueSnapshot(tx,env,id,8);
      const result=await (stop?stopBatch:admit)(tx,env,actor,input,state,signWith(env,id));
      authorize(await loadAdminAuthorityLiveActor(tx,actor,grant),stop);
      await assertAdminLegacyProductReadDeadline(tx,actor);
      return {queue_id:id,type:8,request_id:key,...result};
    });
  } catch(error) {
    if (error instanceof ApiException) throw error;
    throw unavailable();
  }
}
