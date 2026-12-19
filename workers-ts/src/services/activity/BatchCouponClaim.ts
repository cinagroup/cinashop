import { and, asc, count, eq, inArray } from 'drizzle-orm';
import { createContainerFromDb, withTx, type Container } from '@/lib/di';
import { storeCouponIssue, storeCouponIssueUser, storeCouponUser } from '@/models/schema';
import { ValidateException } from '@/utils/errors';
import { ActivityService } from './ActivityService';

export function claimOrdinaryCoupons(container: Container, uid: number, ids: number[]) {
  if (!Number.isSafeInteger(uid) || uid <= 0 || !Array.isArray(ids) || ids.length < 1 || ids.length > 10
    || new Set(ids).size !== ids.length || ids.some(id => !Number.isSafeInteger(id) || id < 1 || id > 2147483647))
    throw new ValidateException('批量领券参数错误');
  const requested = [...ids];
  return withTx(container, async tx => {
    // Hold all issue locks in stable order until the entire batch commits.
    const issues = await tx.select({ id: storeCouponIssue.id, category: storeCouponIssue.category,
      remainCount: storeCouponIssue.remainCount, permanent: storeCouponIssue.isPermanent })
      .from(storeCouponIssue).where(inArray(storeCouponIssue.id, requested))
      .orderBy(asc(storeCouponIssue.id)).for('update');
    if (issues.length !== requested.length || issues.some(row => ![0, 1].includes(row.category)))
      throw new ValidateException('仅支持普通手动领取券');

    // The legacy evidence table has no primary key and can contain repeated claims.
    async function evidence() {
      const rows = await tx.select({ id: storeCouponIssueUser.issueCouponId, total: count() })
        .from(storeCouponIssueUser).where(and(eq(storeCouponIssueUser.uid, uid),
          inArray(storeCouponIssueUser.issueCouponId, requested))).groupBy(storeCouponIssueUser.issueCouponId);
      return new Map(rows.map(row => [row.id, row.total]));
    }
    const before = await evidence();
    // Drizzle gives the existing single-claim transaction a savepoint on this same connection.
    const service = new ActivityService(createContainerFromDb(tx));
    const receipts = new Map<number, number>();
    for (const { id } of issues) {
      const { couponUserId } = await service.receiveCoupon(uid, id);
      receipts.set(id, couponUserId);
    }
    const after = await evidence();
    const owned = await tx.select({ id: storeCouponUser.id, issueId: storeCouponUser.issueCouponId,
      stock: storeCouponIssue.remainCount }).from(storeCouponUser)
      .innerJoin(storeCouponIssue, eq(storeCouponUser.issueCouponId, storeCouponIssue.id))
      .where(and(inArray(storeCouponUser.id, [...receipts.values()]), eq(storeCouponUser.uid, uid),
        eq(storeCouponUser.isFail, 0), eq(storeCouponUser.status, 0), eq(storeCouponUser.receiveSource, 'get')));
    for (const issue of issues) {
      const row = owned.find(item => item.id === receipts.get(issue.id));
      if (!row || row.issueId !== issue.id || row.stock !== issue.remainCount - (issue.permanent ? 0 : 1)
        || after.get(issue.id) !== (before.get(issue.id) ?? 0) + 1)
        throw new ValidateException('批量领取校验失败');
    }
    return requested.map(issueId => ({ issueId, couponUserId: receipts.get(issueId)! }));
  });
}
