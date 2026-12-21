import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { DbClient } from '@/lib/di';
import { expressCompany as company, storeConfig, systemConfig as config } from '@/models/schema';
import { projectAdminWaybillTemplateCatalog } from '@/services/admin/AdminMobileFulfillmentService';
import { SUPPLIER_CONFIG_SCOPE_TYPE } from '@/services/store/StoreScopedConfigService';
import { normalizeConfigScalar } from '@/utils/config';
import { ApiException, HttpApiException, NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { listCrmebOnePassWaybillTemplates, WaybillConfigurationError } from './CrmebOnePassWaybillProvider';

const invalid = () => new ValidateException('电子面单查询参数无效');
const unavailable = () => new ServiceUnavailableException('电子面单配置不可用');
const providerError = () => new ApiException('电子面单模板服务返回异常', 502);
const carrierCode = /^[a-zA-Z0-9_-]{1,50}$/u;
const templateId = /^[a-zA-Z0-9_.:-]{1,255}$/u;
const senderFields = ['open', 'id', 'temp_id', 'to_name', 'to_tel', 'to_address'];
const catalogFields = ['open', 'siid'];

export type WaybillReadScope = { type: 'platform' } | { type: 'supplier'; supplierId: number };

async function readSettings(tx: DbClient, scope: WaybillReadScope, fields: string[]) {
  if (scope.type === 'supplier' && (!Number.isInteger(scope.supplierId) || scope.supplierId <= 0 || scope.supplierId > 2147483647))
    throw invalid();
  const prefix = scope.type === 'supplier' ? 'store_config_export_' : 'config_export_';
  const keys = fields.map(field => prefix + field);
  const rows = scope.type === 'supplier' ? await tx.select({ name: storeConfig.keyName, revision: sql<string>`xmin::text`,
    value: sql<string | null>`case when octet_length(${storeConfig.value}) <= 2048 then ${storeConfig.value} end`,
  }).from(storeConfig).where(and(eq(storeConfig.type, SUPPLIER_CONFIG_SCOPE_TYPE), eq(storeConfig.relationId, scope.supplierId),
    inArray(storeConfig.keyName, keys))).orderBy(storeConfig.id).limit(keys.length + 1)
    : await tx.select({ name: config.menuName, revision: sql<string>`xmin::text`,
    value: sql<string | null>`case when octet_length(${config.value}) <= 2048 then ${config.value} end`,
  }).from(config).where(and(eq(config.isStore, 0), inArray(config.menuName, keys))).orderBy(config.id).limit(keys.length + 1);
  const result = new Map<string, string>();
  for (const row of rows) {
    if (result.has(row.name) || row.value === null) throw unavailable();
    const value = normalizeConfigScalar(row.value);
    if (/^[\[{"\]]|[\p{Cc}\p{Cf}<>]/u.test(value)) throw unavailable();
    result.set(row.name, value);
  }
  const get = (field: string) => result.get(prefix + field) ?? '';
  return { get, revisions: rows.map(row => [row.name, row.revision]) };
}

// The legacy status check requires at least one of these platform defaults.
// Do not substitute config_export_open, a supplier default or a local template.
export async function platformDumpDefaults(tx: DbClient) {
  const fields = ['siid', 'com', 'to_name', 'to_tel', 'to_address'];
  const { get, revisions } = await readSettings(tx, { type: 'platform' }, fields);
  return { configured: fields.some(field => !['', '0', 'null', 'false'].includes(get(field))), revisions };
}

async function settings(tx: DbClient, scope: WaybillReadScope, fields: string[]) {
  const result = await readSettings(tx, scope, fields);
  if (!['1', 'true', 'on', 'yes'].includes(result.get('open').toLowerCase())) throw unavailable();
  return result;
}

// The service directory is used before syncing a carrier or enabling order
// printing. Only the platform printer setting selects the provider protocol.
export async function platformCatalogSource(tx: DbClient, code: string) {
  if (!carrierCode.test(code)) throw invalid();
  const { get, revisions } = await readSettings(tx, { type: 'platform' }, ['siid']);
  return { company: { code }, revisions, cloudPrinterConfigured: configuredPrinter(get('siid')) };
}

function configuredPrinter(printer: string) {
  if (printer && !/^[A-Za-z0-9]{10,50}$/u.test(printer)) throw unavailable();
  return Boolean(printer);
}

async function carrier(tx: DbClient, by: { id: number } | { code: string }) {
  const rows = await tx.select({ id: company.id, code: company.code, name: company.name, revision: sql<string>`xmin::text` })
    .from(company).where(and(eq(company.isShow, 1), eq(company.status, 1),
      'id' in by ? eq(company.id, by.id) : eq(company.code, by.code))).limit(2);
  if (!rows.length) throw new NotFoundException('快递公司不可用');
  const [row] = rows;
  if (rows.length !== 1 || row.id <= 0 || !row.name.trim() || !carrierCode.test(row.code)) throw unavailable();
  return row;
}

export async function readSheetDefaults(tx: DbClient, scope: WaybillReadScope) {
  const { get } = await settings(tx, scope, senderFields);
  const id = get('id'), express_temp_id = get('temp_id'), to_name = get('to_name');
  const to_tel = get('to_tel'), to_add = get('to_address');
  if (scope.type === 'supplier' && (!id || !express_temp_id || !to_name || !to_tel || !to_add)) throw unavailable();
  if ((id && (!/^[1-9][0-9]{0,9}$/u.test(id) || Number(id) > 2147483647))
    || (express_temp_id && !templateId.test(express_temp_id)) || [...to_name].length > 128
    || (to_tel && !/^[+0-9() -]{5,32}$/u.test(to_tel)) || [...to_add].length > 255) throw unavailable();
  if (id) await carrier(tx, { id: Number(id) });
  return { express_temp_id, to_name, id, to_tel, to_add };
}

export async function templateSource(tx: DbClient, scope: WaybillReadScope, code: string) {
  const { get, revisions } = await settings(tx, scope, catalogFields);
  const cloudPrinterConfigured = configuredPrinter(get('siid'));
  return { company: await carrier(tx, { code }), revisions, cloudPrinterConfigured };
}

export function requireInteractiveCatalogRequest(request: Request) {
  const headers = request.headers;
  if (['purpose', 'sec-purpose', 'x-purpose', 'x-moz'].some(key => headers.has(key))
      || (headers.get('sec-fetch-site') ?? 'same-origin') !== 'same-origin'
      || (headers.get('sec-fetch-dest') ?? 'empty') !== 'empty') throw new ValidateException('请在发货页面查询面单模板');
}

async function loadTemplates(env: Env, source: Awaited<ReturnType<typeof platformCatalogSource>>) {
  try {
    const raw = await listCrmebOnePassWaybillTemplates({
      accessKey: env.CRMEB_ONEPASS_ACCESS_KEY, secretKey: env.CRMEB_ONEPASS_SECRET_KEY,
    }, { carrierCode: source.company.code, cloudPrinterConfigured: source.cloudPrinterConfigured });
    const sourceRows = Array.isArray(raw) ? raw : (raw as { data?: unknown } | null)?.data;
    if (!Array.isArray(sourceRows) || sourceRows.length > 100) throw providerError();
    for (const entry of sourceRows) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw providerError();
      const { temp_id, tempId } = entry;
      for (const value of [temp_id, tempId]) {
        if (value != null && typeof value !== 'string' && !Number.isSafeInteger(value)) throw providerError();
      }
      if (temp_id != null && tempId != null && String(temp_id) !== String(tempId)) throw providerError();
    }
    const catalog = projectAdminWaybillTemplateCatalog(raw);
    const ids = new Set<string>();
    for (const row of catalog.data) {
      if (!templateId.test(row.temp_id) || ids.has(row.temp_id) || /[<>\p{Cf}]/u.test(row.title)) throw providerError();
      ids.add(row.temp_id);
      if (row.pic) {
        if (!/^https:\/\/[^/\\\s]/iu.test(row.pic) || /[\\\s]/u.test(row.pic)) throw providerError();
        const url = new URL(row.pic);
        if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw providerError();
      }
    }
    return catalog;
  } catch (error) {
    if (error instanceof WaybillConfigurationError) throw unavailable();
    throw providerError();
  }
}

export function requestedCarrier(query: URLSearchParams) {
  const code = query.get('com');
  if (query.size !== 1 || !code || !carrierCode.test(code)) throw invalid();
  return code;
}

export async function checkedWaybillCatalog(env: Env, read: () => ReturnType<typeof platformCatalogSource>) {
  const before = await read();
  // Close the first read-only transaction before the external catalog lookup.
  // No order, carrier account, printer ID or sender details reach this call.
  const catalog = await loadTemplates(env, before);
  const after = await read();
  if (JSON.stringify(before) !== JSON.stringify(after)) throw new HttpApiException('面单配置已变化，请重新查询', 409, 409);
  return catalog;
}
