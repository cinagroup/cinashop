import { and, eq } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import type { DbClient } from '@/lib/di';
import { privateConfirmedAdminGet } from '@/middleware/private-confirmed-admin-get';
import { systemDise as page } from '@/models/schema';
import type { AdminAuthorityLiveActor } from '@/services/admin/AdminAuthorityWriteService';
import { checkedLayout, ordinary, readOrdinaryPage } from '@/services/admin/AdminDiyLayout';
import { mutateDiyLayout } from '@/services/admin/AdminDiyLayoutMutation';
import { hasAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { normalizeAdminDiseJson } from './AdminCrudController';

type C = Context<AppHonoEnv>;
type Mode = 'set_default_data' | 'recovery';
const conflict = () => new HttpApiException('页面或默认数据不可用，请重新核对', 409, 409);
function confirmation(mode: Mode) {
  return privateConfirmedAdminGet('X-Admin-Confirmed', (c, url) => {
    const id = c.req.param('id');
    if (!id || !/^[1-9]\d{0,9}$/u.test(id) || Number(id) > 2147483647
      || url.pathname !== '/adminapi/diy/' + mode + '/' + id || /[?#]/u.test(c.req.url))
      throw new ValidateException('请指定普通装修页编号');
    return 'diy:' + mode + ':' + id;
  });
}
export const confirmSet = confirmation('set_default_data');
export const confirmRecovery = confirmation('recovery');

function platform(live: AdminAuthorityLiveActor) {
  if (live.divisionId !== 0 || (live.level !== 0 && (!hasAdminPermission(live.keys, 'dise.manage')
    || !hasAdminPermission(live.keys, 'diy_save.manage'))))
    throw new AuthException('无权操作平台装修页默认数据', ApiErrorCode.ERR_AUTH);
}

// The legacy column stores a layout, not a backup of the whole row.
// Do not replace imported bytes with canonicalized or partially decoded JSON.
function layout(raw: string | null) {
  if (!raw) throw conflict();
  try {
    if (normalizeAdminDiseJson(raw) !== JSON.stringify(checkedLayout(raw))) throw conflict();
  } catch { throw conflict(); }
  return raw;
}

async function change(tx: DbClient, mode: Mode, id: number, expected: string) {
  const row = await readOrdinaryPage(tx, id);
  if (!row) throw new NotFoundException('没有可操作的普通页面');
  if (row.version !== expected || row.updateTime >= 2147483647) throw conflict();
  const value = layout(row.value);
  const backup = row.defaultValue ? layout(row.defaultValue) : null;
  if (mode === 'recovery' && (!backup || backup === row.content)) throw conflict();
  const patch = {
    ...(mode === 'recovery' ? { value: backup } : { defaultValue: value }),
    version: crypto.randomUUID(), updateTime: Math.max(row.updateTime + 1, Math.floor(Date.now() / 1000)),
  };
  const [written] = await tx.update(page).set(patch)
    .where(and(ordinary(id), eq(page.version, expected))).returning();
  const intended = { ...row, ...patch };
  if (!written || (Object.keys(row) as (keyof typeof row)[]).some(key => written[key] !== intended[key])) throw conflict();
  return written;
}

async function execute(c: C, mode: Mode) {
  const headers = c.req.raw.headers, key = headers.get('idempotency-key');
  const match = /^"([A-Za-z0-9_-]{1,255})"$/u.exec(headers.get('if-match') ?? '');
  if (!match || !key || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(key)
    || ['x-store-id', 'x-supplier-id', 'x-merchant-id', 'x-tenant-id', 'x-admin-revision', 'x-admin-operation-id']
      .some(name => headers.has(name))) throw new ValidateException('请提供原版本和操作请求号');
  const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
  const id = Number(c.req.param('id')), expected = match[1], restore = mode === 'recovery';
  const result = await mutateDiyLayout(c.get('container'), actor, {
    command: { id, mode, key, expected }, platform,
    grant: restore ? 'diy_restore.manage' : 'diy_default.manage',
    prefix: '/diy/defaults/',
    audit: { type: 'diy_defaults', method: 'GET', page: restore ? '还原Diy默认数据' : '设置Diy默认数据' },
    persist: tx => change(tx, mode, id, expected),
    references: row => layout(restore ? row.value : row.defaultValue),
  });
  return jsonOk(c, result, restore ? '已还原默认数据' : '已设置默认数据');
}
export const setDefault = (c: C) => execute(c, 'set_default_data');
export const recover = (c: C) => execute(c, 'recovery');
