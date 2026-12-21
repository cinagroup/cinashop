import { createHash } from 'node:crypto';
import { and, inArray, like, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { systemLog as log } from '@/models/schema';
import { EnterpriseWechatProviderClient, EnterpriseWechatProviderError } from '@/services/work/EnterpriseWechatProviderClient';
import { HttpApiException, RateLimitException, ValidateException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { readWorkHistory } from './AdminLegacyWorkHistoryRead';
import { authorizeReminder, changed, checkRemoteTasks, reminderGrant, reminderScope, signature, unavailable,
  type ReminderEnv } from './AdminWorkReminderScope';

const intent='work_remind_intent',ack='work_remind_ack';
const dispatch=inArray(log.type,[intent,ack]);
const pending=()=>new HttpApiException('群发提醒结果待核对，请勿重复提醒',409,409);
const now=()=>Math.floor(Date.now()/1000);
const positive=(value:unknown):value is number=>typeof value==='number' && Number.isInteger(value) && value>0 && value<=2147483647;

export function reminderInput(body:Record<string,unknown>,requestId:string,tag:string) {
  const {id,type,task_id,issued_at}=body;
  if (Object.keys(body).length!==4 || !positive(id) || (type!==0 && type!==1) || !positive(task_id)
    || !positive(issued_at) || !/^"[a-f0-9]{64}"$/u.test(tag)
    || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(requestId))
    throw new ValidateException('请核对群发任务、版本和请求号');
  return {id,type:type as 0|1,task_id,issued_at,requestId,revision:tag.slice(1,-1)};
}

// Requests and quotas are per message, across administrators. A missing
// acknowledgement has no time-based retry: the provider may have notified.
async function quota(db:DbClient,prefix:string) {
  const [usage]=await db.execute(sql`
    with history as (
      select path,count(*) as n,count(*) filter(where type=${intent}) as intents,
        count(distinct action) as bodies,count(distinct admin_id) as actors,
        min(id) filter(where type=${intent}) as started,min(id) filter(where type=${ack}) as finished,
        max(add_time) as last_at
      from public.system_log where path like ${prefix+'%'} and type in (${intent},${ack}) group by path
    )
    select count(*) filter(where n<>2 or intents<>1 or bodies<>1 or actors<>1 or started>=finished)::int as uncertain,
      (select last_at from history order by last_at desc offset 2 limit 1) as third_latest from history`);
  if (!usage || usage.uncertain!==0) throw pending();
  const retryAfter=Number(usage.third_latest)+86400-now();
  if (retryAfter>0) throw new RateLimitException('该消息在24小时内已提醒三次',retryAfter);
}

export async function remindGroup(container:Container,actor:AdminAuthorityActor,env:ReminderEnv,
  input:ReturnType<typeof reminderInput>) {
  const {id,type,task_id,issued_at,requestId,revision}=input;
  const action=signature(env,actor,['request',id,type,task_id,issued_at,requestId,revision]);
  const result=(replayed:boolean)=>({id,type,task_id,request_id:requestId,replayed,reminded:true});
  const receipts=async(db:DbClient)=>{
    const rows=await db.select().from(log).where(and(dispatch,like(log.path,'%/'+requestId))).orderBy(log.id).limit(3);
    if (!rows.length) return 'new';
    if (rows.length>2 || rows[0].type!==intent || !/^\/work\/remind\/[a-f0-9]{64}\//u.test(rows[0].path)
      || (rows.length===2 && rows[1].type!==ack) || rows.some(row=>row.action!==action || row.method!=='POST'
        || row.adminId!==actor.id || row.path!==rows[0].path || row.storeId!==0 || row.merchantId!==0)) throw changed();
    return rows.length===2?'confirmed':'pending';
  };
  const select=async(db:DbClient)=>{
    if (issued_at>now() || now()-issued_at>300) throw changed();
    const scope=await reminderScope(db,env,actor,{id,type},issued_at);
    const group=[...scope.groups.values()].find(row=>row.tasks[0].task_id===task_id);
    if (scope.review.revision!==revision || !group?.pending) throw changed();
    const fingerprint=createHash('sha256').update(JSON.stringify([scope.corp,group.msgId])).digest('hex');
    const prefix='/work/remind/'+fingerprint+'/';
    await quota(db,prefix);
    return {group,prefix,corp:scope.corp,secret:scope.secret};
  };
  const selected=await readWorkHistory(container,actor,async(db,live)=>{
    authorizeReminder(live);
    const state=await receipts(db);
    if (state==='confirmed') return null;
    if (state==='pending') throw pending();
    return select(db);
  });
  if (!selected) return result(true);
  const provider=new EnterpriseWechatProviderClient({
    CONFIG_KV:env.CONFIG_KV,WECHAT_WORK_EXTERNAL_CONTACT_SECRET:selected.secret,
  },{corpId:selected.corp});
  await checkRemoteTasks(provider,selected.group);
  const event={path:selected.prefix+requestId,adminId:actor.id,method:'POST',page:'提醒成员完成群发',action};
  let admitted=false;
  try {
    await provider.remindGroupMessage(selected.group.msgId,async()=>{
      await withAdminAuthorityWriteTx(container,actor,reminderGrant,async(tx,live)=>{
        authorizeReminder(live);
        if (await receipts(tx)!=='new') throw pending();
        if ((await select(tx)).prefix!==selected.prefix) throw changed();
        await recordLegacyMutation(tx,{...event,type:intent});
        if (await receipts(tx)!=='pending') throw pending();
        authorizeReminder(await loadAdminAuthorityLiveActor(tx,actor,reminderGrant));
        await assertAdminLegacyProductReadDeadline(tx,actor);
      });
      admitted=true;
    });
    await withAdminAuthorityWriteTx(container,actor,reminderGrant,async(tx,live)=>{
      authorizeReminder(live);
      if (await receipts(tx)!=='pending') throw pending();
      await recordLegacyMutation(tx,{...event,type:ack});
      if (await receipts(tx)!=='confirmed') throw pending();
      await assertAdminLegacyProductReadDeadline(tx,actor);
    });
  } catch (error) {
    if (admitted) throw pending();
    if (error instanceof EnterpriseWechatProviderError) throw unavailable();
    throw error;
  }
  return result(false);
}
