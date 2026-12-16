import { and, eq } from 'drizzle-orm';
import type { Env } from '@/env';
import type { Container } from '@/lib/di';
import { expressCompany, storeConfig } from '@/models/schema';
import { SUPPLIER_CONFIG_SCOPE_TYPE } from '@/services/store/StoreScopedConfigService';
import { lookupWaybillTemplates } from '@/services/waybill/WaybillTemplateCatalog';
import { HttpApiException, ValidateException } from '@/utils/errors';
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

export async function readSupplierWaybillTemplates(container: Container, env: Env, actor: SupplierVideoActor, code: string) {
  const before = await lookupContext(container, actor, code);
  const result = await lookupWaybillTemplates(env, code, Boolean(before.printer));
  const after = await lookupContext(container, actor, code);
  if (after.carrier !== before.carrier || after.printer !== before.printer) {
    throw new HttpApiException('面单配置已变化，请重新查询', 409, 409);
  }
  return result;
}
