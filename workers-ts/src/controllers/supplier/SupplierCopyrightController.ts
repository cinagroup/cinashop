import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { supplierReadSnapshot } from '@/services/supplier/SupplierReadSupport';
import { assertSupplierVideoAuthority } from '@/services/supplier/SupplierVideoAuthority';
import { SystemConfigService } from '@/services/system/SystemConfigService';
import { jsonOk } from '@/utils/json';
import { metadataActor } from './SupplierMetadataRead';

export { privateResponse } from './SupplierMetadataRead';

const permissions = ['supplier.config.view'] as const;

/** Only the three public display settings also used by Common/getCopyright. */
export async function read(c: Context<AppHonoEnv>) {
  const actor = await metadataActor(c, '/copyright', permissions);
  const container = c.get('container');
  const authorize = () => supplierReadSnapshot(container, db => assertSupplierVideoAuthority(db, actor, permissions));
  await authorize();
  // KV reads and fills must not hold a transaction. Use a fresh snapshot so
  // revocation during a cache miss is visible before the response is sent.
  const app = c.get('applicationContainer') ?? container;
  const { copyright_context, copyright_image, image_site_url } = await new SystemConfigService(app, c.env)
    .getMany(['copyright_context', 'copyright_image', 'image_site_url']);
  await authorize();
  return jsonOk(c, { copyright_context, copyright_image, image_site_url });
}
