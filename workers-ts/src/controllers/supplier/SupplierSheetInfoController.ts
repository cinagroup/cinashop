import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { readSupplierSheetInfo, SHEET_INFO_PERMISSIONS } from '@/services/supplier/SupplierSheetInfo';
import { jsonOk } from '@/utils/json';
import { metadataActor } from './SupplierMetadataRead';

export { privateResponse } from './SupplierMetadataRead';

export async function read(c: Context<AppHonoEnv>) {
  // Keep the numeric GET menu's existing order.view mapping. Adding the
  // configuration or issuance grant there would grant it to old order readers.
  const actor = await metadataActor(c, '/order/sheet_info', SHEET_INFO_PERMISSIONS);
  return jsonOk(c, await readSupplierSheetInfo(c.get('container'), actor));
}
