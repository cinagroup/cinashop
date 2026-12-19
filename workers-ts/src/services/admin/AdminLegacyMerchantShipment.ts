import { and, eq, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { Container } from '@/lib/di';
import { systemConfig } from '@/models/schema';
import { readCrmebMerchantShipment, WaybillConfigurationError, WaybillPreflightError,
  type MerchantShipmentInquiry } from '@/services/waybill/CrmebOnePassWaybillProvider';
import { normalizeConfigScalar } from '@/utils/config';
import { ApiErrorCode, ApiException, AuthException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';
import { parseLevelActivationJson } from './AdminLevelActivationInput';
import { adminReadSnapshot } from './AdminReadSnapshot';

const invalid = () => new ValidateException('请核对快递编码、寄件与收件地址、重量和业务类型');
const unavailable = () => new ServiceUnavailableException('商家寄件服务不可用');
const upstream = () => new ApiException('商家寄件服务响应异常', 502);
const carrier = /^[a-zA-Z0-9_-]{1,50}$/u;
const identifier = /^[a-zA-Z0-9_.:-]{1,128}$/u;
const unsafe = /[\p{Cc}\p{Cf}\p{Cs}<>\uFFFD]/u;
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

function address(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || value.trim() === '0' || [...value].length > 255 || unsafe.test(value)) throw invalid();
  return value.trim();
}

export function shipmentPriceInput(body: Record<string, unknown>): MerchantShipmentInquiry {
  const fields = ['kuaidicom', 'send_address', 'address', 'weight', 'service_type'];
  if (Object.keys(body).some(key => !fields.includes(key))) throw invalid();
  const { kuaidicom, weight = '', service_type = '' } = body;
  if (typeof kuaidicom !== 'string' || !carrier.test(kuaidicom) || kuaidicom === '0') throw invalid();
  if (weight !== '' && ((typeof weight !== 'string' && typeof weight !== 'number')
    || !/^(?:0|[1-9]\d{0,5})(?:\.\d{1,3})?$/u.test(String(weight)) || Number(weight) <= 0)) throw invalid();
  if (service_type !== '' && ((typeof service_type !== 'string' && !Number.isSafeInteger(service_type))
    || !identifier.test(String(service_type)) || /^-\d+$/u.test(String(service_type)))) throw invalid();
  return { operation: 'price', kuaidicom, send_address: address(body.send_address), address: address(body.address),
    weight: String(weight), service_type: String(service_type) };
}

function previewImage(value: unknown) {
  if (typeof value !== 'string' || value.length > 512 || unsafe.test(value) || /[\s?#\\]/u.test(value)) throw upstream();
  if (value === '') return '';
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || !value.startsWith('https://')) throw upstream();
  return value;
}

function template(raw: unknown, title: string) {
  if (!record(raw)) throw upstream();
  const item: Record<string, string | number> = { title };
  for (const key of ['temp_id', 'tempId', 'tempid', 'id', 'value', 'service_type']) {
    if (!Object.hasOwn(raw, key)) continue;
    const value = raw[key];
    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) item[key] = value;
    else if (typeof value === 'string' && identifier.test(value)) item[key] = value;
    else throw upstream();
  }
  if (Object.keys(item).length === 1) throw upstream();
  if (Object.hasOwn(raw, 'pic')) item.pic = previewImage(raw.pic);
  return item;
}

function catalog(data: unknown) {
  if (!Array.isArray(data) || data.length > 500) throw upstream();
  const seen = new Set<string>();
  let count = 0;
  return data.map(raw => {
    if (!record(raw)) throw upstream();
    const { label, value, list } = raw;
    if (typeof label !== 'string' || !label.trim() || label !== label.trim() || label.length > 64 || unsafe.test(label)
      || typeof value !== 'string' || !carrier.test(value) || value === '0' || seen.has(value.toLowerCase())
      || !Array.isArray(list) || list.length > 200 || (count += list.length) > 2000) throw upstream();
    seen.add(value.toLowerCase());
    return { label, code: value, value: label, list: list.map((item, i) => template(item, label + '模版' + (i + 1))) };
  });
}

function money(value: unknown) {
  if ((typeof value !== 'number' && typeof value !== 'string') || !/^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/u.test(String(value)))
    throw upstream();
  return value;
}

function price(data: unknown) {
  if (!record(data)) return money(data);
  const amounts: Record<string, string | number> = {};
  for (const key of ['price', 'total_price', 'amount', 'fee']) {
    if (Object.hasOwn(data, key)) amounts[key] = money(data[key]);
  }
  if (!Object.keys(amounts).length) throw upstream();
  return amounts;
}

function project(text: string, operation: MerchantShipmentInquiry['operation']) {
  try {
    const envelope = parseLevelActivationJson(text);
    if (!record(envelope) || (envelope.status !== 200 && envelope.status !== '200')) throw upstream();
    return operation === 'catalog' ? catalog(envelope.data) : price(envelope.data);
  } catch { throw upstream(); }
}

function access(container: Container, actor: AdminAuthorityActor, operation: MerchantShipmentInquiry['operation']) {
  return adminReadSnapshot(container, async ({ db }) => {
    const grant = operation === 'catalog' ? 'shipment_catalog.view' : 'shipment_quote.view';
    const live = await loadAdminAuthorityReadActor(db, actor, grant);
    if (live.divisionId !== 0 || (live.level !== 0 && !['order.manage', 'waybill.manage'].every(k => hasAdminPermission(live.keys, k))))
      throw new AuthException('无权查询商家寄件', ApiErrorCode.ERR_AUTH);
    // The historical merchant-shipment switch is spelled "shippment". Do not reuse the label-printing switch.
    const rows = await db.select({ id: systemConfig.id, revision: sql<string>`xmin::text`, value: systemConfig.value })
      .from(systemConfig).where(and(eq(systemConfig.isStore, 0), eq(systemConfig.menuName, 'config_shippment_open'))).limit(2);
    if (rows.length !== 1 || !['1', 'true', 'on', 'yes'].includes(normalizeConfigScalar(rows[0].value).toLowerCase())) throw unavailable();
    await assertAdminLegacyProductReadDeadline(db, actor);
    return rows[0].id + ':' + rows[0].revision;
  }).catch(adminAuthorityWriteError);
}

export async function merchantShipmentInquiry(container: Container, actor: AdminAuthorityActor, env: Env, input: MerchantShipmentInquiry) {
  const read = () => access(container, actor, input.operation);
  const first = await read();
  const authorize = async () => { if (await read() !== first) throw unavailable(); };
  // No transaction remains open during either provider request.
  const text = await readCrmebMerchantShipment({
    accessKey: env.CRMEB_ONEPASS_ACCESS_KEY, secretKey: env.CRMEB_ONEPASS_SECRET_KEY,
  }, input, authorize).catch(error => {
    if (error instanceof WaybillConfigurationError) throw unavailable();
    if (error instanceof WaybillPreflightError) throw upstream();
    throw error;
  });
  const data = project(text, input.operation);
  await authorize();
  return data;
}
