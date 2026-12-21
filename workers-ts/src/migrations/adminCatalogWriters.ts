import { sql } from 'drizzle-orm';
import type { DbClient } from '../lib/di';
import { pricingIdentifier } from './checkoutPricingLockCatalog';

export const ADMIN_GROUP_METADATA_WRITER = 'admin-group-metadata-writer-v1';

export const ADMIN_OUT_NAME_WRITER = 'admin-out-interface-name-writer-v1';
export const ADMIN_CATALOG_WRITERS = 'admin-group-metadata-and-out-interface-name-writers-v1';
export const ADMIN_OUT_CATALOG_WRITER = 'admin-out-interface-catalog-writer-v1';
export const ADMIN_GROUP_AND_OUT_CATALOG_WRITERS = 'admin-group-metadata-and-out-interface-catalog-writers-v1';
export type AdminCatalogWriter = typeof ADMIN_GROUP_METADATA_WRITER | typeof ADMIN_OUT_NAME_WRITER | typeof ADMIN_CATALOG_WRITERS
  | typeof ADMIN_OUT_CATALOG_WRITER | typeof ADMIN_GROUP_AND_OUT_CATALOG_WRITERS;
export const OUT_CATALOG_UPDATE_COLUMNS = Object.freeze(['name','describe','request_params','return_params',
  'request_example','return_example','error_code','is_del'] as const);

// Independent profiles require exact column grants. Only system_group
// already permits UPDATE(id) for locking. Never accept table UPDATE.
async function inspectCatalogWriter(db: Pick<DbClient,'execute'>, admin: string, maintenance: string,
  table: 'system_group' | 'out_interface', catalog = false) {
  const group = table === 'system_group';
  const shape = group ? sql`array['id:integer','cate_id:integer','name:character varying(50)','info:character varying(256)',
    'config_name:character varying(50)','fields:text']`
    : sql`array['id:integer','pid:integer','type:smallint','name:character varying(255)','describe:text',
      'method:character varying(255)','url:character varying(255)','request_params:text','return_params:text',
      'request_example:text','return_example:text','error_code:text','is_del:smallint']`;
  const count = group ? 2 : catalog ? OUT_CATALOG_UPDATE_COLUMNS.length : 1;
  const grants = group ? sql`a.attnum in (3,4)` : catalog ? sql`a.attnum in (4,5,8,9,10,11,12,13)` : sql`a.attnum=4`;
  const effective = group ? sql`a.attnum in (1,3,4)` : grants;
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
      and ${group ? sql`exists (select from pg_catalog.pg_index i where i.indrelid=c.oid and i.indisunique and i.indisvalid
        and i.indisready and i.indimmediate and i.indpred is null and i.indkey::text='5')` : sql`true`}
      and (select array_agg(a.attname::text || ':' || pg_catalog.format_type(a.atttypid,a.atttypmod) order by a.attnum)
        from pg_catalog.pg_attribute a where a.attrelid=c.oid and a.attnum>0)
        = ${shape}
      and not exists (select from pg_catalog.pg_attribute a where a.attrelid=c.oid and a.attnum>0
        and (a.attisdropped or a.attgenerated<>'' or a.attnotnull<>${group ? sql`(a.attnum<>6)` : sql`(a.attnum in (1,2,3,4,6,7,13))`}
          or a.atttypid not in ('pg_catalog.int4'::regtype,'pg_catalog.int2'::regtype,'pg_catalog.text'::regtype,'pg_catalog.varchar'::regtype)
          or pg_catalog.has_column_privilege(writer.oid,c.oid,a.attnum,'UPDATE')<>(${effective})
          or pg_catalog.has_column_privilege(writer.oid,c.oid,a.attnum,'UPDATE WITH GRANT OPTION')))
      and (select count(*)=${count} and count(distinct a.attnum)=${count}
          and bool_and(p.grantee=writer.oid and p.grantor=c.relowner and p.privilege_type='UPDATE' and not p.is_grantable)
        from pg_catalog.pg_attribute a cross join lateral pg_catalog.aclexplode(a.attacl) p
        where a.attrelid=c.oid and (${grants}))
      and ${catalog ? sql`(
        (select count(*)=1 and bool_and(p.grantee=writer.oid and p.grantor=c.relowner and not p.is_grantable)
          from pg_catalog.aclexplode(c.relacl) p where p.privilege_type='INSERT' and p.grantee<>c.relowner)
        and exists (
          select from pg_catalog.pg_class s join pg_catalog.pg_attrdef d on d.adrelid=c.oid and d.adnum=1
          where s.oid=pg_catalog.pg_get_serial_sequence('public.out_interface','id')::regclass
            and s.relkind='S' and s.relpersistence='p' and s.relowner=c.relowner and s.relnamespace=c.relnamespace
            and pg_catalog.pg_get_expr(d.adbin,d.adrelid)=pg_catalog.format('nextval(%L::regclass)',s.oid::regclass::text)
            and (select count(*)=1 and bool_and(p.grantee=writer.oid and p.grantor=s.relowner
              and p.privilege_type='USAGE' and not p.is_grantable)
              from pg_catalog.aclexplode(s.relacl) p where p.grantee<>s.relowner)
        )
      )` : group ? sql`true` : sql`not pg_catalog.has_table_privilege(writer.oid,c.oid,'INSERT')`}
      and not pg_catalog.has_table_privilege(writer.oid,c.oid,'UPDATE,DELETE,TRUNCATE,TRIGGER')
      and writer.rolcanlogin and not writer.rolsuper and not writer.rolinherit
      and not writer.rolbypassrls and not writer.rolcreaterole and not writer.rolcreatedb and not writer.rolreplication
      and not exists (select from pg_catalog.pg_auth_members m where writer.oid in (m.member,m.roleid))
      as ready
    from pg_catalog.pg_class c join pg_catalog.pg_roles owner_role on owner_role.oid=c.relowner
    cross join pg_catalog.pg_roles writer
    where c.oid=pg_catalog.to_regclass(${'public.' + table})
      and owner_role.rolname=${maintenance} and writer.rolname=${admin}`);
  return result?.ready === true;
}

export function inspectGroupMetadataWriter(db: Pick<DbClient,'execute'>, admin: string, maintenance: string) {
  return inspectCatalogWriter(db, admin, maintenance, 'system_group');
}

export function inspectOutNameWriter(db: Pick<DbClient,'execute'>, admin: string, maintenance: string) {
  return inspectCatalogWriter(db, admin, maintenance, 'out_interface');
}

export function inspectOutCatalogWriter(db: Pick<DbClient,'execute'>, admin: string, maintenance: string) {
  return inspectCatalogWriter(db, admin, maintenance, 'out_interface', true);
}
