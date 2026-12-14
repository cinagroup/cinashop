import { createHmac } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { otherOrder, otherOrderStatus, user } from '@/models/schema';
import { outRequestHash } from '@/services/out/OutIdempotency';
import { applyMobileUserMembership } from '@/services/user/MobileUserManagementCore';
import { HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { authorizeUserGrant, beginUserGrant, type UserGrantSource } from './AdminLegacyUserGrant';
import { existingDirectoryUser } from './AdminLegacyUserReadService';
import { adminReadSnapshot } from './AdminReadSnapshot';

const permission = 'membership_duration.manage';
const secondary = 'paid_membership.manage';
const label = '平台管理员赠送会员时长';
const stale = () => new HttpApiException('用户会员状态、时长或赠送记录已变化，请重新核对', 409, 409);
const invalid = () => new ValidateException('请提交当前表单的赠送天数并确认免费领取影响');

async function state(db: DbClient, uid: number, lock: boolean) {
  const query = db.select({ uid: user.uid, kind: user.isMoneyLevel, ever: user.isEverLevel, expires: user.overdueTime,
    version: sql<string>`xmin::text`,
    fixed: sql<string>`encode(sha256(convert_to((to_jsonb(${user})-'is_money_level'-'is_ever_level'-'overdue_time')::text,'UTF8')),'hex')`,
  }).from(user).where(and(eq(user.uid, uid), existingDirectoryUser(), eq(user.status, 1), eq(user.adminid, 0),
    eq(user.partnerId, 0), eq(user.divisionType, 0), eq(user.divisionStatus, 0), eq(user.divisionId, 0), eq(user.agentId, 0), eq(user.staffId, 0)));
  const [row] = await (lock ? query.for('update', { noWait: true }) : query);
  if (!row) throw new NotFoundException('未找到可赠送会员时长的用户');
  if (row.ever || ![0, 1, 2, 3].includes(row.kind) || row.expires < 0 || (row.kind > 0 && !row.expires)
    || (!row.kind && row.expires > Math.floor(Date.now() / 1000))) throw invalid();
  // PaidMembershipService regards any free record as a prior free claim, including admin adjustments.
  const [free] = await db.select({ id: otherOrder.id }).from(otherOrder)
    .where(and(eq(otherOrder.uid, uid), eq(otherOrder.isFree, 1))).limit(1);
  const [pending] = await db.select({ id: otherOrder.id }).from(otherOrder).where(and(eq(otherOrder.uid, uid),
    eq(otherOrder.type, 1), eq(otherOrder.isDel, 0), eq(otherOrder.paid, 0))).limit(1);
  if (pending) throw stale();
  return { ...row, usedFree: !!free };
}
type State = Awaited<ReturnType<typeof state>>;

function version(actor: AdminAuthorityActor, key: string, row: State) {
  return createHmac('sha256', key).update(JSON.stringify(['admin.membership.gift.v1', actor.id,
    actor.authVersion, actor.expiresAt, row])).digest('hex');
}
function maxDays(row: State) {
  const base = Math.max(Math.floor(Date.now() / 1000), row.expires);
  return Math.min(999999, Math.floor((2147483647 - base) / 86400));
}

export function membershipDurationForm(container: Container, actor: AdminAuthorityActor, key: string, uid: number) {
  return adminReadSnapshot(container, async ({ db }) => {
    authorizeUserGrant(await loadAdminAuthorityReadActor(db, actor, permission), secondary);
    const row = await state(db, uid, false);
    const max = maxDays(row);
    if (max < 1) throw invalid();
    await assertAdminLegacyProductReadDeadline(db, actor);
    return { uid, is_money_level: row.kind, overdue_time: row.expires, free_claim_used: row.usedFree,
      revision: version(actor, key, row), action: '/adminapi/user/save_give_level_time/' + uid, method: 'PUT',
      fields: [{ field: 'days', title: '赠送天数', type: 'number', min: 1, max, required: true },
        { field: 'confirm_free_claim', title: '确认赠送会计入免费会员领取记录', type: 'checkbox', required: true }] };
  });
}

async function adjustment(db: DbClient, orderId: string) {
  return db.select().from(otherOrder).where(eq(otherOrder.orderId, orderId)).limit(2);
}

export async function giveMembershipDuration(container: Container, actor: AdminAuthorityActor, key: string, uid: number,
  body: Record<string, unknown>, source: UserGrantSource = 'direct') {
  const { days, revision, request_id: requestId } = body;
  if (Object.keys(body).length !== 4 || !Object.hasOwn(body, 'request_id') || body.confirm_free_claim !== true
    || typeof revision !== 'string' || !/^[a-f0-9]{64}$/u.test(revision) || typeof days !== 'number'
    || !Number.isInteger(days) || days < 1 || days > 999999) throw invalid();
  return withAdminAuthorityWriteTx(container, actor, permission, async (tx, live) => {
    authorizeUserGrant(live, secondary, source);
    const receipt = await beginUserGrant(tx, actor.id, requestId, { operation: 'membership', uid, days, revision }, source);
    const orderId = 'ad' + (await outRequestHash({ actor: actor.id, operation: 'membership', key: receipt.key })).slice(0, 30);
    const existing = await adjustment(tx, orderId);
    if (receipt.prior) {
      if (existing.length !== 1 || existing[0].id !== receipt.prior.otherOrderId || existing[0].uid !== uid
        || existing[0].vipDay !== days || existing[0].isDel || existing[0].isFree !== 1 || existing[0].type !== 4) throw stale();
      await assertAdminLegacyProductReadDeadline(tx, actor);
      return { uid, order_id: orderId, overdue_time: existing[0].overdueTime, replayed: true };
    }
    if (existing.length) throw stale();
    const before = await state(tx, uid, true);
    if (version(actor, key, before) !== revision) throw stale();
    if (days > maxDays(before)) throw invalid();
    const result = await applyMobileUserMembership(tx, { type: 2, uids: [uid], daysStatus: 1, days }, orderId,
      receipt.audit, { authorityLabel: label });
    receipt.assertRecorded();
    const after = await state(tx, uid, false);
    const rows = await adjustment(tx, orderId), order = rows[0];
    const statuses = await tx.select().from(otherOrderStatus).where(eq(otherOrderStatus.oid, result.other_order_id)).limit(2);
    const log = statuses[0];
    if (!result.changed || after.fixed !== before.fixed || after.kind !== (before.kind || 3) || !after.usedFree
      || rows.length !== 1 || order.id !== result.other_order_id || order.uid !== uid || order.type !== 4
      || order.isDel || order.memberType !== '0' || order.paid !== 1 || order.isFree !== 1 || order.isPermanent
      || order.storeId || order.staffId || order.code || order.tradeNo || order.channelType || order.payType !== 'admin'
      || order.payPrice !== '0.00' || order.memberPrice !== '0.00' || order.money !== '0.00' || order.vipDay !== days
      || order.remarks !== label || order.payTime !== order.addTime || after.expires !== result.overdue_time
      || order.overdueTime !== after.expires || after.expires !== Math.max(order.addTime, before.expires) + days * 86400
      || statuses.length !== 1 || log.changeTime !== order.addTime || log.shopType !== 1
      || log.changeType !== 'admin_adjust' || log.changeMessage !== label) throw stale();
    authorizeUserGrant(await loadAdminAuthorityLiveActor(tx, actor, permission), secondary, source);
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return { uid, order_id: orderId, overdue_time: after.expires, replayed: false };
  });
}
