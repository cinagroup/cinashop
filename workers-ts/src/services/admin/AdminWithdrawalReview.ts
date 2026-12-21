import { withdrawalReviewCheck } from './WithdrawalReviewVersion';
import { eq } from 'drizzle-orm';
import { createContainerFromDb, type Container } from '@/lib/di';
import { systemLog, userExtract } from '@/models/schema';
import { UserWithdrawalService } from '@/services/user/UserWithdrawalService';
import { ValidateException } from '@/utils/errors';
import { withAdminAuthorityWriteTx, type AdminAuthorityActor } from './AdminAuthorityWriteService';

/** The route selects the outcome. An optional status from the Admin form
 * can only confirm it. No payee, amount, actor or payout channel is writable. */
export async function reviewAdminWithdrawal(container: Container, actor: AdminAuthorityActor, id: number,
  status: 1 | -1, body: Record<string, unknown>, key: string) {
  const refused = status === -1;
  if (Object.keys(body).some(key => key !== 'status' && key !== 'reviewVersion' && !(refused && key === 'fail_msg'))
    || ('status' in body && (refused ? body.status !== 2 && body.status !== -1 : body.status !== 1))) {
    throw new ValidateException('提现审核参数与操作不一致');
  }
  const message = refused ? body.fail_msg : '';
  if (typeof message !== 'string' || /[\p{Cc}\p{Cs}]/u.test(message) || [...message].length > 255
    || (refused && !message.trim())) throw new ValidateException('提现拒绝原因无效');

  return withAdminAuthorityWriteTx(container, actor, 'extract.manage', async (tx, live) => {
    // The existing review's locks, ledger entries and outbox run in a savepoint
    // on this same Admin transaction. A failed audit rolls everything back.
    const decision = await new UserWithdrawalService(createContainerFromDb(tx)).review(id, status, message,
      withdrawalReviewCheck(key, actor, body.reviewVersion));
    if (decision.replayed) {
      if (refused) {
        const [prior] = await tx.select({ reason: userExtract.failMsg }).from(userExtract).where(eq(userExtract.id, id));
        if (prior?.reason !== message.trim()) throw new ValidateException('该申请已按其他原因拒绝');
      }
      return;
    }
    await tx.insert(systemLog).values({
      adminId: live.id, page: '/finance/extract', method: 'PUT', type: 'extract',
      path: refused ? '/adminapi/finance/extract/refuse/:id' : '/adminapi/finance/extract/adopt/:id',
      action: `extract.review;id=${id};status=${status}`, addTime: Math.floor(Date.now() / 1000),
    });
  });
}
