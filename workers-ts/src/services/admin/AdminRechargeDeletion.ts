import { createHash } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { RECHARGE_DELETE_BODY } from '@/migrations/adminRechargeDeletion';
import { systemLog } from '@/models/schema';
import { ApiErrorCode, ApiException, AuthException, HttpApiException, ServiceUnavailableException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { rechargeIdentityAvailable } from '@/services/payment/RechargeIdentity';
import { recordLegacyMutation } from './AdminLegacyMutationLog';


const unavailable=()=>new ServiceUnavailableException('充值单删除未就绪或执行中断，请核对审批记录');
const conflict=()=>new HttpApiException('审批已过期、目标已变更或回执不符',409,409);

// Admin may invoke exactly the reviewed, independently installed helper.
// No DDL privileges, approval reads or approval writes are required.
async function checkInstallation(tx:DbClient) {
  const [proof]=await tx.execute(sql`select p.prosecdef and not p.proleakproof and p.provolatile='v'
    and p.proconfig=array['search_path=pg_catalog, pg_temp'] and l.lanname='plpgsql'
    and p.prosrc=${RECHARGE_DELETE_BODY} and n.nspowner=p.proowner and a.relowner=p.proowner
    and not r.rolsuper and not r.rolcanlogin and not r.rolbypassrls
    and not pg_has_role(current_user,p.proowner,'MEMBER')
    and not a.relrowsecurity and not a.relforcerowsecurity and not a.relhasrules and not a.relhassubclass
    and not exists(select from pg_catalog.pg_trigger where tgrelid=a.oid)
    and not has_table_privilege('public.user_recharge','DELETE,TRUNCATE')
    and not has_schema_privilege(n.oid,'CREATE')
    and not has_table_privilege(a.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER')
    and not has_any_column_privilege(a.oid,'SELECT,INSERT,UPDATE')
    and has_function_privilege(p.oid,'EXECUTE')
    and not exists(select from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl where acl.grantee=0)
    as ready
    from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
      join pg_catalog.pg_roles r on r.oid=p.proowner join pg_catalog.pg_language l on l.oid=p.prolang
      join pg_catalog.pg_class a on a.relnamespace=n.oid and a.relname='approval' and a.relkind='r'
    where p.oid=to_regprocedure('cinashop_recharge.remove_v1(uuid,integer,integer,text,integer,text,text,integer,text)')`);
  if (proof?.ready!==true) throw unavailable();
}

export type RechargeDeletion={id:number;orderNo:string;uid:number;price:string;gift:string;created:number;channel:string;approval:string};
export async function deleteUnpaidRecharge(container:Container,actor:AdminAuthorityActor,input:RechargeDeletion) {
  const permission='recharge_order.delete';
  const {id,orderNo,uid,price,gift,created,channel,approval}=input;
  function authorize(live:AdminAuthorityLiveActor) {
    if (live.divisionId!==0 || (live.level!==0 && (!live.keys.has(permission) || !live.keys.has('recharge_order.view'))))
      throw new AuthException('没有删除平台未付充值单的权限',ApiErrorCode.ERR_AUTH);
  }
  const event={adminId:actor.id,type:'recharge_delete',path:'/finance/recharge/'+id,
    page:'删除已核对的未付充值单',method:'DELETE',
    action:createHash('sha256').update(JSON.stringify(['recharge-delete-v1',actor.id,id,orderNo,uid,price,gift,created,channel,approval])).digest('hex')};
  try {
    return await withAdminAuthorityWriteTx(container,actor,permission,async(tx,live)=>{
      authorize(live);
      await checkInstallation(tx);
      const run=async()=>{
        const [row]=await tx.execute(sql`select cinashop_recharge.remove_v1(
          ${approval}::uuid,${actor.id}::integer,${id}::integer,${orderNo}::text,${uid}::integer,
          ${price}::text,${gift}::text,${created}::integer,${channel}::text) as result`);
        return row?.result;
      };
      const outcome=await run(),replayed=outcome==='replay';
      if (outcome==='unavailable') throw unavailable();
      if (!replayed && outcome!=='deleted') throw conflict();
      if (!replayed) await recordLegacyMutation(tx,event);
      const logs=await tx.select().from(systemLog).where(and(eq(systemLog.type,event.type),eq(systemLog.path,event.path))).limit(2);
      if (logs.length!==1 || logs[0].adminId!==actor.id || logs[0].method!==event.method || logs[0].page!==event.page
        || logs[0].action!==event.action || logs[0].storeId || logs[0].merchantId || await run()!=='replay'
        || await rechargeIdentityAvailable(tx,id,orderNo)) throw conflict();
      authorize(await loadAdminAuthorityLiveActor(tx,actor,permission));
      await assertAdminLegacyProductReadDeadline(tx,actor);
      return {id,deleted:true,replayed};
    });
  } catch(error) {
    if (error instanceof ApiException) throw error;
    throw unavailable();
  }
}
