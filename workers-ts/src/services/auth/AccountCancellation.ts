import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { getTableColumns, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import { withTx, type Container, type DbClient } from '@/lib/di';
import { cancellationGuard } from '@/migrations/accountCancellation';
import { user } from '@/models/schema';
import { lockPhoneDirectory } from '@/services/out/OutUserService';
import { clearToken, getTokenBucket } from '@/utils/cache';
import { ApiException, AuthException, HttpApiException, ServiceUnavailableException } from '@/utils/errors';
import { md5, verifyToken } from '@/utils/jwt';

type Review = {key:string; until:number; revision:string};
type Session = {uid:number; expires:number; version:string; token:string};
const now=()=>Math.floor(Date.now()/1000);
const denied=()=>new AuthException('请重新验证当前账户');
const unavailable=()=>new ServiceUnavailableException('账号注销暂不可用');
const conflict=()=>new HttpApiException('存在未处理的权益、业务关联或资料变更，请先核对账户',409,409);
const sign=(env:Env,s:Session,kind:string,data:unknown)=>createHmac('sha256',env.APP_KEY)
  .update(JSON.stringify(['self-cancellation-v1',kind,s.uid,s.token,data])).digest('hex');

export async function cancellationSession(env:Env,token:string):Promise<Session> {
  if (!env.APP_KEY || !env.UPSTASH_REDIS_URL || !env.UPSTASH_REDIS_TOKEN) throw unavailable();
  const jwt=await verifyToken(token,env.APP_KEY).catch(()=>null);
  if (!jwt || jwt.type!=='api' || !Number.isSafeInteger(jwt.id) || jwt.id<1 || jwt.id>2147483647 ||
    !jwt.auth || !/^[0-9a-f]{32}$/u.test(jwt.auth) || !Number.isSafeInteger(jwt.exp) || jwt.exp<=now()) throw denied();
  return {uid:jwt.id,expires:jwt.exp,version:jwt.auth,token};
}
async function active(env:Env,s:Session) {
  const bucket=await getTokenBucket(md5(s.token),env);
  if (!bucket || bucket.type!=='api' || bucket.token!==s.token || bucket.uid!==s.uid || now()>=s.expires) throw denied();
}
async function guarded<T>(fn:()=>Promise<T>) {
  try { return await fn(); }
  catch (error) { if (error instanceof ApiException) throw error; throw unavailable(); }
}

async function installed(db:DbClient) {
  const [scope]=await db.execute(sql`select f.prosecdef and f.proisstrict and f.prosrc=${cancellationGuard}
    and f.proconfig=array['search_path=pg_catalog, pg_temp'] and f.prorettype='boolean'::regtype
    and not (owner.rolsuper or owner.rolcanlogin or pg_has_role(owner.oid,'MEMBER'))
    and f.proowner=n.nspowner and r.relowner=n.nspowner and not has_schema_privilege(n.oid,'CREATE')
    and has_schema_privilege(n.oid,'USAGE') and has_function_privilege(f.oid,'EXECUTE')
    and r.relkind='r' and r.relpersistence='p' and not(r.relhasrules or r.relrowsecurity or r.relhassubclass or r.relispartition)
    and not exists(select from pg_trigger where tgrelid=r.oid and not tgisinternal)
    and has_table_privilege(r.oid,'SELECT') and has_table_privilege(r.oid,'INSERT')
    and not has_table_privilege(r.oid,'DELETE,TRUNCATE') and not has_any_column_privilege(r.oid,'UPDATE') as ok
    from pg_namespace n join pg_roles owner on owner.oid=n.nspowner join pg_proc f on f.pronamespace=n.oid
    join pg_class r on r.relnamespace=n.oid and r.relname='receipt'
    where n.nspname='cinashop_cancellation' and f.oid=to_regprocedure('cinashop_cancellation.eligible(integer,boolean)')`);
  if (!scope?.ok) throw unavailable();
}

async function eligible(db:DbClient,uid:number,commit:boolean) {
  const [row]=await db.execute(sql`select cinashop_cancellation.eligible(${uid}::integer,${commit}::boolean) as ok`);
  if (row?.ok!==true) throw conflict();
}

// Reject unreviewed fields as well as nonzero balances, partner roles, pending
// rewards, membership entitlements, referral edges and third-party credentials.
const personal=['account','phone','nickname','avatar','real_name','birthday','sex','card_id','add_ip','last_ip','login_city',
  'record_phone','addres','provincials','province','city','area','street','extend_info'];
const variable=[...personal,'uid','pwd','user_type','login_type','add_time','last_time','is_newcomer','is_first_order','level_status'];
const baseline=JSON.stringify(Object.fromEntries(Object.values(getTableColumns(user))
  .filter(column=>!variable.includes(column.name))
  .map(column=>[column.name,column.getSQLType().startsWith('numeric')?Number(column.default):column.default??null])));
const omitted=sql`array[${sql.join(variable.map(name=>sql`${name}`),sql`,`)}]::text[]`;

async function readState(tx:DbClient,s:Session) {
  const rows=await tx.execute(sql`select u.xmin::text as version,u.pwd,u.phone,
    c.id as linked,c.xmin::text as linked_version,a.xmin::text as agreement_version,
    case when octet_length(a.result) between 3 and 524288 then a.result end as agreement,
    encode(sha256(convert_to(jsonb_build_array(to_jsonb(u),to_jsonb(c))::text,'UTF8')),'hex') as digest
    from only public."user" u
    left join only public.community_user c on c.type=2 and c.relation_id=u.uid
    join only public.cache a on a.key='cancel' and (a.expire_time=0 or a.expire_time>extract(epoch from clock_timestamp()))
    where u.uid=${s.uid} and u.status=1 and u.is_del=0 and u.delete_time is null
      and u.user_type='h5' and u.login_type in ('','h5') and u.account=u.phone and u.phone ~ '^1[3-9][0-9]{9}$'
      and coalesce(u.extend_info,'')='' and u.is_newcomer in (-1,0,1) and u.is_first_order in (-1,0,1) and u.level_status in (0,1)
      and to_jsonb(u)-${omitted}=${baseline}::jsonb
      and not exists(select from only public."user" x where x.uid<>u.uid and x.is_del=0 and x.delete_time is null
        and (x.phone=u.phone or x.account=u.account))
      and not exists(select from only public.community_user x where x.type=2 and x.relation_id=u.uid
        and (x.is_del<>0 or x.status<>1 or x.community_num<>0 or x.follow_num<>0 or x.fans_num<>0
          or x.friend_num<>0 or x.like_num<>0))
    limit 2`);
  const row=rows[0];
  if (rows.length!==1 || typeof row.phone!=='string' || typeof row.pwd!=='string' || md5(row.pwd)!==s.version)
    throw conflict();
  if (typeof row.agreement!=='string') throw unavailable();
  const agreement:unknown=JSON.parse(row.agreement);
  if (typeof agreement!=='string' || !agreement.trim() || agreement.length>200000 ||
      !agreement.replace(/<[^>]*>/gu,'').trim()) throw unavailable();
  const digest=createHash('sha256').update(agreement).digest('hex');
  return {version:row.version,phone:row.phone,profile:row.linked,profileVersion:row.linked_version,
    fingerprint:[row.version,row.linked_version,row.digest,row.agreement_version,digest],agreement,digest};
}
export function prepareCancellation(container:Container,env:Env,s:Session,password:string) {
  return guarded(async()=>{
    await active(env,s);
    return withTx(container,async tx=>{
      await tx.execute(sql`set transaction isolation level repeatable read, read only`);
      await installed(tx);
      const state=await readState(tx,s);
      if (password==='123456' || !timingSafeEqual(Buffer.from(md5(md5(password))),Buffer.from(s.version))) throw denied();
      await eligible(tx,s.uid,false);
      const until=Math.min(now()+180,s.expires),key=crypto.randomUUID();
      if (until<=now()) throw denied();
      const revision=sign(env,s,'prepare',[key,until,state.fingerprint]);
      return {uid:s.uid,phone_tail:state.phone.slice(-4),agreement:state.agreement,expires_at:until,
        confirmation:[key,until,revision].join('.')};
    });
  });
}

async function terminal(db:DbClient,uid:number) {
  const rows=await db.execute(sql`select encode(sha256(convert_to(
    jsonb_build_array(to_jsonb(u),to_jsonb(c))::text,'UTF8')),'hex') as digest
    from only public."user" u left join only public.community_user c on c.type=2 and c.relation_id=u.uid
    where u.uid=${uid} and u.is_del=1 and u.status=0 and u.delete_time is not null and u.account='' and u.phone=''
      and u.nickname='' and u.avatar='' and u.real_name='' and u.card_id='' and u.add_ip='' and u.last_ip=''
      and u.now_money=0 and u.integral=0 and u.brokerage_price=0 and u.extend_info is null
      and (c.id is null or (c.status=0 and c.is_del=1 and c.nickname='' and c.avatar='' and c."desc"='')) limit 2`);
  if (rows.length!==1 || typeof rows[0].digest!=='string') throw conflict();
  return rows[0].digest;
}
async function receipt(db:DbClient,env:Env,s:Session,review:Review) {
  const rows=await db.execute(sql`select uid,request_id::text,proof,agreement_digest
    from cinashop_cancellation.receipt where uid=${s.uid} or request_id=${review.key} limit 2`);
  if (!rows.length) return false;
  const r=rows[0];
  if (rows.length!==1 || r.uid!==s.uid || r.request_id!==review.key ||
    r.proof!==sign(env,s,'done',[review.key,review.until,review.revision,r.agreement_digest,await terminal(db,s.uid)])) throw denied();
  return true;
}

export async function cancelAccount(container:Container,env:Env,s:Session,review:Review) {
  return guarded(async()=>{
    const verifyTime=()=>{ if (review.until>now()+180 || review.until>s.expires || review.until<=now()) throw conflict(); };
    // Only the identical signed request may recover an already committed
    // receipt. No deleted user is authenticated for a new write.
    await installed(container.db);
    let replayed=await receipt(container.db,env,s,review);
    if (!replayed) {
      verifyTime();
      await active(env,s);
      replayed=await withTx(container,async tx=>{
        await installed(tx);
        await tx.execute(sql`set local lock_timeout='2s'`);
        await lockPhoneDirectory(tx);
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'cancel-user:'+s.uid}))`);
        if (await receipt(tx,env,s,review)) return true;
        const before=await readState(tx,s);
        if (review.revision!==sign(env,s,'prepare',[review.key,review.until,before.fingerprint])) throw conflict();
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'user-phone:'+before.phone}))`);
        // A session may have been revoked while waiting for the directory.
        await active(env,s);
        await eligible(tx,s.uid,true);
        await installed(tx);
        const state=await readState(tx,s);
        if (review.revision!==sign(env,s,'prepare',[review.key,review.until,state.fingerprint])) throw conflict();
        verifyTime();
        const password=crypto.randomUUID().replaceAll('-','');
        const changed=await tx.execute(sql`update only public."user" set status=0,is_del=1,delete_time=clock_timestamp(),
          account='',phone='',nickname='',pwd=${password},avatar='',real_name='',card_id='',birthday=0,sex=0,
          add_ip='',last_ip='',record_phone='',login_city='',addres='',provincials='',province=0,city=0,area=0,street=0,
          extend_info=null where uid=${s.uid} and xmin::text=${state.version} and pwd<>${password} returning uid`);
        if (changed.length!==1) throw conflict();
        if (state.profile!==null) {
          const linked=await tx.execute(sql`update only public.community_user set nickname='',avatar='', "desc"='',is_del=1,status=0
            where type=2 and relation_id=${s.uid} and id=${state.profile} and xmin::text=${state.profileVersion} returning id`);
          if (linked.length!==1) throw conflict();
        }
        const proof=sign(env,s,'done',[review.key,review.until,review.revision,state.digest,await terminal(tx,s.uid)]);
        await tx.execute(sql`insert into cinashop_cancellation.receipt(uid,request_id,proof,agreement_digest)
          values (${s.uid},${review.key},${proof},${state.digest})`);
        await tx.execute(sql`set constraints all immediate`);
        if (!await receipt(tx,env,s,review)) throw conflict();
        verifyTime();
        return false;
      });
    }
    await clearToken(md5(s.token),env).catch(()=>false);
    return {uid:s.uid,cancelled:true,replayed};
  });
}
