import { and, count, desc, eq, sql } from 'drizzle-orm';
import type { Container } from '@/lib/di';
import { systemGroup as group, systemGroupData as data } from '@/models/schema';
import { publicProductPictures, renderProductPictures } from '@/services/activity/ProductAssetPolicy';
import { legacyMenuType } from '@/services/content/UserCenterDesignReadService';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { parseLevelActivationJson } from './AdminLevelActivationInput';
import { fabImage, fabLink } from './AdminFabSettingsInput';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

// These are legacy groups, not the effective DIY, poster override or live seckill schedule.
const scopes = {
  order: { name: 'order_details_images', permission: 'order.view', keys: ['order_status', 'pic'] },
  poster: { name: 'routine_spread_banner', permission: 'distribution.view', keys: ['pic'] },
  seckill: { name: 'routine_seckill_time', permission: 'seckill_time.view', keys: ['time', 'continued'] },
  usermenu: { name: 'routine_my_menus', permission: 'user_center_design.view', keys: ['name', 'pic', 'url', 'type'] },
};
export type HistoryDomain = keyof typeof scopes;
const invalid = () => new ValidateException('组合数据查询参数无效');
const broken = () => new HttpApiException('历史组合数据或字段定义异常，请先核对', 409, 409);
function positive(raw: string) {
  if (!/^[1-9]\d{0,9}$/u.test(raw) || Number(raw) > 2147483647) throw invalid();
  return Number(raw);
}
function parse(raw: string | null): unknown {
  if (!raw) throw broken();
  try { return parseLevelActivationJson(raw); } catch { throw broken(); }
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw broken();
  return value as Record<string, unknown>;
}
function label(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || value.length > 64 || /[<>\p{Cc}\p{Cf}\p{Cs}]/u.test(value)) throw broken();
  return value.trim();
}
export function groupHistoryDefinition(raw: string | null, domain: HistoryDomain) {
  const fields = parse(raw), allowed = scopes[domain].keys;
  if (!Array.isArray(fields) || !fields.length || fields.length > allowed.length) throw broken();
  const fieldTypes = new Map<string, string>(), labels = new Map<string, string>();
  const columns = fields.map(item => {
    const { title: key, name, type, param } = object(item);
    if (typeof key !== 'string' || !allowed.includes(key) || fieldTypes.has(key) || typeof type !== 'string') throw broken();
    fieldTypes.set(key, type);
    if (key === 'pic') {
      if (type !== 'upload' && type !== 'uploads') throw broken();
      return { key, title: label(name), type: 'img', minWidth: 60 };
    }
    if (!['input', 'number', 'radio', 'select', 'inputNumber'].includes(type)) throw broken();
    if (key === 'order_status' && param) {
      if (typeof param !== 'string') throw broken();
      for (const line of param.split(/\r?\n/u).filter(Boolean)) {
        const pair = /^(-?\d{1,3})=>(.+)$/u.exec(line);
        if (!pair || labels.has(pair[1])) throw broken();
        labels.set(pair[1], label(pair[2]));
      }
    }
    return { key, title: label(name), minWidth: key === 'url' ? 200 : 100 };
  });
  if (allowed.some(key => key !== 'type' && !fieldTypes.has(key))) throw broken();
  return { columns, labels, fieldTypes };
}

function project(raw: string | null, domain: HistoryDomain, labels: Map<string, string>) {
  const item = object(parse(raw));
  const field = (key: string) => {
    const value = item[key];
    return value && typeof value === 'object' && !Array.isArray(value) ? object(value).value : value;
  };
  const number = (key: string, min: number, max: number) => {
    const value = field(key);
    if ((typeof value !== 'string' && typeof value !== 'number') || !/^-?\d{1,3}$/u.test(String(value))
      || Number(value) < min || Number(value) > max) throw broken();
    return Number(value);
  };
  if (domain === 'seckill') {
    const time = number('time', 0, 23), continued = number('continued', 1, 24);
    if (time + continued > 24) throw broken();
    return { values: { time, continued }, image: '' };
  }
  const pic = field('pic');
  const image = fabImage(Array.isArray(pic) && pic.length === 1 ? pic[0] : pic);
  if (domain === 'order') {
    const status = String(number('order_status', -999, 999));
    return { values: { order_status: `${labels.get(status) ?? ''}/${status}` }, image };
  }
  if (domain === 'usermenu') {
    // Match the older merchant entry accepted by AdminLegacyMemberDesignService.
    const target = field('url');
    const url = target === '/kefu/mobile_list' ? target : fabLink(target).value;
    const type = legacyMenuType({ url, type: field('type') }, []);
    if (!type) throw broken();
    return { values: { name: label(field('name')), url, type }, image };
  }
  return { values: {}, image };
}

export function readGroupHistory(container: Container, actor: AdminAuthorityActor, domain: HistoryDomain,
  header: boolean, params: URLSearchParams, appKey: string) {
  const scope = scopes[domain];
  const keys = header ? ['gid', 'config_name'] : ['gid', 'config_name', 'status', 'page', 'limit'];
  for (const key of params.keys()) if (!keys.includes(key) || params.getAll(key).length !== 1) throw invalid();
  const gid = params.has('gid') ? positive(params.get('gid')!) : undefined;
  const config = params.get('config_name');
  if ((!gid && !config) || (config !== null && config !== scope.name)) throw invalid();
  const page = positive(params.get('page') ?? '1'), limit = positive(params.get('limit') ?? '20');
  const offset = (page - 1) * limit, status = params.get('status') ?? '';
  if (limit > 100 || offset > 5000 || !['', '0', '1'].includes(status)) throw invalid();
  return adminReadSnapshot(container, async ({ db }) => {
    const live = await loadAdminAuthorityReadActor(db, actor, 'group_definition.view');
    if (live.divisionId !== 0 || (live.level !== 0 && !hasAdminPermission(live.keys, scope.permission)))
      throw new AuthException('缺少该组合数据的查看权限', ApiErrorCode.ERR_AUTH);
    const groups = await db.select({ id: group.id, name: group.configName,
      fields: sql<string | null>`case when octet_length(${group.fields}) <= 16384 then ${group.fields} end`,
    }).from(group).where(sql`lower(btrim(${group.configName})) = ${scope.name}`).limit(2);
    if (groups.length !== 1 || groups[0].name !== scope.name || groups[0].id < 1 || (gid && groups[0].id !== gid))
      throw new NotFoundException('未找到唯一匹配的配置组');
    const { columns, labels } = groupHistoryDefinition(groups[0].fields, domain);
    if (header) {
      await assertAdminLegacyProductReadDeadline(db, actor);
      return { header: [{ key: 'id', title: '编号', width: 55 }, ...columns,
        { slot: 'status', title: '是否可用', minWidth: 80 }, { key: 'sort', title: '排序', minWidth: 80 },
        { slot: 'action', fixed: 'right', title: '操作', minWidth: 120 }] };
    }
    const where = and(eq(data.gid, groups[0].id), status ? eq(data.status, Number(status)) : undefined);
    const [total] = await db.select({ count: count() }).from(data).where(where);
    const rows = await db.select({ id: data.id, gid: data.gid, sort: data.sort, status: data.status, add_time: data.addTime,
      raw: sql<string | null>`case when octet_length(${data.value}) <= 16384 then ${data.value} end`,
    }).from(data).where(where).orderBy(desc(data.sort), desc(data.id)).limit(limit).offset(offset);
    const items = rows.map(({ raw, ...row }) => {
      if (row.id < 1 || ![0, 1].includes(row.status)) throw broken();
      return { row, ...project(raw, domain, labels) };
    });
    const references = await publicProductPictures(db, items.map(({ image }) => ({ type: 0, relationId: 0, image })));
    if (items.some(({ image }, i) => image !== references[i])) throw broken();
    const images = await renderProductPictures(appKey, references);
    if (items.some(({ image }, i) => image && !images[i])) throw broken();
    const list = items.map(({ row, values, image }, i) => ({ ...row, ...values, ...(image ? { pic: [images[i]] } : {}) }));
    await assertAdminLegacyProductReadDeadline(db, actor);
    return { list, count: total.count, gid: groups[0].id, type: domain === 'seckill' ? '' : 'pic', source: 'system_group_data' };
  }).catch(adminAuthorityWriteError);
}
