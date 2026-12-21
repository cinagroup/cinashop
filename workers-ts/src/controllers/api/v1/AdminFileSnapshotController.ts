import { asc } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { systemFile } from '@/models/schema';
import { loadAdminAuthorityReadActor } from '@/services/admin/AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { adminReadSnapshot } from '@/services/admin/AdminReadSnapshot';
import { ApiErrorCode, AuthException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

const grant = 'file_history.view';
const limit = 20000;
const unavailable = () => new ServiceUnavailableException('历史文件校验快照不完整或超出读取范围');

// Return project paths from the imported PHP inventory only. A filename is
// never interpreted as a local path, a bucket key or an external URL.
function relativeName(raw: string) {
  const path = raw.replaceAll('\\','/');
  if (path.startsWith('//') || /[\p{Cc}\p{Cf}<>?#%]/u.test(path)) return null;
  const parts = path.replace(/^(?:[A-Za-z]:)?\//u, '').split('/');
  if (parts.some(part => !part || part.startsWith('.') || part.includes(':') || part !== part.trim())) return null;
  const first = parts.findIndex(part => ['app','route','crmeb','extend','public','vendor','thinkphp'].includes(part));
  if (first < 0 || first === parts.length - 1) return null;
  const name = parts.slice(first).join('/');
  if (!/^[a-zA-Z0-9_@/-][a-zA-Z0-9_@./-]*\.(?:php|js|css|html|vue|ts)$/iu.test(name)
    || /(?:^|\/)(?:uploads?|runtime|storage|cache|logs?|backups?|private|secrets?|credentials?|config|database|env|keys?)(?:[./_-]|$)/iu.test(name))
    return null;
  return name;
}

export async function list(c: Context<AppHonoEnv>) {
  if (c.req.url.includes('?') || ['x-store-id','x-supplier-id','x-merchant-id','x-tenant-id','x-admin-id']
    .some(name => c.req.raw.headers.has(name))) throw new ValidateException('文件校验列表不接受参数');
  const actor = { id:c.get('adminId') ?? 0, authVersion:c.get('socketAuthVersion') ?? '',
    expiresAt:c.get('socketTokenExp') ?? 0 };
  const data = await adminReadSnapshot(c.get('container'), async ({ db }) => {
    const live = await loadAdminAuthorityReadActor(db, actor, grant);
    if (live.divisionId !== 0 || (live.level !== 0 && (!live.keys.has(grant) || !live.keys.has('system.view'))))
      throw new AuthException('无权查看历史文件校验记录', ApiErrorCode.ERR_AUTH);
    const rows = await db.select({id:systemFile.id,filename:systemFile.filename,cthash:systemFile.cthash,
      atime:systemFile.atime,mtime:systemFile.mtime,ctime:systemFile.ctime})
      .from(systemFile).orderBy(asc(systemFile.id)).limit(limit+1);
    if (rows.length > limit) throw unavailable();
    const time = (value: string) => {
      const text = value.trimEnd();
      if (text && !/^[0-9]{1,12}$/u.test(text)) throw unavailable();
      return text || null;
    };
    let hidden = 0;
    const list = rows.map(row => {
      if (row.id <= 0) throw unavailable();
      const filename = relativeName(row.filename);
      if (!filename) {
        hidden++;
        return {id:row.id,redacted:true,filename:null,cthash:null,atime:null,mtime:null,ctime:null};
      }
      const hash = row.cthash.trimEnd();
      if (hash && !/^[a-f0-9]{32}$/iu.test(hash)) throw unavailable();
      return {id:row.id,redacted:false,filename,cthash:hash || null,
        atime:time(row.atime),mtime:time(row.mtime),ctime:time(row.ctime)};
    });
    await assertAdminLegacyProductReadDeadline(db,actor);
    return { list, count:list.length, hidden, source:'php_snapshot', live_scan:false };
  });
  return jsonOk(c,data);
}
