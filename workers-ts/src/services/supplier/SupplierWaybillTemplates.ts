import { and, eq } from 'drizzle-orm';
import type { Env } from '@/env';
import type { Container } from '@/lib/di';
import { expressCompany, storeConfig } from '@/models/schema';
import { SUPPLIER_CONFIG_SCOPE_TYPE } from '@/services/store/StoreScopedConfigService';
import { listCrmebOnePassWaybillTemplates, WaybillConfigurationError } from '@/services/waybill/CrmebOnePassWaybillProvider';
import { ApiException, HttpApiException, ValidateException } from '@/utils/errors';
import { supplierReadSnapshot } from './SupplierReadSupport';
import { readSheetConfigScalar, SHEET_INFO_PERMISSIONS } from './SupplierSheetInfo';
import { assertSupplierVideoAuthority, type SupplierVideoActor } from './SupplierVideoAuthority';

function lookupContext(container: Container, actor: SupplierVideoActor, code: string) {
  return supplierReadSnapshot(container, async db => {
    await assertSupplierVideoAuthority(db, actor, SHEET_INFO_PERMISSIONS);
    const carriers = await db.select({ id: expressCompany.id, name: expressCompany.name })
      .from(expressCompany).where(and(eq(expressCompany.code, code), eq(expressCompany.isShow, 1),
        eq(expressCompany.status, 1))).limit(2);
    if (carriers.length !== 1 || !carriers[0].name.trim()) throw new ValidateException('请核对快递公司');
    // A new account can choose a template before enabling issuance. Only a
    // saved, tenant-owned printer determines which catalog the issuer uses.
    const settings = await db.select({ value: storeConfig.value }).from(storeConfig)
      .where(and(eq(storeConfig.type, SUPPLIER_CONFIG_SCOPE_TYPE), eq(storeConfig.relationId, actor.supplierId),
        eq(storeConfig.keyName, 'store_config_export_siid'))).limit(2);
    const printer = settings.length ? readSheetConfigScalar(settings[0].value) : '';
    if (settings.length > 1 || (printer && !/^[A-Za-z0-9]{10,50}$/.test(printer))) {
      throw new ValidateException('请核对本店云打印机配置');
    }
    return { carrier: carriers[0].id, printer };
  });
}

const unavailable = () => new ApiException('电子面单模板服务暂不可用', 502);
function field(value: unknown, maximum: number) {
  if (typeof value !== 'string' && !Number.isSafeInteger(value)) throw unavailable();
  const text = String(value).trim();
  if (!text || text.length > maximum || /[\p{Cc}\p{Cs}]/u.test(String(value))) throw unavailable();
  return text;
}

function catalog(raw: unknown) {
  const rows = Array.isArray(raw) ? raw : (raw as { data?: unknown } | null)?.data;
  if (!Array.isArray(rows) || rows.length > 100) throw unavailable();
  const ids = new Set<string>();
  const data = rows.map(value => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw unavailable();
    const row = value as Record<string, unknown>;
    const title = field(row.title, 128);
    const temp_id = field(row.temp_id ?? row.tempId, 255);
    if (ids.has(temp_id) || (row.tempId != null && field(row.tempId, 255) !== temp_id)) throw unavailable();
    ids.add(temp_id);
    const pic = row.pic == null || row.pic === '' ? '' : field(row.pic, 512);
    if (pic) {
      let url: URL;
      try { url = new URL(pic); } catch { throw unavailable(); }
      if (!/^https:\/\/[^/\\\s]/i.test(pic) || /[\\\s]/.test(pic) || url.username || url.password) throw unavailable();
    }
    return { title, temp_id, pic };
  });
  return { data };
}

export async function readSupplierWaybillTemplates(container: Container, env: Env, actor: SupplierVideoActor, code: string) {
  const before = await lookupContext(container, actor, code);
  // No SQL transaction is held while the provider authenticates and lists
  // templates. Neither the printer ID nor any order or address is sent.
  let raw: unknown;
  try {
    raw = await listCrmebOnePassWaybillTemplates({
      accessKey: env.CRMEB_ONEPASS_ACCESS_KEY, secretKey: env.CRMEB_ONEPASS_SECRET_KEY,
    }, { carrierCode: code, cloudPrinterConfigured: Boolean(before.printer) });
  } catch (error) {
    if (error instanceof WaybillConfigurationError) throw new ValidateException('电子面单模板服务尚未配置');
    throw unavailable();
  }
  const result = catalog(raw);
  const after = await lookupContext(container, actor, code);
  if (after.carrier !== before.carrier || after.printer !== before.printer) {
    throw new HttpApiException('面单配置已变化，请重新查询', 409, 409);
  }
  return result;
}
