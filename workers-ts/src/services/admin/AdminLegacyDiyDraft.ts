import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import type { Container } from '@/lib/di';
import { systemDise as page } from '@/models/schema';
import { normalizeDiyPageColour } from '@/services/content/DiyPageAppearancePolicy';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';
import { parseLevelActivationJson } from './AdminLevelActivationInput';
import { adminReadSnapshot } from './AdminReadSnapshot';

const unsupported = () => new HttpApiException('页面包含不支持的内容或素材，请在专用编辑器核对', 409, 409);
type Check = (value: unknown) => boolean;
const exact = (fields: Record<string, Check>): Check => value => {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== Object.keys(fields).length) return false;
  return Object.entries(fields).every(([key, valid]) => Object.hasOwn(value, key) && valid((value as Record<string, unknown>)[key]));
};
const dimension = (value: unknown) => {
  const n = typeof value === 'number' || (typeof value === 'string' && /^(?:0|[1-9]\d{0,3})(?:\.\d{1,6})?$/u.test(value))
    ? Number(value) : NaN;
  return n >= 0 && n <= 4096;
};
const text = (value: unknown) => typeof value === 'string' && value.length <= 255
  && !/[<>/\\@?&#=%\p{Cc}\p{Cf}\p{Cs}]|(?:https?|data|javascript|file):|www\.|[0-9]{8}|[a-zA-Z0-9_-]{32}/iu.test(value);
const caption = (limit: number) => exact({ value: v => typeof v === 'string' && v.length <= limit && text(v) });
const length = exact({ val: dimension });
const tab = (max: number) => exact({ tabVal: v => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max });
const swatch = exact({ item: value => typeof value === 'string' && !!value && normalizeDiyPageColour(value) === value });
const colour = (size: number) => exact({ color: value => Array.isArray(value) && value.length === size && value.every(swatch) });
const fillet = exact({ type: v => v === 0 || v === 1, val: dimension,
  valList: v => Array.isArray(v) && v.length === 4 && v.every(length) });
const base = {
  timestamp: (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v > 0,
  isHide: (v: unknown) => typeof v === 'boolean', setUp: tab(1), topConfig: length, bottomConfig: length,
};

// Match complete shapes emitted by newPresentationBlock. Never hand a client
// a partial document that could erase unknown fields on the next save.
const blocks = [
  exact({ ...base, name: v => v === 'guide', cname: v => v === '辅助线', lineStyle: tab(2),
    lineColor: colour(1), lineBgColor: colour(1), lrEdge: length, mbConfig: length }),
  exact({ ...base, name: v => v === 'blankPage', cname: v => v === '辅助空白', fillet, bottomBgColor: colour(1),
    heightConfig: length, bgColor: colour(1), lrEdge: length }),
  exact({ ...base, name: v => v === 'titles', cname: v => v === '文本标题', fillet, bottomBgColor: colour(1),
    titleConfig: caption(10), titleConfigRight: caption(5), linkConfig: exact({ value: v => v === '' }),
    buttonConfig: tab(1), textPosition: tab(2), textStyle: tab(2), fontSize: length, buttonText: length,
    themeColor: colour(1), buttonColor: colour(1), titleColor: colour(2), prConfig: length, mbConfig: length }),
];

function components(raw: string | null): string {
  try {
    if (!raw) throw unsupported();
    const value = parseLevelActivationJson(raw);
    if (!Array.isArray(value) || value.length > 256 || !value.every(block => blocks.some(matches => matches(block)))
      || new Set(value.map(block => block.timestamp)).size !== value.length) throw unsupported();
    return raw;
  } catch { throw unsupported(); }
}

export async function diyDraft(container: Container, actor: AdminAuthorityActor, id: number) {
  return adminReadSnapshot(container, async ({ db }) => {
    const live = await loadAdminAuthorityReadActor(db, actor, 'diy_draft.view');
    if (live.divisionId !== 0 || (live.level !== 0 && !hasAdminPermission(live.keys, 'dise.manage')))
      throw new AuthException('无权读取平台装修草稿', ApiErrorCode.ERR_AUTH);
    // Scope in SQL, including disabled backgrounds and the separate content
    // column. Cover images and template defaults are outside this projection.
    const [row] = await db.select({
      id: page.id, name: page.name, title: page.title, type: page.type, status: page.status, is_diy: page.isDiy,
      template_name: page.templateName, is_show: page.isShow, version: page.version,
      is_bg_color: page.isBgColor, is_bg_pic: page.isBgPic, color_picker: page.colorPicker, bg_tab_val: page.bgTabVal,
      value: sql<string | null>`case when octet_length(${page.value}) <= 2000000 then ${page.value} end`,
      add_time: page.addTime, update_time: page.updateTime,
    }).from(page).where(and(eq(page.id, id), ne(page.id, 1), eq(page.isDel, 0), eq(page.status, 0), eq(page.isShow, 0),
      eq(page.isDiy, 1), eq(page.templateName, ''), inArray(page.type, [1, 2]), eq(page.content, ''),
      eq(page.isBgPic, 0), eq(page.bgPic, '')));
    if (!row) throw new NotFoundException('没有可读取的普通装修草稿');
    if (!row.name.trim() || new TextEncoder().encode(row.name).length > 255 || !text(row.name) || !text(row.title) || !/^[A-Za-z0-9_-]{1,255}$/u.test(row.version)
      || ![0, 1].includes(row.is_bg_color) || ![0, 1, 2].includes(row.bg_tab_val)) throw unsupported();
    try {
      if (normalizeDiyPageColour(row.color_picker) !== row.color_picker) throw unsupported();
    } catch { throw unsupported(); }
    const value = components(row.value);
    await assertAdminLegacyProductReadDeadline(db, actor);
    return { ...row, value, content: '', bg_pic: '' };
  }).catch(adminAuthorityWriteError);
}
