import { createHmac } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import type { Env } from '@/env';
import { ApiErrorCode, AuthException, HttpApiException, ServiceUnavailableException } from '@/utils/errors';
import type { AdminAuthorityActor, AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { importedCorp as clientCorp } from './AdminLegacyWorkClientCount';
import { importedCorp as chatCorp } from './AdminLegacyWorkOwnerChats';
import type { EnterpriseWechatProviderClient } from '@/services/work/EnterpriseWechatProviderClient';

export type ReminderEnv = Env & { WECHAT_WORK_GROUP_REMINDER_CORP_ID?: string };
export const reminderGrant = 'work_group_reminder.manage';
export const changed = () => new HttpApiException('群发任务或成员范围已变化，请重新核对',409,409);
export const unavailable = () => new ServiceUnavailableException('无法核对企业群发任务，未发出提醒');
export function authorizeReminder(live: AdminAuthorityLiveActor) {
  if (live.divisionId!==0 || (live.level!==0 && ![reminderGrant,'enterprise_wechat.manage','work_history.view']
    .every(key=>live.keys.has(key)))) throw new AuthException('无权提醒群发成员',ApiErrorCode.ERR_AUTH);
}

type Task = { msg_id:string; task_id:number; userid:string; status:number; send_time:number;
  member_id:number; stamp:string; shared:boolean };
type Group = { msgId:string; tasks:Task[]; pending:number };
export type Selection = { id:number; type:0|1 };
export function signature(env:ReminderEnv,actor:AdminAuthorityActor,parts:unknown[]) {
  return createHmac('sha256',env.APP_KEY).update(JSON.stringify(
    ['work.group.reminder.v1',actor.id,actor.authVersion,actor.expiresAt,...parts])).digest('hex');
}

// The archive carries no corporation on a task. Resolve every sender, even
// completed members, before offering any one of a template's messages.
export async function reminderScope(db:DbClient,env:ReminderEnv,actor:AdminAuthorityActor,
  selection:Selection,issuedAt:number) {
  const {id,type}=selection;
  const corp=await (type===0?clientCorp:chatCorp)(db,env);
  const secret=env.WECHAT_WORK_EXTERNAL_CONTACT_SECRET;
  if (env.WECHAT_WORK_GROUP_REMINDER_CORP_ID!==corp || !secret || /\s/u.test(secret)
    || env.WECHAT_WORK_EXTERNAL_CONTACT_FULL_VISIBILITY!=='verified') throw unavailable();
  const tasks=await db.execute<Task>(sql`
    with messages as (
      select distinct msg_id from public.work_group_msg_relation where template_id=${id}
    ), source as (
      select xmin::text || ':' || encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex') stamp
      from public.work_group_template t where id=${id} and type=${type} and send_type=1
    )
    select l.msg_id, t.id task_id, t.userid, t.status, t.send_time, m.member_id, s.stamp,
      exists(select from public.work_group_msg_relation r where r.msg_id=l.msg_id and r.template_id<>${id}) as shared
    from messages l cross join source s
    left join public.work_group_msg_task t on t.msg_id=l.msg_id
    left join lateral (
      select min(w.id) member_id from public.work_member w where w.userid=t.userid
      having count(*)=1 and bool_and(w.corp_id=${corp} and w.enable=1 and w.status=1)
    ) m on true order by l.msg_id collate "C",t.id limit 2001`);
  if (!tasks.length || tasks.length>2000) throw changed();
  const groups=new Map<string,Group>();
  const seen=new Set<string>();
  for (const task of tasks) {
    if (task.shared!==false || !/^[A-Za-z0-9_-]{1,64}$/u.test(task.msg_id) || task.msg_id==='0'
      || !(task.task_id>0) || !(task.member_id>0) || !/^[A-Za-z0-9_-]{1,64}$/u.test(task.userid)
      || task.userid==='0' || ![0,2].includes(task.status) || task.send_time<0
      || (task.status===0 && task.send_time!==0)) throw changed();
    const key=task.msg_id+':'+task.userid;
    if (seen.has(key)) throw changed();
    seen.add(key);
    const group=groups.get(task.msg_id) ?? {msgId:task.msg_id,tasks:[] as Task[],pending:0};
    group.tasks.push(task);
    if (task.status===0) group.pending++;
    groups.set(task.msg_id,group);
  }
  if (groups.size>32) throw changed();
  const revision=signature(env,actor,['scope',corp,secret,id,type,issuedAt,tasks]);
  const choices=[...groups.values()].filter(group=>group.pending>0).map(group=>({
    task_id:group.tasks[0].task_id, pending:group.pending, members:group.tasks.length,
  }));
  return {corp,secret,groups,review:{choices,revision,issued_at:issuedAt}};
}

export async function checkRemoteTasks(provider:EnterpriseWechatProviderClient,group:Group) {
  const expected=new Map(group.tasks.map(task=>[task.userid,task.status]));
  const cursors=new Set<string>();
  let cursor:string|undefined;
  for (let page=0;page<32;page++) {
    const data=await provider.groupMessageTasks(group.msgId,cursor).catch(()=>{throw unavailable();});
    if (!Array.isArray(data.task_list) || data.task_list.length>100) throw unavailable();
    for (const task of data.task_list) {
      if (!task || typeof task.userid!=='string' || !expected.has(task.userid)
        || expected.get(task.userid)!==task.status || !Number.isSafeInteger(task.send_time) || task.send_time<0
        || (task.status===0 && task.send_time!==0)) throw changed();
      expected.delete(task.userid);
    }
    const next=data.next_cursor;
    if (next===undefined || next==='') {
      if (expected.size) throw changed();
      return;
    }
    if (typeof next!=='string' || !next.length || cursors.has(next) || !expected.size) throw unavailable();
    cursors.add(next);
    cursor=next;
  }
  throw unavailable();
}
