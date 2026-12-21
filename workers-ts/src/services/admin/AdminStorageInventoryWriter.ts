import { sql } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { INVENTORY_BODY } from '@/migrations/adminStorageInventory';
import { ServiceUnavailableException } from '@/utils/errors';

const unavailable=()=>new ServiceUnavailableException('云存储空间登记暂不可用');

// Keep the legacy, explicitly commissioned writer separate from the runtime
// role which has only SELECT and an optional, checked function grant.
export async function inventoryWriter(tx:DbClient) {
  const [role]=await tx.execute(sql`SELECT
    has_table_privilege('public.system_storage','UPDATE') AND has_table_privilege('public.system_storage','INSERT') AS direct,
    has_table_privilege('public.system_storage','DELETE,TRUNCATE,TRIGGER')
      OR has_any_column_privilege('public.system_storage','INSERT,UPDATE') AS writable`);
  if(role?.direct===true)return 'direct';
  if(role?.writable!==false)throw unavailable();
  const [row]=await tx.execute(sql`SELECT p.prosecdef AND p.proisstrict AND p.provolatile='v' AND NOT p.proleakproof
    AND p.proconfig=array['search_path=pg_catalog, pg_temp'] AND l.lanname='plpgsql' AND p.prosrc=${INVENTORY_BODY}
    AND p.prorettype='integer[]'::regtype AND NOT p.proretset AND p.pronargdefaults=0
    AND p.proargnames=array['p_kind','p_items','p_time'] AND p.prokind='f'
    AND n.nspowner=p.proowner AND NOT r.rolsuper AND NOT r.rolcanlogin AND NOT r.rolbypassrls
    AND NOT r.rolcreaterole AND NOT pg_has_role(current_user,p.proowner,'MEMBER')
    AND has_schema_privilege(n.oid,'USAGE') AND NOT has_schema_privilege(n.oid,'CREATE')
    AND has_function_privilege(p.oid,'EXECUTE')
    AND NOT EXISTS(SELECT FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl WHERE acl.grantee=0)
    AND NOT EXISTS(SELECT FROM aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) acl
      WHERE acl.privilege_type='CREATE' AND acl.grantee<>n.nspowner)
    AND has_table_privilege(p.proowner,'public.system_storage','UPDATE')
    AND has_table_privilege(p.proowner,'public.system_storage','INSERT')
    AND has_table_privilege(p.proowner,'public.system_storage','SELECT')
    AND NOT has_table_privilege(p.proowner,'public.system_storage','DELETE,TRUNCATE,TRIGGER')
    AND has_table_privilege(p.proowner,'public.system_attachment','SELECT')
    AND NOT has_table_privilege(p.proowner,'public.system_attachment','DELETE,TRUNCATE,TRIGGER')
    AND NOT has_any_column_privilege(p.proowner,'public.system_attachment','INSERT,UPDATE')
    AS ready FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    JOIN pg_roles r ON r.oid=p.proowner JOIN pg_language l ON l.oid=p.prolang
    WHERE p.oid=to_regprocedure('cinashop_inventory.append_v1(integer,jsonb,integer)')`);
  if(row?.ready!==true)throw unavailable();
  return 'routine';
}

export async function appendInventory(tx:DbClient,provider:number,items:{name:string;region:string}[],time:number){
  const rows=await tx.execute<{id:number}>(sql`SELECT unnest(cinashop_inventory.append_v1(
    ${provider}::integer,${JSON.stringify(items)}::jsonb,${time}::integer)) AS id`);
  if(rows.length!==items.length || rows.some(row=>!Number.isSafeInteger(row.id) || row.id<1)
    || new Set(rows.map(row=>row.id)).size!==items.length)throw unavailable();
  return rows;
}
