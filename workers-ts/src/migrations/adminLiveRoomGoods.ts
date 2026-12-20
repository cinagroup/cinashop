import { sql } from 'drizzle-orm';
import type { DbClient } from '../lib/di';
import { pricingIdentifier } from './checkoutPricingLockCatalog';

export const ADMIN_LIVE_ROOM_GOODS = 'admin-live-room-goods-insert-v1';

// The existing Admin profile can detach goods on room deletion. The optional
// insert grant is specific to the two-column relation, never to the goods table.
export async function inspectAdminLiveRoomGoods(db: Pick<DbClient,'execute'>, admin: string, owner: string) {
  pricingIdentifier(admin);
  pricingIdentifier(owner);
  if (admin === owner) throw Error('Separate room goods writer and maintenance owner required');
  const [row] = await db.execute(sql`
    select c.relkind='r' and c.relpersistence='p' and not c.relispartition
      and not c.relrowsecurity and not c.relforcerowsecurity
      and not exists (select from pg_catalog.pg_inherits where inhrelid=c.oid or inhparent=c.oid)
      and not exists (select from pg_catalog.pg_rewrite where ev_class=c.oid)
      and not exists (select from pg_catalog.pg_trigger where tgrelid=c.oid)
      and not exists (select from pg_catalog.pg_constraint where conrelid=c.oid and contype in ('f','p','u','x'))
      and (select array_agg(attname::text order by attnum) from pg_catalog.pg_attribute
        where attrelid=c.oid and attnum>0)=array['live_room_id','live_goods_id']
      and not exists (select from pg_catalog.pg_attribute a where a.attrelid=c.oid and a.attnum>0
        and (a.attisdropped or a.attgenerated<>'' or a.attidentity<>'' or not a.attnotnull
          or a.atttypid<>'int4'::regtype or a.attacl is not null))
      and (select count(*)=1 and bool_and(p.grantee=w.oid and p.grantor=c.relowner and not p.is_grantable)
        from pg_catalog.aclexplode(c.relacl) p where p.privilege_type='INSERT' and p.grantee<>c.relowner)
      and pg_catalog.has_table_privilege(w.oid,c.oid,'SELECT')
      and pg_catalog.has_table_privilege(w.oid,c.oid,'DELETE')
      and not pg_catalog.has_table_privilege(w.oid,c.oid,'UPDATE,TRUNCATE,TRIGGER,REFERENCES')
      and w.rolcanlogin and not w.rolsuper and not w.rolinherit and not w.rolbypassrls
      and not w.rolcreaterole and not w.rolcreatedb and not w.rolreplication
      and not exists (select from pg_catalog.pg_auth_members m where w.oid in (m.member,m.roleid)) as ready
    from pg_catalog.pg_class c join pg_catalog.pg_roles owner_role on owner_role.oid=c.relowner
    cross join pg_catalog.pg_roles w
    where c.oid=pg_catalog.to_regclass('public.live_room_goods')
      and owner_role.rolname=${owner} and w.rolname=${admin}`);
  return row?.ready === true;
}
