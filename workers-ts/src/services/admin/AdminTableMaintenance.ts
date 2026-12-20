import { createHash } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { MAINTENANCE_BODY } from '@/migrations/adminTableMaintenance';
import { systemLog } from '@/models/schema';
import { ApiErrorCode, ApiException, AuthException, HttpApiException, ServiceUnavailableException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { recordLegacyMutation } from './AdminLegacyMutationLog';

export type TableAction='optimize'|'repair';
const unavailable=()=>new ServiceUnavailableException('数据表维护未就绪或执行中断，请核对审批记录');
const conflict=()=>new HttpApiException('审批已过期、目标已变更或回执不符',409,409);

// Admin may invoke exactly the reviewed, independently installed helper.
// No DDL privileges, approval reads or approval writes are required.
async function checkInstallation(tx:DbClient) {
  const [proof]=await tx.execute(sql`select p.prosecdef and not p.proleakproof and p.provolatile='v'
    and p.proconfig=array['search_path=pg_catalog, pg_temp'] and l.lanname='plpgsql'
    and p.prosrc=${MAINTENANCE_BODY} and n.nspowner=p.proowner and a.relowner=p.proowner
    and not r.rolsuper and not r.rolcanlogin and not r.rolbypassrls
    and not pg_has_role(current_user,p.proowner,'MEMBER')
    and not has_schema_privilege(n.oid,'CREATE')
    and not has_table_privilege(a.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER')
    and not has_any_column_privilege(a.oid,'SELECT,INSERT,UPDATE')
    and has_function_privilege(p.oid,'EXECUTE')
    and not exists(select from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl where acl.grantee=0)
    as ready
    from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
      join pg_catalog.pg_roles r on r.oid=p.proowner join pg_catalog.pg_language l on l.oid=p.prolang
      join pg_catalog.pg_class a on a.relnamespace=n.oid and a.relname='approval' and a.relkind='r'
    where p.oid=to_regprocedure('cinashop_maintenance.run_v1(uuid,integer,text,text)')`);
  if (proof?.ready!==true) throw unavailable();
}

export async function maintainTable(container:Container,actor:AdminAuthorityActor,operation:TableAction,
  table:string,approval:string) {
  const permission='database_'+operation+'.manage';
  function authorize(live:AdminAuthorityLiveActor) {
    if (live.divisionId!==0 || (live.level!==0 && ![permission,'database_catalog.view','system.view']
      .every(key=>live.keys.has(key)))) throw new AuthException('无权执行平台数据表维护',ApiErrorCode.ERR_AUTH);
  }
  const event={adminId:actor.id,type:'table_'+operation,path:'/system/backup/'+operation+'/'+table,
    page:operation==='repair'?'重建商城表索引':'整理商城数据表',method:'PUT',
    action:createHash('sha256').update('table-maintenance/v1:'+approval).digest('hex')};
  try {
    return await withAdminAuthorityWriteTx(container,actor,permission,async(tx,live)=>{
      authorize(live);
      await checkInstallation(tx);
      const [outcome]=await tx.execute(sql`select cinashop_maintenance.run_v1(
        ${approval}::uuid,${actor.id}::integer,${operation}::text,${table}::text) as disposition`);
      const replayed=outcome?.disposition==='replay';
      if (!replayed && outcome?.disposition!=='completed') throw conflict();
      if (!replayed) await recordLegacyMutation(tx,event);
      const rows=await tx.select().from(systemLog).where(and(eq(systemLog.type,event.type),
        eq(systemLog.action,event.action),eq(systemLog.adminId,actor.id))).limit(2);
      if (rows.length!==1 || rows[0].method!=='PUT' || rows[0].path!==event.path || rows[0].storeId!==0
        || rows[0].merchantId!==0 || rows[0].page!==event.page) throw conflict();
      authorize(await loadAdminAuthorityLiveActor(tx,actor,permission));
      await assertAdminLegacyProductReadDeadline(tx,actor);
      return {table,operation,replayed,completed:true};
    });
  } catch(e) {
    if (e instanceof ApiException) throw e;
    throw unavailable();
  }
}
