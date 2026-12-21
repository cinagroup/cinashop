import { sql } from 'drizzle-orm';
import type { DbClient } from '../lib/di';
import { pricingIdentifier } from './checkoutPricingLockCatalog';

export const ADMIN_WORK_DAILY_TABLE = 'work_group_chat_statistic';
export const ADMIN_WORK_DAILY_READER = 'admin-work-daily-reader-v1';

export const ADMIN_WORK_DELIVERY_READER = 'admin-work-delivery-reader-v1';
export const ADMIN_WORK_DELIVERY_TABLES = Object.freeze(['work_group_msg_relation', 'work_group_msg_task'] as const);
const shapes = {
  work_group_chat_statistic: ['id','group_id','today_sum','today_return_sum','chat_sum','chat_return_sum','create_time','update_time']
    .map(key => key + ':integer'),
  work_group_msg_relation: ['template_id:integer','msg_id:character varying(64)'],
  work_group_msg_task: ['id:integer','msg_id:character varying(64)','userid:character varying(64)',
    'status:smallint','send_time:integer','create_time:integer'],
};

// Optional, separately reviewed reader. Never infer authority from a table
// being present or a role having some effective access. No runtime grants.
async function inspectWorkTable(db: Pick<DbClient,'execute'>, admin: string, maintenance: string, table: keyof typeof shapes) {
  pricingIdentifier(admin);
  pricingIdentifier(maintenance);
  if (admin === maintenance) throw Error('Separate history reader and owner required');
  const [result] = await db.execute(sql`
    select c.relkind='r' and c.relpersistence='p' and not c.relispartition
      and not c.relrowsecurity and not c.relforcerowsecurity
      and not exists (select from pg_catalog.pg_inherits where inhrelid=c.oid or inhparent=c.oid)
      and not exists (select from pg_catalog.pg_rewrite where ev_class=c.oid)
      and (select array_agg(a.attname::text || ':' || pg_catalog.format_type(a.atttypid,a.atttypmod) order by a.attnum)
           from pg_catalog.pg_attribute a where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped)
        = array[${sql.join(shapes[table].map(column => sql`${column}`), sql`, `)}]::text[]
      and not exists (select from pg_catalog.pg_attribute a where a.attrelid=c.oid and a.attnum>0
        and (a.attisdropped or not a.attnotnull
          or a.atttypid not in ('pg_catalog.int4'::regtype,'pg_catalog.int2'::regtype,'pg_catalog.varchar'::regtype)
          or a.attgenerated<>'' or a.attacl is not null))
      and ${table === 'work_group_msg_relation'
        ? sql`not exists (select from pg_catalog.pg_index i where i.indrelid=c.oid and i.indisunique)`
        : sql`exists (select from pg_catalog.pg_constraint k where k.conrelid=c.oid and k.contype='p'
            and k.convalidated and k.conkey=array[1]::smallint[])`}
      and (select count(*)=1 and bool_and(p.grantee=reader.oid and p.grantor=c.relowner
          and p.privilege_type='SELECT' and not p.is_grantable)
        from pg_catalog.aclexplode(c.relacl) p where p.grantee<>c.relowner)
      and reader.rolcanlogin and not reader.rolsuper and not reader.rolinherit
      and not reader.rolbypassrls and not reader.rolcreaterole and not reader.rolcreatedb and not reader.rolreplication
      and not exists (select from pg_catalog.pg_auth_members m where reader.oid in (m.member,m.roleid))
      as ready
    from pg_catalog.pg_class c join pg_catalog.pg_roles owner_role on owner_role.oid=c.relowner
    cross join pg_catalog.pg_roles reader
    where c.oid=pg_catalog.to_regclass(${'public.' + table})
      and owner_role.rolname=${maintenance} and reader.rolname=${admin}`);
  return result?.ready === true;
}

export function inspectAdminWorkDailyReader(db: Pick<DbClient,'execute'>, admin: string, maintenance: string) {
  return inspectWorkTable(db, admin, maintenance, ADMIN_WORK_DAILY_TABLE);
}

export async function inspectAdminWorkDeliveryReader(db: Pick<DbClient,'execute'>, admin: string, maintenance: string) {
  for (const table of ADMIN_WORK_DELIVERY_TABLES)
    if (!await inspectWorkTable(db, admin, maintenance, table)) return false;
  return true;
}
