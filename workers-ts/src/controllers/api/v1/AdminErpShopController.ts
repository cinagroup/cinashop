import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { readErpShops } from '@/services/admin/AdminErpShopDirectory';
import { AuthException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

export async function list(c: Context<AppHonoEnv>) {
  const id = c.get('adminId');
  if (!id || id !== c.get('socketAuthId') || id !== c.get('adminInfo')?.id) throw new AuthException('请重新登录');
  const { searchParams } = new URL(c.req.url);
  if ([...searchParams.keys()].some(key => !['page', 'limit'].includes(key))
    || ['x-store-id', 'x-supplier-id', 'x-merchant-id', 'x-tenant-id', 'x-admin-id', 'x-erp-connection-id']
      .some(key => c.req.raw.headers.has(key))) throw new ValidateException('只允许按页查询 ERP 门店');
  function integer(key: string, fallback: number, max: number) {
    const value = searchParams.get(key);
    if (value === null) return fallback;
    if (!/^[1-9]\d{0,3}$/u.test(value) || Number(value) > max) throw new ValidateException('ERP 门店分页无效');
    return Number(value);
  }
  const page = integer('page', 1, 1000), limit = integer('limit', 20, 50);
  const actor = { id, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
  return jsonOk(c, await readErpShops(c.get('container'), c.env, actor, { page, limit }));
}
