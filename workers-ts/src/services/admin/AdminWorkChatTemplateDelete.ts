import { createHmac } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { Container } from '@/lib/di';
import { systemLog, workGroupTemplate as template } from '@/models/schema';
import { chatTemplateFence } from '@/migrations/adminWorkChatDelete';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';

const grant = 'work_chat_template_delete.manage';
const conflict = () => new HttpApiException('群发模板已变更或存在发送记录，请刷新核对',409,409);
const unavailable = () => new ServiceUnavailableException('本地群发模板删除条件未就绪');
export const chatVersion = sql<string>`xmin::text || ':' || encode(sha256(convert_to(to_jsonb(${template})::text,'UTF8')),'hex')`;
function enabled(live:AdminAuthorityLiveActor,env:Env) {
  return live.divisionId === 0 && (live.level === 0 ||
    [grant,'work_history.view','enterprise_wechat.manage'].every(key=>live.keys.has(key)))
    && env.WECHAT_WORK_GROUP_CHAT_CURRENT_AUTHORITY?.trim() !== 'verified'
    && env.WECHAT_WORK_MEMBER_CURRENT_AUTHORITY?.trim() !== 'verified';
}
function digest(key:string,actor:AdminAuthorityActor,parts:unknown[]) {
  return createHmac('sha256',key).update(JSON.stringify(['work.chat.delete.v1',actor.id,actor.authVersion,actor.expiresAt,...parts])).digest('hex');
}
function version(env:Env,actor:AdminAuthorityActor,id:number,stamp:string) {
  return '"' + digest(env.APP_KEY,actor,['row',id,stamp]) + '"';
}

export function deletionTag(env:Env,actor:AdminAuthorityActor,live:AdminAuthorityLiveActor,row:{
  id:number;type:number;send_type:number;template_type:number;send_time:number;has_failure_detail:boolean;
},stamp:string) {
  if (enabled(live,env) && row.type===1 && row.send_type===0 && !row.has_failure_detail
    && ((row.template_type===0 && row.send_time===0) || (row.template_type===1 && row.send_time>Math.floor(Date.now()/1000))))
    return version(env,actor,row.id,stamp);
}

export function deleteChatTemplate(container:Container,actor:AdminAuthorityActor,env:Env,id:number,tag:string,requestId:string) {
  if (!Number.isInteger(id) || id<1 || id>2147483647 || !/^"[0-9a-f]{64}"$/u.test(tag)
    || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(requestId))
    throw new ValidateException('请提交群发模板版本和唯一请求号');
  const path = '/work/group_template_chat/' + requestId, type='work_chat_delete', page='删除未发送客户群群发模板';
  const action = 'v1:'+id+':'+digest(env.APP_KEY,actor,['delete',id,tag,requestId]);
  const check = (live:AdminAuthorityLiveActor)=>{
    if (!enabled(live,env)) throw new AuthException('无权删除该群发模板',ApiErrorCode.ERR_AUTH);
  };
  return withAdminAuthorityWriteTx(container,actor,grant,async(tx,live)=>{
    check(live);
    const prior = async()=>{
      const rows=await tx.select().from(systemLog).where(and(eq(systemLog.type,type),eq(systemLog.path,path))).limit(2);
      if (!rows.length) return false;
      const [row]=rows;
      if (rows.length!==1 || row.action!==action || row.adminId!==actor.id || row.method!=='DELETE'
        || row.page!==page || row.storeId || row.merchantId) throw conflict();
      return true;
    };
    const replayed=await prior();
    if (!replayed) {
      // Hold schema locks through the catalog check and the delete. The FK
      // also serializes new links that were invisible to our statement.
      await tx.execute(sql`lock table public.work_group_template, public.work_group_msg_relation in access share mode`);
      const [guard]=await tx.execute(sql`select ${chatTemplateFence} as ready`);
      if (!guard?.ready) throw unavailable();
      const [row]=await tx.select({stamp:chatVersion}).from(template)
        .where(and(eq(template.id,id),eq(template.type,1)));
      if (!row) throw new NotFoundException('客户群群发模板不存在');
      if (version(env,actor,id,row.stamp)!==tag) throw conflict();
      const removed=await tx.delete(template).where(and(eq(template.id,id),eq(template.type,1),
        eq(template.sendType,0),eq(template.failMessage,''),sql`coalesce(${template.failExternalUserid},'')=''`,
        sql`((template_type=0 and send_time=0) or (template_type=1 and send_time>extract(epoch from clock_timestamp())))`,
        sql`${chatVersion}=${row.stamp}`,
        sql`not exists(select from public.work_group_msg_relation where template_id=${id})`)).returning({id:template.id});
      if (removed.length!==1 || removed[0].id!==id) throw conflict();
      await recordLegacyMutation(tx,{adminId:actor.id,path,type,page,action,method:'DELETE'});
      if (!await prior()) throw conflict();
    }
    if ((await tx.select({id:template.id}).from(template).where(eq(template.id,id))).length) throw conflict();
    check(await loadAdminAuthorityLiveActor(tx,actor,grant));
    await assertAdminLegacyProductReadDeadline(tx,actor);
    return {id,type:1,request_id:requestId,replayed};
  }).catch((error:unknown)=>{
    let cause=error;
    for (let i=0;i<5 && cause && typeof cause==='object';i++) {
      if ('code' in cause && cause.code==='23503') throw conflict();
      if ('code' in cause && (cause.code==='42501' || cause.code==='42P01')) throw unavailable();
      cause='cause' in cause ? cause.cause : undefined;
    }
    throw error;
  });
}
