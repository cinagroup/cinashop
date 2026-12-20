import { createHmac } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { DbClient } from '@/lib/di';
import { systemConfig } from '@/models/schema';
import { normalizeConfigScalar } from '@/utils/config';
import { ApiErrorCode, AuthException, HttpApiException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { channelCodeReferencedMembers, normalizeChannelCodeAuthor, selectChannelCodeMembers,
  type ChannelCodeAuthor } from '@/services/work/EnterpriseWechatChannelCodeContract';
import { normalizeContactWayCreate } from '@/services/work/EnterpriseWechatContactWayProtocol';
import type { AdminAuthorityActor, AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { channelName } from './AdminLegacyWorkChannelWrite';
import { historyLabel } from './AdminLegacyWorkHistoryRead';

export type ChannelEnv = Env & { WECHAT_WORK_CHANNEL_CREATE_CORP_ID?:string };
export const grant='work_channel_create.manage';
export const changed=()=>new HttpApiException('渠道配置或企业范围已变化，请重新核对',409,409);
export const pending=()=>new HttpApiException('渠道码创建结果待核对，请勿再次创建',409,409);
export const invalid=()=>new ValidateException('请核对渠道成员、轮值、标签和欢迎语');
export const unavailable=()=>new ServiceUnavailableException('渠道码创建条件尚未就绪');
export const now=()=>Math.floor(Date.now()/1000);
export function authorize(live:AdminAuthorityLiveActor) {
  if (live.divisionId!==0 || (live.level!==0 && ![grant,'work_history.view','enterprise_wechat.manage']
    .every(key=>live.keys.has(key)))) throw new AuthException('无权创建企业渠道码',ApiErrorCode.ERR_AUTH);
}
export function sign(env:ChannelEnv,data:unknown) {
  return createHmac('sha256',env.APP_KEY).update(JSON.stringify(['work.channel.create.v1',data])).digest('hex');
}
type Option={id:string;name:string;stamp:string};
export type Scope=Awaited<ReturnType<typeof channelScope>>;

// The channel table is not partitioned by corp. A deployment must explicitly
// bind one company. Never fill a missing current identity from imported rows.
export async function channelScope(db:DbClient,env:ChannelEnv,actor:AdminAuthorityActor,issuedAt:number) {
  const config=await db.select({id:systemConfig.id,value:systemConfig.value}).from(systemConfig)
    .where(and(eq(systemConfig.menuName,'wechat_work_corpid'),eq(systemConfig.isStore,0))).limit(2);
  const corp=config.length===1 ? normalizeConfigScalar(config[0].value) : '';
  const secret=env.WECHAT_WORK_EXTERNAL_CONTACT_SECRET;
  if (!/^[A-Za-z0-9_-]{1,18}$/u.test(corp) || corp==='0' || corp!==env.WECHAT_WORK_CHANNEL_CREATE_CORP_ID
    || !secret || /\s/u.test(secret) || [env.WECHAT_WORK_DIRECTORY_FULL_VISIBILITY,env.WECHAT_WORK_MEMBER_CURRENT_AUTHORITY,
      env.WECHAT_WORK_EXTERNAL_CONTACT_FULL_VISIBILITY,env.WECHAT_WORK_TAG_CURRENT_AUTHORITY].some(flag=>flag!=='verified'))
    throw unavailable();
  const categories=await db.execute<Option>(sql`select id::text,name,xmin::text stamp from public.category
    where "group"=4 and type=0 and pid=0 and owner_id=0 and relation_id=0 and is_show=1 and id>0 order by id limit 1001`);
  const members=await db.execute<Option>(sql`select userid id,name,xmin::text stamp from public.work_member_current
    where corp_id=${corp} and lifecycle_state='ACTIVE' and profile_complete and enable=1 and status=1
      and deleted_time is null and userid=canonical_userid order by userid collate "C" limit 1001`);
  const tags=await db.execute<Option>(sql`select t.tag_id id,t.name,t.xmin::text||'/'||g.xmin::text stamp
    from public.work_external_tag_current t join public.work_external_tag_group_current g
    on (t.corp_id,t.strategy_id,t.group_id)=(g.corp_id,g.strategy_id,g.group_id)
    where t.corp_id=${corp} and t.strategy_id=0 and t.snapshot_complete and t.lifecycle_state='ACTIVE'
      and g.snapshot_complete and g.lifecycle_state='ACTIVE' and t.deleted_time is null and g.deleted_time is null
    order by t.tag_id collate "C" limit 1001`);
  const bindings=await db.execute(sql`select 1 from public.work_channel_create_intent where corp_id<>${corp} limit 1`);
  if (bindings.length) throw unavailable();
  const revision=sign(env,['review',actor.id,actor.authVersion,actor.expiresAt,issuedAt,corp,secret,
    config[0].id,categories,members,tags]);
  function choices(rows:Option[],kind:string) {
    if (rows.length>1000) throw unavailable();
    const mapped=new Map<string,string>();
    const visible=rows.map(row=>{
      if (!/^[A-Za-z0-9_@.-]{1,128}$/u.test(row.id) || row.id==='0') throw unavailable();
      const key=kind==='category' ? row.id : sign(env,[kind,revision,row.id]).slice(0,32);
      mapped.set(key,row.id);
      return {key,name:historyLabel(row.name??'') || '未命名'};
    });
    if (mapped.size!==rows.length) throw unavailable();
    return {visible,mapped};
  }
  const staff=choices(members,'member'),labels=choices(tags,'tag'),roots=choices(categories,'category');
  return {corp,secret,staff:staff.mapped,tags:labels.mapped,roots:roots.mapped,
    review:{issued_at:issuedAt,revision,categories:roots.visible,members:staff.visible,tags:labels.visible}};
}

export function resolveChannelAuthor(raw:unknown,scope:Scope):ChannelCodeAuthor {
  const a=normalizeChannelCodeAuthor(raw);
  channelName({name:a.name});
  if (!scope.roots.has(String(a.cate_id)) || a.label_id.length>100 || a.cycle.length>100 || a.useridLimit.length>100
    || (a.type===0 ? a.cycle.length>0 : a.userids.length>0) || (!a.add_upper_limit && a.useridLimit.length)
    || a.cycle.some(row=>!row.userids.length || !row.wokr_time.length || row.start_time>row.end_time)) throw invalid();
  // No media grant may be inferred from an author URL or a caller's media id.
  if (a.welcome_type===1 ? !Array.isArray(a.welcome_words) :
      Array.isArray(a.welcome_words) || a.welcome_words.attachments.length>0)
    throw new ValidateException('渠道欢迎语仅接受自定义文字或继承员工欢迎语');
  const lookup=(map:Map<string,string>,key:string)=>{
    const value=map.get(key);
    if (!value) throw changed();
    return value;
  };
  const member=(key:string)=>lookup(scope.staff,key);
  a.userids=a.userids.map(member);
  a.reserve_userid=a.reserve_userid.map(member);
  a.label_id=a.label_id.map(key=>lookup(scope.tags,key));
  for (const row of a.cycle) row.userids=row.userids.map(member);
  const primary=new Set([...a.userids,...a.cycle.flatMap(row=>row.userids)]);
  for (const limit of a.useridLimit) {
    limit.userid=member(limit.userid);
    if (!primary.has(limit.userid)) throw invalid();
  }
  for (const [value,max] of [[a.userids,1000],[a.reserve_userid,64],[a.label_id,1000],[a.welcome_words,1000],
    ...a.cycle.map(row=>[row.userids,1000] as const)] as const)
    if (Array.from(JSON.stringify(value)).length>max) throw invalid();
  for (const entries of [a.userids,a.label_id,a.reserve_userid,...a.cycle.map(row=>row.userids)])
    if (new Set(entries).size!==entries.length) throw invalid();
  return a;
}

export async function channelAssignment(db:DbClient,env:ChannelEnv,corp:string,a:ChannelCodeAuthor,id:number) {
  const counts=new Map<string,number>();
  if (a.add_upper_limit) {
    if (env.WECHAT_WORK_CLIENT_CURRENT_AUTHORITY!=='verified') throw unavailable();
    const keys=channelCodeReferencedMembers(a);
    // Cumulative counts deliberately include deleted relationships.
    const rows=await db.execute<{userid:string;n:number}>(sql`select userid,count(*)::int n from public.work_client_follow_current
      where corp_id=${corp} and userid in (${sql.join(keys.map(key=>sql`${key}`),sql`,`)}) group by userid`);
    for (const row of rows) counts.set(row.userid,row.n);
  }
  const user=selectChannelCodeMembers(a,Date.now(),counts);
  return normalizeContactWayCreate({type:2,scene:2,state:'channelCode-'+id,skip_verify:!!a.skip_verify,user,party:[]});
}
