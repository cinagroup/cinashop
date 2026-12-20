import { getTableName, is, sql } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';
import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import type { DbClient } from '@/lib/di';
import * as models from '@/models/schema';
import { loadAdminAuthorityReadActor } from '@/services/admin/AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { archiveConfirmation } from '../../../../../view/common/tableArchive';
import { archiveTable } from '@/services/admin/AdminTableArchive';
import { parseArchiveCommand,type Action } from '@/services/admin/AdminTableArchiveCodec';
import { maintainTable, type TableAction } from '@/services/admin/AdminTableMaintenance';
import { eraseBackup } from '@/services/admin/AdminBackupErase';
import { assertAdminConfirmation, assertConfirmedGet } from '@/middleware/private-confirmed-admin-get';
import { confirmErase, type BackupSelection, confirmBackup, validBackupSelection } from '../../../../../view/common/backupDownload';
import { downloadBackup } from '@/services/admin/AdminBackupDownload';
import { databaseBackupFiles } from '@/services/admin/AdminDatabaseBackups';
import { adminReadSnapshot } from '@/services/admin/AdminReadSnapshot';
import { ApiErrorCode, AuthException, NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<AppHonoEnv>;
const grant = 'database_catalog.view';
const tableNames = new Set(Object.values<unknown>(models).filter(value => is(value, PgTable)).map(t => getTableName(t)));
const absent = () => new NotFoundException('商城数据表不存在');
const invalid = () => new ValidateException('数据表查询参数无效');

// Only persistent application tables. Never execute a caller-supplied identifier,
// inspect business rows, or read server paths, comments or default expressions.
const relations = sql`FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND c.relkind IN ('r','p') AND c.relpersistence='p'
    AND NOT c.relispartition`;

async function authorized<T>(c: C, query: (db: DbClient) => Promise<T>, backup = false) {
  if (['x-store-id','x-supplier-id','x-tenant-id','x-merchant-id','x-admin-id'].some(h => c.req.raw.headers.has(h)))
    throw invalid();
  const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '',
    expiresAt: c.get('socketTokenExp') ?? 0 };
  return adminReadSnapshot(c.get('container'), async ({ db }) => {
    const live = await loadAdminAuthorityReadActor(db, actor, backup ? 'database_backups.view' : grant);
    if (live.divisionId !== 0 || (live.level !== 0 && (!live.keys.has(grant) || !live.keys.has('system.view')
      || (backup && !live.keys.has('database_backups.view')))))
      throw new AuthException('无权查看平台数据表结构', ApiErrorCode.ERR_AUTH);
    const data = await query(db);
    await assertAdminLegacyProductReadDeadline(db, actor);
    return data;
  });
}

async function read<T>(c: C, query: (db: DbClient) => Promise<T>) {
  return jsonOk(c, await authorized(c, query));
}

export async function files(c: C) {
  if (new URL(c.req.url).searchParams.size || ['x-http-method-override','x-method-override','x-original-method','x-http-method']
    .some(name => c.req.raw.headers.has(name))) throw invalid();
  // No database transaction stays open while R2 enumerates the archive.
  const check = () => authorized(c, async () => undefined, true);
  await check();
  const result = await databaseBackupFiles(c.env);
  await check();
  return jsonOk(c, result);
}

export function list(c: C) {
  if (new URL(c.req.url).searchParams.size) throw invalid();
  return read(c, async db => {
    const names = [...tableNames];
    if (!names.length) throw new ServiceUnavailableException('商城模型目录不可用');
    const rows = await db.execute<{ name: string; columns: number; rows_estimate: number | null }>(sql`
      SELECT c.relname::text AS name,
        (SELECT count(*)::integer FROM pg_catalog.pg_attribute a
          WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped) AS columns,
        CASE WHEN c.reltuples>=0 THEN c.reltuples::double precision END AS rows_estimate
      ${relations} AND c.relname::text IN (${sql.join(names.map(name => sql`${name}`), sql`,`)})
      ORDER BY c.relname COLLATE "C"`);
    if (!rows.length || rows.some(row => !tableNames.has(row.name) || row.columns < 1))
      throw new ServiceUnavailableException('商城数据表目录读取不完整');
    return { list: [...rows], count: rows.length };
  });
}

export function detail(c: C) {
  const params = new URL(c.req.url).searchParams, name = params.get('table');
  if (params.size !== 1 || !name || !/^[a-z_][a-z0-9_]{0,62}$/u.test(name)) throw invalid();
  return read(c, async db => {
    if (!tableNames.has(name)) throw absent();
    const rows = await db.execute<{ position: number; field: string; type: string; nullable: boolean;
      has_default: boolean; primary_key: boolean; identity: boolean; generated: boolean }>(sql`
      WITH target AS (SELECT c.oid ${relations} AND c.relname::text=${name})
      SELECT a.attnum::integer AS position, a.attname::text AS field,
        CASE WHEN t.typnamespace='pg_catalog'::regnamespace THEN pg_catalog.format_type(a.atttypid,a.atttypmod)
          ELSE 'user-defined' END AS type,
        NOT a.attnotnull AS nullable, a.atthasdef AND a.attgenerated='' AS has_default,
        EXISTS (SELECT 1 FROM pg_catalog.pg_constraint p WHERE p.conrelid=a.attrelid
          AND p.contype='p' AND a.attnum=ANY(p.conkey)) AS primary_key,
        a.attidentity<>'' AS identity, a.attgenerated<>'' AS generated
      FROM target JOIN pg_catalog.pg_attribute a ON a.attrelid=target.oid
        JOIN pg_catalog.pg_type t ON t.oid=a.atttypid
      WHERE a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum`);
    if (!rows.length) throw absent();
    return { table: name, list: [...rows], count: rows.length };
  });
}

export async function download(c:C) {
  c.header('Referrer-Policy','no-referrer');
  const url = new URL(c.req.url);
  const file = {name:url.searchParams.get('name') ?? '',size:Number(url.searchParams.get('size')),
    uploaded_at:Number(url.searchParams.get('uploaded_at'))};
  if (!validBackupSelection(file) || url.search !== '?name='+file.name+'&size='+file.size+'&uploaded_at='+file.uploaded_at
    || url.href.includes('#') || ['range','content-encoding','x-admin-id','x-supplier-id','x-merchant-id',
      'x-tenant-id','x-store-id','x-method-override','x-http-method-override','x-original-method','x-http-method']
      .some(key=>c.req.raw.headers.has(key))) throw new ValidateException('备份下载请求无效');
  assertConfirmedGet(c.req.raw,'X-Admin-Confirmed',()=>confirmBackup(file));
  const actor = {id:c.get('adminId') ?? 0,authVersion:c.get('socketAuthVersion') ?? '',expiresAt:c.get('socketTokenExp') ?? 0};
  const result = await downloadBackup(c.get('container'),actor,c.env,file);
  c.header('X-Content-Type-Options','nosniff');
  c.header('Content-Type','application/octet-stream');
  c.header('Content-Disposition','attachment; filename="'+file.name+(result.tableArchive?'.jwe"':'.age"'));
  c.header('X-Backup-SHA256',result.sha256);
  return c.body(result.bytes);
}

export async function erase(c:C) {
  const body = await legacyWriteBody(c.req.raw,512);
  const file = body as BackupSelection;
  if (Object.keys(body).length !== 3 || !validBackupSelection(file)
    || ['range','x-admin-id','x-supplier-id','x-merchant-id','x-tenant-id','x-store-id',
      'x-method-override','x-http-method-override','x-original-method','x-http-method']
      .some(key=>c.req.raw.headers.has(key))) throw new ValidateException('备份擦除请求无效');
  assertAdminConfirmation(c.req.raw,'X-Admin-Confirmed',confirmErase(file));
  const actor = {id:c.get('adminId') ?? 0,authVersion:c.get('socketAuthVersion') ?? '',expiresAt:c.get('socketTokenExp') ?? 0};
  return jsonOk(c,await eraseBackup(c.get('container'),actor,c.env,file));
}

async function maintenance(c:C,operation:TableAction) {
  const request=c.req.raw;
  if (['x-store-id','x-supplier-id','x-tenant-id','x-merchant-id','x-admin-id','x-http-method-override',
    'x-method-override','x-original-method','x-http-method'].some(h=>request.headers.has(h))) throw invalid();
  const body=await legacyWriteBody(request,512);
  const {table,approval_id}=body;
  if (Object.keys(body).length!==2 || typeof table!=='string' || !/^[a-z][a-z0-9_]{0,62}$/u.test(table)
    || !tableNames.has(table) || ['system_admin','system_role','system_log','system_menus','admin_authority_operation'].includes(table)
    || typeof approval_id!=='string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(approval_id))
    throw invalid();
  assertAdminConfirmation(request,'X-Admin-Confirmed','table-'+operation+':'+table+':'+approval_id);
  const actor={id:c.get('adminId')??0,authVersion:c.get('socketAuthVersion')??'',expiresAt:c.get('socketTokenExp')??0};
  return jsonOk(c,await maintainTable(c.get('container'),actor,operation,table,approval_id));
}
export const optimize=(c:C)=>maintenance(c,'optimize');
export const repair=(c:C)=>maintenance(c,'repair');

async function archive(c:C,action:Action) {
  const request=c.req.raw;
  if (['x-store-id','x-supplier-id','x-tenant-id','x-merchant-id','x-admin-id','x-http-method-override',
    'x-method-override','x-original-method','x-http-method'].some(h=>request.headers.has(h))) throw invalid();
  const input=parseArchiveCommand(await legacyWriteBody(request,512),action);
  if (!tableNames.has(input.table)) throw invalid();
  assertAdminConfirmation(request,'X-Admin-Confirmed',archiveConfirmation(action,input.table,input.name,input.approval_id,input.file));
  const actor={id:c.get('adminId')??0,authVersion:c.get('socketAuthVersion')??'',expiresAt:c.get('socketTokenExp')??0};
  return jsonOk(c,await archiveTable(c.get('container'),actor,c.env,action,input));
}
export const backup=(c:C)=>archive(c,'backup');
export const restore=(c:C)=>archive(c,'import');
