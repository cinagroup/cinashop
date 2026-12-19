import request, { getData } from '@/utils/request';

export type FileRecord = { id: number; redacted: boolean; filename: string | null; cthash: string | null;
  atime: string | null; mtime: string | null; ctime: string | null };
type Snapshot = { list: FileRecord[]; count: number; hidden: number; source: 'php_snapshot'; live_scan: false };

function valid(row: FileRecord, prior: number) {
  if (!Number.isSafeInteger(row?.id) || row.id <= prior || row.id > 2147483647) return false;
  const times = [row.atime, row.mtime, row.ctime];
  if (row.redacted === true) return [row.filename, row.cthash, ...times].every(value => value === null);
  return row.redacted === false && typeof row.filename === 'string' && row.filename.length <= 255 &&
    /^(?:app|route|crmeb|extend|public|vendor|thinkphp)\/[a-zA-Z0-9_.@/-]+$/u.test(row.filename) &&
    !row.filename.includes('/.') && !row.filename.includes('//') &&
    (row.cthash === null || typeof row.cthash === 'string' && /^[0-9a-f]{32}$/iu.test(row.cthash)) &&
    times.every(value => value === null || typeof value === 'string' && /^\d{1,12}$/u.test(value));
}

export async function fileSnapshot(signal?: AbortSignal) {
  const data = await getData<Snapshot>(request.get('/system/file', { signal }));
  if (data?.source !== 'php_snapshot' || data.live_scan !== false || !Array.isArray(data.list)
    || data.list.length !== data.count || data.count > 20000
    || data.list.some((row,i) => !valid(row, data.list[i-1]?.id ?? 0))
    || data.list.filter(row => row.redacted).length !== data.hidden) throw Error('历史文件校验快照无效');
  return data;
}
