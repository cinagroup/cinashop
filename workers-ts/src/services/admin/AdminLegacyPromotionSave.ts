import { and, eq, sql } from 'drizzle-orm';
import { createContainerFromDb, type Container } from '@/lib/di';
import { storePromotions, systemLog } from '@/models/schema';
import { ApiErrorCode, AuthException, NotFoundException, ValidateException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { AdminFullDiscountService } from './AdminFullDiscountService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { AdminNthDiscountService } from './AdminNthDiscountService';
import { AdminTimeDiscountService } from './AdminTimeDiscountService';

const domains = {
  1: { Service: AdminTimeDiscountService, key: 'time_discount', page: '/marketing/time-discounts' },
  2: { Service: AdminNthDiscountService, key: 'nth_discount', page: '/marketing/nth-discounts' },
  3: { Service: AdminFullDiscountService, key: 'full_discount', page: '/marketing/full-discounts' },
} as const;

export async function saveLegacyPromotion(container: Container, actor: AdminAuthorityActor, type: keyof typeof domains,
  id: number, body: Record<string, unknown>) {
  if (!Number.isInteger(id) || id < 0 || id > 2147483647) throw new ValidateException('促销编号无效');
  const { Service, key, page } = domains[type];
  const grant = key + '.manage', operation = id ? 'update' : 'create';
  const denied = () => new AuthException('无权管理平台促销', ApiErrorCode.ERR_AUTH);
  return withAdminAuthorityWriteTx(container, actor, grant, async (tx, live) => {
    if (live.divisionId) throw denied();
    // Run the existing editor transaction as a savepoint. This preserves the
    // checkout catalogue lock order and the modern editor's replay namespace.
    const service = new Service(createContainerFromDb(tx));
    let result: { id: number };
    try { result = await service.mutate(operation, id, body, { id: actor.id }); }
    catch (error) {
      if (error instanceof NotFoundException) throw new NotFoundException('促销活动不存在');
      throw error;
    }
    await tx.execute(sql`SET CONSTRAINTS ALL IMMEDIATE`);
    const path = page + '/request/' + String(body.request_id).toLowerCase();
    const logs = await tx.select().from(systemLog).where(and(eq(systemLog.adminId, actor.id),
      eq(systemLog.type, key), eq(systemLog.path, path))).limit(2);
    const [root] = await tx.select({ id: storePromotions.id }).from(storePromotions).where(and(eq(storePromotions.id, result.id),
      eq(storePromotions.pid, 0), eq(storePromotions.type, 1), eq(storePromotions.storeId, 0), eq(storePromotions.promotionsType, type)));
    const [log] = logs;
    if (!root || root.id < 1 || (id && root.id !== id) || logs.length !== 1 || log.storeId || log.merchantId || log.page !== page
      || log.method !== (id ? 'PUT' : 'POST') || !new RegExp('^' + operation + ';id=' + result.id + ';payload=[a-f0-9]{64}$', 'u').test(log.action))
      throw Error('促销保存回执不完整');
    if ((await loadAdminAuthorityLiveActor(tx, actor, grant)).divisionId) throw denied();
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return result;
  });
}
