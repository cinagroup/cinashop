import type { Container, DbClient } from '@/lib/di';
import { ApiErrorCode, AuthException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor, type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

/** A directory viewer does not automatically gain access to historical details. */
export function readWorkHistory<T>(container: Container, actor: AdminAuthorityActor, run: (db: DbClient, live: AdminAuthorityLiveActor) => Promise<T>) {
  return adminReadSnapshot(container, async ({ db }) => {
    const live = await loadAdminAuthorityReadActor(db, actor, 'work_history.view');
    if (live.divisionId !== 0) throw new AuthException('仅限平台管理员', ApiErrorCode.ERR_AUTH);
    if (live.level !== 0 && !hasAdminPermission(live.keys, 'enterprise_wechat.view'))
      throw new AuthException('缺少企业微信目录查看权限', ApiErrorCode.ERR_AUTH);
    const result = await run(db, live);
    await assertAdminLegacyProductReadDeadline(db, actor);
    return result;
  }).catch(adminAuthorityWriteError);
}

// Names are the local directory labels. Suppress link-like, structured,
// contact or opaque credential-shaped text rather than returning a preview.
export function historyLabel(value: string) {
  const text = value.trim();
  if (!/^[\p{L}\p{N} （）()、·_-]+$/u.test(text)) return '';
  const compact = text.normalize('NFKC').replace(/[ ()、·_-]/gu, '');
  if (/\p{N}{7,}|[A-Za-z0-9]{24,}|(?:secret|token|ticket|userid|chatid|configid|signature|corpid)/iu.test(compact)) return '';
  return text;
}

// Keep duplicates. Legacy channel CSV omits empty entries, template imports require a full list.
export function historyEntries(value: string | null, csv: 'strict' | 'skip-empty' = 'strict') {
  if (value === null) return null;
  const text = value.trim();
  if (!text) return 0;
  let list: unknown;
  if (text.startsWith('[')) {
    try { list = JSON.parse(text); } catch { return null; }
  } else {
    if (/[\[\]{}"]/u.test(text)) return null;
    const parts = text.split(',');
    list = csv === 'skip-empty' ? parts.filter(item => item.trim()) : parts;
  }
  if (!Array.isArray(list) || !list.every(item =>
    (typeof item === 'string' && item.trim() !== '') || (Number.isSafeInteger(item) && item > 0))) return null;
  return list.length;
}
