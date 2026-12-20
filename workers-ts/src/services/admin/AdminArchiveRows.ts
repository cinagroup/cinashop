import { eligible } from '../../../../view/common/tableArchive';
import { sql } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { HttpApiException, ServiceUnavailableException } from '@/utils/errors';

export type ArchiveRows={schema:string;rows:string;count:number};
export const stale=()=>new HttpApiException('备份审批、目标表或快照已变化，请重新核对',409,409);
export const unavailable=()=>new ServiceUnavailableException('无法核实表备份或恢复结果，请核对归档和审计记录');
export const maximumRows=10000,maximumBytes=4*1024*1024;


// Only an exact, server-approved model identifier reaches this function.
// PostgreSQL keeps the rows in composite text syntax. Numbers, NULL, embedded
// quotes and JSON never pass through the JavaScript numeric representation.
export async function captureRows(db:DbClient,table:string,restoring:boolean,grant:{database:string;oid:number}):Promise<ArchiveRows> {
  if (!eligible(table)) throw stale();
  const target=sql.identifier(table);
  await db.execute(sql`set local timezone='UTC'`);
  await db.execute(sql`set local datestyle='ISO, YMD'`);
  await db.execute(sql`set local bytea_output='hex'`);
  await db.execute(sql`set local extra_float_digits=3`);
  await db.execute(sql`set local row_security=off`);
  if (restoring) await db.execute(sql`lock table only public.${target} in access exclusive mode nowait`);
  else await db.execute(sql`lock table only public.${target} in access share mode nowait`);
  const [meta]=await db.execute(sql`
    select jsonb_build_object('database',current_database(),'oid',c.oid::bigint,'table',c.relname,
      'fields',jsonb_agg(jsonb_build_array(a.attnum,a.attname,a.atttypid::bigint,a.atttypmod,a.attnotnull,
        a.attidentity,a.attcollation::bigint,pg_get_expr(d.adbin,d.adrelid)) order by a.attnum),
      'constraints',(select jsonb_agg(pg_get_constraintdef(k.oid) order by k.oid) from pg_constraint k where k.conrelid=c.oid)
    )::text as shape
    from pg_class c join pg_attribute a on a.attrelid=c.oid and a.attnum>0
      left join pg_attrdef d on d.adrelid=c.oid and d.adnum=a.attnum
    where c.relnamespace='public'::regnamespace and c.relname=${table} and current_database()=${grant.database}
      and c.oid::bigint=${grant.oid} and c.relkind='r'
      and c.relpersistence='p' and not c.relispartition and not c.relrowsecurity and not c.relforcerowsecurity
      and not c.relhassubclass and not c.relhasrules and current_setting('session_replication_role')='origin'
      and not exists(select from pg_inherits where inhrelid=c.oid or inhparent=c.oid)
      and not exists(select from pg_trigger where tgrelid=c.oid and not tgisinternal)
      and not exists(select from pg_constraint where confrelid=c.oid and contype='f')
      and pg_total_relation_size(c.oid)<=16777216
    group by c.oid,c.relname having count(*) between 1 and 256 and
      bool_and(not a.attisdropped and a.attgenerated='' and a.atttypid in
        (16,17,20,21,23,25,114,700,701,1042,1043,1082,1083,1114,1184,1700,2950,3802))`);
  if (typeof meta?.shape!=='string' || meta.shape.length>32768) throw stale();
  const [stats]=await db.execute(sql`select count(*)::int n,
    coalesce(sum(octet_length(to_json(v)::text)+2),0)::bigint<=${maximumBytes} as fits
    from (select r::text v from only public.${target} r limit ${maximumRows+1}) b`);
  if (stats?.fits!==true || typeof stats.n!=='number' || stats.n>maximumRows) throw stale();
  const [result]=await db.execute(sql`select coalesce(json_agg(r::text order by r::text collate "C")::text,'[]') as rows
    from only public.${target} r`);
  if (typeof result?.rows!=='string' || new TextEncoder().encode(result.rows).length>maximumBytes) throw stale();
  return {schema:meta.shape,rows:result.rows,count:stats.n};
}

export async function replaceRows(tx:DbClient,table:string,target:ArchiveRows,rollback:ArchiveRows,
  grant:{database:string;oid:number}) {
  const live=await captureRows(tx,table,true,grant);
  if (target.schema!==live.schema || live.schema!==rollback.schema || live.rows!==rollback.rows
    || live.count!==rollback.count) throw stale();
  const name=sql.identifier(table);
  // Never execute archive text. Only PostgreSQL's input functions for the
  // verified built-in column types can decode the bound composite values.
  await tx.execute(sql`delete from only public.${name}`);
  await tx.execute(sql`insert into public.${name} overriding system value
    select (v::public.${name}).* from json_array_elements_text(${target.rows}::json) as items(v)`);
  await tx.execute(sql`set constraints all immediate`);
  // Do not rewind or advance sequences. Sequence changes survive rollback.
  const sequences=await tx.execute(sql`select s.relname as seq,a.attname as col,
      (s.relnamespace='public'::regnamespace and p.seqincrement=1 and not p.seqcycle and p.seqcache=1) as supported
    from pg_depend d join pg_class s on s.oid=d.objid and s.relkind='S'
    join pg_sequence p on p.seqrelid=s.oid
    join pg_attribute a on a.attrelid=d.refobjid and a.attnum=d.refobjsubid
    where d.classid='pg_class'::regclass and d.refclassid='pg_class'::regclass
      and d.refobjid::bigint=${grant.oid} and d.deptype in ('a','i')`);
  for (const {seq,col,supported} of sequences) {
    if (!supported || typeof seq!=='string' || typeof col!=='string'
      || ![seq,col].every(id=>/^[a-z][a-z0-9_]{0,62}$/u.test(id))) throw stale();
    const [state]=await tx.execute(sql`select not exists (select from only public.${name} r
      where r.${sql.identifier(col)}::numeric >= s.last_value::numeric + s.is_called::int) as safe
      from public.${sql.identifier(seq)} s`);
    if (state?.safe!==true) throw stale();
  }
  const saved=await captureRows(tx,table,true,grant);
  if (saved.schema!==target.schema || saved.count!==target.count || saved.rows!==target.rows) throw stale();
}
