import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { promoterDirectory, publishedPromoterCode, type Report } from '@/services/admin/AdminLegacyPromoterDirectory';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { AdminLegacyPromoterRelation } from '@/services/admin/AdminLegacyPromoterRelation';
import { AdminLegacyPromoterRevoke } from '@/services/admin/AdminLegacyPromoterRevoke';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

function read(kind: Report) {
  return async (c: Context<AppHonoEnv>) => jsonOk(c, await promoterDirectory(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, kind, new URL(c.req.url).searchParams, c.req.param('id')));
}
function managementActor(c: Context<AppHonoEnv>) {
  if (['x-store-id', 'x-merchant-id', 'x-tenant-id', 'x-supplier-id', 'x-http-method-override',
    'x-http-method', 'x-method-override'].some(k => c.req.raw.headers.has(k)))
    throw new ValidateException('不接受范围或方法覆盖');
  return {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  };
}
function revocation(c: Context<AppHonoEnv>) {
  return new AdminLegacyPromoterRevoke(c.get('container'), managementActor(c), c.env.APP_KEY);
}
function relation(c: Context<AppHonoEnv>) {
  return new AdminLegacyPromoterRelation(c.get('container'), managementActor(c), c.env.APP_KEY);
}

const roster = read('index');
export async function index(c: Context<AppHonoEnv>) {
  const params = new URL(c.req.url).searchParams;
  if (params.get('action') === 'revoke') return jsonOk(c, await revocation(c).preview(params));
  if (params.get('action') === 'parent' || params.get('action') === 'unlink')
    return jsonOk(c, await relation(c).preview(params));
  return roster(c);
}

export async function setParent(c: Context<AppHonoEnv>) {
  await relation(c).set(await legacyWriteBody(c.req.raw, 1024));
  return jsonOk(c, null, '已修改上级推广人');
}

export async function unlink(c: Context<AppHonoEnv>) {
  await relation(c).unlink(c.req.param('uid'), await legacyWriteBody(c.req.raw, 1024));
  return jsonOk(c, null, '已清除上级推广人');
}

export async function revoke(c: Context<AppHonoEnv>) {
  await revocation(c).revoke(c.req.param('uid'), await legacyWriteBody(c.req.raw, 1024));
  return jsonOk(c, null, '已取消推广资格');
}
export const statistics = read('statistics');
export const stair = read('stair');
export const stairStatistics = read('stairStatistics');
export const spread = read('spread');
export const exportRoster = read('export');
export const orders = read('orders');
export const orderStatistics = read('orderStatistics');

function code(channel: 'h5' | 'official' | 'routine') {
  return async (c: Context<AppHonoEnv>) => jsonOk(c, await publishedPromoterCode(c.get('container'), c.env, {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, channel, new URL(c.req.url).searchParams));
}
export const officialCode = code('official');
export const h5Code = code('h5');
export const routineCode = code('routine');
