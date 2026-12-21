import { sql } from 'drizzle-orm';
import type { DbClient } from '../lib/di';
import { pricingIdentifier } from './checkoutPricingLockCatalog';

export const ADMIN_WORK_CHAT_DELETE = 'admin-work-chat-template-delete-v1';

// Reuse this fence before each DELETE. A preflight relation count alone
// cannot protect against a concurrent import inserting a delivery link.
export const chatTemplateFence = sql`exists (
  select from pg_catalog.pg_constraint k
  where k.conrelid='public.work_group_msg_relation'::regclass
    and k.confrelid='public.work_group_template'::regclass
    and k.contype='f' and k.convalidated and not k.condeferrable
    and k.conkey=array[1]::smallint[] and k.confkey=array[1]::smallint[]
    and k.confdeltype='r' and k.confupdtype='r'
    and (select count(*)=4 and bool_and(t.tgenabled='O' and t.tgisinternal)
         from pg_catalog.pg_trigger t where t.tgconstraint=k.oid)
) and current_setting('session_replication_role')='origin'
  and not exists (select from pg_catalog.pg_constraint k
    where k.confrelid='public.work_group_template'::regclass and k.contype='f'
    and k.confdeltype not in ('r','a'))
  and not exists (select from pg_catalog.pg_trigger t
    where t.tgrelid='public.work_group_template'::regclass and not t.tgisinternal)`;

// Validate only the optional DELETE delta. The enclosing audit still compares
// every effective table/column privilege and the actual runtime login.
export async function inspectAdminWorkChatDelete(db: Pick<DbClient, 'execute'>, admin: string, maintenance: string) {
  pricingIdentifier(admin);
  pricingIdentifier(maintenance);
  if (admin === maintenance) throw Error('Separate template writer and owner required');
  const [row] = await db.execute(sql`
    select ${chatTemplateFence} and c.relkind='r' and c.relpersistence='p' and not c.relispartition
      and not c.relrowsecurity and not c.relforcerowsecurity
      and not exists (select from pg_catalog.pg_inherits where inhrelid=c.oid or inhparent=c.oid)
      and not exists (select from pg_catalog.pg_rewrite where ev_class=c.oid)
      and exists (select from pg_catalog.pg_constraint where conrelid=c.oid and contype='p' and convalidated and conkey=array[1]::smallint[])
      and (select array_agg(a.attname::text || ':' || pg_catalog.format_type(a.atttypid,a.atttypmod) order by a.attnum)
        from pg_catalog.pg_attribute a where a.attrelid=c.oid and a.attnum>0)
        = array['id:integer','type:smallint','name:character varying(100)','userids:text','client_type:smallint',
          'where_time:character varying(100)','where_label:text','where_not_label:text','template_type:smallint',
          'send_time:integer','send_type:smallint','welcome_words:text','fail_external_userid:text',
          'fail_message:character varying(255)','create_time:integer','update_time:integer']
      and not exists (select from pg_catalog.pg_attribute a where a.attrelid=c.oid and a.attnum>0
        and (a.attisdropped or a.attacl is not null or a.attgenerated<>'' or a.attnotnull<>(a.attnum not in (4,7,8,12,13))))
      and (select count(*)=1 and bool_and(p.grantee=w.oid and p.grantor=c.relowner and not p.is_grantable)
        from pg_catalog.aclexplode(c.relacl) p where p.privilege_type='DELETE' and p.grantee<>c.relowner)
      and not pg_catalog.has_table_privilege(w.oid,c.oid,'INSERT,UPDATE,TRUNCATE,TRIGGER,REFERENCES')
      and w.rolcanlogin and not w.rolsuper and not w.rolinherit and not w.rolbypassrls
      and not w.rolcreaterole and not w.rolcreatedb and not w.rolreplication
      and not exists (select from pg_catalog.pg_auth_members m where w.oid in (m.member,m.roleid)) as ready
    from pg_catalog.pg_class c join pg_catalog.pg_roles owner_role on owner_role.oid=c.relowner
    cross join pg_catalog.pg_roles w
    where c.oid=pg_catalog.to_regclass('public.work_group_template')
      and owner_role.rolname=${maintenance} and w.rolname=${admin}`);
  return row?.ready === true;
}
