import { sql } from 'drizzle-orm';
import type { DbClient } from '../lib/di';
import { pricingIdentifier } from './checkoutPricingLockCatalog';

export const ADMIN_GROUP_METADATA_WRITER = 'admin-group-metadata-writer-v1';

// The baseline already permits UPDATE(id) solely for row locks. Require
// independent column grants, never infer authority from effective table UPDATE.
export async function inspectGroupMetadataWriter(db: Pick<DbClient,'execute'>, admin: string, maintenance: string) {
  pricingIdentifier(admin);
  pricingIdentifier(maintenance);
  if (admin === maintenance) throw Error('Separate metadata writer and owner required');
  const [result] = await db.execute(sql`
    select c.relkind='r' and c.relpersistence='p' and not c.relispartition
      and not c.relrowsecurity and not c.relforcerowsecurity
      and not exists (select from pg_catalog.pg_inherits where inhrelid=c.oid or inhparent=c.oid)
      and not exists (select from pg_catalog.pg_rewrite where ev_class=c.oid)
      and not exists (select from pg_catalog.pg_trigger where tgrelid=c.oid and not tgisinternal)
      and exists (select from pg_catalog.pg_constraint k where k.conrelid=c.oid and k.contype='p'
        and k.convalidated and k.conkey=array[1]::smallint[])
      and exists (select from pg_catalog.pg_index i where i.indrelid=c.oid and i.indisunique and i.indisvalid
        and i.indisready and i.indimmediate and i.indpred is null and i.indkey::text='5')
      and (select array_agg(a.attname::text || ':' || pg_catalog.format_type(a.atttypid,a.atttypmod) order by a.attnum)
        from pg_catalog.pg_attribute a where a.attrelid=c.oid and a.attnum>0)
        = array['id:integer','cate_id:integer','name:character varying(50)','info:character varying(256)',
          'config_name:character varying(50)','fields:text']
      and not exists (select from pg_catalog.pg_attribute a where a.attrelid=c.oid and a.attnum>0
        and (a.attisdropped or a.attgenerated<>'' or a.attnotnull<>(a.attnum<>6)
          or a.atttypid not in ('pg_catalog.int4'::regtype,'pg_catalog.text'::regtype,'pg_catalog.varchar'::regtype)
          or pg_catalog.has_column_privilege(writer.oid,c.oid,a.attnum,'UPDATE')<>(a.attnum in (1,3,4))
          or pg_catalog.has_column_privilege(writer.oid,c.oid,a.attnum,'UPDATE WITH GRANT OPTION')))
      and (select count(*)=2 and count(distinct a.attnum)=2
          and bool_and(p.grantee=writer.oid and p.grantor=c.relowner and p.privilege_type='UPDATE' and not p.is_grantable)
        from pg_catalog.pg_attribute a cross join lateral pg_catalog.aclexplode(a.attacl) p
        where a.attrelid=c.oid and a.attnum in (3,4))
      and not pg_catalog.has_table_privilege(writer.oid,c.oid,'UPDATE,DELETE,TRUNCATE,TRIGGER')
      and writer.rolcanlogin and not writer.rolsuper and not writer.rolinherit
      and not writer.rolbypassrls and not writer.rolcreaterole and not writer.rolcreatedb and not writer.rolreplication
      and not exists (select from pg_catalog.pg_auth_members m where writer.oid in (m.member,m.roleid))
      as ready
    from pg_catalog.pg_class c join pg_catalog.pg_roles owner_role on owner_role.oid=c.relowner
    cross join pg_catalog.pg_roles writer
    where c.oid=pg_catalog.to_regclass('public.system_group')
      and owner_role.rolname=${maintenance} and writer.rolname=${admin}`);
  return result?.ready === true;
}
