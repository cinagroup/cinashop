import { createHmac } from 'node:crypto';
import { getTableColumns, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { communityUser, user } from '@/models/schema';
import { userRemovalFence, userRemovalGuarded, userRemovalReferences } from '@/migrations/adminUserRemoval';
import { lockPhoneDirectory } from '@/services/out/OutUserService';
import { ApiErrorCode, ApiException, AuthException, HttpApiException, ServiceUnavailableException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { adminReadSnapshot } from './AdminReadSnapshot';

const grant='user_removal.manage';
const conflict=()=>new HttpApiException('用户已使用、存在关联或原建档凭据已变化，不能撤销',409,409);
const unavailable=()=>new ServiceUnavailableException('平台用户删除暂不可用');
function authorize(live:AdminAuthorityLiveActor) {
  if (live.divisionId!==0 || (live.level!==0 &&
      ![grant,'user.manage','user_registration.manage'].every(key=>live.keys.has(key))))
    throw new AuthException('无权撤销平台用户建档',ApiErrorCode.ERR_AUTH);
  return [live.level,live.roles,[...live.keys].sort()];
}

// Prove the complete untouched registration shape, including zero financial
// balances. Never return a password, account, complete phone or raw user row.
const identity=['uid','account','phone','pwd','nickname','user_type','add_time','is_newcomer','is_first_order','level_status'];
const profile=['id','relation_id','nickname','add_time'];
function defaults(table:typeof user|typeof communityUser, skip:string[]) {
  return JSON.stringify(Object.fromEntries(Object.values(getTableColumns(table)).filter(c=>!skip.includes(c.name))
    .map(c=>[c.name,c.getSQLType().startsWith('numeric')?Number(c.default):c.default??null])));
}
const baseUser=defaults(user,identity), baseProfile=defaults(communityUser,profile);
const array=(items:string[])=>sql`array[${sql.join(items.map(name=>sql`${name}`),sql`,`)}]::text[]`;
const hashUser=sql`encode(sha256(convert_to((to_jsonb(u)-array['account','phone','pwd','nickname','status','is_del','delete_time'])::text,'UTF8')),'hex')`;
const hashProfile=sql`encode(sha256(convert_to((to_jsonb(c)-array['nickname','status','is_del'])::text,'UTF8')),'hex')`;

async function ready(tx:DbClient) {
  const tables=['user','community_user','system_log',...userRemovalGuarded];
  const [state]=await tx.execute(sql`select
    (select count(*) from pg_catalog.pg_class t where t.relnamespace='public'::regnamespace
      and t.relname=any(${array(tables)}) and t.relkind='r' and t.relpersistence='p'
      and not(t.relrowsecurity or t.relhassubclass or t.relispartition)
      and has_any_column_privilege(t.oid,'SELECT'))=${tables.length} as sources,
    n.nspowner=f.proowner and r.relowner=n.nspowner and f.prosecdef and f.prosrc=${userRemovalFence}
      and f.proconfig=array['search_path=pg_catalog, pg_temp'] and f.prorettype='void'::regtype
      and has_function_privilege(f.oid,'EXECUTE') and has_schema_privilege(n.oid,'USAGE')
      and not has_schema_privilege(n.oid,'CREATE') and r.relkind='r' and r.relpersistence='p'
      and not (r.relrowsecurity or r.relhassubclass or r.relispartition)
      and not exists(select from pg_trigger where tgrelid=r.oid and not tgisinternal)
      and has_table_privilege(r.oid,'SELECT') and has_table_privilege(r.oid,'INSERT')
      and not has_table_privilege(r.oid,'DELETE,TRUNCATE') and not has_any_column_privilege(r.oid,'UPDATE') as installed
    from pg_namespace n join pg_proc f on f.pronamespace=n.oid and f.proname='fence' and f.pronargs=0
    join pg_class r on r.relnamespace=n.oid and r.relname='receipt' where n.nspname='cinashop_user_removal'`);
  if (!state?.sources || !state.installed) throw unavailable();
}

async function noReferences(tx:DbClient,uid:number) {
  const checks=[
    ...userRemovalReferences.map(name=>sql`select from only public.${sql.identifier(name)} where uid=${uid}`),
    sql`select from only public."user" where spread_uid=${uid} or work_uid=${uid}`,
    sql`select from only public.user_card where spread_uid=${uid}`,
    sql`select from only public.store_integral_order where delivery_uid=${uid}`,
    sql`select from only public.store_product_log where pay_uid=${uid}`,
    sql`select from only public.customer_city_delivery_job where ${uid} in (actor_uid,customer_uid)`,
    sql`select from only public.customer_city_delivery_binding where customer_uid=${uid}`,
    sql`select from only public.order_notification_delivery where user_id=${uid}`,
    sql`select from only public.system_message where user_id=${uid}`,
    sql`select from only public.user_spread where spread_uid=${uid}`,
    sql`select from only public.user_friends where friends_uid=${uid}`,
    sql`select from only public.store_order where ${uid} in (spread_uid,spread_two_uid,delivery_uid)`,
    sql`select from only public.member_card where use_uid=${uid}`,
    sql`select from only public.community where type=2 and relation_id=${uid}`,
    sql`select from only public.community_comment where (type=2 and uid=${uid}) or ${uid} in (reply_uid,comment_reply_uid)`,
    sql`select from only public.admin_user_write_replay where user_id=${uid}`,
    sql`select from only public.out_user_write_replay where user_id=${uid}`,
    sql`select from only public.store_service_log where to_uid=${uid}`,
    sql`select from only public.store_service_record where ${uid} in (user_id,to_uid)`,
    sql`select from only public.store_service_transfer where ${uid} in (customer_uid,from_kefu_uid,to_kefu_uid)`,
    sql`select from only public.kefu_visitor_session where ${uid} in (visitor_uid,kefu_uid)`,
  ];
  const [state]=await tx.execute(sql`select ${sql.join(checks.map(q=>sql`exists(${q})`),sql` or `)} as blocked`);
  if (state?.blocked!==false) throw conflict();
}

async function original(tx:DbClient,uid:number) {
  // Both admin creation paths write the H5 user, community identity and
  // operation receipt in one transaction. A login or edit breaks that proof.
  const rows=await tx.execute(sql`select u.nickname,u.add_time,right(u.phone,4) as tail,c.id as profile_id,
      u.xmin::text as version,l.id as creation_id,${hashUser} as stable_user,${hashProfile} as stable_profile,
      encode(sha256(convert_to(jsonb_build_array(to_jsonb(u),to_jsonb(c),to_jsonb(l))::text,'UTF8')),'hex') as digest
    from only public."user" u join only public.community_user c on c.type=2 and c.relation_id=u.uid
    join only public.system_log l on l.type='legacy_user_create' and l.method='POST'
      and l.store_id=0 and l.merchant_id=0 and l.admin_id>0 and l.xmin=u.xmin and c.xmin=u.xmin
      and l.path ~ '^/user/user/(save/)?request/[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
      and l.action ~ ${'^v1:'+uid+':[a-f0-9]{64}$'}
    where u.uid=${uid} and u.xmin::text not in ('0','1','2') and u.account=u.phone and u.phone ~ '^1[3-9][0-9]{9}$'
      and u.user_type='h5' and u.add_time>0 and u.add_time=c.add_time and u.nickname=c.nickname
      and char_length(u.nickname) between 1 and 16 and position(u.phone in u.nickname)=0
      and u.is_first_order in (-1,0) and u.is_newcomer in (-1,0) and u.level_status in (0,1)
      and to_jsonb(u)-${array(identity)}=${baseUser}::jsonb and to_jsonb(c)-${array(profile)}=${baseProfile}::jsonb
      and not exists(select from only public.community_user x where x.type=2 and x.relation_id=u.uid and x.id<>c.id)
      and not exists(select from only public."user" x where x.uid<>u.uid and x.is_del=0 and x.delete_time is null
        and (x.account=u.phone or x.phone=u.phone)) limit 2`);
  if (rows.length!==1) throw conflict();
  await noReferences(tx,uid);
  return rows[0];
}

async function terminal(tx:DbClient,uid:number) {
  const rows=await tx.execute(sql`select c.id as profile_id,${hashUser} as stable_user,${hashProfile} as stable_profile,
    u.delete_time::text as removed_at, u.xmin::text as version, c.xmin::text as community_version,
    encode(sha256(convert_to(u.pwd,'UTF8')),'hex') as credential
    from only public."user" u join only public.community_user c on c.type=2 and c.relation_id=u.uid
    where u.uid=${uid} and u.is_del=1 and u.status=0 and u.delete_time is not null
      and u.account='' and u.phone='' and u.nickname='' and c.is_del=1 and c.status=0 and c.nickname=''
      and not exists(select from only public.community_user x where x.type=2 and x.relation_id=u.uid and x.id<>c.id)
    limit 2`);
  if (rows.length!==1) throw conflict();
  return rows[0];
}

export async function removeAdminUser(container:Container,actor:AdminAuthorityActor,secret:string,uid:number,key:string,revision?:string) {
  const sign=(kind:string,data:unknown)=>createHmac('sha256',secret)
    .update(JSON.stringify(['admin-user-removal-v1',kind,uid,key,actor.id,actor.authVersion,actor.expiresAt,data])).digest('hex');
  async function receipt(tx:DbClient) {
    const rows=await tx.execute(sql`select uid,actor,request_id::text,revision,seal,profile_id
      from cinashop_user_removal.receipt where uid=${uid} or request_id=${key} limit 2`);
    if (!rows.length) return false;
    const r=rows[0];
    if (rows.length!==1 || !revision || r.actor!==actor.id || r.uid!==uid || r.request_id!==key || r.revision!==revision) throw conflict();
    const saved=await terminal(tx,uid);
    if (saved.profile_id!==r.profile_id || sign('receipt',[revision,saved])!==r.seal) throw conflict();
    return true;
  }
  try {
    if (!revision) return await adminReadSnapshot(container,async({db})=>{
      const role=authorize(await loadAdminAuthorityReadActor(db,actor,grant));
      await ready(db);
      await receipt(db);
      const data=await original(db,uid);
      await assertAdminLegacyProductReadDeadline(db,actor);
      return {preview:true,uid,request_id:key,nickname:data.nickname,phone_tail:data.tail,add_time:data.add_time,
        revision:sign('preview',[role,data])};
    });
    return await withAdminAuthorityWriteTx(container,actor,grant,async(tx,live)=>{
      const role=authorize(live);
      await ready(tx);
      await lockPhoneDirectory(tx);
      await tx.execute(sql`select cinashop_user_removal.fence()`);
      await ready(tx);
      const replayed=await receipt(tx);
      if (!replayed) {
        const data=await original(tx,uid);
        if (revision!==sign('preview',[role,data])) throw conflict();
        const replacement=crypto.randomUUID().replaceAll('-','');
        const changed=await tx.execute(sql`update only public."user" set status=0,is_del=1,delete_time=clock_timestamp(),
          account='',phone='',nickname='',pwd=${replacement} where uid=${uid} and xmin::text=${data.version}
          and pwd<>${replacement} returning uid`);
        const linked=await tx.execute(sql`update only public.community_user set status=0,is_del=1,nickname=''
          where id=${data.profile_id} and type=2 and relation_id=${uid} and xmin::text=${data.version} returning id`);
        if (changed.length!==1 || linked.length!==1) throw conflict();
        const after=await terminal(tx,uid);
        const [proof]=await tx.execute(sql`select encode(sha256(convert_to(${replacement},'UTF8')),'hex') as digest`);
        if (after.stable_user!==data.stable_user || after.stable_profile!==data.stable_profile ||
            after.profile_id!==data.profile_id || after.credential!==proof.digest) throw conflict();
        await tx.execute(sql`insert into cinashop_user_removal.receipt(uid,profile_id,actor,request_id,revision,seal)
          values (${uid},${data.profile_id},${actor.id},${key},${revision},${sign('receipt',[revision,after])})`);
        await recordLegacyMutation(tx,{adminId:actor.id,path:'user/user/'+uid,method:'DELETE',
          type:'user_removal',page:'撤销平台用户建档',action:JSON.stringify({uid,key,creation:data.creation_id})});
        if (!await receipt(tx)) throw conflict();
        await noReferences(tx,uid);
      }
      if (JSON.stringify(role)!==JSON.stringify(authorize(await loadAdminAuthorityLiveActor(tx,actor,grant)))) throw conflict();
      await assertAdminLegacyProductReadDeadline(tx,actor);
      return {preview:false,uid,request_id:key,removed:true,replayed};
    });
  } catch(error) {
    if (error instanceof ApiException) throw error;
    throw unavailable();
  }
}
