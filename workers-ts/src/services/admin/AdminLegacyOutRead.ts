import { and, count, desc, eq, ilike, or, sql, type SQLWrapper } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { outAccount as account, outInterface as catalog } from '@/models/schema';
import { outRuntimeStatus, parseOutRules } from '@/services/out/OutApiService';
import { NotFoundException, ValidateException } from '@/utils/errors';
import { assertAdminAuthoritySession, loadAdminAuthorityReadActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { parseLevelActivationJson } from './AdminLevelActivationInput';
import { interfaceNameTag } from './AdminLegacyOutInterfaceName';
import { pushEditor, type PushContext } from './AdminOutPush';
import { accountEditTag } from './AdminLegacyOutAccount';
import { adminReadSnapshot } from './AdminReadSnapshot';

function filters(query: URLSearchParams) {
  for (const key of query.keys()) {
    if (!['name', 'keyword', 'page', 'limit', 'status'].includes(key)) throw new ValidateException('账号筛选字段无效');
  }
  if (query.has('keyword') && query.has('name')) throw new ValidateException('账号关键词重复');
  const keyword = (query.get('name') ?? query.get('keyword') ?? '').trim();
  const status = query.get('status') || '';
  if (keyword.length > 100 || !['', '1', '2'].includes(status)) throw new ValidateException('账号筛选条件无效');
  function integer(field: string, fallback: number, max: number) {
    const raw = query.get(field);
    if (raw === null) return fallback;
    if (!/^[1-9][0-9]{0,5}$/u.test(raw) || Number(raw) > max) throw new ValidateException('外部账号分页无效');
    return Number(raw);
  }
  const page = integer('page', 1, 100_000), limit = integer('limit', 20, 100);
  const offset = (page - 1) * limit;
  if (offset > 100_000) throw new ValidateException('外部账号分页偏移过大');
  return { keyword, status: status ? Number(status) : undefined, limit, offset };
}

// Compute the modern account flags in SQL. Never select the stored verifier,
// plaintext duplicate, provider URLs, passwords, login IP or push identifiers.
const accountColumns = {
  id: account.id, appid: account.appid, title: account.title, status: account.status,
  rules: sql<string | null>`CASE WHEN octet_length(${account.rules}) <= 65536 THEN ${account.rules} END`,
  add_time: account.addTime, last_time: account.lastTime, is_del: account.isDel,
  credential_state: sql<string>`CASE WHEN left(${account.appsecret}, 4) IN ('$2a$', '$2b$', '$2y$')
    THEN 'hashed' ELSE 'invalid_or_missing_hash' END`,
  legacy_plaintext_present: sql<boolean>`${account.apppwd} <> ''`,
  push_configured: sql<boolean>`${account.pushOpen} <> 0 OR ${account.pushAccount} <> '' OR ${account.pushPassword} <> ''
    OR ${account.pushTokenUrl} <> '' OR ${account.userUpdatePush} <> '' OR ${account.orderCreatePush} <> ''
    OR ${account.orderPayPush} <> '' OR ${account.refundCreatePush} <> '' OR ${account.refundCancelPush} <> ''`,
};

export function interfaceLabel(text: string | null) {
  if (!text || text.length > 500 ||
    /[\p{Cc}\p{Cf}<>@\\]|:\/\/|(?:password|token|secret|bearer|authorization|密钥|口令|密码)|[a-z0-9_-]{32,}/iu.test(text)) return '';
  return text;
}

async function accounts(db: DbClient, query: URLSearchParams, id?: number) {
  const { keyword, status, limit, offset } = filters(query);
  const pattern = '%' + keyword.replace(/[\\%_]/gu, '\\$&') + '%';
  const where = and(eq(account.isDel, 0), id === undefined ? undefined : eq(account.id, id),
    status === undefined ? undefined : eq(account.status, status),
    keyword ? or(ilike(account.appid, pattern), ilike(account.title, pattern)) : undefined);
  const rows = await db.select(accountColumns).from(account).where(where)
    .orderBy(desc(account.id)).limit(id === undefined ? limit : 1).offset(offset);
  const list = rows.map(row => ({
    ...row, appid: /^[A-Za-z0-9._:-]{3,50}$/u.test(row.appid) ? row.appid : '', title: interfaceLabel(row.title),
    rules: parseOutRules(row.rules), push_runtime: 'not_migrated' as const,
  }));
  if (id !== undefined) {
    if (!list.length) throw new NotFoundException('外部账号不存在');
    return list[0];
  }
  const [total] = await db.select({ n: count() }).from(account).where(where);
  return { list, count: total.n };
}

const interfaceColumns = {
  id: catalog.id, pid: catalog.pid, type: catalog.type, name: catalog.name, method: catalog.method, url: catalog.url,
};
type Entry = Pick<typeof catalog.$inferSelect, keyof typeof interfaceColumns>;

function entry(row: Entry) {
  const name = interfaceLabel(row.name);
  const group = row.type === 0;
  const method = row.type === 1 && /^(GET|POST|PUT|DELETE)$/iu.test(row.method) ? row.method : '';
  const local = !/\s|\/\/|[?#\\]/u.test(row.url);
  const runtime_status = group ? 'group' : local ? outRuntimeStatus(method, row.url) : 'not_migrated';
  // Only publish local templates recognized by the same runtime registry or
  // the two documented authentication routes. Never relay an arbitrary URL.
  const documented = /^(?:\/?outapi)?\/(?:get_token|refresh_token)$/u.test(row.url);
  const url = method && local && (runtime_status !== 'not_migrated' || documented) ? row.url : '';
  return { id: row.id, pid: row.pid, type: row.type, name, title: name, method, url, runtime_status };
}

async function interfaces(db: DbClient) {
  const rows = await db.select(interfaceColumns).from(catalog)
    .where(eq(catalog.isDel, 0)).orderBy(catalog.pid, catalog.id).limit(2049);
  if (rows.length > 2048) throw new ValidateException('外部接口目录过大');
  const children = new Map<number, ReturnType<typeof entry>[]>();
  const roots = [];
  for (const row of rows) {
    if (row.pid === 0) roots.push(entry(row));
    else {
      const group = children.get(row.pid) ?? [];
      group.push(entry(row));
      children.set(row.pid, group);
    }
  }
  return roots.map(root => ({ ...root, children: children.get(root.id) ?? [] }));
}

// Imported documentation may contain captured requests or responses. Retain
// the structure of known example fields and type annotations only.
const exampleKeys = new Set(['data', 'status', 'msg', 'code', 'count', 'page', 'limit', 'list', 'id', 'uid', 'pid',
  'name', 'field', 'key', 'type', 'param', 'params', 'value', 'required', 'children', 'product_id', 'category_id',
  'order_id', 'price', 'stock', 'sort', 'is_show', 'store_name', 'cate_name', 'keyword', 'result', 'error']);
const exampleWords = new Set(['string', 'integer', 'int', 'float', 'number', 'boolean', 'bool', 'array', 'object', 'null',
  'success', 'ok', '成功', '失败']);
function example(value: unknown, depth = 0): unknown {
  if (depth > 6) return null;
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number') return [0, 1, 10, 20, 100, 200, 400, 404, 500].includes(value) ? value : null;
  if (typeof value === 'string') return exampleWords.has(value) || exampleKeys.has(value) ? value : null;
  if (Array.isArray(value)) return value.slice(0, 100).map(item => example(item, depth + 1));
  if (!value || typeof value !== 'object') return null;
  return Object.fromEntries(Object.entries(value).filter(([key]) => exampleKeys.has(key))
    .map(([key, child]) => [key, example(child, depth + 1)]));
}
export function interfaceDocument(value: string | null) {
  if (!value) return null;
  try { return example(parseLevelActivationJson(value)); } catch { return null; }
}
const bounded = (column: SQLWrapper) =>
  sql<string | null>`CASE WHEN octet_length(${column}) <= 65536 THEN ${column} END`;
async function interfaceInfo(db: DbClient, id: number) {
  const [row] = await db.select({
    ...interfaceColumns, describe: bounded(catalog.describe),
    request: bounded(catalog.requestParams), response: bounded(catalog.returnParams),
    input: bounded(catalog.requestExample), output: bounded(catalog.returnExample), error: bounded(catalog.errorCode),
  }).from(catalog).where(and(eq(catalog.id, id), eq(catalog.isDel, 0))).limit(1);
  if (!row) throw new NotFoundException('接口不存在');
  return {
    ...entry(row), describe: interfaceLabel(row.describe) || null,
    request_params: interfaceDocument(row.request), return_params: interfaceDocument(row.response),
    request_example: interfaceDocument(row.input), return_example: interfaceDocument(row.output), error_code: interfaceDocument(row.error),
  };
}

export function adminLegacyOutRead(container: Container, actor: AdminAuthorityActor, query: URLSearchParams,
  operation: 'accounts' | 'account' | 'interfaces' | 'interface', id: number, key: string, push?: PushContext) {
  if (operation !== 'accounts' && query.size) throw new ValidateException('当前读取不接受筛选条件');
  return adminReadSnapshot(container, async ({ db }) => {
    const live = await loadAdminAuthorityReadActor(db, actor, 'external_api.view');
    const result = operation === 'accounts' ? await accounts(db, query)
      : operation === 'account' ? await accounts(db, query, id)
      : operation === 'interfaces' ? await interfaces(db) : await interfaceInfo(db, id);
    const etag = operation === 'account' ? await accountEditTag(db, id, actor, live, key)
      : operation === 'interface' ? await interfaceNameTag(db, id, actor, live, key) : undefined;
    const editor = operation === 'account' && push ? await pushEditor(db, id, actor, live, push) : undefined;
    assertAdminAuthoritySession(actor);
    return { result: editor ? { ...result, push_editor: editor } : result, etag };
  });
}
