import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { Container, DbClient } from '@/lib/di';
import { expressCompany as company, systemConfig as config } from '@/models/schema';
import { listCrmebOnePassWaybillTemplates, WaybillConfigurationError } from '@/services/waybill/CrmebOnePassWaybillProvider';
import { normalizeConfigScalar } from '@/utils/config';
import { ApiErrorCode, ApiException, AuthException, HttpApiException, NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { projectAdminWaybillTemplateCatalog } from './AdminMobileFulfillmentService';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

const invalid = () => new ValidateException('电子面单查询参数无效');
const unavailable = () => new ServiceUnavailableException('电子面单配置不可用');
const providerError = () => new ApiException('电子面单模板服务返回异常', 502);
const carrierCode = /^[a-zA-Z0-9_-]{1,50}$/u;
const templateId = /^[a-zA-Z0-9_.:-]{1,255}$/u;
const senderFields = ['open', 'id', 'temp_id', 'to_name', 'to_tel', 'to_address'];
const catalogFields = ['open', 'siid'];

async function settings(tx: DbClient, fields: string[]) {
  const keys = fields.map(field => 'config_export_' + field);
  const rows = await tx.select({ name: config.menuName, revision: sql<string>`xmin::text`,
    value: sql<string | null>`case when octet_length(${config.value}) <= 2048 then ${config.value} end`,
  }).from(config).where(and(eq(config.isStore, 0), inArray(config.menuName, keys))).orderBy(config.id).limit(keys.length + 1);
  const result = new Map<string, string>();
  for (const row of rows) {
    if (result.has(row.name) || row.value === null) throw unavailable();
    const value = normalizeConfigScalar(row.value);
    if (/^[\[{"\]]|[\p{Cc}\p{Cf}<>]/u.test(value)) throw unavailable();
    result.set(row.name, value);
  }
  const get = (field: string) => result.get('config_export_' + field) ?? '';
  if (!['1', 'true', 'on', 'yes'].includes(get('open').toLowerCase())) throw unavailable();
  return { get, revisions: rows.map(row => [row.name, row.revision]) };
}

function snapshot<T>(container: Container, actor: AdminAuthorityActor, permission: string, read: (tx: DbClient) => Promise<T>) {
  return adminReadSnapshot(container, async ({ db }) => {
    const live = await loadAdminAuthorityReadActor(db, actor, permission);
    if (live.divisionId !== 0 || (live.level !== 0 && !['order.manage', 'waybill.manage'].every(k => hasAdminPermission(live.keys, k))))
      throw new AuthException('无权查询平台发货设置', ApiErrorCode.ERR_AUTH);
    const result = await read(db);
    await assertAdminLegacyProductReadDeadline(db, actor);
    return result;
  }).catch(adminAuthorityWriteError);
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

export function platformSheetInfo(container: Container, actor: AdminAuthorityActor, query: URLSearchParams) {
  if (query.size) throw invalid();
  return snapshot(container, actor, 'waybill_sender.view', async tx => {
    const { get } = await settings(tx, senderFields);
    const id = get('id'), express_temp_id = get('temp_id'), to_name = get('to_name');
    const to_tel = get('to_tel'), to_add = get('to_address');
    if ((id && (!/^[1-9][0-9]{0,9}$/u.test(id) || Number(id) > 2147483647))
      || (express_temp_id && !templateId.test(express_temp_id)) || [...to_name].length > 128
      || (to_tel && !/^[+0-9() -]{5,32}$/u.test(to_tel)) || [...to_add].length > 255) throw unavailable();
    if (id) await carrier(tx, { id: Number(id) });
    return { express_temp_id, to_name, id, to_tel, to_add };
  });
}

async function templateSource(tx: DbClient, code: string) {
  const { get, revisions } = await settings(tx, catalogFields);
  const printer = get('siid');
  if (printer && !/^[A-Za-z0-9]{10,50}$/u.test(printer)) throw unavailable();
  return { company: await carrier(tx, { code }), revisions, cloudPrinterConfigured: Boolean(printer) };
}

async function loadTemplates(env: Env, source: Awaited<ReturnType<typeof templateSource>>) {
  try {
    const raw = await listCrmebOnePassWaybillTemplates({
      accessKey: env.CRMEB_ONEPASS_ACCESS_KEY, secretKey: env.CRMEB_ONEPASS_SECRET_KEY,
    }, { carrierCode: source.company.code, cloudPrinterConfigured: source.cloudPrinterConfigured });
    const catalog = projectAdminWaybillTemplateCatalog(raw);
    const ids = new Set<string>();
    for (const row of catalog.data) {
      if (!templateId.test(row.temp_id) || ids.has(row.temp_id) || /[<>\p{Cf}]/u.test(row.title)) throw providerError();
      ids.add(row.temp_id);
      if (row.pic) {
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

export async function platformWaybillTemplates(container: Container, actor: AdminAuthorityActor, env: Env, query: URLSearchParams) {
  const code = requestedCarrier(query);
  const read = () => snapshot(container, actor, 'waybill_templates.view', tx => templateSource(tx, code));
  const before = await read();
  // Close the first read-only transaction before the external catalog lookup.
  // No order, carrier account, printer ID or sender details reach this call.
  const catalog = await loadTemplates(env, before);
  const after = await read();
  if (JSON.stringify(before) !== JSON.stringify(after)) throw new HttpApiException('面单配置已变化，请重新查询', 409, 409);
  return catalog;
}
