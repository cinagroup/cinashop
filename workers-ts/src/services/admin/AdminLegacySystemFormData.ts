import { and, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { systemForm, systemFormData } from '@/models/schema';
import { NotFoundException, ValidateException } from '@/utils/errors';
import { assertAdminAuthoritySession, loadAdminAuthorityReadActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { parseLevelActivationJson } from './AdminLevelActivationInput';
import { adminReadSnapshot } from './AdminReadSnapshot';

type Row = Record<string, unknown>;
const record = (v: unknown): v is Row => !!v && typeof v === 'object' && !Array.isArray(v);
const maxPageBytes = 2 * 1024 * 1024;
const hidden = '已隐藏';
const names = ['checkboxs', 'radios', 'selects', 'dates', 'dateranges', 'times', 'timeranges', 'texts'];
const sensitive = /(?:姓名|联系|证件|身份证|地址|电话|手机|邮|账号|密码|卡号|出生|生日|签名|上传|附件|token|secret|password|phone|email|birth|address|attachment|javascript:|[<>]|https?:|[\\/@]|\d{6})/iu;
const safeText = (v: unknown): v is string => typeof v === 'string' && v.length <= 100 &&
  !/[\p{Cc}\p{Cf}\ud800-\udfff]/u.test(v) && !sensitive.test(v) && !/^\s*[=+\-@]/u.test(v);
const date = (value: unknown) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/u;

function fields(value: string | null): Row[] | null {
  if (!value) return null;
  let parsed: unknown;
  try { parsed = parseLevelActivationJson(value); } catch { return null; }
  if (record(parsed) && Object.keys(parsed).every(key => /^\d{1,16}$/u.test(key))) parsed = Object.values(parsed);
  return Array.isArray(parsed) && parsed.length <= 100 && parsed.every(record) ? parsed : null;
}

// Never trust a historical submission's title, options, type or attachment
// metadata on its own. Only return values that still fit the current definition.
function answer(component: Row, input: unknown): string | string[] | null {
  switch (component.name) {
    case 'checkboxs': case 'radios': case 'selects': {
      const choices = record(component.wordsConfig) ? component.wordsConfig.list : undefined;
      if (!Array.isArray(choices) || choices.length > 50) return null;
      const options = new Set(choices.map(choice => record(choice) ? choice.val : choice).filter(safeText));
      const admitted = (v: unknown): v is string => safeText(v) && options.has(v);
      if (component.name === 'checkboxs' && Array.isArray(input))
        return input.length <= 50 && input.every(admitted) ? input : null;
      return admitted(input) ? input : null;
    }
    case 'dates': return typeof input === 'string' && date(input) ? input : null;
    case 'dateranges': return Array.isArray(input) && input.length === 2 && input.every(date)
      && input[0] <= input[1] ? input : null;
    case 'times': return typeof input === 'string' && clock.test(input) ? input : null;
    case 'timeranges': {
      if (typeof input !== 'string') return null;
      const parts = input.split(' - ');
      return parts.length === 2 && parts.every(part => clock.test(part)) && parts[0] <= parts[1] ? input : null;
    }
    case 'texts':
      // Free text, ID, phone and email fields can carry arbitrary private data.
      return record(component.valConfig) && [4, '4'].includes(component.valConfig.tabVal as number | string)
        && typeof input === 'string' && /^[0-9]{1,5}(?:\.[0-9]{1,2})?$/u.test(input) && Number(input) > 0 ? input : null;
    default: return null;
  }
}

function project(template: Row[], raw: string | null) {
  const submission = fields(raw);
  if (!submission) return { value: [], redacted: true };
  const value = submission.map((field, index) => {
    const fallback = { title: '表单项' + (index + 1), value: hidden, redacted: true };
    const matches = template.filter(item => item.id === field.id);
    if (matches.length !== 1 || (typeof field.id !== 'string' && typeof field.id !== 'number')) return fallback;
    const component = matches[0];
    const title = record(component.titleConfig) ? component.titleConfig.value : null;
    if (!safeText(title) || !title || title !== field.title || typeof field.type !== 'string'
      || !names.includes(field.type) || component.name !== field.type) return fallback;
    const result = answer(component, field.value);
    return { title, type: field.type, value: result ?? hidden, redacted: result === null };
  });
  return { value, redacted: value.some(item => item.redacted) };
}

function filters(params: URLSearchParams) {
  const numbers: Record<string, number> = {};
  for (const [key, raw] of params) {
    if (!['page', 'limit', 'uid', 'type', 'relation_id', 'start_time', 'end_time'].includes(key))
      throw new ValidateException('提交查询字段无效');
    if (raw === '' && key !== 'page' && key !== 'limit') continue;
    if (!/^(0|[1-9][0-9]{0,9})$/u.test(raw) || Number(raw) > 2_147_483_647)
      throw new ValidateException('提交查询数字无效');
    numbers[key] = Number(raw);
  }
  const { page = 1, limit = 20, uid, type, relation_id, start_time, end_time } = numbers;
  if (!page || page > 10_000 || !limit || limit > 100 || (page - 1) * limit > 100_000
    || type !== undefined && type !== 1 && type !== 2 || start_time !== undefined && end_time !== undefined && start_time > end_time)
    throw new ValidateException('提交查询范围无效');
  return { page, limit, uid, type, relation_id, start_time, end_time };
}

// List and complete-file export must use the same template, filters and
// redaction rules. Keep all pages of a single export in one caller snapshot.
async function source(db: DbClient, actor: AdminAuthorityActor, id: number, input: ReturnType<typeof filters>) {
  const { limit, uid, type, relation_id, start_time, end_time } = input;
  await loadAdminAuthorityReadActor(db, actor, 'config.manage');
  const [form] = await db.select({ name: systemForm.name,
    value: sql<string | null>`CASE WHEN octet_length(${systemForm.value}) <= 1000000 THEN ${systemForm.value} END`,
  }).from(systemForm).where(and(eq(systemForm.id, id), eq(systemForm.isDel, 0))).limit(1);
  if (!form) throw new NotFoundException('系统表单不存在');
  const template = fields(form.value) ?? [];
  const t = systemFormData;
  const where = and(eq(t.systemFormId, String(id)), eq(t.isDel, 0), inArray(t.type, [1, 2]),
    uid === undefined ? undefined : eq(t.uid, uid), type === undefined ? undefined : eq(t.type, type),
    relation_id === undefined ? undefined : eq(t.relationId, relation_id),
    start_time === undefined ? undefined : gte(t.addTime, start_time),
    end_time === undefined ? undefined : lte(t.addTime, end_time));
  const [count] = await db.select({ n: sql<number>`COUNT(*)::int` }).from(t).where(where);
  async function read(page: number) {
    const rows = await db.select({ id: t.id, uid: t.uid, type: t.type, relation_id: t.relationId, add_time: t.addTime,
      bytes: sql<number>`COALESCE(octet_length(${t.value}), 0)`,
    }).from(t).where(where).orderBy(desc(t.id)).limit(limit).offset((page - 1) * limit);
    const rawBytes = rows.reduce((total, row) => total + row.bytes, 0);
    if (rawBytes > maxPageBytes)
      throw new ValidateException('本页提交数据过大，请减少每页数量');
    const values = rows.length ? await db.select({ id: t.id, value: t.value }).from(t)
      .where(and(where, inArray(t.id, rows.map(row => row.id)))) : [];
    const byId = new Map(values.map(item => [item.id, item.value]));
    const list = rows.map(row => ({
      id: row.id, uid: row.uid, type: row.type, relation_id: row.relation_id, add_time: row.add_time,
      system_form_id: String(id), system_form_name: form.name, phone: null, nickname: null, avatar: null,
      ...project(template, byId.get(row.id) ?? null),
    }));
    if (new TextEncoder().encode(JSON.stringify(list)).byteLength > maxPageBytes)
      throw new ValidateException('本页提交响应过大，请减少每页数量');
    assertAdminAuthoritySession(actor);
    return { list, rawBytes };
  }
  return { count: count.n, read };
}

export async function legacyFormData(container: Container, actor: AdminAuthorityActor, id: number, query: URLSearchParams) {
  const input = filters(query);
  return adminReadSnapshot(container, async ({ db }) => {
    const reader = await source(db, actor, id, input);
    const { list } = await reader.read(input.page);
    return { list, count: reader.count, page: input.page, limit: input.limit };
  });
}

export async function* legacyFormExportRows(db: DbClient, actor: AdminAuthorityActor, id: number, query: URLSearchParams) {
  if (query.has('page') || query.has('limit')) throw new ValidateException('提交导出只接受筛选条件');
  const input = { ...filters(query), limit: 100 };
  await loadAdminAuthorityReadActor(db, actor, 'system_form.export');
  const reader = await source(db, actor, id, input);
  if (reader.count > 5000) throw new ValidateException('提交数据超过5000条，请先缩小筛选范围');
  let totalBytes = 0;
  for (let page = 1, offset = 0; offset < reader.count; page++, offset += input.limit) {
    const { list, rawBytes } = await reader.read(page);
    if (list.length !== Math.min(input.limit, reader.count - offset)) throw new ValidateException('提交导出数据不完整');
    totalBytes += rawBytes;
    if (totalBytes > 16 * 1024 * 1024) throw new ValidateException('提交数据过大，请先缩小筛选范围');
    yield* list;
  }
}
