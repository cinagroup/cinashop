import { createHmac } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { PgTransaction } from 'drizzle-orm/pg-core';
import type { Env } from '@/env';
import type { Container, DbClient } from '@/lib/di';
import { systemConfig as config, systemConfigTab as tab, systemLog } from '@/models/schema';
import { normalizeOutRequestKey } from '@/services/out/OutIdempotency';
import { normalizeConfigScalar } from '@/utils/config';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

const grant = 'integral_settings.manage', type = 'integral_settings', page = '积分抵扣设置';
const action = 'marketing/integral_config/save_basics';
const keys = ['integral_ratio_status', 'integral_ratio', 'integral_max_type', 'integral_max_num', 'integral_max_rate'] as const;
const invalid = () => new ValidateException('请核对积分抵扣设置和版本');
const unavailable = () => new ServiceUnavailableException('积分抵扣字段不完整、重复或取值异常');
const conflict = () => new HttpApiException('积分抵扣设置或提交内容已变化，请重新核对', 409, 409);
function authorize(live: AdminAuthorityLiveActor) {
  if (live.divisionId || (live.level !== 0 && !hasAdminPermission(live.keys, 'config.manage')))
    throw new AuthException('无权管理平台积分抵扣', ApiErrorCode.ERR_AUTH);
}

function settings(input: Record<string, unknown>) {
  const { integral_ratio_status: enabled, integral_ratio: ratio, integral_max_type: mode,
    integral_max_num: count, integral_max_rate: rate } = input;
  if ((enabled !== 0 && enabled !== 1) || (mode !== 1 && mode !== 2) || typeof ratio !== 'string'
    || !/^(?:0|[1-9]\d{0,3})(?:\.\d{1,6})?$/u.test(ratio) || (enabled && !/[1-9]/u.test(ratio))
    || typeof count !== 'number' || !Number.isInteger(count) || count < 0 || count > 2147483647
    || typeof rate !== 'number' || !Number.isInteger(rate) || rate < 0 || rate > 100) throw invalid();
  return { integral_ratio_status: enabled, integral_ratio: ratio, integral_max_type: mode,
    integral_max_num: count, integral_max_rate: rate };
}

function sign(key: string, data: unknown) {
  return createHmac('sha256', key).update(JSON.stringify(data)).digest('hex');
}

// The old page's type=3 is a navigation mode. The selected tab and each
// global, visible field must independently match; never trust widget metadata.
async function source(tx: DbClient, actor: AdminAuthorityActor, key: string, lock = false) {
  const parent = tx.select({ version: sql<string>`xmin::text` }).from(tab)
    .where(and(eq(tab.id, 11), eq(tab.isStore, 0), eq(tab.status, 1)));
  const [scope] = await (lock ? parent.for('share', { noWait: true }) : parent);
  if (!scope) throw new NotFoundException('积分设置分类不可用');
  const rows = await tx.select({ id: config.id, name: config.menuName, tabId: config.configTabId, status: config.status,
    value: config.value, version: sql<string>`xmin::text`,
    fixed: sql<string>`encode(sha256(convert_to((to_jsonb(${config})-'value')::text,'UTF8')),'hex')`,
  }).from(config).where(and(eq(config.isStore, 0), inArray(config.menuName, [...keys])))
    .orderBy(config.id).limit(keys.length + 1);
  if (rows.length !== keys.length || new Set(rows.map(row => row.name)).size !== keys.length
    || rows.some(row => row.id < 1 || row.tabId !== 11 || row.status !== 1)) throw unavailable();
  const decoded = Object.fromEntries(rows.map(row => {
    const value = normalizeConfigScalar(row.value);
    if (row.name === 'integral_ratio') return [row.name, value];
    if (!/^(?:0|[1-9]\d{0,9})$/u.test(value)) throw unavailable();
    return [row.name, Number(value)];
  }));
  let values: ReturnType<typeof settings>;
  try { values = settings(decoded); } catch { throw unavailable(); }
  const revision = sign(key, [type, actor.id, actor.authVersion, actor.expiresAt, scope, rows]);
  return { values, rows, revision, scope };
}

export function integralSettings(container: Container, actor: AdminAuthorityActor, key: string, query: URLSearchParams) {
  if (query.size !== 1 || query.get('tab_id') !== '11') throw invalid();
  return adminReadSnapshot(container, async ({ db }) => {
    authorize(await loadAdminAuthorityReadActor(db, actor, grant));
    const { values, revision } = await source(db, actor, key);
    await assertAdminLegacyProductReadDeadline(db, actor);
    return { title: page, status: true, action, method: 'POST', rules: [
      { field: 'tab_id', type: 'hidden', value: 11 },
      { field: 'revision', type: 'hidden', value: revision },
      { field: 'request_id', type: 'hidden', value: crypto.randomUUID() },
      { field: keys[0], type: 'radio', title: '启用积分抵扣', value: values.integral_ratio_status,
        options: [{ label: '关闭', value: 0 }, { label: '开启', value: 1 }] },
      { field: keys[1], type: 'input', title: '每积分抵扣金额（元，最多六位小数）', value: values.integral_ratio },
      { field: keys[2], type: 'radio', title: '抵扣上限方式', value: values.integral_max_type,
        options: [{ label: '积分数量', value: 1 }, { label: '订单金额比例', value: 2 }] },
      { field: keys[3], type: 'inputNumber', title: '数量上限（0 不限）', value: values.integral_max_num, props: { min: 0, max: 2147483647, precision: 0 } },
      { field: keys[4], type: 'inputNumber', title: '金额百分比上限（0 不限）', value: values.integral_max_rate, props: { min: 0, max: 100, precision: 0 } },
    ] };
  });
}

export async function saveIntegralSettings(container: Container, actor: AdminAuthorityActor, env: Env, body: Record<string, unknown>) {
  const { revision } = body;
  if (container.db instanceof PgTransaction || body.tab_id !== 11 || typeof revision !== 'string'
    || !/^[a-f0-9]{64}$/u.test(revision) || Object.keys(body).length !== keys.length + 3
    || !keys.every(key => Object.hasOwn(body, key))) throw invalid();
  const requestId = normalizeOutRequestKey(body.request_id), values = settings(body);
  const path = '/' + action + '/request/' + requestId;
  const payload = sign(env.APP_KEY, [type, actor.id, requestId, revision, values]);
  const result = await withAdminAuthorityWriteTx(container, actor, grant, async (tx, live) => {
    authorize(live);
    // The checkout reads by global key, including hidden or differently sorted duplicates.
    await tx.execute(sql`LOCK TABLE ONLY public.system_config IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
    const receipt = async () => {
      const rows = await tx.select().from(systemLog).where(and(eq(systemLog.adminId, actor.id), eq(systemLog.type, type),
        eq(systemLog.path, path))).limit(2);
      if (!rows.length) return;
      const [row] = rows;
      const match = /^v1:([a-f0-9]{64}):([a-f0-9]{64})$/u.exec(row.action);
      if (rows.length !== 1 || !match || match[1] !== payload || row.method !== 'POST' || row.page !== page
        || row.storeId || row.merchantId) throw conflict();
      return match[2];
    };
    const prior = await receipt();
    if (prior) {
      await assertAdminLegacyProductReadDeadline(tx, actor);
      return { revision: prior, replayed: true };
    }
    const before = await source(tx, actor, env.APP_KEY, true);
    if (before.revision !== revision) throw conflict();
    const expected = before.rows.map(row => {
      const field = row.name as typeof keys[number];
      return values[field] === before.values[field] ? row : { ...row, value: JSON.stringify(values[field]) };
    });
    for (const [index, row] of expected.entries()) {
      if (row === before.rows[index]) continue;
      const changed = await tx.update(config).set({ value: row.value }).where(and(eq(config.id, row.id), eq(config.isStore, 0),
        eq(config.menuName, row.name), eq(config.configTabId, 11), eq(config.status, 1))).returning({ id: config.id });
      if (changed.length !== 1 || changed[0].id !== row.id) throw conflict();
    }
    const after = await source(tx, actor, env.APP_KEY, true);
    if (before.scope.version !== after.scope.version || JSON.stringify(after.values) !== JSON.stringify(values)
      || expected.some((row, i) => row.id !== after.rows[i].id || row.fixed !== after.rows[i].fixed || row.value !== after.rows[i].value
        || (row === before.rows[i] && row.version !== after.rows[i].version))) throw conflict();
    await recordLegacyMutation(tx, { adminId: actor.id, path, type, page, method: 'POST', action: `v1:${payload}:${after.revision}` });
    if (await receipt() !== after.revision || (await source(tx, actor, env.APP_KEY, true)).revision !== after.revision) throw conflict();
    authorize(await loadAdminAuthorityLiveActor(tx, actor, grant));
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return { revision: after.revision, replayed: false };
  });
  // Only delete after commit. A retry with the same request id can finish a failed invalidation.
  const cache = await Promise.allSettled(keys.map(name => Promise.resolve().then(() => env.CONFIG_KV.delete('cfg_' + name))));
  return { ...result, request_id: requestId, committed: true,
    cache_status: cache.every(entry => entry.status === 'fulfilled') ? 'cleared' : 'pending' };
}
