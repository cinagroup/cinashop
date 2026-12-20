import { and, eq, isNull, or, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { workChannelCode as code, workChannelCycle as cycle, workChannelLimit as limits } from '@/models/schema';
import { acquireAdminAuthorityMenuLock } from '@/migrations/adminAuthorityOperation';
import { acceptAdminChannelFromContext, type AuthenticatedAdminContext, type ChannelAcceptReceipt } from '@/services/work/EnterpriseWechatAdminChannelGateway';
import { captureCommand, decideCommand, type Captured } from '@/services/work/EnterpriseWechatChannelCommandContract';
import type { ChannelCodeAuthor } from '@/services/work/EnterpriseWechatChannelCodeContract';
import type { ContactWayCreated, ContactWayCreateRequest } from '@/services/work/EnterpriseWechatContactWayProtocol';
import { EnterpriseWechatProviderClient } from '@/services/work/EnterpriseWechatProviderClient';
import { loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { readWorkHistory } from './AdminLegacyWorkHistoryRead';
import { authorize, changed, channelAssignment, channelScope, grant, invalid, now, pending,
  resolveChannelAuthor, sign, unavailable, type ChannelEnv } from './AdminWorkChannelScope';

type Submission={author:unknown;issuedAt:number;revision:string;key:string};
type History={request_key:string;operation_id:string;actor_id:number;channel_id:number;corp_id:string;
  request_hash:string;scope_hash:string;binding_hash:string|null};
export function parseChannelCreate(body:Record<string,unknown>,key:string,etag:string):Submission {
  const {author,issued_at}=body;
  if (Object.keys(body).length!==2 || !author || typeof issued_at!=='number' || !Number.isSafeInteger(issued_at)
    || issued_at<1 || issued_at>2147483647 || !/^"[0-9a-f]{64}"$/u.test(etag)
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(key)) throw invalid();
  return {author,issuedAt:issued_at,revision:etag.slice(1,-1),key};
}

// An accepted command may create a remote QR. Check that all publication
// targets (including both write-once receipts) are usable before dispatch.
async function requirePublication(db:DbClient) {
  const [row]=await db.execute(sql`select current_setting('session_replication_role')='origin' and
    (select count(*)=6 and bool_and(c.relkind='r' and not c.relrowsecurity and not c.relforcerowsecurity
      and has_table_privilege(c.oid,'SELECT') and has_table_privilege(c.oid,'INSERT'))
      from pg_catalog.pg_class c where c.relnamespace='public'::regnamespace and c.relname in
      ('work_channel_code','work_channel_cycle','work_channel_limit','system_log','work_channel_create_intent','work_channel_create_ack'))
    and (select count(*)=2 and bool_and(t.tgenabled='O' and t.tgtype=58)
      from pg_catalog.pg_trigger t where t.tgrelid in
      ('public.work_channel_create_intent'::regclass,'public.work_channel_create_ack'::regclass)
      and t.tgfoid='public.admin_authority_operation_immutable_v1()'::regprocedure)
    and (select count(*)=2 and bool_and(k.convalidated and not k.condeferrable and k.confdeltype='r')
      from pg_catalog.pg_constraint k where k.conrelid='public.work_channel_create_ack'::regclass and k.contype='f')
    as ready`);
  if (row?.ready!==true) throw unavailable();
}

async function lock(tx:DbClient) {
  await tx.execute(sql`lock table only public.work_channel_code in share row exclusive mode nowait`);
}
async function available(tx:DbClient,id:number,name:string,configId?:string) {
  const conflict=await tx.select({id:code.id}).from(code).where(or(eq(code.id,id),
    and(eq(code.name,name),isNull(code.deleteTime)),configId?eq(code.configId,configId):undefined)).limit(1);
  const state='channelCode-'+id;
  const [used]=await tx.execute(sql`select 1 where exists(select from public.work_channel_cycle where channel_id=${id})
    or exists(select from public.work_channel_limit where channel_id=${id})
    or exists(select from public.work_client_follow where state=${state})
    or exists(select from public.work_client_follow_current where state=${state})`);
  if (used || conflict.length) throw changed();
}

// The complete CREATE blocking predicate is every intent without an ACK.
// The admin barrier serializes this lookup across all issuing actors.
async function history(tx:DbClient,corp:string,key:string) {
  const rows=await tx.execute<History>(sql`select i.*,a.binding_hash from public.work_channel_create_intent i
    left join public.work_channel_create_ack a using(operation_id,channel_id)
    where i.request_key=${key}::uuid or (i.corp_id=${corp} and a.operation_id is null) limit 3`);
  if (rows.length>2 || rows.some(item=>item.corp_id!==corp)) throw pending();
  return [...rows];
}
async function live(tx:DbClient,actor:AdminAuthorityActor) {
  authorize(await loadAdminAuthorityLiveActor(tx,actor,grant));
  await assertAdminLegacyProductReadDeadline(tx,actor);
}

function checkQr(url:string) {
  if (url.length>255 || !/^https:\/\/(?:wework\.qpic\.cn|work\.weixin\.qq\.com)\/[A-Za-z0-9_./?&=%+-]+$/u.test(url))
    throw pending();
  return url;
}
function binding(env:ChannelEnv,id:number,requestHash:string,configId:string,url:string) {
  return sign(env,['binding',id,requestHash,configId,url]);
}

async function publish(tx:DbClient,a:ChannelCodeAuthor,op:ChannelAcceptReceipt,env:ChannelEnv,remote:ContactWayCreated) {
  const id=op.channelId,time=now();
  await available(tx,id,a.name,remote.config_id);
  const value={id,name:a.name,type:a.type,cateId:a.cate_id,labelId:JSON.stringify(a.label_id),
    userids:JSON.stringify(a.userids),reserveUserid:JSON.stringify(a.reserve_userid),
    skipVerify:a.skip_verify,addUpperLimit:a.add_upper_limit,welcomeType:a.welcome_type,
    welcomeWords:a.welcome_type===1?'':JSON.stringify(a.welcome_words),status:a.status,
    configId:remote.config_id,qrcodeUrl:remote.qr_code,createTime:time,updateTime:time,clientNum:0,deleteTime:null};
  const cycles=a.cycle.map(item=>({channelId:id,userids:JSON.stringify(item.userids),wokrTime:JSON.stringify(item.wokr_time),
    startTime:item.start_time,endTime:item.end_time}));
  const maxima=a.useridLimit.map(item=>({channelId:id,userid:item.userid,max:item.max}));
  await tx.insert(code).values(value);
  if (cycles.length) await tx.insert(cycle).values(cycles);
  if (maxima.length) await tx.insert(limits).values(maxima);
  const hash=binding(env,id,op.requestHash,remote.config_id,remote.qr_code);
  await tx.execute(sql`insert into public.work_channel_create_ack(operation_id,channel_id,binding_hash,created_at)
    values(${op.operationId}::uuid,${id},${hash},${time})`);
  await recordLegacyMutation(tx,{adminId:op.actorId,type:'work_channel_ack',path:'/work/channel/code/'+id,
    method:'POST',page:'创建企微渠道码',action:op.operationId});
  const [saved]=await tx.select().from(code).where(eq(code.id,id));
  if (!saved || (Object.keys(value) as (keyof typeof value)[]).some(k=>saved[k]!==value[k])) throw changed();
  // Legacy cycle/limit relations have no primary key. Check all rows including duplicates.
  const sorted=(rows:object[])=>JSON.stringify(rows.map(row=>JSON.stringify(row,Object.keys(row).sort())).sort());
  if (sorted(await tx.select().from(cycle).where(eq(cycle.channelId,id)))!==sorted(cycles)
    || sorted(await tx.select().from(limits).where(eq(limits.channelId,id)))!==sorted(maxima)) throw changed();
  const receipts=await history(tx,op.corpId,op.requestKey);
  if (receipts.length!==1 || receipts[0].binding_hash!==hash || receipts[0].operation_id!==op.operationId) throw changed();
}

export async function createWorkChannel(context:AuthenticatedAdminContext,container:Container,env:ChannelEnv,
  actor:AdminAuthorityActor,request:Submission) {
  const {issuedAt,revision,key}=request;
  async function source(db:DbClient) {
    const scope=await channelScope(db,env,actor,issuedAt);
    if (scope.review.revision!==revision) throw changed();
    return scope;
  }
  const {corp,secret,author}=await readWorkHistory(container,actor,async(db,identity)=>{
    authorize(identity);
    const scope=await source(db);
    return {corp:scope.corp,secret:scope.secret,author:resolveChannelAuthor(request.author,scope)};
  });
  const command={kind:'CREATE',requestKey:key,author};
  const expected=await captureCommand({corpId:corp,actorId:actor.id},command).catch(()=>{throw invalid();});
  const ready:{dispatch?:ContactWayCreateRequest}={};
  let replayUrl='';
  async function accept(tx:DbClient,captured:Captured):Promise<ChannelAcceptReceipt> {
    await live(tx,actor);
    await lock(tx);
    if (expected.requestHash!==captured.requestHash) throw changed();
    await source(tx);
    const rows=await history(tx,corp,key);
    const decision=await decideCommand(captured.context,command,{corpId:corp,trustedCompleteWindow:true,
      operations:rows.map(item=>({requestKey:item.request_key,requestHash:item.request_hash,operationId:item.operation_id,
        channelId:item.channel_id,kind:'CREATE',status:item.binding_hash?'SUCCEEDED':'PENDING',everUnknown:false}))});
    const base={version:1,corpId:corp,actorId:actor.id,requestKey:key,requestHash:captured.requestHash,
      commandKind:'CREATE',authorRevision:1,desiredRevision:1,everUnknown:false} as const;
    if (decision.kind==='conflict') throw changed();
    if (decision.kind==='blocked') throw pending();
    if (decision.kind==='replay') {
      const row=rows.find(item=>item.operation_id===decision.operationId);
      if (!row?.binding_hash || row.actor_id!==actor.id) throw pending();
      const [current]=await tx.select().from(code).where(and(eq(code.id,row.channel_id),isNull(code.deleteTime)));
      if (!current || binding(env,current.id,captured.requestHash,current.configId,current.qrcodeUrl)!==row.binding_hash) throw changed();
      replayUrl=current.qrcodeUrl ? checkQr(current.qrcodeUrl) : '';
      return {...base,disposition:'replay',status:'SUCCEEDED',operationId:row.operation_id,channelId:row.channel_id};
    }
    await requirePublication(tx);
    if (issuedAt>now() || now()-issuedAt>600) throw changed();
    const [next]=await tx.execute(sql`select nextval(pg_get_serial_sequence('public.work_channel_code','id'))::int id`);
    const id=Number(next?.id),operationId=crypto.randomUUID();
    if (!Number.isSafeInteger(id) || id<=0) throw unavailable();
    await available(tx,id,author.name);
    const dispatch=ready.dispatch=await channelAssignment(tx,env,corp,author,id);
    const hash=sign(env,['assignment',revision,dispatch]);
    await tx.execute(sql`insert into public.work_channel_create_intent
      (request_key,operation_id,channel_id,corp_id,actor_id,request_hash,scope_hash,created_at)
      values(${key}::uuid,${operationId}::uuid,${id},${corp},${actor.id},${base.requestHash},${hash},${now()})`);
    await recordLegacyMutation(tx,{adminId:actor.id,type:'work_channel_intent',path:'/work/channel/code/'+id,
      method:'POST',page:'核准创建企微渠道码',action:operationId});
    const proof=await history(tx,corp,key);
    const row=proof[0];
    if (proof.length!==1 || row.request_key!==key || row.operation_id!==operationId || row.channel_id!==id
      || row.actor_id!==actor.id || row.request_hash!==base.requestHash || row.scope_hash!==hash || row.binding_hash) throw changed();
    await source(tx);
    await live(tx,actor);
    return {...base,disposition:'accepted',status:'PENDING',operationId,channelId:id};
  }
  if (author.status===0) {
    // A disabled channel has no provider effect. Both receipts and every
    // legacy row must therefore succeed or roll back in a single commit.
    return withAdminAuthorityWriteTx(container,actor,grant,async tx=>{
      await acquireAdminAuthorityMenuLock(tx);
      const op=await accept(tx,expected);
      if (op.disposition==='accepted') {
        await publish(tx,author,op,env,{config_id:'',qr_code:''});
        await source(tx);
        await live(tx,actor);
      }
      return {id:op.channelId,request_id:key,replayed:op.disposition==='replay',status:0,qr_code:'',remote_created:false};
    });
  }
  const op=await acceptAdminChannelFromContext(context,container,{corpId:corp},command,
    {accept:(tx,{captured})=>accept(tx,captured)});
  const result=(qr:string)=>({id:op.channelId,request_id:key,replayed:op.disposition==='replay',
    status:author.status,qr_code:qr,remote_created:!!qr});
  if (op.disposition==='replay') return result(replayUrl);
  const desired=ready.dispatch;
  if (!desired) throw pending();
  try {
    const provider=new EnterpriseWechatProviderClient({CONFIG_KV:env.CONFIG_KV,WECHAT_WORK_EXTERNAL_CONTACT_SECRET:secret},{corpId:corp});
    const remote=await provider.contactWayCreate(desired,()=>readWorkHistory(container,actor,async(db,identity)=>{
      authorize(identity);
      await source(db);
      await requirePublication(db);
      await available(db,op.channelId,author.name);
      const rows=await history(db,corp,key);
      if (rows.length!==1 || rows[0].operation_id!==op.operationId || rows[0].binding_hash
        || rows[0].scope_hash!==sign(env,['assignment',revision,desired]) || now()-issuedAt>600
        || JSON.stringify(await channelAssignment(db,env,corp,author,op.channelId))!==JSON.stringify(desired)) throw pending();
    }));
    checkQr(remote.qr_code);
    const confirmed=await provider.contactWayGet(remote.config_id);
    if (confirmed.qr_code!==remote.qr_code || confirmed.state!==desired.state || confirmed.skip_verify!==desired.skip_verify
      || confirmed.user.length!==desired.user.length || !confirmed.user.every(id=>desired.user.includes(id))) throw pending();
    await withAdminAuthorityWriteTx(container,actor,grant,async(tx,identity)=>{
      authorize(identity);
      await acquireAdminAuthorityMenuLock(tx);
      await lock(tx);
      const receipts=await history(tx,corp,key),row=receipts[0];
      if (receipts.length!==1 || row.operation_id!==op.operationId || row.request_key!==key || row.binding_hash
        || row.scope_hash!==sign(env,['assignment',revision,desired]) || row.request_hash!==op.requestHash
        || row.channel_id!==op.channelId || row.actor_id!==actor.id) throw pending();
      await source(tx);
      await requirePublication(tx);
      await publish(tx,author,op,env,remote);
      await source(tx);
      if (JSON.stringify(await channelAssignment(tx,env,corp,author,op.channelId))!==JSON.stringify(desired)) throw pending();
      await live(tx,actor);
    });
    return result(remote.qr_code);
  } catch { throw pending(); }
}
