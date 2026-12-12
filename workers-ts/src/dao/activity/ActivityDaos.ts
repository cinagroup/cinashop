/**
 * 营销活动 DAO (M5)
 * 优惠券 + 秒杀 + 拼团 + 砍价 + 积分商品
 */
import { and, asc, desc, eq, getTableColumns, gte, ilike, lte, or, sql, type SQL } from "drizzle-orm";
import { BaseDao, type DB } from "@/dao/BaseDao";
import { couponClaimUseWindow } from "@/services/activity/CouponClaimAdmission";
import { seckillCatalogSchedulePredicate } from "@/services/activity/SeckillScheduleQuery";
import {
  storeCouponIssue,
  storeCouponUser,
  storeSeckill,
  storeSeckillTime,
  storeCombination,
  storeBargain,
  storeBrand,
  storeIntegral,
  storeProduct,
} from "@/models/schema";

// ─── 优惠券模板 ──────────────────────────────────────────────
export class StoreCouponIssueDao extends BaseDao<typeof storeCouponIssue> {
  constructor(db: DB) {
    super(db, storeCouponIssue, {
      status: (v) => eq(storeCouponIssue.status, Number(v)),
    });
  }

  /** PHP 手动领取券列表 (status=1, 未删除且在领取窗口内)。 */
  async getIssueList() {
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const issues = await this.db
      .select()
      .from(storeCouponIssue)
      .where(
        sql`${storeCouponIssue.status} = 1
          AND ${storeCouponIssue.isDel} = 0
          AND ${storeCouponIssue.receiveType} = 1
          AND ${storeCouponIssue.category} IN (0, 1)
          AND ${storeCouponIssue.appType} = 0
          AND (${storeCouponIssue.isPermanent} = 1 OR ${storeCouponIssue.remainCount} > 0)
          AND (${storeCouponIssue.day} > 0 OR (${storeCouponIssue.day} = 0 AND ${storeCouponIssue.useEndTime} >= ${now}))
          AND (${storeCouponIssue.startTime} IS NULL OR ${storeCouponIssue.startTime} <= ${now})
          AND (${storeCouponIssue.endTime} IS NULL OR ${storeCouponIssue.endTime} >= ${now})`,
      )
      .orderBy(sql`${storeCouponIssue.sort} DESC, ${storeCouponIssue.addTime} DESC`);
    // This directory is unpaginated. Use the grant's final date checks at
    // the same instant, including relative dates outside the JS Date range.
    return issues.filter(issue => !couponClaimUseWindow(issue, nowMs).reason);
  }
}

// ─── 用户优惠券 ──────────────────────────────────────────────
export class StoreCouponUserDao extends BaseDao<typeof storeCouponUser> {
  constructor(db: DB) {
    super(db, storeCouponUser, {
      uid: (v) => eq(storeCouponUser.uid, Number(v)),
      status: (v) => eq(storeCouponUser.status, Number(v)),
    });
  }

  /** 已领取数量 (限领取校验) */
  async countReceived(uid: number, issueId: number): Promise<number> {
    const rows = await this.db
      .select({ c: sql<number>`count(*)::int` })
      .from(storeCouponUser)
      .where(
        sql`${storeCouponUser.uid} = ${uid} AND ${storeCouponUser.issueCouponId} = ${issueId}`,
      );
    return rows[0]?.c ?? 0;
  }

  /** 用户优惠券列表 */
  async listByUid(uid: number, status?: number) {
    const where = status !== undefined
      ? sql`${storeCouponUser.uid} = ${uid} AND ${storeCouponUser.status} = ${status}`
      : sql`${storeCouponUser.uid} = ${uid}`;
    return this.db
      .select()
      .from(storeCouponUser)
      .where(where)
      .orderBy(sql`${storeCouponUser.receiveTime} DESC`);
  }
}

// ─── 秒杀 ────────────────────────────────────────────────────
export class StoreSeckillDao extends BaseDao<typeof storeSeckill> {
  constructor(db: DB) {
    super(db, storeSeckill, { status: (v) => eq(storeSeckill.status, Number(v)) });
  }

  /** Apply the full parent/child/slot policy before stable legacy pagination. */
  async getByTimeId(timeId: string, page = 1, limit = 10, now = new Date()) {
    return this.db
      .select(getTableColumns(storeSeckill))
      .from(storeSeckill)
      .innerJoin(storeProduct, eq(storeProduct.id, storeSeckill.productId))
      .where(and(eq(storeProduct.isDel, 0), seckillCatalogSchedulePredicate(timeId, now)))
      .orderBy(desc(storeSeckill.sort), desc(storeSeckill.id))
      .limit(limit)
      .offset((page - 1) * limit);
  }

  /** 取单个秒杀活动 */
  async getById(id: number) {
    const rows = await this.db
      .select()
      .from(storeSeckill)
      .where(eq(storeSeckill.id, id))
      .limit(1);
    return rows[0] ?? null;
  }
}

// ─── 秒杀时间段 ─────────────────────────────────────────────
export class StoreSeckillTimeDao extends BaseDao<typeof storeSeckillTime> {
  constructor(db: DB) {
    super(db, storeSeckillTime, { status: (v) => eq(storeSeckillTime.status, Number(v)) });
  }

  /** 取所有时间段 */
  async getAll() {
    return this.db
      .select()
      .from(storeSeckillTime)
      .where(eq(storeSeckillTime.status, 1))
      .orderBy(asc(storeSeckillTime.id)).limit(1001);
  }
}

// ─── 拼团 ────────────────────────────────────────────────────
export class StoreCombinationDao extends BaseDao<typeof storeCombination> {
  constructor(db: DB) {
    super(db, storeCombination, { status: (v) => eq(storeCombination.status, Number(v)) });
  }

  /** The original list binds the base product's prices and rejects missing or
   * deleted products BEFORE pagination. An absent date is not an active window. */
  async list(page = 1, limit = 10, now = new Date()) {
    return this.db
      .select({ id: storeCombination.id, productId: storeCombination.productId, type: storeCombination.type,
        relationId: storeCombination.relationId, storeName: storeCombination.storeName, image: storeCombination.image,
        price: storeCombination.price, people: storeCombination.people, quota: storeCombination.quota,
        quotaShow: storeCombination.quotaShow, stock: storeCombination.stock, otPrice: storeProduct.otPrice,
        productPrice: storeProduct.price, baseBrandId: storeProduct.brandId })
      .from(storeCombination)
      .innerJoin(storeProduct, eq(storeProduct.id, storeCombination.productId))
      .where(and(eq(storeCombination.status, 1), eq(storeCombination.isShow, 1),
        eq(storeCombination.isDel, 0), eq(storeProduct.isDel, 0),
        lte(storeCombination.startTime, now), gte(storeCombination.stopTime, now)))
      .orderBy(desc(storeCombination.sort), desc(storeCombination.id))
      .limit(limit)
      .offset((page - 1) * limit);
  }

  async getById(id: number) {
    const rows = await this.db
      .select()
      .from(storeCombination)
      .where(eq(storeCombination.id, id))
      .limit(1);
    return rows[0] ?? null;
  }
}

// ─── 砍价 ────────────────────────────────────────────────────
export class StoreBargainDao extends BaseDao<typeof storeBargain> {
  constructor(db: DB) {
    super(db, storeBargain, { status: (v) => eq(storeBargain.status, Number(v)) });
  }

  async list(page = 1, limit = 10) {
    const now = new Date();
    return this.db
      // PHP's product relation binds the base-product old price into each
      // otherwise unchanged flat activity row. It also excludes deleted or
      // missing base products before pagination, without an extra visibility gate.
      .select({ ...getTableColumns(storeBargain), otPrice: storeProduct.otPrice })
      .from(storeBargain)
      .innerJoin(storeProduct, eq(storeProduct.id, storeBargain.productId))
      // The original <= / >= comparisons include both endpoints and exclude
      // NULL dates; NULL must not silently turn into an unbounded activity.
      .where(and(eq(storeBargain.status, 1), eq(storeBargain.isDel, 0),
        eq(storeProduct.isDel, 0), lte(storeBargain.startTime, now), gte(storeBargain.stopTime, now)))
      .orderBy(desc(storeBargain.sort), desc(storeBargain.id))
      .limit(limit)
      .offset((page - 1) * limit);
  }

  async getById(id: number) {
    const rows = await this.db
      .select()
      .from(storeBargain)
      .where(eq(storeBargain.id, id))
      .limit(1);
    return rows[0] ?? null;
  }
}

// ─── 积分商品 ────────────────────────────────────────────────
export class StoreIntegralDao extends BaseDao<typeof storeIntegral> {
  constructor(db: DB) {
    super(db, storeIntegral, { status: (v) => eq(storeIntegral.status, Number(v)) });
  }

  async list(
    page = 1,
    limit = 10,
    filters: {
      storeName?: string;
      priceOrder?: "asc" | "desc";
      salesOrder?: "asc" | "desc";
      range?: { minimum: number; maximum: number };
      isHost?: boolean;
    } = {},
  ) {
    const name = filters.storeName?.trim();
    const namePattern = name ? `%${name}%` : "";
    const conditions = [
      eq(storeIntegral.status, 1),
      eq(storeIntegral.isShow, 1),
      eq(storeIntegral.isDel, 0),
      eq(storeProduct.isDel, 0),
      filters.isHost ? eq(storeIntegral.isHost, 1) : undefined,
      name
        ? or(
            ilike(storeIntegral.storeName, namePattern),
            sql`${storeIntegral.id}::text ILIKE ${namePattern}`,
          )
        : undefined,
      filters.range ? gte(storeIntegral.integral, filters.range.minimum) : undefined,
      filters.range ? lte(storeIntegral.integral, filters.range.maximum) : undefined,
    ];
    const ordering: SQL[] = [];
    if (filters.priceOrder) {
      ordering.push(
        asc(storeIntegral.integral),
        filters.priceOrder === "desc" ? desc(storeIntegral.price) : asc(storeIntegral.price),
      );
    }
    if (filters.salesOrder) {
      ordering.push(
        filters.salesOrder === "desc" ? desc(storeIntegral.sales) : asc(storeIntegral.sales),
      );
    }
    ordering.push(desc(storeIntegral.sort), desc(storeIntegral.id));

    const rows = await this.db
      .select({
        ...getTableColumns(storeIntegral),
        brandName: storeBrand.brandName,
      })
      .from(storeIntegral)
      .innerJoin(storeProduct, eq(storeProduct.id, storeIntegral.productId))
      .leftJoin(storeBrand, and(eq(storeBrand.id, storeProduct.brandId), eq(storeBrand.isShow, 1), eq(storeBrand.isDel, 0)))
      .where(and(...conditions))
      .orderBy(...ordering)
      .limit(limit)
      .offset((page - 1) * limit);
    return rows.map((row) => ({ ...row, brandName: row.brandName ?? "" }));
  }

  async getById(id: number) {
    const rows = await this.db
      .select()
      .from(storeIntegral)
      .where(eq(storeIntegral.id, id))
      .limit(1);
    return rows[0] ?? null;
  }
}
