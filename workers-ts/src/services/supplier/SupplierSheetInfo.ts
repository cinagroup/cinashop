import { and, eq, inArray } from 'drizzle-orm';
import type { Container } from '@/lib/di';
import { expressCompany, storeConfig } from '@/models/schema';
import { SUPPLIER_CONFIG_SCOPE_TYPE } from '@/services/store/StoreScopedConfigService';
import { normalizeConfigScalar } from '@/utils/config';
import { ValidateException } from '@/utils/errors';
import { supplierReadSnapshot } from './SupplierReadSupport';
import { assertSupplierVideoAuthority, type SupplierVideoActor } from './SupplierVideoAuthority';

export const SHEET_INFO_PERMISSIONS = ['supplier.order.view', 'supplier.waybill.manage', 'supplier.config.view'] as const;
const fields = ['open', 'id', 'temp_id', 'to_name', 'to_tel', 'to_address'] as const;
const keys = fields.map(suffix => 'store_config_export_' + suffix);
const invalid = () => new ValidateException('请核对本店电子面单配置');

// Stored values may be JSON scalars or legacy bare strings. Never echo a
// malformed serialized object (which can contain unrelated credentials).
export function readSheetConfigScalar(value: string) {
  const raw = value.trim();
  if (/[\p{Cc}\p{Cs}]/u.test(value)) throw invalid();
  if (raw.startsWith('"') || raw.endsWith('"')) {
    try {
      const scalar: unknown = JSON.parse(raw);
      if (typeof scalar !== 'string' || /[\p{Cc}\p{Cs}]/u.test(scalar)) throw invalid();
    } catch { throw invalid(); }
  }
  const scalar = normalizeConfigScalar(raw);
  if (/^[\[{]/u.test(scalar) || scalar === 'null') throw invalid();
  return scalar;
}

/** Preview issuer defaults only. No provider, printer, credential or job access. */
export function readSupplierSheetInfo(container: Container, actor: SupplierVideoActor) {
  return supplierReadSnapshot(container, async db => {
    await assertSupplierVideoAuthority(db, actor, SHEET_INFO_PERMISSIONS);
    const rows = await db.select({ key: storeConfig.keyName, value: storeConfig.value })
      .from(storeConfig).where(and(eq(storeConfig.type, SUPPLIER_CONFIG_SCOPE_TYPE),
        eq(storeConfig.relationId, actor.supplierId), inArray(storeConfig.keyName, keys)))
      .limit(keys.length + 1);
    if (rows.length !== keys.length) throw invalid();
    const byKey = new Map(rows.map(row => [row.key, readSheetConfigScalar(row.value)]));
    if (byKey.size !== keys.length) throw invalid();
    const field = (suffix: typeof fields[number], max: number, min = 1) => {
      const value = byKey.get('store_config_export_' + suffix);
      if (!value || [...value].length < min || [...value].length > max) throw invalid();
      return value;
    };
    if (!['1', 'true', 'yes', 'on'].includes(field('open', 4).toLowerCase())) throw invalid();
    const id = field('id', 10);
    if (!/^[1-9]\d*$/.test(id) || Number(id) > 2147483647) throw invalid();
    const [carrier] = await db.select({ name: expressCompany.name, code: expressCompany.code })
      .from(expressCompany).where(and(eq(expressCompany.id, Number(id)),
        eq(expressCompany.status, 1), eq(expressCompany.isShow, 1))).limit(1);
    if (!carrier?.name.trim() || !carrier.code.trim()) throw invalid();
    const info = { id, express_temp_id: field('temp_id', 255), to_name: field('to_name', 128),
      to_tel: field('to_tel', 32, 5), to_add: field('to_address', 255) };
    await assertSupplierVideoAuthority(db, actor, SHEET_INFO_PERMISSIONS);
    return info;
  });
}
