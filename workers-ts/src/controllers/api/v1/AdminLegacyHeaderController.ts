import { sql } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { createContainerFromDb, withTx } from '@/lib/di';
import { assertAdminAuthoritySession, loadAdminAuthorityReadActor, parseAdminAuthorityRoleIds } from '@/services/admin/AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { loadAdminLegacyRoleReferenceHistory } from '@/services/admin/AdminLegacyRoleDeletionProof';
import { readAdminPendingCounts, type AdminPendingCounts } from '@/services/admin/AdminNewPushService';
import { AdminPermissionService } from '@/services/admin/AdminPermissionService';
import { loadAdminProfileActor } from '@/services/admin/AdminProfileService';
import { ErpCapabilityService } from '@/services/system/ErpCapabilityService';
import { readCopyrightDisplay } from '@/services/system/CopyrightDisplay';
import { PublicBrandingService } from '@/services/system/PublicBrandingService';
import { ApiErrorCode, AuthException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

// Same counters and destinations as the Admin todo bell. The legacy inbox
// envelope has no event ID and reading it does not acknowledge any event.
function pendingNotices(counts: AdminPendingCounts) {
  const groups = [
    [counts.ordernum, '待发货订单', '/order'],
    [counts.inventory, '库存预警', '/product'],
    [counts.commentnum, '待回复评价', '/reply'],
    [counts.reflectnum, '待审核提现', '/finance/extract?status=0'],
  ] as const;
  return groups.flatMap(([count, label, url]) => count === 0 ? [] : [{
    title: `${label}（${count}）`, type: 'bulb', url, icon: 'md-bulb', iconColor: '#87d068', read: 0, time: 0,
  }]);
}

async function header(c: C, kind: 'menus' | 'search' | 'notices' | 'logo' | 'erp' | 'copyright') {
  const url = new URL(c.req.url);
  const listing = kind === 'search' || kind === 'notices';
  if ((listing || kind === 'copyright') && ['x-tenant-id', 'x-supplier-id', 'x-store-id', 'x-merchant-id', 'x-admin-id'].some(k => c.req.raw.headers.has(k)))
    throw new ValidateException('管理导航不能指定其他身份');
  if (url.search) throw new ValidateException('管理导航不接受筛选或目标账号');
  const actor = {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  };
  const result = await withTx(c.get('container'), async tx => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
    await tx.execute(sql`SET LOCAL statement_timeout = '5s'`);
    await tx.execute(sql`SET LOCAL lock_timeout = '2s'`);
    if (kind === 'erp' || kind === 'copyright') {
      await loadAdminAuthorityReadActor(tx, actor, 'config.view');
      const display = kind === 'copyright' ? await readCopyrightDisplay(tx) : null;
      await assertAdminLegacyProductReadDeadline(tx, actor);
      return display;
    }
    const live = await loadAdminProfileActor(tx, actor);
    if (!Number.isInteger(live.level) || live.level < 0 || live.level > 9)
      throw new AuthException('管理员身份已变化', ApiErrorCode.ERR_BANNED);
    const permissions = new AdminPermissionService(createContainerFromDb(tx));
    if (listing) {
      if (live.divisionId !== 0) throw new AuthException('仅限平台管理员', ApiErrorCode.ERR_AUTH);
      await loadAdminLegacyRoleReferenceHistory(tx, parseAdminAuthorityRoleIds(live.roles), live.level);
    }
    const keys = kind === 'logo' ? null : await permissions.resolveAdminPermissionKeys(live);
    const rows = keys === null ? null
      : kind === 'notices' ? pendingNotices(await readAdminPendingCounts(tx, keys))
      : kind === 'search' ? permissions.buildSearchMenus(keys)
      : permissions.buildMenus(keys);
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return rows;
  });
  if (result !== null) {
    if (kind === 'copyright') assertAdminAuthoritySession(actor);
    return jsonOk(c, result);
  }
  // Public asset signing and the usual branding cache fill happen outside the
  // Admin transaction, using the ordinary application's configuration reader.
  const container = c.get('applicationContainer') ?? c.get('container');
  if (kind === 'erp') {
    const data = await new ErpCapabilityService(container, c.env).getCapability();
    assertAdminAuthoritySession(actor);
    return jsonOk(c, data);
  }
  const branding = await new PublicBrandingService(container, c.env).siteConfig(url.origin);
  assertAdminAuthoritySession(actor);
  return jsonOk(c, { logo: branding.site_logo, logo_square: branding.site_logo_square });
}

export const menus = (c: C) => header(c, 'menus');
export const searchMenus = (c: C) => header(c, 'search');
export const notices = (c: C) => header(c, 'notices');
export const logo = (c: C) => header(c, 'logo');

export const erp = (c: C) => header(c, 'erp');
export const copyright = (c: C) => header(c, 'copyright');
