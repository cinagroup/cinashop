import { sql } from 'drizzle-orm';
import { createContainerFromDb, withTx, type Container } from '@/lib/di';
import { publicProductPictures } from '@/services/activity/ProductAssetPolicy';
import { readThemeSnapshot, themeDeadlines } from '@/services/content/ThemeReadService';
import {
  decodeUserCenterObject, flattenUserCenterGroup, legacyMenuType, projectUserCenterDesign, userCenterDesignCatalog,
} from '@/services/content/UserCenterDesignReadService';
import { normalizeConfigScalar } from '@/utils/config';
import { ValidateException } from '@/utils/errors';
import type { AdminAuthorityActor } from './AdminAuthorityWriteService';
import { fabImage, fabLink } from './AdminFabSettingsInput';
import { assertAdminLegacyProductReadDeadline, authorizeAdminLegacyProductRead } from './AdminLegacyProductReadAuthority';
import { isUserCenterDesignValue } from '../../../../view/common/userCenterDesign';

function invalid(message: string): never { throw new ValidateException(message); }

type GroupItem = { name: string; url: string; pic: string; type?: 1 | 2 };
function groupItem(raw: string | null, menu: boolean): GroupItem {
  const wrapped = decodeUserCenterObject(raw);
  if (!wrapped) invalid('个人中心组合数据异常');
  const row = flattenUserCenterGroup(wrapped);
  const name = row.name ?? row.title ?? '', url = row.url ?? '';
  const pic = Array.isArray(row.pic) && row.pic.length === 1 ? row.pic[0] : row.pic ?? '';
  if (typeof name !== 'string' || typeof url !== 'string' || typeof pic !== 'string')
    invalid('个人中心组合字段无效');
  if (!menu) return { name, url, pic };
  const type = legacyMenuType(row, []);
  if (!type) invalid('个人中心菜单类别异常');
  return { name, url, pic, type };
}

/** The member document and the two groups can legitimately disagree after
 * old imports. Preserve active group order and never leak wrapper metadata. */
export async function readLegacyMemberDesign(container: Container, actor: AdminAuthorityActor) {
  return withTx(container, async tx => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
    await themeDeadlines(tx);
    await authorizeAdminLegacyProductRead(tx, actor, 'user_center_design.view');
    const catalog = await userCenterDesignCatalog(tx);
    const { snapshot } = await projectUserCenterDesign(tx, catalog);
    const member = snapshot.value;
    if (!snapshot.editable || !member) invalid('个人中心模板或组合数据异常');
    const menus: GroupItem[] = [], banners: GroupItem[] = [];
    const groupNames = new Map(catalog.groups.map(group => [group.id, group.configName]));
    for (const row of catalog.data) {
      if (row.status !== 1) continue;
      const name = groupNames.get(row.gid);
      if (name === 'routine_my_menus') menus.push(groupItem(row.value, true));
      else if (name === 'routine_my_banner') banners.push(groupItem(row.value, false));
      else invalid('个人中心组合归属异常');
    }
    // Explicit lists may have prevented the normal group fallback. Apply
    // the very same field, per-list count and text limits to the other copy.
    const withSource = (item: GroupItem) => ({ ...item, sourceId: null });
    if (!isUserCenterDesignValue({
      ...member, poster: { ...member.poster, list: banners.map(withSource) },
      menu: { ...member.menu, list: menus.filter(item => item.type === 1).map(withSource) },
      merMenu: { ...member.merMenu, list: menus.filter(item => item.type === 2).map(withSource) },
    })) invalid('个人中心组合数据内容或数量无效');
    const avatar = normalizeConfigScalar(await createContainerFromDb(tx).systemConfigDao.getValue('h5_avatar'));
    const items = [...member.poster.list, ...member.menu.list, ...member.merMenu.list, ...menus, ...banners];
    const references = [...items.map(item => item.pic), avatar];
    for (const image of references) if (image) fabImage(image);
    // This historical merchant entry predates the /pages registry. Only its
    // literal address can be retained. The writer still binds it to sourceId.
    for (const item of items) if (item.url && item.url !== '/kefu/mobile_list') fabLink(item.url);
    const verified = await publicProductPictures(tx, references.map(image => ({ image, type: 0, relationId: 0 })));
    if (references.some((image, index) => image !== verified[index])) invalid('个人中心图片未获授权或已失效');
    const theme = await readThemeSnapshot(tx);
    if (!theme.configured && !theme.issues.includes('theme_missing')) invalid('个人中心主题配置异常');
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return {
      revision: snapshot.revision,
      data: { member, color_change: theme.status, routine_my_menus: menus, routine_my_banner: banners, h5_avatar: avatar },
    };
  });
}

// Mirror arrays are evidence of the same complete edit, never independently
// writable group rows. Accept only the public fields and optional matching sourceId.
function matches(value: unknown, items: (GroupItem & { sourceId: string | null })[]) {
  if (!Array.isArray(value) || value.length !== items.length) return false;
  return items.every((item, index) => {
    const row = value[index];
    if (!row || typeof row !== 'object' || Array.isArray(row)) return false;
    return Object.keys(row).every(key => Object.hasOwn(item, key))
      && Object.entries(item).every(([key, expected]) =>
        (key === 'sourceId' && !Object.hasOwn(row, key)) || row[key] === expected);
  });
}

export function memberDesignInput(input: Record<string, unknown>) {
  const member = input.member;
  if (Object.keys(input).length !== 3 || !isUserCenterDesignValue(member)
    || !matches(input.routine_my_banner, member.poster.list)
    || !matches(input.routine_my_menus, [...member.menu.list, ...member.merMenu.list]))
    invalid('个人中心模板、广告和菜单须完整且一致');
  return member;
}
