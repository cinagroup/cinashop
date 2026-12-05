import { sql } from 'drizzle-orm';
import { withTx, createContainerFromDb, type Container } from '@/lib/di';
import { themeDeadlines } from '@/services/content/ThemeReadService';
import { actorInDatabase, type BuyerReviewActor } from '@/services/order/BuyerReviewSession';
import { AuthException } from '@/utils/errors';
import { V2CouponCompatibilityService } from './V2CouponCompatibilityService';

/** Homepage notices describe persisted issue configuration, never grant a
 * coupon. Keep the legacy issue predicates/fields intact and restrict the
 * actor-aware routed discovery to a consistent read-only snapshot. */
export class CouponDiscoveryReadService {
  constructor(
    private readonly container: Container,
    private readonly actor?: BuyerReviewActor,
    private readonly authorize: () => Promise<void> = async () => {},
  ) {}

  private async snapshot<T>(work: (service: V2CouponCompatibilityService, uid: number, now: Date) => Promise<T>): Promise<T> {
    await this.authorize();
    const result = await withTx(this.container, async tx => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      await themeDeadlines(tx);
      if (this.actor) await actorInDatabase(tx, this.actor);
      return work(new V2CouponCompatibilityService(createContainerFromDb(tx)), this.actor?.uid ?? 0, new Date());
    });
    // Do not publish a personalized result after an authentication/version
    // change during the read. The final verification does not issue coupons.
    await this.authorize();
    if (this.actor) await actorInDatabase(this.container.db, this.actor);
    return result;
  }

  daily() {
    return this.snapshot((service, uid, now) => service.today(uid, now));
  }

  newcomer() {
    if (!this.actor) throw new AuthException('请先登录');
    return this.snapshot((service, uid, now) => service.newCoupons(uid, now));
  }
}
