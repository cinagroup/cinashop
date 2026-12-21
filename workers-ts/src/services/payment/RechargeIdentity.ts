import { sql } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { RECHARGE_IDENTITY_BODY } from '@/migrations/adminRechargeDeletion';
import { ServiceUnavailableException } from '@/utils/errors';

// This must run AFTER the unique insert in the same transaction. A concurrent
// delete may have committed while INSERT waited for the old key. A separate
// READ COMMITTED statement observes its completed receipt in that case.
export async function rechargeIdentityAvailable(tx:DbClient,id:number,orderNo:string) {
  const unavailable=()=>new ServiceUnavailableException('无法核验充值订单身份');
  try {
    const [scope]=await tx.execute(sql`select to_regnamespace('cinashop_recharge') is null as absent,
      current_setting('transaction_isolation')='read committed' as fresh`);
    if (scope?.absent===true) return true;
    if (scope?.fresh!==true || scope.absent!==false) throw unavailable();
    const [guard]=await tx.execute(sql`select p.prosecdef and p.provolatile='v' and l.lanname='sql'
      and p.proconfig=array['search_path=pg_catalog, pg_temp'] and p.prosrc=${RECHARGE_IDENTITY_BODY}
      and p.proowner=n.nspowner and n.nspowner=a.relowner and not a.relrowsecurity and not a.relforcerowsecurity
      and not a.relhasrules and not a.relhassubclass and a.relpersistence='p' and not a.relispartition
      and not exists(select from pg_catalog.pg_trigger where tgrelid=a.oid)
      and not exists(select from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl where acl.grantee=0)
      and not r.rolsuper and not r.rolbypassrls and not r.rolcanlogin and not pg_has_role(current_user,r.oid,'MEMBER')
      and not has_schema_privilege(n.oid,'CREATE') and not has_table_privilege(a.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER')
      and not has_any_column_privilege(a.oid,'SELECT,INSERT,UPDATE') as ready
      from pg_catalog.pg_proc p join pg_catalog.pg_language l on l.oid=p.prolang
      join pg_catalog.pg_namespace n on n.oid=p.pronamespace join pg_catalog.pg_roles r on r.oid=n.nspowner
      join pg_catalog.pg_class a on a.relnamespace=n.oid and a.relname='approval' and a.relkind='r'
      where p.oid=to_regprocedure('cinashop_recharge.available_v1(integer,text)')`);
    if (guard?.ready!==true) throw unavailable();
    const [row]=await tx.execute(sql`select cinashop_recharge.available_v1(${id}::integer,${orderNo}::text) as allowed`);
    if (typeof row?.allowed!=='boolean') throw unavailable();
    return row.allowed;
  } catch { throw unavailable(); }
}

export async function assertRechargeIdentity(tx:DbClient,id:number,orderNo:string) {
  if (!await rechargeIdentityAvailable(tx,id,orderNo)) throw new ServiceUnavailableException('充值订单身份已使用');
}
