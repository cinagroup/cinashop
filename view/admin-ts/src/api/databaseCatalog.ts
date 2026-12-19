import request, { getData } from '@/utils/request';

export type DatabaseTable = { name: string; columns: number; rows_estimate: number | null };
export type DatabaseField = {
  position: number; field: string; type: string; nullable: boolean; primary_key: boolean;
  has_default: boolean; generated: boolean; identity: boolean;
};
type Directory<T> = { count: number; list: T[] };
const identifier = /^[a-z_][a-z0-9_]{0,62}$/u;
const invalid = () => new Error('数据表结构响应无效，请重新读取');

export async function databaseTables(signal: AbortSignal) {
  const data = await getData<Directory<DatabaseTable>>(request.get('/system/backup', { signal }));
  if (!Array.isArray(data?.list) || data.count !== data.list.length || !data.count ||
    new Set(data.list.map(row => row.name)).size !== data.count ||
    data.list.some(row => typeof row.name !== 'string' || !identifier.test(row.name) ||
      !Number.isSafeInteger(row.columns) || row.columns < 1 ||
      (row.rows_estimate !== null && (!Number.isFinite(row.rows_estimate) || row.rows_estimate < 0)))) throw invalid();
  return data.list;
}

export async function databaseFields(table: DatabaseTable, signal: AbortSignal) {
  if (!identifier.test(table.name)) throw invalid();
  const data = await getData<Directory<DatabaseField> & { table: string }>(
    request.get('/system/backup/read', { params: { table: table.name }, signal }));
  if (!Array.isArray(data?.list) || data.table !== table.name || data.count !== table.columns || data.list.length !== data.count ||
    new Set(data.list.map(row => row.field)).size !== data.count ||
    data.list.some((row, i) => !Number.isSafeInteger(row.position) || row.position <= (data.list[i-1]?.position ?? 0) ||
      typeof row.field !== 'string' || !row.field || typeof row.type !== 'string' || !row.type ||
      [row.primary_key, row.nullable, row.identity, row.has_default, row.generated].some(v => typeof v !== 'boolean'))) throw invalid();
  return data.list;
}
