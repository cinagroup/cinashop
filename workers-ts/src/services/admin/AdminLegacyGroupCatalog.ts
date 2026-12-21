import { and, asc, desc, eq, gt, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { systemGroup as group } from '@/models/schema';
import { HttpApiException, NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { parseLevelActivationJson } from './AdminLevelActivationInput';
import { adminReadSnapshot } from './AdminReadSnapshot';

const identity = { id: group.id, cate_id: group.cateId, name: group.name, config_name: group.configName };
const info = { ...identity, info: group.info };
const badFilter = () => new ValidateException('数据组查询参数无效');
const invalidFields = () => new HttpApiException('历史数据组字段无效，请核对组定义', 409, 409);

function integer(raw: string | null, max: number) {
  if (!raw || !/^[1-9][0-9]{0,9}$/u.test(raw) || Number(raw) > max) throw badFilter();
  return Number(raw);
}

// Definitions are imported verbatim. Only project inert display metadata;
// never forward executable widget options, defaults, raw JSON or group data.
export function describeFields(raw: string | null) {
  if (raw === null || raw === '') return [];
  let parsed: unknown;
  try { parsed = parseLevelActivationJson(raw); }
  catch (error) { if (error instanceof ValidateException) throw invalidFields(); throw error; }
  if (!Array.isArray(parsed) || parsed.length > 128) throw invalidFields();
  const seen = new Set<string>();
  return parsed.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw invalidFields();
    const { name, title, type } = item;
    if (typeof name !== 'string' || !name.trim() || name.length > 256 || /[\p{Cc}\uD800-\uDFFF]/u.test(name)
      || typeof title !== 'string' || !/^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/u.test(title)
      || ['__proto__', 'prototype', 'constructor'].includes(title) || seen.has(title)
      || typeof type !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/u.test(type)) throw invalidFields();
    seen.add(title);
    return { name, title, type };
  });
}

async function detail(db: DbClient, id: number) {
  const [row] = await db.select({ ...info, length: sql<number>`coalesce(octet_length(${group.fields}), 0)`,
    source: sql<string | null>`case when octet_length(${group.fields}) <= 65536 then ${group.fields} end`,
  }).from(group).where(eq(group.id, id)).limit(1);
  if (!row) throw new NotFoundException('数据组不存在');
  const { length, source, ...metadata } = row;
  if (length > 65_536) throw invalidFields();
  return { ...metadata, fields: describeFields(source) };
}

async function options(db: DbClient) {
  const rows = await db.select(identity).from(group).where(gt(group.id, 0)).orderBy(asc(group.id)).limit(5001);
  if (rows.length > 5000) throw new ServiceUnavailableException('数据组超过选择器容量');
  return rows.map(row => ({ ...row, value: row.id, label: row.name || row.config_name }));
}

async function list(db: DbClient, query: URLSearchParams) {
  for (const key of query.keys()) {
    if (!['page', 'limit', 'keyword', 'cate_id'].includes(key) || query.getAll(key).length !== 1) throw badFilter();
  }
  const page = integer(query.get('page') ?? '1', 10001), limit = integer(query.get('limit') ?? '20', 100);
  const offset = (page - 1) * limit, keyword = (query.get('keyword') ?? '').trim();
  if (offset > 10000 || [...keyword].length > 100) throw badFilter();
  const category = query.get('cate_id');
  const where = and(gt(group.id, 0),
    category === null || category === '' ? undefined : eq(group.cateId, category === '0' ? 0 : integer(category, 2147483647)),
    keyword ? sql`(strpos(lower(${group.configName}),lower(${keyword})) > 0
      or strpos(lower(${group.name}),lower(${keyword})) > 0 or strpos(lower(${group.info}),lower(${keyword})) > 0)` : undefined);
  const [total] = await db.select({ count: sql<number>`count(*)::int` }).from(group).where(where);
  const rows = await db.select(info).from(group).where(where).orderBy(desc(group.id)).limit(limit).offset(offset);
  if (!total || rows.length !== Math.min(limit, Math.max(0, total.count - offset)))
    throw new ServiceUnavailableException('数据组目录不完整');
  return { count: total.count, list: rows, page, limit };
}

export function readGroupCatalog(container: Container, actor: AdminAuthorityActor, query: URLSearchParams,
  target: 'options' | 'list' | 'detail', rawId?: string) {
  if (target !== 'list' && query.size) throw badFilter();
  return adminReadSnapshot(container, async ({ db }) => {
    await loadAdminAuthorityReadActor(db, actor, 'group_definition.view');
    const result = target === 'list' ? await list(db, query) : target === 'options'
      ? await options(db) : await detail(db, integer(rawId ?? null, 2147483647));
    await assertAdminLegacyProductReadDeadline(db, actor);
    return result;
  }).catch(adminAuthorityWriteError);
}
