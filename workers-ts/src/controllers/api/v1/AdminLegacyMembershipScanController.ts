import { and, desc, eq, sql } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { systemConfig } from '@/models/schema';
import { adminAuthorityWriteError, assertAdminAuthoritySession, loadAdminAuthorityReadActor } from '@/services/admin/AdminAuthorityWriteService';
import { adminReadSnapshot } from '@/services/admin/AdminReadSnapshot';
import { legacyShareDataImage } from '@/services/other/LegacyShareCodeProtocol';
import { safePcSiteUrl } from '@/services/pc/PcBaseRuntimeConfig';
import { createQrSvgDataUrl } from '@/services/user/MembershipScanService';
import { WechatMiniProgramCodeService } from '@/services/wechat/WechatMiniProgramCodeService';
import { normalizeConfigScalar } from '@/utils/config';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

// Activation navigation only. No user, card number, password, invitation,
// order, payment or recipient can be embedded in the returned codes.
export async function activation(c: C) {
  if (new URL(c.req.url).search) throw new ValidateException('会员激活入口不接受参数');
  const actor = {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  };
  const container = c.get('container');
  const site = await adminReadSnapshot(container, async ({ db }) => {
    await loadAdminAuthorityReadActor(db, actor, 'paid_membership.view');
    // Do not fall through to a lower priority value when the winner is bad.
    const [row] = await db.select({ value: sql<string | null>`case when octet_length(${systemConfig.value}) <= 4096
      then ${systemConfig.value} end` }).from(systemConfig)
      .where(and(eq(systemConfig.isStore, 0), eq(systemConfig.menuName, 'site_url')))
      .orderBy(desc(systemConfig.sort), desc(systemConfig.id)).limit(1);
    return safePcSiteUrl(normalizeConfigScalar(row?.value ?? undefined));
  }).catch(adminAuthorityWriteError);
  if (!site || !/^https?:\/\//iu.test(site) || /[?#]/u.test(site)) throw new ValidateException('请核对站点地址');
  const base = new URL(site);
  base.pathname = base.pathname.replace(/\/+$/u, '') + '/pages/annex/vip_active/index';
  const wechat_url = base.toString();
  const wechat_img = createQrSvgDataUrl(wechat_url);
  assertAdminAuthoritySession(actor);
  if (c.req.method === 'HEAD') return c.body(null);

  // Provider/cache I/O must not run while holding the catalog transaction.
  let routine = '', routine_status: 'ready' | 'not_configured' | 'unavailable' = 'not_configured';
  try {
    const image = await new WechatMiniProgramCodeService(container, c.env).createMembershipActivationDataUrl();
    if (image !== null) {
      legacyShareDataImage(image);
      routine = image;
      routine_status = 'ready';
    }
  } catch {
    // The public H5 code is independent of mini-program readiness.
    routine_status = 'unavailable';
  }
  assertAdminAuthoritySession(actor);
  return jsonOk(c, { wechat_url, wechat_img, routine, routine_status });
}
