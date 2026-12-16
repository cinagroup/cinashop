import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { readSupplierSheetInfo, SHEET_INFO_PERMISSIONS } from '@/services/supplier/SupplierSheetInfo';
import { readSupplierWaybillTemplates } from '@/services/supplier/SupplierWaybillTemplates';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { metadataActor } from './SupplierMetadataRead';

export { privateResponse } from './SupplierMetadataRead';

export async function read(c: Context<AppHonoEnv>) {
  // Keep the numeric GET menu's existing order.view mapping. Adding the
  // configuration or issuance grant there would grant it to old order readers.
  const actor = await metadataActor(c, '/order/sheet_info', SHEET_INFO_PERMISSIONS);
  return jsonOk(c, await readSupplierSheetInfo(c.get('container'), actor));
}

export function templates(c: Context<AppHonoEnv>) {
  return templateCatalog(c, '/order/express/temp');
}

// The supplier PHP target is missing. Use the reviewed catalog projection,
// never the unfiltered provider response from the analogous PHP expr_temp.
export function exprTemplates(c: Context<AppHonoEnv>) {
  return templateCatalog(c, '/order/expr/temp');
}

async function templateCatalog(c: Context<AppHonoEnv>, path: '/order/express/temp' | '/order/expr/temp') {
  const actor = await metadataActor(c, path, SHEET_INFO_PERMISSIONS);
  const params = new URL(c.req.url).searchParams;
  const code = params.get('com');
  if (params.size !== 1 || !code || !/^[A-Za-z0-9_-]{1,50}$/.test(code)) {
    throw new ValidateException('请提供唯一的快递公司编码');
  }
  return jsonOk(c, await readSupplierWaybillTemplates(c.get('container'), c.env, actor, code));
}
