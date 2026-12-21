import { sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { SYSTEM_LOG_ARCHIVE_BODY } from '@/migrations/adminSystemLogArchive';
import { ApiErrorCode, ApiException, AuthException, HttpApiException, ServiceUnavailableException } from '@/utils/errors';
import { withAdminAuthorityWriteTx, loadAdminAuthorityLiveActor,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';

const grant = 'system_log_archive.manage';
const unavailable = () => new ServiceUnavailableException('未能核对日志归档，请使用原请求编号重试');

function authorize(live: AdminAuthorityLiveActor) {
  if (live.divisionId !== 0 || (live.level !== 0 &&
    ![grant, 'system.manage', 'log.view'].every(key => live.keys.has(key))))
    throw new AuthException('无权清理平台操作日志', ApiErrorCode.ERR_AUTH);
}

async function checkInstallation(tx: DbClient) {
  const [proof] = await tx.execute(sql`SELECT
    p.prosecdef AND p.proisstrict AND p.provolatile='v' AND NOT p.proleakproof
    AND p.proconfig=array['search_path=pg_catalog, pg_temp'] AND l.lanname='plpgsql'
    AND p.prosrc=${SYSTEM_LOG_ARCHIVE_BODY} AND n.nspowner=p.proowner
    AND NOT r.rolsuper AND NOT r.rolcanlogin AND NOT r.rolbypassrls
    AND NOT pg_has_role(current_user,p.proowner,'MEMBER')
    AND NOT has_schema_privilege(n.oid,'CREATE')
    AND NOT has_table_privilege('public.system_log','DELETE,TRUNCATE,UPDATE,TRIGGER')
    AND NOT has_any_column_privilege('public.system_log','UPDATE')
    AND has_function_privilege(p.oid,'EXECUTE')
    AND NOT EXISTS (SELECT FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl WHERE acl.grantee=0)
    AND (SELECT count(*) FROM pg_catalog.pg_class t
      WHERE t.relnamespace=n.oid AND t.relname IN ('entry','batch') AND t.relowner=p.proowner
        AND t.relkind='r' AND t.relpersistence='p' AND NOT t.relispartition AND NOT t.relhassubclass
        AND NOT t.relrowsecurity AND NOT t.relforcerowsecurity AND NOT t.relhasrules
        AND NOT EXISTS (SELECT FROM pg_catalog.pg_trigger WHERE tgrelid=t.oid)
        AND NOT has_table_privilege(t.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER')
        AND NOT has_any_column_privilege(t.oid,'SELECT,INSERT,UPDATE'))=2 AS ready
    FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
    JOIN pg_catalog.pg_roles r ON r.oid=p.proowner JOIN pg_catalog.pg_language l ON l.oid=p.prolang
    WHERE p.oid=to_regprocedure('cinashop_log_archive.clear_v1(uuid,integer,integer)')`);
  if (proof?.ready !== true) throw unavailable();
}

type Result = { cleared: number; more: boolean; replayed: boolean };

export async function archiveLegacyLogs(container: Container, actor: AdminAuthorityActor, requestId: string) {
  try {
    return await withAdminAuthorityWriteTx(container, actor, grant, async (tx, live) => {
      authorize(live);
      await checkInstallation(tx);
      const run = async () => {
        const [row] = await tx.execute(sql`SELECT cinashop_log_archive.clear_v1(
          ${requestId}::uuid,${actor.id}::integer,${live.level}::integer) AS receipt`);
        if (row?.receipt === null) throw new HttpApiException('日志清理请求归属已变化',409,409);
        const result = row?.receipt as Result;
        if (!result || !Number.isSafeInteger(result.cleared) || result.cleared < 0 || result.cleared > 200
          || typeof result.more !== 'boolean' || typeof result.replayed !== 'boolean'
          || (result.more && result.cleared !== 200)) throw unavailable();
        return result;
      };
      const result = await run();
      await tx.execute(sql`SET CONSTRAINTS ALL IMMEDIATE`);
      const checked = await run();
      if (!checked.replayed || result.cleared !== checked.cleared || result.more !== checked.more) throw unavailable();
      const current = await loadAdminAuthorityLiveActor(tx,actor,grant);
      authorize(current);
      if (current.level !== live.level) throw unavailable();
      await assertAdminLegacyProductReadDeadline(tx,actor);
      return { request_id:requestId, cleared:result.cleared, more:result.more, replayed:result.replayed };
    });
  } catch (error) {
    if (error instanceof ApiException) throw error;
    throw unavailable();
  }
}
