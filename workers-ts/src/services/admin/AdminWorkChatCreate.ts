import { and, eq, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { workGroupTemplate as template, workGroupMsgRelation as relation, workGroupMsgTask as task } from '@/models/schema';
import { EnterpriseWechatProviderClient, EnterpriseWechatProviderError } from '@/services/work/EnterpriseWechatProviderClient';
import { parseEnterpriseWechatGroupChatSnapshot } from '@/services/work/EnterpriseWechatGroupChatProjection';
import { loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { readWorkHistory } from './AdminLegacyWorkHistoryRead';
import { authorize, changed, chatScope, grant, now, pending, sign, unavailable, type ChatEnv, type parseChat } from './AdminWorkChatScope';

type Submission=ReturnType<typeof parseChat>;
async function ready(db:DbClient) {
  const [row]=await db.execute(sql`select current_setting('session_replication_role')='origin' and
    (select count(*)=6 and bool_and(c.relkind='r' and not c.relrowsecurity and not c.relforcerowsecurity
      and has_table_privilege(c.oid,'SELECT') and has_table_privilege(c.oid,'INSERT'))
      from pg_catalog.pg_class c where c.relnamespace='public'::regnamespace and c.relname in
      ('work_group_template','work_group_msg_relation','work_group_msg_task','system_log','work_chat_create_intent','work_chat_create_ack'))
    and has_table_privilege('public.work_group_template','UPDATE')
    and has_sequence_privilege(pg_get_serial_sequence('public.work_group_msg_task','id'),'USAGE')
    and has_table_privilege('public.work_group_msg_send_result','SELECT')
    and (select count(distinct t.tgrelid)=2 and bool_and(t.tgenabled='O' and t.tgtype=58)
      from pg_catalog.pg_trigger t where t.tgrelid in
      ('public.work_chat_create_intent'::regclass,'public.work_chat_create_ack'::regclass)
      and t.tgfoid='public.admin_authority_operation_immutable_v1()'::regprocedure)
    and (select count(distinct k.conrelid)=2 and bool_and(k.convalidated and not k.condeferrable and k.confdeltype='r')
      from pg_catalog.pg_constraint k where k.conrelid in
      ('public.work_chat_create_intent'::regclass,'public.work_chat_create_ack'::regclass) and k.contype='f') as ok`);
  if (row?.ok!==true) throw unavailable();
}

export async function createChat(container:Container,actor:AdminAuthorityActor,env:ChatEnv,input:Submission) {
  const {name,content,key,issued_at,revision,groups}=input;
  const request=sign(env,['request',actor.id,actor.authVersion,input]);
  const result=(id:number,replayed:boolean)=>({id,request_id:key,replayed,assigned:true,group_count:groups.length});
  async function select(db:DbClient) {
    const scope=await chatScope(db,env,actor,issued_at);
    if (scope.review.revision!==revision) throw changed();
    const chats=groups.map(g=>{
      const chat=scope.options.get(g);
      if (!chat || !scope.review.groups.some(item=>item.key===g)) throw changed();
      return chat;
    });
    const owner=chats[0].owner,ids=chats.map(g=>g.chat_id).sort();
    if (chats.some(g=>g.owner!==owner)) throw changed();
    return {corp:scope.corp,secret:scope.secret,owner,ids,chats};
  }
  async function existing(db:DbClient) {
    const [row]=await db.execute(sql`select i.actor_id,i.request_hash,i.template_id,a.msg_id from public.work_chat_create_intent i
      left join public.work_chat_create_ack a using(request_key) where i.request_key=${key}::uuid`);
    if (!row) return null;
    if (row.actor_id!==actor.id || row.request_hash!==request) throw changed();
    if (!row.msg_id) throw pending();
    return result(Number(row.template_id),true);
  }
  const review=await readWorkHistory(container,actor,async(db,live)=>{
    authorize(live);
    const scope=await select(db);
    return {...scope,replay:await existing(db)};
  });
  if (review.replay) return review.replay;
  const {corp,secret,owner,ids,chats}=review;
  const audience=sign(env,['delivery',corp,owner,ids,content]);
  async function check(db:DbClient) {
    await ready(db);
    if (issued_at>now() || now()-issued_at>300) throw changed();
    if ((await db.execute(sql`select 1 from public.work_chat_create_intent i left join public.work_chat_create_ack a using(request_key)
      where a.request_key is null or (i.audience_hash=${audience} and i.created_at>${now()-86400}) limit 1`)).length) throw pending();
  }
  await readWorkHistory(container,actor,async(db,live)=>{authorize(live);await check(db);});
  const provider=new EnterpriseWechatProviderClient({CONFIG_KV:env.CONFIG_KV,WECHAT_WORK_EXTERNAL_CONTACT_SECRET:secret},{corpId:corp});
  for (const chat of chats) {
    const snapshot=await provider.externalGroupChat(chat.chat_id)
      .then(data=>parseEnterpriseWechatGroupChatSnapshot(data,chat.chat_id)).catch(()=>{throw unavailable();});
    if (snapshot.owner!==owner || snapshot.name!==chat.name || snapshot.groupCreatedTime!==chat.group_created_time
      || snapshot.providerStatus!==0 || snapshot.members.length!==chat.member_count || !snapshot.members.some(m=>m.type===2)) throw changed();
  }
  const words=JSON.stringify({text:{content},attachments:[]}),users=JSON.stringify([owner]);
  let id=0,admitted=false;
  async function confirm(tx:DbClient,msg:string|null) {
    const [row]=await tx.execute(sql`select i.actor_id,i.request_hash,i.audience_hash,a.msg_id,i.corp_id,t.* from public.work_chat_create_intent i
      join public.work_group_template t on t.id=i.template_id left join public.work_chat_create_ack a using(request_key)
      where i.request_key=${key}::uuid`);
    if (!row || row.id!==id || row.actor_id!==actor.id || row.request_hash!==request || row.corp_id!==corp
      || row.audience_hash!==audience || row.msg_id!==msg || row.type!==1 || row.name!==name || row.client_type!==1
      || row.send_type!==(msg?1:2) || row.template_type!==0 || row.userids!==users || row.welcome_words!==words) throw pending();
    await select(tx);
    authorize(await loadAdminAuthorityLiveActor(tx,actor,grant));
    await assertAdminLegacyProductReadDeadline(tx,actor);
  }
  const audit=(tx:DbClient,type:string)=>recordLegacyMutation(tx,{adminId:actor.id,method:'POST',type,
    path:'/work/group_template_chat/'+id,page:'创建客户群群发任务',action:key});
  try {
    const msg=await provider.assignGroupMessage(owner,ids,content,async()=>{
      await withAdminAuthorityWriteTx(container,actor,grant,async(tx,live)=>{
        authorize(live);
        await tx.execute(sql`lock table public.work_chat_create_intent in share row exclusive mode nowait`);
        await select(tx);
        await check(tx);
        if (await existing(tx)) throw changed();
        const time=now();
        const [draft]=await tx.insert(template).values({name,type:1,clientType:1,templateType:0,sendType:2,
          userids:users,welcomeWords:words,createTime:time,updateTime:time}).returning({id:template.id});
        id=draft?.id;
        if (!(id>0) || (await tx.select().from(relation).where(eq(relation.templateId,id)).limit(1)).length) throw changed();
        await tx.execute(sql`insert into public.work_chat_create_intent
          (request_key,template_id,corp_id,actor_id,request_hash,audience_hash,created_at)
          values(${key}::uuid,${id},${corp},${actor.id},${request},${audience},${time})`);
        await audit(tx,'work_chat_intent');
        await confirm(tx,null);
      });
      admitted=true;
    });
    // Verify that this is the sole assigned employee. Do not synthesize
    // pending or delivered customer rows from the requested audience.
    const data=await provider.groupMessageTasks(msg);
    if (data.errcode!==0 || (data.next_cursor!==undefined && data.next_cursor!=='') || !Array.isArray(data.task_list)
      || data.task_list.length!==1 || data.task_list[0]?.userid!==owner || data.task_list[0]?.status!==0
      || data.task_list[0]?.send_time!==0) throw pending();
    await withAdminAuthorityWriteTx(container,actor,grant,async(tx,live)=>{
      authorize(live);
      await tx.execute(sql`lock table public.work_group_msg_relation,public.work_group_msg_task in share row exclusive mode nowait`);
      await confirm(tx,null);
      if ((await tx.execute(sql`select 1 where exists(select from public.work_group_msg_relation where template_id=${id} or msg_id=${msg})
        or exists(select from public.work_group_msg_task where msg_id=${msg})
        or exists(select from public.work_group_msg_send_result where msg_id=${msg})`)).length) throw pending();
      const time=now();
      await tx.insert(relation).values({templateId:id,msgId:msg});
      await tx.insert(task).values({userid:owner,msgId:msg,createTime:time});
      await tx.update(template).set({sendType:1,sendTime:time,updateTime:time}).where(and(eq(template.id,id),eq(template.sendType,2)));
      await tx.execute(sql`insert into public.work_chat_create_ack(request_key,msg_id,created_at) values(${key}::uuid,${msg},${time})`);
      await audit(tx,'work_chat_ack');
      const rows=await tx.execute(sql`select r.template_id,t.userid,t.status,t.send_time from public.work_group_msg_relation r
        join public.work_group_msg_task t using(msg_id) where r.msg_id=${msg} limit 2`);
      if (rows.length!==1 || rows[0].template_id!==id || rows[0].userid!==owner || rows[0].status!==0 || rows[0].send_time!==0) throw pending();
      await confirm(tx,msg);
    });
    return result(id,false);
  } catch (error) {
    if (admitted) throw pending();
    if (error instanceof EnterpriseWechatProviderError) throw unavailable();
    throw error;
  }
}
