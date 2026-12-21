import { eq } from 'drizzle-orm';
import type { Container } from '@/lib/di';
import { user, userRecharge } from '@/models/schema';
import { RECHARGE_REFUND_VERSION } from '@/services/payment/RechargeRefundRequest';
import { rechargeRefundIntent } from '@/services/payment/RechargeRefundMoney';
import { ApiErrorCode, AuthException, NotFoundException, ValidateException } from '@/utils/errors';
import { loadAdminAuthorityReadActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { adminReadSnapshot } from './AdminReadSnapshot';
import { authorizeAdminRechargeRefundTx, type AdminRechargeRefundActor } from './AdminRechargeRefundActor';
import { RECHARGE_REFUND_PERMISSION } from './AdminRechargeRefundPermission';

// PUT rechecks the platform and list grants without consulting current amounts.
// A replay after settlement must reach the existing immutable operation lookup.
export function legacyRechargeRefundAccess(container: Container, actor: AdminRechargeRefundActor, formId?: number) {
  return adminReadSnapshot(container, async ({ db }) => {
    await authorizeAdminRechargeRefundTx(db, actor, 'read');
    const live = await loadAdminAuthorityReadActor(db, actor, 'recharge_order.view');
    if (live.divisionId !== 0 || (live.level !== 0 && !live.keys.has(RECHARGE_REFUND_PERMISSION)))
      throw new AuthException('无权处理平台充值退款', ApiErrorCode.ERR_AUTH);
    if (formId === undefined) {
      await assertAdminLegacyProductReadDeadline(db, actor);
      return;
    }
    // No payment source locks, original-account approval, provider call, request
    // key or new intent on GET. An authenticated POST quote is still mandatory.
    const rows = await db.select({
      id: userRecharge.id, orderId: userRecharge.orderId, uid: userRecharge.uid,
      price: userRecharge.price, givePrice: userRecharge.givePrice, paid: userRecharge.paid,
      refundPrice: userRecharge.refundPrice, rechargeType: userRecharge.rechargeType,
      nowMoney: user.nowMoney, deleted: user.isDel, deletionTime: user.deleteTime,
    }).from(userRecharge).innerJoin(user, eq(user.uid, userRecharge.uid))
      .where(eq(userRecharge.id, formId)).limit(2);
    if (rows.length !== 1) throw new NotFoundException('充值单或关联会员不存在');
    const { deleted, deletionTime, ...basis } = rows[0];
    if (deleted !== 0 || deletionTime !== null || basis.rechargeType !== 'weixin')
      throw new ValidateException('会员或充值渠道不支持原路退款');
    const choices = [false,true].map(recoverGift => {
      const { walletDebitCents, sufficient } = rechargeRefundIntent(basis, recoverGift);
      return { recoverGift, walletDebitCents, sufficient };
    });
    await assertAdminLegacyProductReadDeadline(db, actor);
    return {
      version: RECHARGE_REFUND_VERSION, rechargeId: formId, orderNo: basis.orderId, buyerUid: basis.uid,
      principal: basis.price, gift: basis.givePrice, choices, method: 'PUT',
      action: `/adminapi/finance/recharge/${formId}`, quoteRequired: true,
    };
  });
}
