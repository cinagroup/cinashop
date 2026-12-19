import { and, eq, sql } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { systemUserLevel as level } from '@/models/schema';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor } from '@/services/admin/AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { levelId } from '@/services/admin/AdminLevelAuthorInput';
import { hasAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminReadSnapshot } from '@/services/admin/AdminReadSnapshot';
import { publicLevelImageReferences, renderLevelImageReferences } from '@/services/user/LevelAssetPolicy';
import { ApiErrorCode, AuthException, NotFoundException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

// A platform level definition, never a user's enrollment, distributor rank,
// unfiltered author row, or a synthetic task list.
export async function read(c: Context<AppHonoEnv>) {
  c.header('Referrer-Policy', 'no-referrer');
  if (new URL(c.req.url).search || ['x-tenant-id', 'x-store-id', 'x-supplier-id', 'x-merchant-id']
    .some(name => c.req.raw.headers.has(name))) throw new ValidateException('等级详情不接受其他参数');
  const id = levelId(c.req.param('id'));
  const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '',
    expiresAt: c.get('socketTokenExp') ?? 0 };
  const result = await adminReadSnapshot(c.get('container'), async ({ db }) => {
    const live = await loadAdminAuthorityReadActor(db, actor, 'level_detail.view');
    if (live.divisionId !== 0 || (live.level !== 0 && !hasAdminPermission(live.keys, 'level.view')))
      throw new AuthException('无权读取普通会员等级', ApiErrorCode.ERR_AUTH);
    const [row] = await db.select({ id: level.id, name: level.name, grade: level.grade, discount: level.discount,
      exp_num: level.expNum, icon: level.icon, image: level.image, color: level.color, is_show: level.isShow,
      explain: sql<string | null>`case when octet_length(coalesce(${level.explain}, '')) <= 65536
        then coalesce(${level.explain}, '') end` })
      .from(level).where(and(eq(level.id, id), eq(level.merId, 0), eq(level.isDel, 0)));
    if (!row) throw new NotFoundException('普通会员等级不存在');
    if (row.explain === null || ![0, 1].includes(row.is_show)) throw new ValidateException('普通会员等级数据异常');
    const [pictures] = await renderLevelImageReferences(c.env.APP_KEY, await publicLevelImageReferences(db, [row]));
    await assertAdminLegacyProductReadDeadline(db, actor);
    return { ...row, icon: pictures.icon, image: pictures.image };
  }).catch(adminAuthorityWriteError);
  return jsonOk(c, result);
}
