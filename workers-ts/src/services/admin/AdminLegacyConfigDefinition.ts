import { createHmac } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { PgTransaction } from 'drizzle-orm/pg-core';
import type { Env } from '@/env';
import type { Container, DbClient } from '@/lib/di';
import { systemConfig as config, systemConfigTab as tab, systemLog } from '@/models/schema';
import { normalizeOutRequestKey } from '@/services/out/OutIdempotency';
import { normalizeConfigScalar } from '@/utils/config';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { configClassInteger as integer, configClassQuery } from './AdminConfigClassInput';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

// Only the presentation subset of the identified system tab. Never interpret stored form fragments or render config values.
const captions = new Map([
  ['site_name', '站点名称'], ['site_logo', '站点标志'], ['seo_title', '搜索标题'], ['site_logo_square', '方形站点标志'],
  ['login_logo', '登录标志'], ['wap_login_logo', '移动端登录标志'], ['record_No', '备案号'], ['ico_path', '站点图标'],
]);
const tabId = 26;
const view = 'config_definition.view', manage = 'config_definition.manage';
const conflict = () => new HttpApiException('配置字段已变化或存在重复定义，请重新核对', 409, 409);
const missing = () => new NotFoundException('站点展示配置字段不可用');
function authorize(live: AdminAuthorityLiveActor, write: boolean) {
  if (live.divisionId || (live.level !== 0 && !hasAdminPermission(live.keys, write ? 'config.manage' : 'config.view')))
    throw new AuthException('无权管理平台展示字段', ApiErrorCode.ERR_AUTH);
}

async function catalog(db: DbClient, lock: boolean) {
  const parent = db.select({ version: sql<string>`xmin::text` }).from(tab)
    .where(and(eq(tab.id, tabId), eq(tab.isStore, 0), eq(tab.type, 0), eq(tab.status, 1)));
  const [scope] = await (lock ? parent.for('share', { noWait: true }) : parent);
  if (!scope) throw missing();
  // An identical key in a different tab is also a duplicate. A sort change must never switch the runtime winner.
  const rows = await db.select({ id: config.id, menu_name: config.menuName, config_tab_id: config.configTabId,
    sort: config.sort, status: config.status, version: sql<string>`xmin::text`,
    fixed: lock ? sql<string>`encode(sha256(convert_to((to_jsonb(${config})-'sort'-'status')::text,'UTF8')),'hex')`
      : sql<string>`''`,
  }).from(config).where(and(eq(config.isStore, 0), inArray(config.menuName, [...captions.keys()])))
    .orderBy(config.id).limit(captions.size + 1);
  if (rows.length > captions.size || new Set(rows.map(row => row.menu_name)).size !== rows.length) throw conflict();
  const local = rows.filter(row => row.config_tab_id === tabId);
  if (local.some(row => row.id < 1 || (row.status !== 0 && row.status !== 1))) throw conflict();
  return { scope, rows, local };
}

type Catalog = Awaited<ReturnType<typeof catalog>>;
function projection(actor: AdminAuthorityActor, key: string, data: Catalog, row: Catalog['local'][number]) {
  const { id, menu_name, config_tab_id, sort, status } = row;
  const revision = createHmac('sha256', key).update(JSON.stringify(['config.presentation.v1', actor.id, actor.authVersion,
    actor.expiresAt, data.scope, id, menu_name, config_tab_id, sort, status, row.version])).digest('hex');
  return { id, menu_name, config_tab_id, sort, status, info: captions.get(menu_name)!, revision };
}

export function readConfigDefinitions(container: Container, actor: AdminAuthorityActor, key: string,
  params: URLSearchParams, id?: number) {
  const q = configClassQuery(params, id ? [] : ['page', 'limit', 'config_tab_id', 'status', 'menu_name']);
  const page = integer(q.page ?? 1, '页码', false, 10000), limit = integer(q.limit ?? 20, '每页数量', false, 100);
  const status = q.status === undefined ? undefined : integer(q.status, '字段状态', true, 1);
  if ((q.config_tab_id !== undefined && q.config_tab_id !== String(tabId))
    || (q.menu_name !== undefined && !captions.has(q.menu_name))) throw new ValidateException('仅支持站点展示字段');
  return adminReadSnapshot(container, async ({ db }) => {
    authorize(await loadAdminAuthorityReadActor(db, actor, id ? manage : view), !!id);
    const data = await catalog(db, false);
    await assertAdminLegacyProductReadDeadline(db, actor);
    if (id) {
      const row = data.local.find(r => r.id === id);
      if (!row) throw missing();
      const item = projection(actor, key, data, row);
      return { title: '编辑展示顺序 · ' + item.info, method: 'PUT', action: 'setting/config/' + id, status: true, rules: [
        { type: 'hidden', field: 'revision', value: item.revision },
        { type: 'inputNumber', field: 'sort', title: '排序', value: item.sort, props: { min: 0, max: 2147483647 } },
      ] };
    }
    const items = data.local.filter(r => (status === undefined || r.status === status) && (!q.menu_name || r.menu_name === q.menu_name))
      .sort((a, b) => b.sort - a.sort || b.id - a.id);
    return { count: items.length, list: items.slice((page - 1) * limit, page * limit).map(r => projection(actor, key, data, r)) };
  });
}

type Change = { field: 'sort' | 'status'; value: number; revision: string };
export function updateConfigDefinition(container: Container, actor: AdminAuthorityActor, key: string, id: number, change: Change) {
  const { field, revision } = change;
  const value = integer(change.value, '展示字段', true, field === 'status' ? 1 : 2147483647);
  if (!/^[a-f0-9]{64}$/u.test(revision)) throw new ValidateException('请提交展示字段版本');
  return withAdminAuthorityWriteTx(container, actor, manage, async (tx, live) => {
    authorize(live, true);
    // Prevent concurrent insertions for the same key. No schema uniqueness constraint exists for imported rows.
    await tx.execute(sql`LOCK TABLE ONLY public.system_config IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
    const before = await catalog(tx, true);
    const row = before.local.find(r => r.id === id);
    if (!row) throw missing();
    if (projection(actor, key, before, row).revision !== revision) throw conflict();
    const changed = row[field] !== value;
    let result = before;
    if (changed) {
      const updated = await tx.update(config).set(field === 'sort' ? { sort: value } : { status: value })
        .where(and(eq(config.id, id), eq(config.isStore, 0), eq(config.configTabId, tabId), eq(config.menuName, row.menu_name)))
        .returning({ id: config.id });
      if (updated.length !== 1 || updated[0].id !== id) throw conflict();
      await recordLegacyMutation(tx, { adminId: actor.id, path: field === 'sort' ? '/setting/config/:id' : '/setting/config/set_status/:id/:status',
        page: '站点展示字段', type: 'config_definition', method: 'PUT', action: [id, field, row[field], value].join(':') });
      result = await catalog(tx, true);
      const expected = before.rows.map(item => item.id === id ? { ...item, [field]: value } : item);
      const saved = result.rows.map(item => item.id === id ? { ...item, version: row.version } : item);
      if (result.scope.version !== before.scope.version || JSON.stringify(expected) !== JSON.stringify(saved)) throw conflict();
    }
    authorize(await loadAdminAuthorityLiveActor(tx, actor, manage), true);
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return { ...projection(actor, key, result, result.local.find(r => r.id === id)!), changed };
  });
}

const createGrant = 'config_creation.manage';
const createType = 'config_creation', createPage = '补建站点展示字段';
export const textFields = ['site_name', 'record_No'] as const;
export function validSiteText(value: unknown, allowEmpty: boolean): value is string {
  return typeof value === 'string' && (!!value || allowEmpty) && value.length <= 100 && normalizeConfigScalar(value) === value
    && !/[<>\p{Cc}\p{Cf}\p{Cs}]/u.test(value.normalize('NFKC'));
}
const invalidCreation = () => new ValidateException('请核对站点展示字段、初始值和版本');
function authorizeCreation(live: AdminAuthorityLiveActor) {
  authorize(live, true);
  if (live.level !== 0 && !hasAdminPermission(live.keys, manage))
    throw new AuthException('无权创建站点展示字段', ApiErrorCode.ERR_AUTH);
}

function missingFields(actor: AdminAuthorityActor, key: string, data: Catalog) {
  const options = textFields.filter(name => !data.rows.some(row => row.menu_name === name))
    .map(value => ({ value, label: captions.get(value)! }));
  const revision = createHmac('sha256', key).update(JSON.stringify(['config.creation.v1', actor.id, actor.authVersion,
    actor.expiresAt, data.scope, data.rows.map(row => [row.id, row.menu_name, row.config_tab_id, row.version]), options])).digest('hex');
  return { options, revision };
}

export function configCreationForm(container: Container, actor: AdminAuthorityActor, key: string, params: URLSearchParams) {
  const { menu_name } = configClassQuery(params, ['menu_name']);
  if (menu_name !== undefined && !textFields.some(name => name === menu_name)) throw invalidCreation();
  return adminReadSnapshot(container, async ({ db }) => {
    authorizeCreation(await loadAdminAuthorityReadActor(db, actor, createGrant));
    const { options, revision } = missingFields(actor, key, await catalog(db, false));
    const selected = menu_name ?? options[0]?.value;
    if (!options.some(option => option.value === selected)) throw conflict();
    await assertAdminLegacyProductReadDeadline(db, actor);
    return { title: createPage, action: 'setting/config', method: 'POST', status: true, rules: [
      { type: 'hidden', field: 'config_tab_id', value: tabId },
      { type: 'select', field: 'menu_name', title: '字段', value: selected, options },
      { type: 'input', field: 'value', title: '初始值', value: '', props: { maxlength: 100, required: true } },
      { type: 'inputNumber', field: 'sort', title: '排序', value: 0, props: { min: 0, max: 2147483647 } },
      { type: 'hidden', field: 'revision', value: revision },
      { type: 'hidden', field: 'request_id', value: crypto.randomUUID() },
    ] };
  });
}

function textDefinition(name: string, value: string, sort: number) {
  const label = captions.get(name)!;
  return { isStore: 0, menuName: name, configTabId: tabId, type: 'text', inputType: 'input', parameter: '',
    uploadType: 1, required: '', width: 0, high: 0, info: label, desc: label, sort, status: 1, value };
}
function creationDigest(key: string, actorId: number, requestId: string, revision: string, definition: ReturnType<typeof textDefinition>) {
  return createHmac('sha256', key).update(JSON.stringify([createType, actorId, requestId, revision, definition])).digest('hex');
}
async function invalidate(env: Env, name: string) {
  try { await env.CONFIG_KV.delete('cfg_' + name); return 'cleared'; }
  catch { return 'pending'; }
}

export async function createConfigDefinition(container: Container, actor: AdminAuthorityActor, env: Env, body: Record<string, unknown>) {
  const { menu_name: name, value, sort, revision } = body;
  // The Commerce author writes plain text. Don't create an empty, escaped or
  // implicitly decoded value in place of the missing-key fallback.
  if (container.db instanceof PgTransaction || Object.keys(body).length !== 6 || body.config_tab_id !== tabId
    || typeof name !== 'string' || !textFields.some(field => field === name)
    || !validSiteText(value, false) || typeof sort !== 'number' || !Number.isInteger(sort)
    || sort < 0 || sort > 2147483647 || typeof revision !== 'string' || !/^[a-f0-9]{64}$/u.test(revision)) throw invalidCreation();
  const requestId = normalizeOutRequestKey(body.request_id);
  const path = '/setting/config/request/' + requestId;
  const definition = textDefinition(name, value, sort);
  const hash = creationDigest(env.APP_KEY, actor.id, requestId, revision, definition);
  const result = await withAdminAuthorityWriteTx(container, actor, createGrant, async (tx, live) => {
    authorizeCreation(live);
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('admin-commerce-settings'))`);
    await tx.execute(sql`LOCK TABLE ONLY public.system_config IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
    const receipts = () => tx.select().from(systemLog).where(and(eq(systemLog.adminId, actor.id), eq(systemLog.type, createType),
      eq(systemLog.path, path))).limit(2);
    const prior = await receipts();
    if (prior.length) {
      const [row] = prior;
      const match = /^v1:([1-9]\d{0,9}):([a-f0-9]{64})$/u.exec(row.action);
      if (prior.length !== 1 || !match || match[2] !== hash || Number(match[1]) > 2147483647 || row.page !== createPage
        || row.method !== 'POST' || row.merchantId || row.storeId) throw conflict();
      await assertAdminLegacyProductReadDeadline(tx, actor);
      return { id: Number(match[1]), replayed: true };
    }
    const before = await catalog(tx, true);
    const form = missingFields(actor, env.APP_KEY, before);
    if (form.revision !== revision || !form.options.some(option => option.value === name)) throw conflict();
    const [saved] = await tx.insert(config).values(definition).returning({ id: config.id });
    if (!saved || saved.id < 1) throw conflict();
    const action = `v1:${saved.id}:${hash}`;
    await recordLegacyMutation(tx, { adminId: actor.id, path, type: createType, method: 'POST', page: createPage, action });
    const after = await catalog(tx, true);
    const [row] = await tx.select().from(config).where(eq(config.id, saved.id));
    if (!row || (Object.keys(definition) as (keyof typeof definition)[]).some(field => definition[field] !== row[field])
      || after.scope.version !== before.scope.version || after.local.length !== before.local.length + 1
      || JSON.stringify(after.rows.filter(item => item.id !== saved.id)) !== JSON.stringify(before.rows)
      || (await receipts()).length !== 1) throw conflict();
    authorizeCreation(await loadAdminAuthorityLiveActor(tx, actor, createGrant));
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return { id: saved.id, replayed: false };
  });
  // A replay after an invalidation failure must not overwrite a subsequent edit.
  return { ...result, menu_name: name, request_id: requestId, committed: true, cache_status: await invalidate(env, name) };
}

const removalGrant = 'config_removal.manage', removalType = 'config_removal', removalPage = '撤销补建备案号';
function authorizeRemoval(live: AdminAuthorityLiveActor) {
  authorizeCreation(live);
  if (live.level !== 0 && !hasAdminPermission(live.keys, createGrant))
    throw new AuthException('无权撤销补建字段', ApiErrorCode.ERR_AUTH);
}

// The legacy delete event maps to targeted invalidation after commit. Only undo
// the caller's own creation, with its signed original contents and current ETag.
export async function removeConfigDefinition(container: Container, actor: AdminAuthorityActor, env: Env, id: number,
  revision: string, originalId: string | null, originalRevision: string) {
  const requestId = normalizeOutRequestKey(originalId);
  if (container.db instanceof PgTransaction || requestId !== originalId || !/^[a-f0-9]{64}$/u.test(originalRevision)
    || !/^[a-f0-9]{64}$/u.test(revision)) throw invalidCreation();
  const name = 'record_No', path = '/setting/config/request/' + requestId;
  const action = 'v1:' + id + ':' + createHmac('sha256', env.APP_KEY).update(JSON.stringify(
    [removalType, actor.id, requestId, id, revision, originalRevision])).digest('hex');
  const replayed = await withAdminAuthorityWriteTx(container, actor, removalGrant, async (tx, live) => {
    authorizeRemoval(live);
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('admin-commerce-settings'))`);
    const receipts = (type: string) => tx.select().from(systemLog).where(and(eq(systemLog.adminId, actor.id),
      eq(systemLog.path, path), eq(systemLog.type, type))).limit(2).for('share', { noWait: true });
    const prior = await receipts(removalType);
    if (prior.length) {
      const [receipt] = prior;
      if (prior.length !== 1 || receipt.action !== action || receipt.method !== 'DELETE' || receipt.page !== removalPage
        || receipt.storeId || receipt.merchantId) throw conflict();
      await assertAdminLegacyProductReadDeadline(tx, actor);
      return true;
    }
    await tx.execute(sql`LOCK TABLE ONLY public.system_config IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
    const before = await catalog(tx, true);
    const target = before.local.find(row => row.id === id && row.menu_name === name);
    if (!target) throw missing();
    if (target.status !== 0 || projection(actor, env.APP_KEY, before, target).revision !== revision) throw conflict();
    const [current] = await tx.select().from(config).where(eq(config.id, id)).for('update', { noWait: true });
    if (!current || !validSiteText(current.value, false)) throw conflict();
    const original = textDefinition(name, current.value, current.sort);
    const expected = { ...original, status: 0 };
    if ((Object.keys(expected) as (keyof typeof expected)[]).some(field => expected[field] !== current[field])) throw conflict();
    const proof = await receipts(createType);
    const hash = creationDigest(env.APP_KEY, actor.id, requestId, originalRevision, original);
    if (proof.length !== 1 || proof[0].action !== `v1:${id}:${hash}` || proof[0].page !== createPage
      || proof[0].method !== 'POST' || proof[0].storeId || proof[0].merchantId) throw conflict();
    // Runtime has UPDATE only. Erase the key, value, tab and presentation
    // metadata together. Status alone does not remove a runtime setting.
    const erased = { isStore: 0, menuName: '~removed~' + id, type: '', inputType: '', configTabId: 0,
      parameter: '', uploadType: 0, required: '', width: 0, high: 0, value: '', info: '', desc: '', sort: 0, status: 0 };
    if ((await tx.select({ id: config.id }).from(config).where(eq(config.menuName, erased.menuName)).limit(1)).length)
      throw conflict();
    const deleted = await tx.update(config).set(erased).where(and(eq(config.id, id), eq(config.menuName, name), eq(config.status, 0),
      eq(config.configTabId, tabId), eq(config.isStore, 0))).returning({ id: config.id });
    if (deleted.length !== 1 || deleted[0].id !== id) throw conflict();
    await recordLegacyMutation(tx, { adminId: actor.id, path, type: removalType, method: 'DELETE', page: removalPage, action });
    const after = await catalog(tx, true);
    const [marker] = await tx.select().from(config).where(eq(config.id, id));
    if (!marker || (Object.keys(erased) as (keyof typeof erased)[]).some(field => erased[field] !== marker[field])
      || after.scope.version !== before.scope.version || JSON.stringify(after.rows) !== JSON.stringify(before.rows.filter(r => r.id !== id))
      || JSON.stringify(await receipts(createType)) !== JSON.stringify(proof) || (await receipts(removalType)).length !== 1)
      throw conflict();
    authorizeRemoval(await loadAdminAuthorityLiveActor(tx, actor, removalGrant));
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return false;
  });
  return { id, menu_name: name, committed: true, replayed, cache_status: await invalidate(env, name) };
}
