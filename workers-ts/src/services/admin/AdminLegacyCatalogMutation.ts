import { sql } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';

type CatalogRoutine = {
  body:string;
  signature:string;
  args:string[];
  table:'public.system_timer'|'public.queue_list';
  column:'is_del'|'status'|'is_open'|'shelf_definition';
};

export async function catalogRoutineReady(tx: DbClient, routine: CatalogRoutine) {
  const definition=routine.column==='shelf_definition';
  const columns=definition?['name','title','cycle','update_execution_time','is_open']:[routine.column];
  const insert=definition?[...columns,'type','mark','add_time']:[];
  const allowed=(names:string[])=>sql.join(names.map(n=>sql`${n}`),sql`,`);
  const [proof]=await tx.execute(sql`SELECT p.prosecdef AND p.proisstrict AND p.provolatile='v' AND NOT p.proleakproof
    AND p.proconfig=array['search_path=pg_catalog, pg_temp'] AND l.lanname='plpgsql' AND p.prosrc=${routine.body}
    AND p.prorettype='boolean'::regtype AND p.proargnames=array[${sql.join(routine.args.map(name=>sql`${name}`), sql`,`)}]::text[] AND NOT p.proretset
    AND n.nspowner=p.proowner AND NOT r.rolsuper AND NOT r.rolcanlogin AND NOT r.rolbypassrls
    AND NOT pg_has_role(current_user,p.proowner,'MEMBER') AND NOT has_schema_privilege(n.oid,'CREATE')
    AND has_function_privilege(p.oid,'EXECUTE')
    AND NOT EXISTS(SELECT FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl WHERE acl.grantee=0)
    AND NOT has_table_privilege(${routine.table}::text,'INSERT,DELETE,UPDATE,TRUNCATE,TRIGGER')
    AND NOT has_any_column_privilege(${routine.table}::text,'INSERT,UPDATE')
    AND (SELECT count(*) FROM pg_attribute a WHERE a.attrelid=${routine.table}::regclass AND attnum>0 AND NOT attisdropped
      AND a.attname IN (${allowed(columns)}) AND has_column_privilege(p.proowner,a.attrelid,a.attnum,'UPDATE'))=${columns.length}
    ${definition?sql`AND (SELECT count(*) FROM pg_attribute a WHERE a.attrelid='public.system_timer'::regclass
      AND attnum>0 AND NOT attisdropped AND a.attname IN (${allowed(insert)})
      AND has_column_privilege(p.proowner,a.attrelid,a.attnum,'INSERT'))=${insert.length}
      AND NOT EXISTS(SELECT FROM pg_attribute a WHERE a.attrelid='public.system_timer'::regclass AND a.attnum>0
        AND NOT a.attisdropped AND a.attname NOT IN (${allowed(insert)}) AND has_column_privilege(p.proowner,a.attrelid,a.attnum,'INSERT'))
      AND NOT EXISTS(SELECT FROM pg_attribute a WHERE a.attrelid='cinashop_shelf_timer.binding'::regclass
        AND a.attnum>0 AND NOT a.attisdropped AND (has_column_privilege(p.proowner,a.attrelid,a.attnum,'INSERT')
          OR has_column_privilege(p.proowner,a.attrelid,a.attnum,'UPDATE')<>(a.attname IN ('timer','changed_ms'))))
      AND NOT has_table_privilege(p.proowner,'cinashop_shelf_timer.binding','DELETE,TRUNCATE,TRIGGER')
      AND NOT pg_has_role(p.proowner,(SELECT nspowner FROM pg_namespace WHERE nspname='cinashop_shelf_timer'),'MEMBER')`:sql``}
    AND NOT has_table_privilege(p.proowner,${routine.table}::text,'INSERT,DELETE,UPDATE,TRUNCATE,TRIGGER')
    AND NOT EXISTS(SELECT FROM pg_attribute a WHERE attrelid=${routine.table}::text::regclass AND attnum>0
      AND NOT attisdropped AND attname NOT IN (${allowed(columns)}) AND has_column_privilege(p.proowner,a.attrelid,a.attnum,'UPDATE'))
    AS ready FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    JOIN pg_roles r ON r.oid=p.proowner JOIN pg_language l ON l.oid=p.prolang
    WHERE p.oid=to_regprocedure(${routine.signature})`);
  return proof?.ready===true;
}

export async function catalogReceipt(tx: DbClient, id: number, key: string,
  event: {type:string;path:string;page:string;action:string;method?:'GET'|'POST'}, conflict:()=>Error) {
  const rows=await tx.execute(sql`select admin_id,action,path,page,method,store_id,merchant_id from public.system_log
    where type=${event.type} and left(action,36)=${key} limit 2`);
  const [log]=rows;
  if(!log) return false;
  if(rows.length!==1 || log.admin_id!==id || log.action!==event.action || log.path!==event.path || log.page!==event.page
    || log.method!==(event.method??'GET') || log.store_id!==0 || log.merchant_id!==0) throw conflict();
  return true;
}
