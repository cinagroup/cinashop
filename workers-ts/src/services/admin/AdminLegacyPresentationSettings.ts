import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { systemConfig } from '@/models/schema';
import { legacyConfigEnabledWithPresence } from '@/services/activity/ShortVideoService';
import { legacyMidThumbnailVariant } from '@/services/content/DiyHomeCompatibilityService';
import { readPcBaseImageReferences, renderPcBaseImages } from '@/services/pc/PcBaseAssetPolicy';
import { parseConfigInteger } from '@/utils/config';
import { ApiErrorCode, AuthException, ServiceUnavailableException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { parseLevelActivationJson } from './AdminLevelActivationInput';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

const dimensions = ['thumb_big_width', 'thumb_big_height', 'thumb_mid_width', 'thumb_mid_height',
  'thumb_small_width', 'thumb_small_height'] as const;
type Domain = 'pc' | 'thumbnails';

// The URL is never used as a database key. Select only this domain's fixed
// public presentation fields, retaining the platform sort/id winner.
async function winners(db: DbClient, domain: Domain) {
  const keys = domain === 'pc' ? ['pc_logo'] : ['image_thumb_status', ...dimensions];
  const rows = await db.select({ key: systemConfig.menuName,
    value: sql<string | null>`case when octet_length(${systemConfig.value}) <= 8192 then ${systemConfig.value} end`,
  }).from(systemConfig).where(and(eq(systemConfig.isStore, 0), inArray(systemConfig.menuName, keys)))
    .orderBy(desc(systemConfig.sort), desc(systemConfig.id)).limit(129);
  if (rows.length > 128) throw new ServiceUnavailableException('图片配置历史超过读取容量');
  const result: Record<string, { exists: boolean; value: string }> = {};
  for (const row of rows) {
    if (Object.hasOwn(result, row.key)) continue;
    if (row.value === null) throw new ServiceUnavailableException('图片配置超出读取范围');
    result[row.key] = { exists: true, value: row.value };
  }
  return result;
}

function read<T>(container: Container, actor: AdminAuthorityActor, domain: Domain,
  project: (db: DbClient, rows: Awaited<ReturnType<typeof winners>>) => Promise<T>) {
  return adminReadSnapshot(container, async ({ db }) => {
    const live = await loadAdminAuthorityReadActor(db, actor, domain === 'pc' ? 'pc_base.view' : 'config.view');
    if (live.divisionId !== 0 || (domain === 'thumbnails' && live.level !== 0 && !hasAdminPermission(live.keys, 'attachment.view')))
      throw new AuthException('无权查看平台图片配置', ApiErrorCode.ERR_AUTH);
    const data = await project(db, await winners(db, domain));
    await assertAdminLegacyProductReadDeadline(db, actor);
    return data;
  }).catch(adminAuthorityWriteError);
}

export function thumbnails(container: Container, actor: AdminAuthorityActor) {
  return read(container, actor, 'thumbnails', async (_, settings) => {
    const sizes = Object.fromEntries(dimensions.map(key => {
      const value = parseConfigInteger(settings[key]?.value, 0);
      return [key, value > 0 && value <= 2147483647 ? value : null];
    }));
    return { image_thumb_status: Number(legacyConfigEnabledWithPresence(settings.image_thumb_status, false)),
      ...sizes, effective_mid: legacyMidThumbnailVariant(settings) };
  });
}

export async function pcLogo(container: Container, actor: AdminAuthorityActor, appKey: string) {
  const references = await read(container, actor, 'pc', async (db, rows) => {
    let value: unknown = '';
    if (rows.pc_logo) {
      try { value = parseLevelActivationJson(rows.pc_logo.value); }
      catch { return ['']; }
    }
    // Old signed or external query-bearing URLs are not stable logo values.
    if (typeof value !== 'string' || /[?#]/u.test(value)) return [''];
    return readPcBaseImageReferences(db, [value]);
  });
  const [pc_logo] = await renderPcBaseImages(appKey, references);
  return { pc_logo };
}
