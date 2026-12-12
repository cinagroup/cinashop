import { sql } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { createContainerFromDb, withTx } from '@/lib/di';
import { assertAdminAuthoritySession, loadAdminAuthorityReadActor } from '@/services/admin/AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { AdminPermissionService } from '@/services/admin/AdminPermissionService';
import { loadAdminProfileActor } from '@/services/admin/AdminProfileService';
import { ErpCapabilityService } from '@/services/system/ErpCapabilityService';
import { SystemConfigService } from '@/services/system/SystemConfigService';
import { PublicBrandingService } from '@/services/system/PublicBrandingService';
import { ApiErrorCode, AuthException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

async function header(c: C, kind: 'menus' | 'logo' | 'erp' | 'copyright') {
  const url = new URL(c.req.url);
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
      await assertAdminLegacyProductReadDeadline(tx, actor);
      return null;
    }
    const live = await loadAdminProfileActor(tx, actor);
    if (!Number.isInteger(live.level) || live.level < 0 || live.level > 9)
      throw new AuthException('管理员身份已变化', ApiErrorCode.ERR_BANNED);
    const permissions = new AdminPermissionService(createContainerFromDb(tx));
    const rows = kind === 'menus' ? permissions.buildMenus(await permissions.resolveAdminPermissionKeys(live)) : null;
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return rows;
  });
  if (result !== null) return jsonOk(c, result);
  // Public asset signing and the usual branding cache fill happen outside the
  // Admin transaction, using the ordinary application's configuration reader.
  const container = c.get('applicationContainer') ?? c.get('container');
  if (kind === 'erp' || kind === 'copyright') {
    const data = kind === 'erp'
      ? await new ErpCapabilityService(container, c.env).getCapability()
      : await new SystemConfigService(container, c.env).getMany(['copyright_context', 'copyright_image', 'image_site_url']);
    assertAdminAuthoritySession(actor);
    return jsonOk(c, data);
  }
  const branding = await new PublicBrandingService(container, c.env).siteConfig(url.origin);
  assertAdminAuthoritySession(actor);
  return jsonOk(c, { logo: branding.site_logo, logo_square: branding.site_logo_square });
}

export const menus = (c: C) => header(c, 'menus');
export const logo = (c: C) => header(c, 'logo');

export const erp = (c: C) => header(c, 'erp');
export const copyright = (c: C) => header(c, 'copyright');
