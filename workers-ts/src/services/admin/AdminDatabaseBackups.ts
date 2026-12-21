import type { Env } from '@/env';
import { ServiceUnavailableException } from '@/utils/errors';

// An independent private archive binding. Never enumerate the assets bucket,
// request object bodies or accept a caller-provided prefix or continuation.
type BackupEnv = Env & { DATABASE_BACKUPS?: Pick<R2Bucket, 'list'>; ROUTINE_SOURCE_PACKAGES?: Pick<R2Bucket, 'list'> };
const prefix = 'database-backups/';
const pageSize = 500;
const maxRows = 5000;
const unavailable = () => new ServiceUnavailableException('数据库备份目录不可用，请稍后重试');

function record({ key, size, uploaded }: R2Object) {
  if (typeof key !== 'string' || !key.startsWith(prefix) || !Number.isSafeInteger(size) || size < 0
    || !(uploaded instanceof Date) || !Number.isSafeInteger(uploaded.getTime()) || uploaded.getTime() < 1000) throw unavailable();
  const name = key.slice(prefix.length);
  // Publish only timestamp-named archives, including numbered SQL volumes.
  const match = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})(?:-[1-9]\d{0,5})?\.(sql(?:\.gz)?|dump|backup)$/u.exec(name);
  if (!match) throw unavailable();
  const stamp = match.slice(1,4).join('-') + 'T' + match.slice(4,7).join(':') + '.000Z';
  if (!Number.isFinite(Date.parse(stamp)) || new Date(stamp).toISOString() !== stamp) throw unavailable();
  return { name, size, uploaded_at: Math.floor(uploaded.getTime() / 1000) };
}

export async function databaseBackupFiles(env: BackupEnv, reserveName?:string) {
  const bucket = env.DATABASE_BACKUPS;
  if (!bucket || bucket === env.ASSETS_BUCKET || bucket === env.ROUTINE_SOURCE_PACKAGES || typeof bucket.list !== 'function') throw unavailable();
  const files = new Map<string, ReturnType<typeof record>>();
  const names = new Set<string>();
  const seen = new Set<string>();
  const deadline = Date.now() + 10000;
  let cursor: string | undefined;
  try {
    for (let page = 0; page < 32; page++) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw unavailable();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const result: R2Objects = await Promise.race([
        bucket.list({ prefix, limit: pageSize, include:['customMetadata'], ...(cursor ? { cursor } : {}) }),
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(unavailable()), remaining); }),
      ]).finally(() => clearTimeout(timer));
      if (!Array.isArray(result.objects) || result.objects.length > pageSize || typeof result.truncated !== 'boolean'
        || result.delimitedPrefixes?.length || names.size + result.objects.length > maxRows) throw unavailable();
      for (const object of result.objects) {
        const row = record(object);
        if (names.has(row.name)) throw unavailable();
        names.add(row.name);
        if (row.size === 0) {
          const marker = object.customMetadata?.erased;
          if (typeof marker !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(marker)
            || Object.keys(object.customMetadata ?? {}).length !== 1) throw unavailable();
          continue;
        }
        if (object.customMetadata?.erased !== undefined) throw unavailable();
        files.set(row.name, row);
      }
      if (!result.truncated) {
        if (reserveName && (names.has(reserveName) || names.size>=maxRows)) throw unavailable();
        const list = [...files.values()].sort((a,b) => b.uploaded_at - a.uploaded_at || a.name.localeCompare(b.name, 'en'));
        return { count: list.length, list };
      }
      cursor = result.cursor;
      if (typeof cursor !== 'string' || !cursor || cursor.length > 4096 || seen.has(cursor)) throw unavailable();
      seen.add(cursor);
    }
  } catch { throw unavailable(); }
  throw unavailable();
}
