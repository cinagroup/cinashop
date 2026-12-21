import request, { getData } from '@/utils/request';

export type BackupFile = { name: string; size: number; uploaded_at: number };
const invalid = () => new Error('备份文件目录无效，请重新读取');

export async function databaseBackups(signal: AbortSignal): Promise<BackupFile[]> {
  const data = await getData<{count: number; list: BackupFile[]}>(
    request.get('/system/backup/file_list', { signal }));
  if (!Array.isArray(data?.list) || data.count !== data.list.length || data.count > 5000) throw invalid();
  const names = new Set<string>();
  return data.list.map(row => {
    if (typeof row?.name !== 'string' || !/^\d{8}-\d{6}(?:-[1-9]\d{0,5})?\.(sql(?:\.gz)?|dump|backup)$/u.test(row.name)
      || names.has(row.name) || !Number.isSafeInteger(row.size) || row.size <= 0
      || !Number.isSafeInteger(row.uploaded_at) || row.uploaded_at <= 0 || row.uploaded_at > 8640000000000) throw invalid();
    names.add(row.name);
    return { name: row.name, size: row.size, uploaded_at: row.uploaded_at };
  });
}
