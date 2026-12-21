import { createHmac } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import type { Env } from '@/env';
import { normalizeConfigScalar } from '@/utils/config';
import { ApiErrorCode, AuthException, HttpApiException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import type { AdminAuthorityActor, AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { historyLabel } from './AdminLegacyWorkHistoryRead';

export type ChatEnv=Env & {WECHAT_WORK_CHAT_CREATE_CORP_ID?:string;WECHAT_WORK_CHAT_EXPLICIT_LIST?:string};
export const grant='work_chat_template_create.manage';
export const changed=()=>new HttpApiException('群主、群聊或请求已变化，请重新核对',409,409);
export const pending=()=>new HttpApiException('群发任务待核对，请勿重复提交',409,409);
export const unavailable=()=>new ServiceUnavailableException('客户群群发创建未就绪');
export const invalid=()=>new ValidateException('请核对群发名称、正文、群聊和确认信息');
export const now=()=>Math.floor(Date.now()/1000);
export function authorize(live:AdminAuthorityLiveActor) {
  if (live.divisionId!==0 || (live.level!==0 && ![grant,'work_history.view','enterprise_wechat.manage']
    .every(key=>live.keys.has(key)))) throw new AuthException('无权创建客户群群发',ApiErrorCode.ERR_AUTH);
}
export function sign(env:ChatEnv,data:unknown) {
  return createHmac('sha256',env.APP_KEY).update(JSON.stringify(['work.chat.create.v1',data])).digest('hex');
}
type Chat={chat_id:string;owner:string;name:string;staff:string;member_count:number;stamp:string;group_created_time:number};
export async function chatScope(db:DbClient,env:ChatEnv,actor:AdminAuthorityActor,issuedAt:number) {
  const configs=await db.execute(sql`select value from public.system_config
    where menu_name='wechat_work_corpid' and is_store=0 limit 2`);
  const corp=configs.length===1 ? normalizeConfigScalar(configs[0].value as string) : '';
  const secret=env.WECHAT_WORK_EXTERNAL_CONTACT_SECRET;
  if (!/^[A-Za-z0-9_-]{1,18}$/u.test(corp) || corp==='0' || env.WECHAT_WORK_CHAT_CREATE_CORP_ID!==corp
    || !secret || /\s/u.test(secret) || [env.WECHAT_WORK_CHAT_EXPLICIT_LIST,env.WECHAT_WORK_DIRECTORY_FULL_VISIBILITY,
      env.WECHAT_WORK_EXTERNAL_CONTACT_FULL_VISIBILITY,env.WECHAT_WORK_GROUP_CHAT_CURRENT_AUTHORITY,
      env.WECHAT_WORK_MEMBER_CURRENT_AUTHORITY].some(flag=>flag!=='verified')) throw unavailable();
  const rows=await db.execute<Chat>(sql`select g.chat_id,g.owner,g.name,g.group_created_time,g.member_count,
    m.name staff,g.xmin::text||'/'||m.xmin::text stamp from public.work_group_chat_current g
    join public.work_member_current m on m.userid=g.owner and m.corp_id=g.corp_id
    where g.corp_id=${corp} and g.lifecycle_state='ACTIVE' and g.profile_complete and g.members_complete
      and g.dismissed_time is null and g.provider_status=0 and g.member_count>1 and g.group_created_time>0
      and m.lifecycle_state='ACTIVE' and m.profile_complete and m.enable=1 and m.status=1
      and m.deleted_time is null and m.userid=m.canonical_userid order by g.chat_id collate "C" limit 1001`);
  if (rows.length>1000 || (await db.execute(sql`select 1 from public.work_chat_create_intent where corp_id<>${corp} limit 1`)).length)
    throw unavailable();
  const revision=sign(env,['review',actor.id,actor.authVersion,actor.expiresAt,issuedAt,corp,secret,rows]);
  const options=new Map<string,Chat>();
  const groups=rows.map(row=>{
    if (![row.chat_id,row.owner].every(s=>/^[A-Za-z0-9_-]{1,64}$/u.test(s) && s!=='0')) throw unavailable();
    const key=sign(env,['chat',revision,row.chat_id]).slice(0,32);
    const owner=sign(env,['staff',revision,row.owner]).slice(0,32);
    const name=historyLabel(row.name??''),staff=historyLabel(row.staff??'');
    if (options.has(key)) throw unavailable();
    options.set(key,row);
    return {key,owner,name,staff,count:row.member_count};
  });
  // Ambiguous or masked names must not turn an opaque identifier into a guess.
  const visible=groups.filter(g=>g.name && g.staff && groups.every(other=>other.key===g.key
    || other.staff!==g.staff || (other.owner===g.owner && other.name!==g.name)));
  return {corp,secret,options,review:{revision,issued_at:issuedAt,groups:visible}};
}

export function parseChat(body:Record<string,unknown>,key:string,etag:string) {
  const {name,content,groups,issued_at}=body;
  if (Object.keys(body).length!==4 || typeof name!=='string' || !name || name.length>100 || historyLabel(name)!==name
    || typeof content!=='string' || !content.trim() || /[\p{Cs}\u0000-\u0009\u000b-\u001f\u007f]/u.test(content)
    || new TextEncoder().encode(content).length>4000 || !Array.isArray(groups) || !groups.length || groups.length>10
    || !groups.every(g=>typeof g==='string' && /^[a-f0-9]{32}$/u.test(g)) || new Set(groups).size!==groups.length
    || typeof issued_at!=='number' || !Number.isInteger(issued_at) || issued_at<1 || issued_at>2147483647
    || !/^"[0-9a-f]{64}"$/u.test(etag)
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(key)) throw invalid();
  return {name,content,groups:[...groups].sort() as string[],issued_at,key,revision:etag.slice(1,-1)};
}
