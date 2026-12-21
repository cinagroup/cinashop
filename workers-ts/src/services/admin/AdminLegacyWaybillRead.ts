import { legacyAccountEnabled, loginRevision, readLegacyPlatform } from '@/services/waybill/LegacyPlatformAccount';
import { readOnePassAccount, readOnePassMeals } from '@/services/waybill/OnePassAccount';
import { onePassUsage, usageQuery } from '@/services/waybill/OnePassUsage';
import { requireActiveSupplier, supplierSelector } from './AdminSupplierOrderScope';
import type { Env } from '@/env';
import type { Container, DbClient } from '@/lib/di';
import { listCrmebOnePassExpressCatalog, WaybillConfigurationError } from '@/services/waybill/CrmebOnePassWaybillProvider';
import { platformDumpDefaults, platformCatalogSource, checkedWaybillCatalog, readSheetDefaults, requestedCarrier, templateSource } from '@/services/waybill/LegacyWaybillRead';
import { ApiException, ServiceUnavailableException, ApiErrorCode, AuthException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

function snapshot<T>(container: Container, actor: AdminAuthorityActor, permission: string, read: (tx: DbClient) => Promise<T>,
  required = ['order.manage', 'waybill.manage']) {
  return adminReadSnapshot(container, async ({ db }) => {
    const live = await loadAdminAuthorityReadActor(db, actor, permission);
    if (live.divisionId !== 0 || (live.level !== 0 && !required.every(k => hasAdminPermission(live.keys, k))))
      throw new AuthException('无权查询平台发货设置', ApiErrorCode.ERR_AUTH);
    const result = await read(db);
    await assertAdminLegacyProductReadDeadline(db, actor);
    return result;
  }).catch(adminAuthorityWriteError);
}

export function platformSheetInfo(container: Container, actor: AdminAuthorityActor, query: URLSearchParams) {
  if (query.size) throw new ValidateException('电子面单查询参数无效');
  return snapshot(container, actor, 'waybill_sender.view', tx => readSheetDefaults(tx, { type: 'platform' }));
}

export async function platformWaybillTemplates(container: Container, actor: AdminAuthorityActor, env: Env, query: URLSearchParams) {
  const code = requestedCarrier(query);
  return checkedWaybillCatalog(env, () => snapshot(container, actor, 'waybill_templates.view',
    tx => templateSource(tx, { type: 'platform' }, code)));
}

// A platform user must deliberately choose a single active supplier. An absent
// selector never reads the platform's settings, even on a shared carrier.
const delegated = ['order.manage', 'waybill.manage', 'supplier_directory.view'];

export function supplierSheetInfo(container: Container, actor: AdminAuthorityActor, query: URLSearchParams) {
  const scope = supplierSelector(query);
  if (query.size !== 1) throw new ValidateException('供应商发件查询参数无效');
  return snapshot(container, actor, 'supplier_waybill_sender.view', async tx => {
    await requireActiveSupplier(tx, scope.supplierId);
    return readSheetDefaults(tx, scope);
  }, delegated);
}

export async function supplierWaybillTemplates(container: Container, actor: AdminAuthorityActor, env: Env, query: URLSearchParams) {
  const scope = supplierSelector(query);
  const params = new URLSearchParams(query);
  params.delete('supplier_id');
  const code = requestedCarrier(params);
  return checkedWaybillCatalog(env, () => snapshot(container, actor, 'supplier_waybill_templates.view', async tx => {
    const supplier = await requireActiveSupplier(tx, scope.supplierId);
    return { ...await templateSource(tx, scope, code), supplier };
  }, delegated));
}

// Independent of order fulfilment. Never synchronize the local carrier table,
// enable logistics or create an order when browsing the provider directory.
const directoryGrants = ['express.manage', 'waybill.manage'];

export async function serviceCarriers(container: Container, actor: AdminAuthorityActor, env: Env, query: URLSearchParams) {
  if (query.size) throw new ValidateException('物流公司目录不接受查询参数');
  const authorize = () => snapshot(container, actor, 'serve_carriers.view', async () => undefined, directoryGrants);
  await authorize();
  let companies;
  try {
    const rows = await listCrmebOnePassExpressCatalog({
      accessKey: env.CRMEB_ONEPASS_ACCESS_KEY, secretKey: env.CRMEB_ONEPASS_SECRET_KEY,
    });
    companies = rows.map(({ code, name }) => {
      if (/[<>\p{Cf}]/u.test(name)) throw Error('invalid carrier');
      return { code, name };
    });
  } catch (error) {
    if (error instanceof WaybillConfigurationError) throw new ServiceUnavailableException('平台物流服务配置不可用');
    throw new ApiException('平台物流公司目录读取失败', 502);
  }
  await authorize();
  return { data: companies };
}

export async function serviceTemplates(container: Container, actor: AdminAuthorityActor, env: Env, query: URLSearchParams) {
  const code = requestedCarrier(query);
  return checkedWaybillCatalog(env, () => snapshot(container, actor, 'serve_templates.view',
    tx => platformCatalogSource(tx, code), directoryGrants));
}

export function serviceUsage(container: Container, actor: AdminAuthorityActor, env: Env, query: URLSearchParams) {
  return onePassUsage(env, usageQuery(query), () => snapshot(container, actor, 'serve_records.view',
    async () => undefined, directoryGrants));
}

export function serviceAccount(container: Container, actor: AdminAuthorityActor, env: Env, query: URLSearchParams) {
  if (query.size) throw new ValidateException('一号通平台账号查询不接受参数');
  if (legacyAccountEnabled(env)) return readLegacyPlatform(env, () => snapshot(container, actor, 'serve_account.view',
    db => loginRevision(db, env, true), [...directoryGrants, 'notification.view', 'sms_account.view']));
  return readOnePassAccount(env, 'account', () => snapshot(container, actor, 'serve_account.view',
    async () => null, [...directoryGrants, 'notification.view', 'sms_account.view']));
}

export function serviceDumpOpen(container: Container, actor: AdminAuthorityActor, env: Env, query: URLSearchParams) {
  if (query.size) throw new ValidateException('电子面单状态查询不接受参数');
  return readOnePassAccount(env, 'dump', () => snapshot(container, actor, 'serve_dump.view',
    platformDumpDefaults, directoryGrants));
}

export function serviceMeals(container: Container, actor: AdminAuthorityActor, env: Env, query: URLSearchParams) {
  return readOnePassMeals(env, query, () => snapshot(container, actor, 'serve_meals.view',
    async () => null, directoryGrants));
}
