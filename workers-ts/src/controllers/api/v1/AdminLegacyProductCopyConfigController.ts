import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import type { DbClient } from '@/lib/di';
import { systemConfig as config, systemConfigTab as tab } from '@/models/schema';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor } from '@/services/admin/AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { hasAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminReadSnapshot } from '@/services/admin/AdminReadSnapshot';
import { normalizeConfigScalar } from '@/utils/config';
import { ApiErrorCode, AuthException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

const selector = 'system_product_copy_type';
const key = 'copy_product_apikey';
const unavailable = () => new ServiceUnavailableException('商品采集配置不可用');

// Tab 41 and its two keys come from the legacy installation metadata.
// This describes the selected source, not provider authentication or quota.
async function selection(db: DbClient) {
  const tabs = await db.select({ id: tab.id, status: tab.status }).from(tab)
    .where(and(eq(tab.engTitle, 'copy_product'), eq(tab.isStore, 0))).limit(2);
  if (tabs.length !== 1 || tabs[0].id !== 41 || tabs[0].status !== 1) throw unavailable();
  const rows = await db.select({
    name: config.menuName, tab: config.configTabId, type: config.type,
    choice: sql<string | null>`case when ${config.menuName} = ${selector} then ${config.value} end`,
  }).from(config).where(and(eq(config.isStore, 0), inArray(config.menuName, [selector, key]))).limit(3);
  const mode = rows.find(row => row.name === selector), api = rows.find(row => row.name === key);
  if (!mode || mode.type !== 'radio' || rows.length !== (api ? 2 : 1) || rows.some(row => row.tab !== 41)
    || (api && api.type !== 'text')) throw unavailable();
  const value = normalizeConfigScalar(mode.choice ?? undefined);
  if (value === '1') return { system_product_copy_type: 1, provider: '一号通', api_key_configured: null };
  if (value !== '2') throw unavailable();
  // Never select the legacy API key into the Worker, including for administrators.
  const [presence] = await db.select({ present: sql<boolean>`
    CASE WHEN pg_input_is_valid(${config.value}, 'jsonb') THEN
      jsonb_typeof(${config.value}::jsonb) = 'string' AND
      (${config.value}::jsonb #>> '{}') ~ '^[^[:space:][:cntrl:]]+$' AND (${config.value}::jsonb #>> '{}') <> '0'
    ELSE ${config.value} ~ '^[A-Za-z0-9._-]+$' AND ${config.value} <> '0' END` })
    .from(config).where(and(eq(config.menuName, key), eq(config.isStore, 0), eq(config.configTabId, 41))).limit(1);
  return { system_product_copy_type: 2, provider: '99Api', api_key_configured: presence?.present === true };
}

export async function read(c: Context<AppHonoEnv>) {
  if (/[?#]/u.test(c.req.url) || ['x-store-id', 'x-tenant-id', 'x-merchant-id', 'x-supplier-id',
    'x-admin-id', 'x-method-override', 'x-http-method-override', 'x-original-method'].some(key => c.req.raw.headers.has(key)))
    throw new ValidateException('商品采集配置不接受附加参数');
  const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
  const result = await adminReadSnapshot(c.get('container'), async ({ db }) => {
    const live = await loadAdminAuthorityReadActor(db, actor, 'product_copy_config.view');
    if (live.divisionId !== 0 || (live.level !== 0 && !['product.manage', 'config.view'].every(k => hasAdminPermission(live.keys, k))))
      throw new AuthException('无权查看商品采集配置', ApiErrorCode.ERR_AUTH);
    const data = await selection(db);
    await assertAdminLegacyProductReadDeadline(db, actor);
    return data;
  }).catch(adminAuthorityWriteError);
  return jsonOk(c, result);
}
