import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { cityCancelForm } from '@/services/admin/AdminCityCancelForm';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { waybillActor } from './AdminWaybillCatalogController';

export async function form(c: Context<AppHonoEnv>) {
  if (c.req.method !== 'GET') { c.header('Allow', 'GET'); return c.body(null,405); }
  const h = c.req.raw.headers, actor = waybillActor(c);
  if (/[?#]/u.test(c.req.url) || (h.get('sec-fetch-site') ?? 'same-origin') !== 'same-origin'
    || (h.get('sec-fetch-dest') ?? 'empty') !== 'empty' || actor.id !== c.get('socketAuthId')
    || actor.id !== c.get('adminInfo')?.id || ['purpose','sec-purpose','x-purpose','x-moz','x-admin-id',
      'x-store-id','x-supplier-id','x-original-method','x-http-method-override','x-method-override','x-http-method']
      .some(key => h.has(key))) throw new ValidateException('配送取消表单请求无效');
  return jsonOk(c,await cityCancelForm(c.get('container'),c.env,actor,Number(c.req.param('id'))));
}
