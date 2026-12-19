import { sql } from 'drizzle-orm';
import type { DbClient } from '../lib/di';
import { pricingIdentifier } from './checkoutPricingLockCatalog';

export const ADMIN_TEMPLATE_DELETE = 'admin-local-notification-template-delete-v1';

// Validate only the optional DELETE delta. The enclosing audit still compares
// every effective table/column privilege and the actual runtime login.
export async function inspectAdminTemplateDelete(db: Pick<DbClient, 'execute'>, admin: string, maintenance: string) {
  pricingIdentifier(admin);
  pricingIdentifier(maintenance);
  if (admin === maintenance) throw Error('Separate template writer and owner required');
  const [row] = await db.execute(sql`
    select c.relkind='r' and c.relpersistence='p' and not c.relispartition
      and not c.relrowsecurity and not c.relforcerowsecurity
      and not exists (select from pg_catalog.pg_inherits where inhrelid=c.oid or inhparent=c.oid)
      and not exists (select from pg_catalog.pg_rewrite where ev_class=c.oid)
      and not exists (select from pg_catalog.pg_trigger where tgrelid=c.oid and not tgisinternal)
      and not exists (select from pg_catalog.pg_constraint where confrelid=c.oid and contype='f' and confdeltype not in ('r','a'))
      and exists (select from pg_catalog.pg_constraint where conrelid=c.oid and contype='p' and convalidated and conkey=array[1]::smallint[])
      and (select array_agg(a.attname::text || ':' || pg_catalog.format_type(a.atttypid,a.atttypmod) order by a.attnum)
        from pg_catalog.pg_attribute a where a.attrelid=c.oid and a.attnum>0)
        = array['id:integer','title:character varying(128)','content:text','type:character varying(32)',
          'mark:character varying(128)','status:smallint','add_time:integer','notification_id:character varying(255)',
          'legacy_type:smallint','kid:character varying(255)','example:character varying(300)','tempid:character varying(100)']
      and not exists (select from pg_catalog.pg_attribute a where a.attrelid=c.oid and a.attnum>0
        and (a.attisdropped or a.attgenerated<>'' or a.attnotnull<>(a.attnum<>3)))
      and (select count(*)=1 and bool_and(p.grantee=w.oid and p.grantor=c.relowner and not p.is_grantable)
        from pg_catalog.aclexplode(c.relacl) p where p.privilege_type='DELETE' and p.grantee<>c.relowner)
      and not pg_catalog.has_table_privilege(w.oid,c.oid,'TRUNCATE,TRIGGER,REFERENCES')
      and w.rolcanlogin and not w.rolsuper and not w.rolinherit and not w.rolbypassrls
      and not w.rolcreaterole and not w.rolcreatedb and not w.rolreplication
      and not exists (select from pg_catalog.pg_auth_members m where w.oid in (m.member,m.roleid)) as ready
    from pg_catalog.pg_class c join pg_catalog.pg_roles owner_role on owner_role.oid=c.relowner
    cross join pg_catalog.pg_roles w
    where c.oid=pg_catalog.to_regclass('public.notification_template')
      and owner_role.rolname=${maintenance} and w.rolname=${admin}`);
  return row?.ready === true;
}
