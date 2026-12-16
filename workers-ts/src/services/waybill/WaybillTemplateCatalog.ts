import type { Env } from '@/env';
import { ApiException, ValidateException } from '@/utils/errors';
import { listCrmebOnePassWaybillTemplates, WaybillConfigurationError } from './CrmebOnePassWaybillProvider';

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

export async function lookupWaybillTemplates(env: Env, code: string, cloudPrinterConfigured: boolean) {
  // No SQL transaction is held while the provider authenticates and lists
  // templates. Neither the printer ID nor any order or address is sent.
  let raw: unknown;
  try {
    raw = await listCrmebOnePassWaybillTemplates({
      accessKey: env.CRMEB_ONEPASS_ACCESS_KEY, secretKey: env.CRMEB_ONEPASS_SECRET_KEY,
    }, { carrierCode: code, cloudPrinterConfigured });
  } catch (error) {
    if (error instanceof WaybillConfigurationError) throw new ValidateException('电子面单模板服务尚未配置');
    throw unavailable();
  }
  return catalog(raw);
}
