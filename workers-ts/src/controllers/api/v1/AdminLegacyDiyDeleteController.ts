import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import type { DbClient } from '@/lib/di';
import { pageLink, systemDise as page } from '@/models/schema';
import { recordLegacyMutation } from '@/services/admin/AdminLegacyMutationLog';
import { loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx, type AdminAuthorityLiveActor } from '@/services/admin/AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { parseLevelActivationJson } from '@/services/admin/AdminLevelActivationInput';
import { hasAdminPermission } from '@/services/admin/AdminPermissionService';
import { lockDiseCatalogForMutation, themeDeadlines, themeHash } from '@/services/content/ThemeReadService';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { adminDiseDeletionProtectionReason } from './AdminCrudController';

const grant = 'diy_delete.manage';
const audit = { type: 'diy_delete', method: 'DELETE', path: '/adminapi/diy/del/:id', page: '删除DIY模板' };
const conflict = () => new HttpApiException('页面已变化，请重新读取', 409, 409);
const referenced = () => new HttpApiException('页面仍有引用或无法核对引用，请先检查装修和链接配置', 409, 409);
function platform(live: AdminAuthorityLiveActor) {
  if (live.divisionId !== 0 || (live.level !== 0 && !hasAdminPermission(live.keys, 'dise.manage')))
    throw new AuthException('无权删除平台装修页面', ApiErrorCode.ERR_AUTH);
}

// Both the original special-page link and the current detail page take id.
// Inspect encoded links too, without resolving or visiting any URL.
function linksTo(text: string, id: number) {
  let value = text;
  for (let pass = 0; pass < 3; pass++) {
    if (/(?:^|\/)pages\/(?:diy\/detail|annex\/special\/index)(?:[?#]|$)/iu.test(value)
      && new RegExp('[?&]id=' + id + '(?![0-9])', 'iu').test(value)) return true;
    if (!value.includes('%')) break;
    value = value.replace(/%([0-9a-f]{2})/giu, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  }
  return false;
}

function usesPage(value: unknown, id: number): boolean {
  if (typeof value === 'string') return linksTo(value, id);
  if (!value || typeof value !== 'object') return false;
  // The saved tabNav item keeps microPage.id even when a category is selected.
  if (Object.hasOwn(value, 'microPage')) {
    const item = (value as { microPage: unknown }).microPage;
    if (item && typeof item === 'object' && 'id' in item && (item.id === id || item.id === String(id))) return true;
  }
  return Object.values(value).some(child => usesPage(child, id));
}

// Both tables are locked before the inventory check. Bound the complete scan
// before materializing imported documents in the Worker.
async function checkReferences(tx: DbClient, id: number) {
  const others = and(eq(page.isDel, 0), ne(page.id, id));
  const [size] = await tx.select({
    bounded: sql<boolean>`count(*) <= 2048 AND coalesce(sum(octet_length(${page.value})),0) <= 4000000`,
  }).from(page).where(others);
  if (size?.bounded !== true) throw referenced();
  const rows = await tx.select({ value: page.value }).from(page).where(others);
  for (const { value } of rows) {
    if (!value) continue;
    if (!/^\s*(?:\[|\{|")/u.test(value)) {
      if (linksTo(value, id)) throw referenced();
      continue;
    }
    let doc: unknown;
    try { doc = parseLevelActivationJson(value); } catch { throw referenced(); }
    if (usesPage(doc, id)) throw referenced();
  }
  const links = await tx.select({ url: pageLink.url, param: pageLink.param, example: pageLink.example }).from(pageLink).limit(2049);
  if (links.length > 2048 || links.some(row => linksTo(row.url, id) || linksTo(row.example, id)
    || linksTo(row.url + (row.url.includes('?') ? '&' : '?') + row.param, id))) throw referenced();
}

const fields = {
  id: page.id, status: page.status, type: page.type, isDiy: page.isDiy, templateName: page.templateName,
  version: page.version, updateTime: page.updateTime, deleted: page.isDel,
  retained: sql<string>`encode(sha256(convert_to((to_jsonb(${page})-'version'-'update_time'-'is_del')::text,'UTF8')),'hex')`,
};

async function removeDraft(tx: DbClient, adminId: number, id: number, expected: string) {
  await themeDeadlines(tx);
  await lockDiseCatalogForMutation(tx);
  await tx.execute(sql`LOCK TABLE ${pageLink} IN SHARE MODE NOWAIT`);
  const ordinary = and(eq(page.id, id), eq(page.status, 0), eq(page.isDiy, 1), inArray(page.type, [1, 2]), eq(page.templateName, ''));
  const [row] = await tx.select(fields).from(page).where(ordinary).for('update');
  if (!row || adminDiseDeletionProtectionReason(row) || row.deleted !== 0)
    throw new NotFoundException('没有可删除的普通页面');
  if (row.version !== expected) throw conflict();
  const now = Math.floor(Date.now() / 1000), updateTime = Math.max(now, row.updateTime + 1);
  if (updateTime > 2147483647) throw conflict();
  await checkReferences(tx, id);
  const version = crypto.randomUUID();
  const [updated] = await tx.update(page).set({ isDel: 1, version, updateTime })
    .where(and(ordinary, eq(page.isDel, 0), eq(page.version, expected))).returning({ id: page.id });
  if (updated?.id !== id) throw conflict();
  await recordLegacyMutation(tx, { ...audit, adminId,
    action: JSON.stringify({ id, version, previous: await themeHash(['diy-delete', adminId, id, expected]) }) });
  const [saved] = await tx.select(fields).from(page).where(ordinary);
  if (!saved || saved.deleted !== 1 || saved.version !== version || saved.updateTime !== updateTime
    || saved.retained !== row.retained) throw conflict();
  await checkReferences(tx, id);
}

export async function remove(c: Context<AppHonoEnv>) {
  const { headers, body } = c.req.raw;
  const match = /^"([A-Za-z0-9_-]{1,255})"$/u.exec(headers.get('if-match') ?? '');
  if (!match || body !== null || !['0', null].includes(headers.get('content-length'))
    || ['transfer-encoding', 'content-encoding', 'x-store-id', 'x-supplier-id', 'x-merchant-id', 'x-tenant-id'].some(key => headers.has(key)))
    throw new ValidateException('删除页面需要原版本且不能携带正文或租户参数');
  const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
  await withAdminAuthorityWriteTx(c.get('container'), actor, grant, async (tx, live) => {
    platform(live);
    await removeDraft(tx, live.id, Number(c.req.param('id')), match[1]);
    platform(await loadAdminAuthorityLiveActor(tx, actor, grant));
    await assertAdminLegacyProductReadDeadline(tx, actor);
  });
  return jsonOk(c, null, '删除成功');
}
