import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { systemDise as page } from '@/models/schema';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor } from '@/services/admin/AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { hasAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminReadSnapshot } from '@/services/admin/AdminReadSnapshot';
import { normalizeDiseTemplateName } from '@/services/content/ThemeReadService';
import { readRoutineCredentialsInTx } from '@/services/wechat/RoutineRuntimeConfig';
import { WechatMiniProgramCodeService } from '@/services/wechat/WechatMiniProgramCodeService';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { assertPublishableDiyLayout } from './AdminLegacyDiyHomeController';

const grant = 'diy_preview.manage';
const unavailable = () => new ServiceUnavailableException('装修页小程序预览码暂不可用');

export async function preview(c: Context<AppHonoEnv>) {
  c.header('Referrer-Policy', 'no-referrer');
  if (c.req.raw.method !== 'GET') throw new ValidateException('仅支持 GET');
  if (new URL(c.req.url).search || ['purpose', 'sec-purpose', 'x-purpose', 'x-moz', 'x-http-method-override',
    'x-method-override', 'x-http-method'].some(key => c.req.raw.headers.has(key)))
    throw new ValidateException('请直接请求指定页面的预览码');

  const id = Number(c.req.param('id'));
  const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
  const container = c.get('container');
  const inspect = () => adminReadSnapshot(container, async ({ db }) => {
    const live = await loadAdminAuthorityReadActor(db, actor, grant);
    if (live.divisionId !== 0 || (live.level !== 0 && (!live.keys.has(grant) || !hasAdminPermission(live.keys, 'dise.manage'))))
      throw new AuthException('无权生成平台装修页预览码', ApiErrorCode.ERR_AUTH);
    // A missing public ID can fall back to the default home. Never issue a code for that fallback.
    const [row] = await db.select({
      revision: sql<string>`xmin::text`, template: page.templateName,
      value: sql<string | null>`CASE WHEN octet_length(${page.value}) <= 2000000 THEN ${page.value} END`,
    }).from(page).where(and(eq(page.id, id), eq(page.isDel, 0), eq(page.isDiy, 1), eq(page.isShow, 1),
      inArray(page.type, [1, 2]), inArray(page.status, [0, 1]))).limit(1);
    if (!row || !['', 'default'].includes(normalizeDiseTemplateName(row.template)))
      throw new NotFoundException('装修页面不存在或不可预览');
    assertPublishableDiyLayout(row.value);
    const credentials = await readRoutineCredentialsInTx(db, c.env).catch(() => { throw unavailable(); });
    await assertAdminLegacyProductReadDeadline(db, actor);
    return { revision: row.revision, stamp: credentials.stamp };
  }).catch(adminAuthorityWriteError);

  const before = await inspect();
  // No database transaction across token acquisition, cache I/O or the provider call.
  const url = await new WechatMiniProgramCodeService(container, c.env)
    .createDiyPreviewDataUrl(id, before.stamp).catch(() => { throw unavailable(); });
  const after = await inspect();
  if (after.revision !== before.revision || after.stamp !== before.stamp)
    throw new HttpApiException('页面或小程序配置已变化，请重新预览', 409, 409);
  return jsonOk(c, { id, url });
}
