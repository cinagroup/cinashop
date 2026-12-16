import { and, eq, inArray } from 'drizzle-orm';
import type { Context, MiddlewareHandler } from 'hono';
import type { AppVariables, Env } from '@/env';
import { privateExactAdminRead } from '@/middleware/private-exact-admin-read';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { storePromotions } from '@/models/schema';
import { AdminFullDiscountService } from '@/services/admin/AdminFullDiscountService';
import { AdminFullGiftService } from '@/services/admin/AdminFullGiftService';
import { legacyPromotionPermission, promotionDomains, type PromotionType } from '@/services/admin/AdminLegacyPromotionPermission';
import { saveLegacyPromotion } from '@/services/admin/AdminLegacyPromotionSave';
import { AdminNthDiscountService } from '@/services/admin/AdminNthDiscountService';
import { AdminPermissionService, hasAdminPermission } from '@/services/admin/AdminPermissionService';
import { AdminTimeDiscountService } from '@/services/admin/AdminTimeDiscountService';
import { ApiErrorCode, AuthException, NotFoundException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type Wiring = { Bindings: Env; Variables: AppVariables };
type C = Context<Wiring>;
const services = { 1: AdminTimeDiscountService, 2: AdminNthDiscountService, 3: AdminFullDiscountService, 4: AdminFullGiftService };
const denied = () => new AuthException('暂时没有权限访问', ApiErrorCode.ERR_AUTH);

export const privateResponse: MiddlewareHandler<Wiring> = (c, next) => privateExactAdminRead(c, async () => {
  const url = new URL(c.req.url);
  if (!legacyPromotionPermission(c.req.method, url.pathname)) throw new ValidateException('促销路径无效');
  if (url.pathname.includes('/info/') && url.search) throw new ValidateException('促销详情不接受查询参数');
  await next();
});

async function allowedTypes(c: C, grant: 'view' | 'manage'): Promise<PromotionType[]> {
  const actor = c.get('adminInfo'), application = c.get('applicationContainer');
  if (!actor || !application) throw denied();
  const grants = await new AdminPermissionService(application).resolveAdminPermissionKeys(actor);
  const allowed = promotionDomains.filter(row => hasAdminPermission(grants, row[grant])).map(row => row.type);
  if (!allowed.length) throw denied();
  return allowed;
}

export async function list(c: C) {
  const type = (await allowedTypes(c, 'view')).find(value => String(value) === c.req.param('type'));
  if (!type) throw denied();
  const service = new services[type](c.get('container'));
  return jsonOk(c, await service.list(new URL(c.req.url).searchParams));
}

export async function promotionTarget(c: C, grant: 'view' | 'manage') {
  const allowed = await allowedTypes(c, grant), id = Number(c.req.param('id'));
  const container = c.get('container');
  // Do not discover an unauthorized type, even for an existing promotion.
  // The domain rechecks the active root under its own snapshot or row lock.
  // Include soft-deleted roots only to route UUID retries to their own log.
  const [row] = await container.db.select({ type: storePromotions.promotionsType }).from(storePromotions)
    .where(and(eq(storePromotions.id, id), inArray(storePromotions.promotionsType, allowed),
      eq(storePromotions.type, 1), eq(storePromotions.storeId, 0), eq(storePromotions.pid, 0),
      grant === 'view' ? eq(storePromotions.isDel, 0) : inArray(storePromotions.isDel, [0, 1]))).limit(1);
  const type = allowed.find(value => row?.type === value);
  if (!type) throw new NotFoundException('促销活动不存在');
  return { id, Service: services[type], permission: promotionDomains.find(row => row.type === type)![grant] };
}

export async function detail(c: C) {
  const { id, Service } = await promotionTarget(c, 'view');
  const service = new Service(c.get('container'));
  return jsonOk(c, await service.detail(id));
}

export async function remove(c: C) {
  const actor = c.get('adminInfo');
  if (!actor) throw denied();
  const body = await legacyWriteBody(c.req.raw, 1024);
  if (typeof body.request_id !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/iu.test(body.request_id)
    || typeof body.revision !== 'string' || !/^[a-f0-9]{64}$/u.test(body.revision) || Object.keys(body).length !== 2)
    throw new ValidateException('删除促销需要请求标识和当前版本');
  const { id, Service } = await promotionTarget(c, 'manage');
  const service = new Service(c.get('container'));
  try {
    return jsonOk(c, await service.mutate('delete', id, body, { id: actor.id }), '操作成功');
  } catch (error) {
    if (error instanceof NotFoundException) throw new NotFoundException('促销活动不存在');
    throw error;
  }
}

export const privateSave: MiddlewareHandler<Wiring> = async (c, next) => {
  c.header('Cache-Control', 'private, no-store');
  c.header('Pragma', 'no-cache');
  const url = new URL(c.req.url), type = c.req.param('type'), id = c.req.param('id');
  if (!type || !id || !/^[123]$/u.test(type) || !/^(0|[1-9]\d{0,9})$/u.test(id)
    || url.pathname !== c.req.routePath.replace(':type', type).replace(':id', id) || url.search
    || !legacyPromotionPermission('POST', url.pathname)
    || ['x-store-id', 'x-merchant-id', 'x-supplier-id', 'if-match'].some(name => c.req.raw.headers.has(name)))
    throw new ValidateException('促销保存路径或参数无效');
  await next();
};

async function save(c: C, type: 1 | 2 | 3) {
  const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
  const body = await legacyWriteBody(c.req.raw, 768_000);
  return jsonOk(c, await saveLegacyPromotion(c.get('container'), actor, type, Number(c.req.param('id')), body), '操作成功');
}

export function saveDiscount(c: C) {
  const type = c.req.param('type');
  if (type !== '1' && type !== '2') throw new ValidateException('折扣活动类型无效');
  return save(c, type === '1' ? 1 : 2);
}

export function saveFull(c: C) {
  if (c.req.param('type') !== '3') throw new ValidateException('满减活动类型无效');
  return save(c, 3);
}
