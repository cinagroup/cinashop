import { sql } from 'drizzle-orm';
import type { DbClient } from '../lib/di';
import { pricingIdentifier } from './checkoutPricingLockCatalog';

export const ADMIN_LIVE_GOODS_INSERT='admin-live-goods-insert-v1';

// Verify the serial dependency and the only extra grant pair together. Never
// treat an arbitrary sequence owned by this table as the goods identifier.
export async function inspectAdminLiveGoodsInsert(db:Pick<DbClient,'execute'>,admin:string,owner:string) {
  pricingIdentifier(admin);
  pricingIdentifier(owner);
  if(admin===owner) throw Error('Separate live goods writer and owner required');
  const [row]=await db.execute(sql`
    select c.relkind='r' and c.relpersistence='p' and not c.relispartition
      and not c.relrowsecurity and not c.relforcerowsecurity
      and not exists (select from pg_catalog.pg_inherits where inhrelid=c.oid or inhparent=c.oid)
      and not exists (select from pg_catalog.pg_rewrite where ev_class=c.oid)
      and not exists (select from pg_catalog.pg_trigger where tgrelid=c.oid)
      and (select count(*)=1 and bool_and(contype='p' and conkey=array[1]::smallint[])
        from pg_catalog.pg_constraint where conrelid=c.oid and contype in ('p','u','f','x'))
      and (select array_agg(attname::text||':'||pg_catalog.format_type(atttypid,atttypmod) order by attnum)
        from pg_catalog.pg_attribute where attrelid=c.oid and attnum>0)=array[
          'id:integer','goods_id:integer','audit_id:integer','product_id:integer','name:character varying(30)',
          'cover_img:character varying(255)','url:character varying(255)','price_type:smallint',
          'cost_price:numeric(10,2)','price:numeric(10,2)','price2:numeric(10,2)','audit_status:smallint',
          'third_part_tag:smallint','sort:smallint','is_show:smallint','is_del:smallint','add_time:integer']
      and not exists(select from pg_catalog.pg_attribute where attrelid=c.oid and attnum>0 and
        (attisdropped or attgenerated<>'' or attidentity<>'' or not attnotnull or attacl is not null))
      and seq.relowner=c.relowner and seq.relkind='S' and seq.relpersistence='p'
      and seq.oid=pg_catalog.pg_get_serial_sequence('public.live_goods','id')::regclass
      and (select count(*)=1 and bool_and(objid=seq.oid and refobjsubid=1 and deptype='a')
        from pg_catalog.pg_depend where refobjid=c.oid and refclassid='pg_class'::regclass and classid='pg_class'::regclass
          and objid in(select oid from pg_catalog.pg_class where relkind='S'))
      and (select pg_catalog.pg_get_expr(adbin,adrelid) from pg_catalog.pg_attrdef where adrelid=c.oid and adnum=1)
        =pg_catalog.format('nextval(%L::regclass)',seq.oid::regclass::text)
      and (select count(*)=1 and bool_and(p.grantee=w.oid and p.grantor=c.relowner and not p.is_grantable)
        from pg_catalog.aclexplode(c.relacl) p where p.privilege_type='INSERT' and p.grantee<>c.relowner)
      and (select count(*)=1 and bool_and(p.grantee=w.oid and p.grantor=c.relowner and not p.is_grantable
        and p.privilege_type='USAGE') from pg_catalog.aclexplode(seq.relacl) p where p.grantee<>c.relowner)
      and pg_catalog.has_table_privilege(w.oid,c.oid,'SELECT') and pg_catalog.has_table_privilege(w.oid,c.oid,'UPDATE')
      and not pg_catalog.has_table_privilege(w.oid,c.oid,'DELETE,TRUNCATE,TRIGGER,REFERENCES')
      and w.rolcanlogin and not w.rolsuper and not w.rolinherit and not w.rolbypassrls
      and not w.rolcreaterole and not w.rolcreatedb and not w.rolreplication
      and not exists (select from pg_catalog.pg_auth_members m where w.oid in (m.member,m.roleid)) as ready
    from pg_catalog.pg_class c join pg_catalog.pg_roles o on o.oid=c.relowner
    cross join pg_catalog.pg_roles w cross join pg_catalog.pg_class seq
    where c.oid=pg_catalog.to_regclass('public.live_goods') and seq.oid=pg_catalog.to_regclass('public.live_goods_id_seq')
      and o.rolname=${owner} and w.rolname=${admin}`);
  return row?.ready===true;
}
