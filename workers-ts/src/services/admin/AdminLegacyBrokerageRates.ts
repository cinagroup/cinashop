import { createHmac } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { PgTransaction } from 'drizzle-orm/pg-core';
import type { Env } from '@/env';
import type { Container, DbClient } from '@/lib/di';
import { agentLevel, systemConfig as config, systemConfigTab as tab } from '@/models/schema';
import { applyBrokerageUplift, parsePercentBasisPoints } from '@/services/order/OrderBrokerageService';
import { normalizeOutRequestKey } from '@/services/out/OutIdempotency';
import { normalizeConfigScalar } from '@/utils/config';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { loadAdminAuthorityReadActor, type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { DISTRIBUTOR_CATALOG_LOCK_NAMESPACE } from './AdminDistributorLevelInput';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { saveLegacySettings } from './AdminLegacySettingsWrite';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

const grant = 'brokerage_rates.manage', type = 'brokerage_rates', page = '分销返佣比例';
const action = 'agent/config/save_basics', tabId = 77;
const keys = ['store_brokerage_ratio', 'store_brokerage_two'] as const;
const invalid = () => new ValidateException('请核对返佣比例、所属分类和版本');
const conflict = () => new HttpApiException('返佣设置或等级上浮已变化，请刷新后核对', 409, 409);
const unavailable = () => new ServiceUnavailableException('平台返佣配置不完整、重复或异常');
function authorize(live: AdminAuthorityLiveActor) {
  if (live.divisionId || (live.level !== 0 && (!live.keys.has(grant)
    || !hasAdminPermission(live.keys, 'config.manage') || !hasAdminPermission(live.keys, 'distribution.manage'))))
    throw new AuthException('无权管理平台返佣设置', ApiErrorCode.ERR_AUTH);
}

function percent(value: unknown) {
  if (typeof value !== 'string' || !/^(?:0|[1-9]\d?|100)(?:\.\d{1,2})?$/u.test(value)) throw invalid();
  let points: number;
  try { points = parsePercentBasisPoints(value, page); } catch { throw invalid(); }
  return Math.floor(points / 100) + '.' + String(points % 100).padStart(2, '0');
}
function rates(input: Record<string, unknown>) {
  const first = percent(input.store_brokerage_ratio), second = percent(input.store_brokerage_two);
  if (parsePercentBasisPoints(first, page) + parsePercentBasisPoints(second, page) > 10000) throw invalid();
  return { store_brokerage_ratio: first, store_brokerage_two: second };
}

// First and second promoter can have different levels. Both maxima matter,
// even when no single level carries both uplifts.
async function uplifts(tx: DbClient) {
  const [bounds] = await tx.select({
    first: sql<number>`coalesce(max(${agentLevel.oneBrokerage}),0)`,
    second: sql<number>`coalesce(max(${agentLevel.twoBrokerage}),0)`,
    invalid: sql<boolean>`coalesce(bool_or(${agentLevel.oneBrokerage} NOT BETWEEN 0 AND 1000
      OR ${agentLevel.twoBrokerage} NOT BETWEEN 0 AND 1000),false)`,
  }).from(agentLevel).where(and(eq(agentLevel.status, 1), eq(agentLevel.isDel, 0)));
  if (!bounds || bounds.invalid) throw unavailable();
  return bounds;
}

async function source(tx: DbClient, actor: AdminAuthorityActor, key: string, lock = false) {
  if (lock) await tx.execute(sql`SELECT pg_advisory_xact_lock(${DISTRIBUTOR_CATALOG_LOCK_NAMESPACE},0)`);
  const tabs = tx.select({ id: tab.id, pid: tab.pid, code: tab.engTitle, version: sql<string>`xmin::text` })
    .from(tab).where(and(inArray(tab.id, [9, tabId]), eq(tab.isStore, 0), eq(tab.status, 1))).orderBy(tab.id);
  const [root, child] = await (lock ? tabs.for('share', { noWait: true }) : tabs);
  if (root?.id !== 9 || root.pid !== 0 || root.code !== 'fenxiao' || child?.pid !== 9 || child.code !== 'brokerage_set')
    throw new NotFoundException('返佣设置分类不可用');
  // A hidden or misplaced duplicate also participates in the runtime lookup.
  const rows = await tx.select({ id: config.id, name: config.menuName, tabId: config.configTabId,
    status: config.status, type: config.type, input: config.inputType, value: config.value, version: sql<string>`xmin::text`,
    fixed: sql<string>`encode(sha256(convert_to((to_jsonb(${config})-'value')::text,'UTF8')),'hex')`,
  }).from(config).where(and(eq(config.isStore, 0), inArray(config.menuName, [...keys]))).orderBy(config.id).limit(3);
  if (rows.length !== 2 || rows[0].name === rows[1].name ||
    rows.some(row => row.id < 1 || row.tabId !== tabId || row.status !== 1 || row.type !== 'text' || row.input !== 'input'))
    throw unavailable();
  let values: ReturnType<typeof rates>;
  try { values = rates(Object.fromEntries(rows.map(row => [row.name, normalizeConfigScalar(row.value)]))); }
  catch { throw unavailable(); }
  const scope = { version: JSON.stringify([root, child, await uplifts(tx)]) };
  const revision = createHmac('sha256', key)
    .update(JSON.stringify([type, actor.id, actor.authVersion, actor.expiresAt, scope, rows])).digest('hex');
  return { values, rows, revision, scope };
}

export function brokerageRates(container: Container, actor: AdminAuthorityActor, key: string, query: URLSearchParams) {
  if (query.size !== 1 || query.get('tab_id') !== '77') throw invalid();
  return adminReadSnapshot(container, async ({ db }) => {
    authorize(await loadAdminAuthorityReadActor(db, actor, grant));
    const { values, revision } = await source(db, actor, key);
    await assertAdminLegacyProductReadDeadline(db, actor);
    return { title: page, status: true, action, method: 'POST', rules: [
      { field: 'tab_id', type: 'hidden', value: tabId },
      { field: 'revision', type: 'hidden', value: revision },
      { field: 'request_id', type: 'hidden', value: crypto.randomUUID() },
      ...keys.map((field, index) => ({ field, type: 'input', title: index ? '二级返佣比例（%）' : '一级返佣比例（%）',
        value: values[field] })),
    ] };
  });
}

export function saveBrokerageRates(container: Container, actor: AdminAuthorityActor, env: Env, body: Record<string, unknown>) {
  const { revision } = body;
  if (container.db instanceof PgTransaction || body.tab_id !== tabId || typeof revision !== 'string'
    || !/^[0-9a-f]{64}$/u.test(revision) || Object.keys(body).length !== 5
    || !keys.every(key => Object.hasOwn(body, key))) throw invalid();
  const requestId = normalizeOutRequestKey(body.request_id), values = rates(body);
  return saveLegacySettings(container, actor, env, { revision, requestId, values }, {
    tabId, type, grant, page, action, keys, authorize, conflict, source,
    async check(tx, previous) {
      const bounds = await uplifts(tx);
      const [one, two] = keys.map(field => parsePercentBasisPoints(values[field], page));
      const total = (a: number, b: number) => applyBrokerageUplift(a, bounds.first) + applyBrokerageUplift(b, bounds.second);
      if (total(one, two) > 10000) throw new ValidateException('含等级上浮的两级返佣合计不得超过100%');
      // Cache keys are invalidated separately. Avoid a transient over-allocation
      // when moving commission from one level to the other.
      const [oldOne, oldTwo] = keys.map(field => parsePercentBasisPoints(String(previous[field]), page));
      if (total(Math.max(one, oldOne), Math.max(two, oldTwo)) > Math.max(10000, total(oldOne, oldTwo)))
        throw new ValidateException('请先下调原比例，确认生效后再提高另一项');
    },
  });
}
