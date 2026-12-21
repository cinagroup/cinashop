import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor } from '@/services/admin/AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { hasAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminReadSnapshot } from '@/services/admin/AdminReadSnapshot';
import { readCopyrightSettings } from '@/services/system/CopyrightDisplay';
import { ApiErrorCode, AuthException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

// The archived SystemConfig/getVersion action is labelled 获取版权信息.
// Never derive installation, license or vendor account data from the route name.
export async function settings(c: Context<AppHonoEnv>) {
  c.header('Referrer-Policy', 'no-referrer');
  if (new URL(c.req.url).search || ['x-tenant-id', 'x-store-id', 'x-supplier-id', 'x-merchant-id', 'x-admin-id']
    .some(name => c.req.raw.headers.has(name))) throw new ValidateException('版权信息不接受附加参数');
  const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '',
    expiresAt: c.get('socketTokenExp') ?? 0 };
  const result = await adminReadSnapshot(c.get('container'), async ({ db }) => {
    const live = await loadAdminAuthorityReadActor(db, actor, 'copyright_settings.view');
    if (live.divisionId !== 0 || (live.level !== 0 && (!hasAdminPermission(live.keys, 'config.view')
      || !hasAdminPermission(live.keys, 'pc_base.view'))))
      throw new AuthException('无权查看版权设置', ApiErrorCode.ERR_AUTH);
    const data = await readCopyrightSettings(db);
    await assertAdminLegacyProductReadDeadline(db, actor);
    return data;
  }).catch(adminAuthorityWriteError);
  return jsonOk(c, result);
}
