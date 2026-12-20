import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { serviceMeals, serviceAccount, serviceDumpOpen, serviceCarriers, serviceTemplates, serviceUsage } from '@/services/admin/AdminLegacyWaybillRead';
import { requireInteractiveCatalogRequest } from '@/services/waybill/LegacyWaybillRead';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { waybillActor } from './AdminWaybillCatalogController';

async function directory(c: Context<AppHonoEnv>, read: typeof serviceCarriers | typeof serviceTemplates |
  typeof serviceMeals | typeof serviceUsage | typeof serviceAccount | typeof serviceDumpOpen) {
  if (c.req.method !== 'GET') { c.header('Allow', 'GET'); return c.body(null, 405); }
  requireInteractiveCatalogRequest(c.req.raw);
  if (['x-tenant-id','x-store-id','x-merchant-id','x-supplier-id','x-admin-id','x-http-method-override','x-method-override','x-original-method','x-http-method','content-encoding']
    .some(name => c.req.raw.headers.has(name))) throw new ValidateException('物流目录请求无效');
  return jsonOk(c, await read(c.get('container'), waybillActor(c), c.env, new URL(c.req.url).searchParams));
}

export const companies = (c: Context<AppHonoEnv>) => directory(c, serviceCarriers);
export const templates = (c: Context<AppHonoEnv>) => directory(c, serviceTemplates);

export const records = (c: Context<AppHonoEnv>) => directory(c, serviceUsage);

export const account = (c: Context<AppHonoEnv>) => directory(c, serviceAccount);
export const dumpOpen = (c: Context<AppHonoEnv>) => directory(c, serviceDumpOpen);

export const meals = (c: Context<AppHonoEnv>) => directory(c, serviceMeals);
