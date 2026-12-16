/**
 * 营销活动 Service (M5)
 * 优惠券领取 + 秒杀/拼团/砍价/积分商城只读列表
 *
 * 对应 PHP:
 *   - StoreCouponIssueServices (getIssueCouponList + issueUserCoupon)
 *   - StoreSeckillServices (lst/detail)
 *   - StoreCombinationServices (lst/detail)
 *   - StoreBargainServices (lst/detail)
 *   - StoreIntegralServices (lst/detail)
 */
import { eq, and, desc, inArray, sql } from "drizzle-orm";
import {claimMembershipCouponLocked,membershipCouponLockError,membershipCouponConflict} from './MembershipCouponService';
import {ordinaryCouponIssueAdmission,ordinaryCouponClaimLimitAdmission,couponClaimUseWindow} from './CouponClaimAdmission';
import {
  legacyCategory,
  storeActivity,
  storeBargainUserHelp,
  storeBrand,
  storeCouponIssue,
  storeCouponIssueUser,
  storeCouponUser,
  storeIntegral,
  storeOrder,
  storeOrderCartInfo,
  storeOrderStatus,
  storeProduct,
  storeProductAttrResult,
  storeProductAttrValue,
  userBill,
  user as userTable,
} from "@/models/schema";
import type { Env } from "@/env";
import { withTx,createContainerFromDb, type Container, type DbClient } from "@/lib/di";
import type { DB } from "@/dao/BaseDao";
import { ValidateException, NotFoundException } from "@/utils/errors";
import {
  collectOrderSystemForm,
  loadOrderSystemFormSubmission,
} from "@/services/order/OrderSystemFormService";
import { enqueueOrderPaidEvent } from "@/services/order/OrderOutboxService";
import { recordPurchaseOriginEvidence } from '@/services/order/PurchaseOriginEvidence';
import { recordPurchasePhysicalOriginEvidence } from '@/services/order/PurchasePhysicalOriginEvidence';
import { assertIntegralOnceLimit, assertIntegralTotalLimit, lockIntegralPurchaseScope, readIntegralPurchasedQuantity } from './IntegralPurchaseAdmission';
import { assertProductPurchaseQuantity, productPurchaseQuoteGuard } from '@/services/order/ProductPurchaseAdmission';
import { signAttachmentReferences } from "@/services/system/AttachmentService";
import { PublicCatalogService } from "@/services/product/PublicCatalogService";
import { readSeckillFlatDefaultDisplay } from "./SeckillDefaultDisplaySchedule";
import { readSeckillScheduleSlots, seckillDayStart, seckillScheduleView, seckillSlotMinutes } from "./SeckillScheduleService";
import { publicSeckillTimePictures, renderSeckillTimePictures } from './SeckillTimeAssetPolicy';
import { publicProductPictures, renderProductPictures } from './ProductAssetPolicy';
import { resolveLegacyActivitySkuPair } from './ActivityOrderSkuService';
import { MEMBER_SAVINGS_VERSION } from '@/services/order/OrderMembershipSavings';
import { IntegralProductReadService } from './IntegralProductReadService';
import { readActivityDetailDesign,renderActivityDetailDesign } from '@/services/product/ProductDetailDesignData';
import { themeDeadlines } from '@/services/content/ThemeReadService';
import { readSeckillDefaultBoughtQuantity } from './SeckillDefaultBoughtQuantity';
import { readSeckillDefaultCollection } from './SeckillDefaultCollection';
import { readSeckillDefaultProduct, readSeckillDefaultLabelRows, seckillCatalogReferences, seckillDisplayLabel } from './SeckillDefaultProduct';
import { readSeckillDefaultProductAttr } from './SeckillDefaultAttributes';
import { seckillDetailStock } from './SeckillDetailStock';
import { readSeckillListMetadata, seckillListDiscount } from './SeckillListMetadata';

function normalizeListPage(pageValue: unknown, limitValue: unknown): { page: number; limit: number } {
  const parsedPage = Number(pageValue);
  const parsedLimit = Number(limitValue);
  const limit = Number.isSafeInteger(parsedLimit) && parsedLimit > 0 ? Math.min(parsedLimit, 50) : 10;
  const maximumPage = Math.floor(10_000 / limit) + 1;
  return {
    page: Number.isSafeInteger(parsedPage) && parsedPage > 0 ? Math.min(parsedPage, maximumPage) : 1,
    limit,
  };
}

/** Explicit activity display projection; accounting/codes/forms are never
 * returned by a detail endpoint simply because its DAO supports whole rows. */
function safeActivityRow(item:Record<string,unknown>){
  const keys=['id','type','relationId','productId','productType','storeName','title','info','image','images','price','minPrice','otPrice','unitName','sales','stock','quota','quotaShow','num','onceNum','people','isShow','isDel','status','startTime','stopTime','activityId','deliveryType','specType','brandId','isLimit','limitType','limitNum'];
  return Object.fromEntries(keys.filter(key=>Object.hasOwn(item,key)).map(key=>[key,item[key]]));
}

const MAX_INTEGRAL_CATEGORY_ROWS = 1_000;

export interface IntegralListQuery {
  storeName?: unknown;
  priceOrder?: unknown;
  salesOrder?: unknown;
  range?: unknown;
}

function boundedText(value: unknown, maximum: number): string {
  return typeof value === "string"
    ? value.replace(/[\u0000-\u001f\u007f]/gu, "").trim().slice(0, maximum)
    : "";
}

function safePublicAsset(value: unknown): string {
  const text = boundedText(value, 2_048);
  if (!text) return "";
  if (/^\/(?!\/)/u.test(text)) return text;
  try {
    const parsed = new URL(text);
    return parsed.protocol === "https:" && !parsed.username && !parsed.password ? parsed.toString() : "";
  } catch {
    return "";
  }
}

function safeIntegralBannerLink(value: unknown): string {
  const text = boundedText(value, 2_048);
  if (!text) return "";
  if (/^\/(?!\/)/u.test(text)) return text;
  try {
    const parsed = new URL(text);
    return parsed.protocol === "https:" && !parsed.username && !parsed.password ? parsed.toString() : "";
  } catch {
    return "";
  }
}

export function parseIntegralRange(value: unknown): { minimum: number; maximum: number } | undefined {
  const text = boundedText(value, 64);
  const match = /^(\d+)\s*-\s*(\d+)$/u.exec(text);
  if (!match) return undefined;
  const minimum = Number(match[1]);
  const maximum = Number(match[2]);
  if (
    !Number.isSafeInteger(minimum) || !Number.isSafeInteger(maximum) ||
    minimum < 0 || maximum < 0 || maximum > 2_147_483_647
  ) {
    return undefined;
  }
  return { minimum, maximum };
}

function legacyOrder(value: unknown): "asc" | "desc" | undefined {
  const normalized = boundedText(value, 16).toLowerCase();
  return normalized === "asc" || normalized === "desc" ? normalized : undefined;
}

export class ActivityService {
  constructor(
    private readonly container: Container,
    private readonly env?: Env,
  ) {}

  // ─── 优惠券 ───────────────────────────────────────────────

  /** 可领取列表 */
  async couponList() {
    return this.container.storeCouponIssueDao.getIssueList();
  }

  /**
   * 领取优惠券 (对应 PHP issueUserCoupon)
   *
   * 逻辑:
   *   1. 校验优惠券存在 + 在有效期
   *   2. 校验剩余量 > 0
   *   3. 校验未超限领 (receiveLimit)
   *   4. 事务: 扣 remainCount + 插入 user_coupon
   */
  async receiveCoupon(uid: number, issueId: number): Promise<{ couponUserId: number }> {
    if (!Number.isSafeInteger(uid) || uid <= 0 || !Number.isSafeInteger(issueId) || issueId <= 0) {
      throw new ValidateException("优惠券领取参数错误");
    }
    return withTx(this.container, tx => this.claimCoupon(tx, uid, issueId, false));
  }

  async receiveCouponBatch(uid: number, ids: number[]) {
    if (!Number.isSafeInteger(uid) || uid <= 0 || !Array.isArray(ids) || !ids.length || ids.length > 10
      || new Set(ids).size !== ids.length || ids.some(id => !Number.isSafeInteger(id) || id <= 0 || id > 2147483647)) {
      throw new ValidateException("批量领券参数错误");
    }
    // Always acquire issue locks in increasing order, but preserve caller order in the receipt.
    const ordered = ids.map((issueId, index) => ({ issueId, index })).sort((a, b) => a.issueId - b.issueId);
    return withTx(this.container, async tx => {
      const receipts: { issueId: number; couponUserId: number }[] = [];
      for (const { issueId, index } of ordered) {
        const grant = await this.claimCoupon(tx, uid, issueId, true);
        receipts[index] = { issueId, ...grant };
      }
      return receipts;
    });
  }

  private async claimCoupon(tx: DbClient, uid: number, issueId: number, ordinaryOnly: boolean) {
    // 同一模板的领取串行化，使“限领计数 + 扣库存 + 发券”成为一个判定。
    const issueRows = await tx
      .select()
      .from(storeCouponIssue)
      .where(eq(storeCouponIssue.id, issueId))
      .limit(1)
      .for("update");
    const issue = issueRows[0];
    if (!ordinaryOnly && issue?.category === 2) {
      try { const result = await claimMembershipCouponLocked(tx,uid,issue,false); return { couponUserId: result.row.id }; }
      catch(error) { if(membershipCouponLockError(error))throw membershipCouponConflict(); throw error; }
    }
    if (!issue || issue.status !== 1 || issue.isDel !== 0) {
      throw new NotFoundException("优惠券不存在或已停发");
    }

    // Shared pure admission does not replace the locked grant transaction.
    const now = new Date();
    const admission = ordinaryCouponIssueAdmission(issue, now.getTime());
    if (admission) throw new ValidateException(admission);

    const receivedRows = await tx
      .select({ count: sql<number>`COUNT(*)::int` })
      .from(storeCouponUser)
      .where(and(eq(storeCouponUser.uid, uid), eq(storeCouponUser.issueCouponId, issueId)));
    const received = receivedRows[0]?.count ?? 0;
    if (issue.receiveLimit < 0) throw new ValidateException('优惠券限领配置无效');
    // PHP's public controller passes more=false. A legacy default 0 is
    // one lifetime claim, including evidence after an owned row was removed.
    const [evidence] = issue.receiveLimit === 0 ? await tx
      .select({ count: sql<number>`COUNT(*)::int` }).from(storeCouponIssueUser)
      .where(and(eq(storeCouponIssueUser.uid, uid), eq(storeCouponIssueUser.issueCouponId, issueId))) : [];
    const limitReason = ordinaryCouponClaimLimitAdmission(issue.receiveLimit, received, evidence?.count ?? 0);
    if (limitReason) throw new ValidateException(limitReason);
    if (!issue.isPermanent) {
      const updated = await tx
        .update(storeCouponIssue)
        .set({ remainCount: sql`${storeCouponIssue.remainCount} - 1` })
        .where(and(eq(storeCouponIssue.id, issueId), sql`${storeCouponIssue.remainCount} > 0`))
        .returning({ id: storeCouponIssue.id });
      if (!updated[0]) throw new ValidateException("优惠券已领完");
    }

    const window = couponClaimUseWindow(issue, now.getTime());
    if (window.reason || !window.endTime) throw new ValidateException(window.reason || '优惠券固定有效期未配置');
    const { startTime, endTime } = window;
    const couponRows = await tx
      .insert(storeCouponUser)
      .values({
        uid,
        issueCouponId: issueId,
        couponTitle: issue.couponTitle || issue.title,
        couponPrice: issue.couponPrice,
        useMinPrice: issue.useMinPrice,
        status: 0,
        startTime,
        endTime,
        type: issue.type,
        receiveTime: Math.floor(now.getTime() / 1000),
        receiveSource: "get",
        isFail: 0,
      })
      .returning();
    await tx.insert(storeCouponIssueUser).values({
      uid,
      issueCouponId: issueId,
      addTime: Math.floor(now.getTime() / 1000),
    });
    const couponUser = couponRows[0];
    if (!couponUser) throw new Error("优惠券领取失败");
    return { couponUserId: couponUser.id };
  }

  /** 用户优惠券列表 (0未用 1已用 2过期) */
  async myCoupons(uid: number, status?: number) {
    return this.container.storeCouponUserDao.listByUid(uid, status);
  }

  // ─── 秒杀 ─────────────────────────────────────────────────

  /** 秒杀时间段列表 */
  async seckillTimes(now = new Date()) {
    const [times, configs] = await Promise.all([
      this.container.storeSeckillTimeDao.getAll(),
      this.container.systemConfigDao.getValues(["seckill_header_banner", "site_url"]),
    ]);
    if (times.length > 1000) throw new ValidateException("秒杀时段超过1000项，请先整理配置");
    const dayStart = seckillDayStart(now), minute = (now.getTime() - dayStart) / 60000;
    const format = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
    const ordered = times.map(item => {
      try {
        const start = seckillSlotMinutes(item.startTime), end = seckillSlotMinutes(item.endTime, true);
        if (start >= end) throw new ValidateException("秒杀时段配置无效");
        return { item, start, end };
      } catch (error) {
        if (!(error instanceof ValidateException)) throw error;
        return { item, start: Infinity, end: Infinity };
      }
    }).sort((a, b) => a.start - b.start || a.item.id - b.item.id);
    const slotPictures = await renderSeckillTimePictures(this.env?.APP_KEY,
      await publicSeckillTimePictures(this.container.db, ordered.map(({ item }) => item.pic)));
    const seckillTime = ordered.map(({ item, start, end }, index) => {
      const valid = Number.isFinite(start), active = valid && minute >= start && minute < end;
      const upcoming = valid && minute < start;
      return {
        id: item.id,
        title: item.title,
        pic: slotPictures[index] ?? '',
        describe: item.describe,
        start_time: valid ? format(start) : "",
        end_time: valid ? format(end) : "",
        status: active ? 1 : upcoming ? 2 : 0,
        state: !valid ? "配置不可用" : active ? "疯抢中" : upcoming ? "即将开始" : "已结束",
        time: valid ? format(start) : "",
        stop: valid ? Math.floor((dayStart + end * 60000) / 1000) : 0,
        add_time: item.addTime,
      };
    });
    let activeIndex = seckillTime.findIndex((item) => item.status === 1);
    if (activeIndex === -1) activeIndex = seckillTime.findIndex((item) => item.status === 2);
    const banner = String(configs.seckill_header_banner ?? "").trim().replaceAll("\\", "/");
    const siteUrl = String(configs.site_url ?? "").trim().replace(/\/$/, "");
    const lovely = banner && !/^https?:\/\//i.test(banner) && siteUrl
      ? `${siteUrl}/${banner.replace(/^\/+/, "")}`
      : banner;
    return { lovely, seckillTime, seckillTimeIndex: activeIndex };
  }

  /** 按时间段取秒杀商品 */
  async seckillList(timeId: string, pageValue?: unknown, limitValue?: unknown) {
    const { page, limit } = normalizeListPage(pageValue, limitValue);
    const snapshot = await withTx(this.container, async tx => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      await themeDeadlines(tx);
      const rows = await createContainerFromDb(tx).storeSeckillDao.getByTimeId(timeId, page, limit);
      const activityIds = [...new Set(rows.map(item => item.activityId).filter(id => id > 0))];
      const activities = activityIds.length ? await tx.select({ id: storeActivity.id, image: storeActivity.image })
        .from(storeActivity).where(and(inArray(storeActivity.id, activityIds), eq(storeActivity.type, 1),
          eq(storeActivity.status, 1), eq(storeActivity.isDel, 0))) : [];
      const [metadata, activityPictures, images] = await Promise.all([
        readSeckillListMetadata(tx, rows),
        publicSeckillTimePictures(tx, activities.map(item => item.image)),
        publicProductPictures(tx, rows.map(item => ({ image: item.image, type: item.type, relationId: item.relationId }))),
      ]);
      return { rows, metadata, activities, activityPictures, images };
    });
    const activityPictures = await renderSeckillTimePictures(this.env?.APP_KEY, snapshot.activityPictures);
    const activityImages = new Map(snapshot.activities.map((item, index) => [item.id, activityPictures[index] ?? '']));
    const images = await renderProductPictures(this.env?.APP_KEY, snapshot.images);
    // Sign the already-admitted labels after the read snapshot has finished.
    // Keep each asset batch within the existing 10,000-reference limit.
    const labelIcons = [...new Set(snapshot.metadata.flatMap(row => row.store_label.map(label => label.icon)))];
    const renderedIcons = new Map<string, string>();
    for (let offset = 0; offset < labelIcons.length; offset += 10_000) {
      const batch = labelIcons.slice(offset, offset + 10_000);
      const rendered = await renderProductPictures(this.env?.APP_KEY, batch);
      batch.forEach((icon, index) => renderedIcons.set(icon, rendered[index]));
    }
    return snapshot.rows.map((item, index) => ({
      id: item.id,
      product_id: item.productId,
      activity_id: item.activityId,
      title: item.storeName,
      image: images[index] ?? '',
      price: Number(item.price),
      ot_price: Number(item.otPrice),
      quota: item.quota,
      quota_show: item.quotaShow,
      freight: item.freight,
      ...seckillDetailStock(item.quota, item.quotaShow),
      ...snapshot.metadata[index],
      store_label: snapshot.metadata[index].store_label.map(label => ({ ...label, icon: renderedIcons.get(label.icon) ?? '' })),
      discount_num: seckillListDiscount(item.price, item.otPrice),
      activity_image: activityImages.get(item.activityId) ?? '',
    }));
  }

  /** 秒杀详情 */
  async seckillDetail(id: number, now = new Date(), uid = 0, displayTimeId: 0 | null = 0) {
    if (!Number.isSafeInteger(id) || id <= 0 || id > 2_147_483_647 ||
        !Number.isSafeInteger(uid) || uid < 0 || uid > 2_147_483_647 || !Number.isFinite(now.getTime())) {
      throw new ValidateException('秒杀详情查询参数无效');
    }
    const result = await withTx(this.container, async tx => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      await themeDeadlines(tx);
      return new ActivityService(createContainerFromDb(tx), this.env).seckillDetailSnapshot(id, now, uid, displayTimeId);
    });
    const [design, icons] = await Promise.all([
      renderActivityDetailDesign(this.env?.APP_KEY, result.design),
      renderProductPictures(this.env?.APP_KEY, result.labels.map(row => row.icon)),
    ]);
    return { ...result.item, ...design, buy_num: result.buy_num, userCollect: result.userCollect,
      store_label: result.labels.map((label, i) => ({ ...label, icon: icons[i] })) };
  }

  private async seckillDetailSnapshot(id: number, now: Date, uid: number, displayTimeId: 0 | null) {
    const current = uid > 0 ? await this.container.userDao.findForAuth(uid) : null;
    if (uid > 0 && (!current || current.status !== 1)) throw new ValidateException('请重新登录');
    const item = await this.container.storeSeckillDao.getById(id);
    if (!item||item.isDel!==0||item.isShow!==1||item.status!==1) throw new NotFoundException("秒杀商品不存在");
    const product = await readSeckillDefaultProduct(this.container.db, item);
    const activity = item.activityId > 0
      ? (
          await this.container.db
            .select()
            .from(storeActivity)
            .where(eq(storeActivity.id, item.activityId))
            .limit(1)
        )[0] ?? null
      : null;
    const displayStock = seckillDetailStock(item.quota, item.quotaShow);
    const schedule = await readSeckillScheduleSlots(this.container.db, item, activity);
    const design = await readActivityDetailDesign(this.container.db,item,1,uid,'seckill-default');
    const labelIds = seckillCatalogReferences(item.storeLabelId);
    const [buy_num, userCollect, rows, display, productAttr] = await Promise.all([
      readSeckillDefaultBoughtQuantity(this.container.db, { uid, activityId: item.id }),
      readSeckillDefaultCollection(this.container.db, { uid, baseProductId: product.id }),
      readSeckillDefaultLabelRows(this.container.db, labelIds.ids, product),
      readSeckillFlatDefaultDisplay(this.container.db, item.activityId, activity, item.status, displayTimeId, now),
      readSeckillDefaultProductAttr(this.container.db, item.id, product.id),
    ]);
    const icons = await publicProductPictures(this.container.db, rows.map(row => ({
      type: row.ownerType, relationId: row.ownerId, image: row.icon,
    })));
    const labels = rows.map((row, i) => seckillDisplayLabel(row, icons[i]));
    return { item: { ...safeActivityRow(item), ...display, ...displayStock, brand_name: product.brandName,
      total: product.total, userLike: 0, uid, productAttr, store_label_id: labelIds.display,
      schedule: seckillScheduleView(schedule, now) }, design, buy_num, userCollect, labels };
  }

  // ─── 拼团 ─────────────────────────────────────────────────

  async combinationList(pageValue?: unknown, limitValue?: unknown) {
    const { page, limit } = normalizeListPage(pageValue, limitValue);
    const snapshot = await withTx(this.container, async tx => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      await themeDeadlines(tx);
      const rows = await createContainerFromDb(tx).storeCombinationDao.list(page, limit);
      // Bind the brand to the original product ID, never the activity ID.
      // Legacy only displays a brand that is visible and not deleted.
      const brandIds = [...new Set(rows.map(item => item.baseBrandId).filter(id => id > 0))];
      const brands = brandIds.length ? await tx.select({ id: storeBrand.id, name: storeBrand.brandName })
        .from(storeBrand).where(and(inArray(storeBrand.id, brandIds), eq(storeBrand.isShow, 1), eq(storeBrand.isDel, 0))) : [];
      // Keep the current catalogue media policy: store-owned goods use
      // platform media, while supplier goods retain their persisted scope.
      const pictures = rows.map(item => ({ image: item.image,
        ...(item.type === 1 && Number.isSafeInteger(item.relationId) && item.relationId > 0 && item.relationId <= 2147483647
          ? { type: 0, relationId: 0 } : { type: item.type, relationId: item.relationId }) }));
      return { rows, brands, pictures: await publicProductPictures(tx, pictures, 256) };
    });
    const images = await renderProductPictures(this.env?.APP_KEY, snapshot.pictures);
    const brandNames = new Map(snapshot.brands.map(brand => [brand.id, brand.name]));
    return snapshot.rows.map((item, index) => ({
      id: item.id,
      title: item.storeName,
      image: images[index] ?? '',
      price: Number(item.price),
      product_id: item.productId,
      people: item.people,
      quota: item.quota,
      quota_show: item.quotaShow,
      stock: item.stock,
      product_price: Number(item.productPrice),
      ot_price: Number(item.otPrice),
      pink_count: Math.max(0, item.quotaShow - item.quota),
      brand_name: brandNames.get(item.baseBrandId) ?? '',
    }));
  }

  async combinationDetail(id: number) {
    const result=await withTx(this.container,async tx=>{await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);await themeDeadlines(tx);
      const item=await createContainerFromDb(tx).storeCombinationDao.getById(id);
      if(!item||item.isDel!==0||item.isShow!==1||item.status!==1)throw new NotFoundException('拼团商品不存在');
      return {item:safeActivityRow(item),design:await readActivityDetailDesign(tx,item,3,0)};});
    return {...result.item,...await renderActivityDetailDesign(this.env?.APP_KEY,result.design)};
  }

  // ─── 砍价 ─────────────────────────────────────────────────

  async bargainList(pageValue?: unknown, limitValue?: unknown) {
    const { page, limit } = normalizeListPage(pageValue, limitValue);
    const snapshot = await withTx(this.container, async tx => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      await themeDeadlines(tx);
      const rows = await createContainerFromDb(tx).storeBargainDao.list(page, limit);
      // PHP counts initiator self-help records, not the activity's help quota.
      // Bind the brand to the actual nondeleted base product in this same page snapshot.
      const productIds = [...new Set(rows.map(item => item.productId))];
      const [people, products] = await Promise.all([
        rows.length ? tx.select({ id: storeBargainUserHelp.bargainId, count: sql<number>`COUNT(*)::int` })
          .from(storeBargainUserHelp).where(and(inArray(storeBargainUserHelp.bargainId, rows.map(row => row.id)),
            eq(storeBargainUserHelp.type, 1))).groupBy(storeBargainUserHelp.bargainId) : [],
        productIds.length ? tx.select({ id: storeProduct.id, brandId: storeProduct.brandId })
          .from(storeProduct).where(and(inArray(storeProduct.id, productIds), eq(storeProduct.isDel, 0))) : [],
      ]);
      const brandIds = [...new Set(products.map(item => item.brandId).filter(id => id > 0))];
      const brands = brandIds.length ? await tx.select({ id: storeBrand.id, name: storeBrand.brandName })
        .from(storeBrand).where(and(inArray(storeBrand.id, brandIds), eq(storeBrand.isShow, 1), eq(storeBrand.isDel, 0))) : [];
      const pictures = await publicProductPictures(tx, rows.map(item => ({ image: item.image,
        ...(item.type === 1 && Number.isSafeInteger(item.relationId) && item.relationId > 0 && item.relationId <= 2147483647
          ? { type: 0, relationId: 0 } : { type: item.type, relationId: item.relationId }) })), 256);
      return { rows, people, products, brands, pictures };
    });
    const peopleById = new Map(snapshot.people.map(row => [row.id, row.count]));
    const brandByProduct = new Map(snapshot.products.map(row => [row.id, row.brandId]));
    const brandNames = new Map(snapshot.brands.map(row => [row.id, row.name]));
    const images = await renderProductPictures(this.env?.APP_KEY, snapshot.pictures);
    return snapshot.rows.map((item,index) => ({
      id: item.id,
      type: item.type,
      relation_id: item.relationId,
      product_id: item.productId,
      product_type: item.productType,
      price: Number(item.price),
      min_price: Number(item.minPrice),
      ot_price: Number(item.otPrice),
      image: images[index] ?? '',
      title: item.title || item.storeName,
      info: item.info,
      sales: item.sales,
      stock: item.stock,
      people: peopleById.get(item.id) ?? 0,
      brand_name: brandNames.get(brandByProduct.get(item.productId) ?? 0) ?? '',
    }));
  }

  async bargainDetail(id: number) {
    if (!Number.isSafeInteger(id) || id <= 0 || id > 2_147_483_647) {
      throw new ValidateException("砍价活动ID无效");
    }
    const item = await this.container.storeBargainDao.getById(id);
    if (!item || item.status !== 1 || item.isDel !== 0) throw new NotFoundException("砍价商品不存在");
    // The default public view must not inherit internal accounting or form
    // columns when the DAO returns a complete activity row.
    return safeActivityRow(item);
  }

  // ─── 积分商城 ─────────────────────────────────────────────

  private async signIntegralAssets(references: string[]): Promise<string[]> {
    const safe = references.map(safePublicAsset);
    return this.env?.APP_KEY ? signAttachmentReferences(this.env.APP_KEY, safe) : safe;
  }

  async integralList(
    pageValue: unknown = 1,
    limitValue: unknown = 10,
    query: IntegralListQuery = {},
    isHost = false,
  ) {
    const { page, limit } = normalizeListPage(pageValue, limitValue);
    const snapshot = await withTx(this.container, async tx => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      await themeDeadlines(tx);
      const rows = await createContainerFromDb(tx).storeIntegralDao.list(page, limit, {
        storeName: boundedText(query.storeName, 100) || undefined,
        priceOrder: legacyOrder(query.priceOrder),
        salesOrder: legacyOrder(query.salesOrder),
        range: parseIntegralRange(query.range),
        isHost,
      });
      const pictures = await publicProductPictures(tx, rows.map(item => ({ image: item.image,
        ...(item.type === 1 && Number.isSafeInteger(item.relationId) && item.relationId > 0 && item.relationId <= 2147483647
          ? { type: 0, relationId: 0 } : { type: item.type, relationId: item.relationId }) })), 256);
      return { rows, pictures };
    });
    const images = await renderProductPictures(this.env?.APP_KEY, snapshot.pictures);
    return snapshot.rows.map((item, index) => ({
      id: item.id,
      product_id: item.productId,
      image: images[index] ?? "",
      title: item.storeName,
      integral: item.integral,
      price: Number(item.price),
      sales: item.sales,
      stock: item.stock,
      brand_name: item.brandName ?? "",
    }));
  }

  async integralHome(uid: number, pageValue: unknown = 1, limitValue: unknown = 10) {
    if (!this.env) throw new Error("积分商城兼容服务缺少运行环境");
    const catalog = new PublicCatalogService(this.container, this.env);
    const [groups, list, users] = await Promise.all([
      catalog.groupDataMany(["integral_shop_banner"]),
      this.integralList(pageValue, limitValue, {}, true),
      uid > 0
        ? this.container.db
            .select({ integral: userTable.integral })
            .from(userTable)
            .where(eq(userTable.uid, uid))
            .limit(1)
        : Promise.resolve([]),
    ]);
    const rawBanner = groups.integral_shop_banner ?? [];
    const bannerImages = await this.signIntegralAssets(
      rawBanner.map((item) => safePublicAsset(item.img ?? item.image)),
    );
    const banner = rawBanner.map((item, index) => ({
      ...item,
      ...(Object.hasOwn(item, "img") || !Object.hasOwn(item, "image")
        ? { img: bannerImages[index] ?? "" }
        : { image: bannerImages[index] ?? "" }),
      ...(Object.hasOwn(item, "comment") ? { comment: boundedText(item.comment, 500) } : {}),
      ...(Object.hasOwn(item, "link") ? { link: safeIntegralBannerLink(item.link) } : {}),
    }));
    return {
      banner,
      list,
      integral: Number(users[0]?.integral ?? 0),
    };
  }

  async integralCategories() {
    const rows = await this.container.db
      .select({
        name: legacyCategory.name,
        integralMin: legacyCategory.integralMin,
        integralMax: legacyCategory.integralMax,
      })
      .from(legacyCategory)
      .where(and(eq(legacyCategory.isShow, 1), eq(legacyCategory.group, 5)))
      .orderBy(desc(legacyCategory.sort), desc(legacyCategory.id))
      .limit(MAX_INTEGRAL_CATEGORY_ROWS + 1);
    if (rows.length > MAX_INTEGRAL_CATEGORY_ROWS) {
      throw new ValidateException("积分分类超过安全上限");
    }
    return rows.map((item) => ({
      label: boundedText(item.name, 255),
      value: `${item.integralMin}-${item.integralMax}`,
    }));
  }

  async integralDetail(id: number) {
    return new IntegralProductReadService(this.container, this.env).read(id);
  }

  /** 积分兑换 (store_integral/exchange/:id): 扣积分 + 建积分订单 + 减库存 */
  async exchange(
    uid: number,
    integralId: number,
    num = 1,
    requestedUnique = "",
    requestKey = "",
    customForm?: unknown,
  ): Promise<{ orderId: string }> {
    const c = this.container;
    if (!Number.isSafeInteger(num) || num <= 0) {
      throw new ValidateException("兑换数量必须是大于 0 的整数");
    }

    const item = await this.container.storeIntegralDao.getById(integralId);
    if (!item) throw new NotFoundException("积分商品不存在");
    const now = Math.floor(Date.now() / 1000);
    const random = crypto.randomUUID().replaceAll("-", "");
    const orderId = `jy${now}${random.slice(0, 12)}`;
    const normalizedRequestKey = requestKey.trim();
    if (normalizedRequestKey.length > 128) throw new ValidateException("幂等键过长");
    const keyMaterial = normalizedRequestKey || random;
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(`${uid}:${integralId}:${keyMaterial}`),
    );
    const keyHash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0"))
      .join("")
      .slice(0, 32);
    const idempotencyKey = `ix:${integralId}:${keyHash}`;
    const skuUnique = requestedUnique.trim();
    const assertReplay = async (db: DbClient, existingOrder: Pick<typeof storeOrder.$inferSelect, 'id' | 'type' | 'activityId' | 'totalNum'>) => {
      if (existingOrder.type !== 4 || existingOrder.activityId !== integralId || existingOrder.totalNum !== num) {
        throw new ValidateException('幂等键已用于其他兑换请求');
      }
      if (skuUnique) {
        const lines = await db.select({ cartInfo: storeOrderCartInfo.cartInfo }).from(storeOrderCartInfo)
          .where(eq(storeOrderCartInfo.oid, existingOrder.id)).limit(2);
        let snapshot: { sku?: { unique?: unknown }; activitySku?: { unique?: unknown } } = {};
        try { if (lines.length === 1) snapshot = JSON.parse(lines[0].cartInfo ?? '{}'); } catch { /* Replays cannot repair history. */ }
        if (![snapshot?.sku?.unique, snapshot?.activitySku?.unique].some(value => typeof value === 'string' && value.trimEnd() === skuUnique)) {
          throw new ValidateException('幂等键已用于其他积分商品规格');
        }
      }
    };
    const existing = await c.storeOrderDao.findByUnique(uid, idempotencyKey);
    if (existing) {
      await assertReplay(c.db, existing);
      return { orderId: existing.orderId };
    }
    if (item.status !== 1 || item.isShow !== 1 || item.isDel !== 0) {
      throw new ValidateException("积分商品已下架");
    }
    if (item.stock < num) throw new ValidateException("库存不足");
    assertIntegralOnceLimit(item.onceNum, num);
    // The direct endpoint cannot complete a third-party cash payment. Never
    // mark a cash/postage-bearing order paid and give the goods away.
    if (Number(item.postage) !== 0) {
      throw new ValidateException("积分加现金或运费商品请走统一购物车下单流程");
    }
    // The legacy direct endpoint has no receiver/address contract. Keep it
    // only for the two product types that the unified order flow also treats
    // as non-shipping goods; every physical/other fulfillment type must use
    // the cart/order flow so address and delivery validation cannot be skipped.
    if (![1, 2].includes(item.productType)) {
      throw new ValidateException("该积分商品请走统一购物车下单流程");
    }

    const attrConditions = [
      eq(storeProductAttrValue.productId, integralId),
      eq(storeProductAttrValue.type, 4),
    ];

    const [user, purchased, initialAttrRows, baseProductRows, catalogueRows] = await Promise.all([
      c.userDao.findForAuth(uid),
      readIntegralPurchasedQuantity(c.db, uid, integralId),
      c.db
        .select()
        .from(storeProductAttrValue)
        .where(and(...attrConditions))
        .limit(2),
      item.productId > 0
        ? c.db
            .select()
            .from(storeProduct)
            .where(eq(storeProduct.id, item.productId))
            .limit(1)
        : Promise.resolve([]),
      c.db.select({ id: storeProductAttrResult.id }).from(storeProductAttrResult)
        .where(and(eq(storeProductAttrResult.productId, integralId), eq(storeProductAttrResult.type, 4))).limit(1),
    ]);
    if (!user) throw new NotFoundException("用户不存在");
    // A retired type-4 catalogue cannot downgrade to the legacy base-SKU
    // fallback. The resolver below separately requires an active exact pair.
    const modernSku = initialAttrRows.length > 0 || catalogueRows.length > 0;
    const pair = modernSku ? await resolveLegacyActivitySkuPair(c.db, {
      activityId: integralId, productId: item.productId, type: 4, unique: skuUnique,
    }) : null;
    let attrRows = pair ? [pair.activitySku] : initialAttrRows;
    if (!attrRows.length && item.productId > 0) {
      const fallbackConditions = [
        eq(storeProductAttrValue.productId, item.productId),
        eq(storeProductAttrValue.type, 0),
        eq(storeProductAttrValue.isRetired, 0),
      ];
      if (skuUnique) fallbackConditions.push(eq(storeProductAttrValue.unique, skuUnique));
      attrRows = await c.db
        .select()
        .from(storeProductAttrValue)
        .where(and(...fallbackConditions))
        .limit(2);
    }
    assertIntegralTotalLimit(item.num, num, purchased);
    if (!skuUnique && attrRows.length > 1) {
      throw new ValidateException("请选择积分商品规格");
    }
    const attr = attrRows[0] ?? null;
    const baseSku = pair?.baseSku ?? (attr?.type === 0 ? attr : null);
    // Cash and points belong to the chosen activity SKU. The root is only the
    // catalogue summary (the SKU with the smallest points requirement).
    const unitIntegral = modernSku ? attr!.integral : item.integral;
    if (Number(modernSku ? attr!.price : item.price) !== 0) {
      throw new ValidateException("积分加现金或运费商品请走统一购物车下单流程");
    }
    if (!Number.isSafeInteger(unitIntegral) || unitIntegral <= 0) {
      throw new ValidateException("积分商品兑换积分无效");
    }
    if (skuUnique && !attr) throw new ValidateException("积分商品规格不存在");
    if (attr && (attr.stock < num || (attr.type === 4 && attr.quota < num))) {
      throw new ValidateException("积分商品规格库存不足");
    }
    const baseProduct = baseProductRows[0] ?? null;
    if (item.productId > 0) {
      if (!baseProduct || baseProduct.isShow !== 1 || baseProduct.isDel !== 0
        || (modernSku && (baseProduct.isVerify !== 1 || baseProduct.type !== item.type
          || baseProduct.relationId !== item.relationId || baseProduct.productType !== item.productType))) {
        throw new ValidateException("关联商品已下架");
      }
      if (baseProduct.stock < num) throw new ValidateException("关联商品库存不足");
      assertProductPurchaseQuantity(baseProduct, num);
    }
    if (modernSku && (!baseSku || baseSku.stock < num || item.quota < num)) {
      throw new ValidateException("关联商品规格库存或兑换次数不足");
    }

    const needIntegral = unitIntegral * num;
    if (!Number.isSafeInteger(needIntegral) || needIntegral > 2_147_483_647) {
      throw new ValidateException("兑换积分超出范围");
    }
    if (user.integral < needIntegral) {
      throw new ValidateException(`积分不足, 需要 ${needIntegral} 积分`);
    }
    const unitCost = modernSku ? String(attr!.cost) : '0.00';
    const totalCostCents = BigInt(unitCost.replace('.', '')) * BigInt(num);
    if (totalCostCents < 0n || totalCostCents > 999_999_999_999n) throw new ValidateException('兑换成本超出范围');
    const orderCost = `${totalCostCents / 100n}.${String(totalCostCents % 100n).padStart(2, '0')}`;

    // 事务: 扣积分 + 建统一积分订单 + 减活动/SKU/商品库存 + 快照/状态/流水
    const finalOrderId = await this.runInTx(c.db, async (tx) => {
      await lockIntegralPurchaseScope(tx as unknown as DbClient, uid, integralId);
      const preparedSystemForm = await loadOrderSystemFormSubmission(
        tx,
        item.systemFormId,
        customForm,
        uid,
      );
      const lockedUsers = await tx
        .select({ integral: userTable.integral })
        .from(userTable)
        .where(eq(userTable.uid, uid))
        .limit(1)
        .for("update");
      if (!lockedUsers.length) throw new NotFoundException("用户不存在");

      const existingRows = await tx
        .select({ id: storeOrder.id, orderId: storeOrder.orderId, type: storeOrder.type, activityId: storeOrder.activityId, totalNum: storeOrder.totalNum })
        .from(storeOrder)
        .where(and(eq(storeOrder.uid, uid), eq(storeOrder.unique, idempotencyKey)))
        .limit(1);
      if (existingRows[0]) {
        await assertReplay(tx as unknown as DbClient, existingRows[0]);
        return existingRows[0].orderId;
      }

      const [currentItem] = await tx.select().from(storeIntegral)
        .where(eq(storeIntegral.id, integralId)).for('update');
      const rules = ['productId', 'productType', 'type', 'relationId', 'postage', 'num', 'onceNum', 'systemFormId'] as const;
      if (!currentItem || rules.some(key => currentItem[key] !== item[key])
        || currentItem.status !== 1 || currentItem.isShow !== 1 || currentItem.isDel !== 0) {
        throw new ValidateException('积分商品信息已变更，请重新兑换');
      }
      assertIntegralOnceLimit(currentItem.onceNum, num);
      if (modernSku) {
        // Freeze the quoted rules and both SKU identities before writing. A
        // stock-only change can still succeed; an Admin price/owner/spec edit
        // must never turn an earlier points-only quote into a free purchase.
        const [currentProduct] = await tx.select().from(storeProduct)
          .where(eq(storeProduct.id, item.productId)).for('update');
        if (!currentProduct || currentProduct.isShow !== 1 || currentProduct.isDel !== 0
          || currentProduct.isVerify !== 1 || currentProduct.type !== item.type
          || currentProduct.relationId !== item.relationId || currentProduct.productType !== item.productType
          || currentProduct.isSupportRefund !== baseProduct!.isSupportRefund) {
          throw new ValidateException('积分商品信息已变更，请重新兑换');
        }
        const quotedSkus = [attr!, baseSku!].sort((a, b) => a.id - b.id);
        const quoteKeys = ['productId', 'type', 'unique', 'suk', 'productType', 'isRetired', 'price', 'integral', 'cost', 'settlePrice', 'writeTimes', 'diskInfo', 'image'] as const;
        for (const quoted of quotedSkus) {
          const [lockedSku] = await tx.select().from(storeProductAttrValue)
            .where(eq(storeProductAttrValue.id, quoted.id)).for('update');
          if (!lockedSku || quoteKeys.some(key => lockedSku[key] !== quoted[key])) {
            throw new ValidateException('积分商品规格已变更，请重新兑换');
          }
        }
      }

      assertIntegralTotalLimit(currentItem.num, num, await readIntegralPurchasedQuantity(tx as unknown as DbClient, uid, integralId));

      const updated = await tx
        .update(userTable)
        .set({ integral: sql`integral - ${needIntegral}` })
        .where(and(eq(userTable.uid, uid), sql`integral >= ${needIntegral}`))
        .returning({ uid: userTable.uid, integral: userTable.integral });
      if (!updated.length) throw new ValidateException("积分不足 (并发冲突)");

      const inserted = await tx
        .insert(storeOrder)
        .values({
          type: 4,
          activityId: integralId,
          orderId,
          uid,
          storeId: item.type === 1 ? item.relationId : 0,
          supplierId: item.type === 2 ? item.relationId : 0,
          realName: "",
          userPhone: "",
          province: "",
          userAddress: "",
          totalNum: num,
          totalPrice: "0.00",
          totalPostage: "0.00",
          payPrice: "0.00",
          payPostage: "0.00",
          cost: orderCost,
          payIntegral: needIntegral,
          // Modern direct exchange captures original units while the new root
          // is still unpaid, then pays it before this same transaction commits.
          paid: modernSku ? 0 : 1,
          payType: "integral",
          payTime: now,
          status: 0,
          shippingType: 1,
          productType: item.productType,
          customForm: preparedSystemForm?.snapshotJson ?? "[]",
          unique: idempotencyKey,
          isDel: 0,
          addTime: now,
        })
        .returning();
      let order = inserted[0];
      if (!order) throw new Error("积分订单创建失败");
      await collectOrderSystemForm(tx, preparedSystemForm, uid, order.id, now);

      const integralUpdated = await tx
        .update(storeIntegral)
        .set({
          stock: sql`stock - ${num}`,
          quota: sql`CASE WHEN quota > 0 THEN quota - ${num} ELSE quota END`,
          sales: sql`sales + ${num}`,
        })
        .where(
          and(
            eq(storeIntegral.id, integralId),
            eq(storeIntegral.status, 1),
            eq(storeIntegral.isShow, 1),
            eq(storeIntegral.isDel, 0),
            sql`stock >= ${num}`,
            modernSku ? sql`quota >= ${num}` : sql`(quota = 0 OR quota >= ${num})`,
          ),
        )
        .returning({ id: storeIntegral.id });
      if (!integralUpdated.length) throw new ValidateException("库存不足 (并发冲突)");

      if (attr) {
        const attrWhere = attr.type === 4
          ? and(
              eq(storeProductAttrValue.id, attr.id),
              sql`stock >= ${num}`,
              sql`quota >= ${num}`,
            )
          : and(eq(storeProductAttrValue.id, attr.id), sql`stock >= ${num}`);
        const attrUpdated = await tx
          .update(storeProductAttrValue)
          .set({
            stock: sql`stock - ${num}`,
            quota: attr.type === 4 ? sql`quota - ${num}` : attr.quota,
            sales: sql`sales + ${num}`,
          })
          .where(attrWhere)
          .returning({ id: storeProductAttrValue.id });
        if (!attrUpdated.length) throw new ValidateException("积分商品规格库存不足 (并发冲突)");
      }

      if (modernSku && baseSku) {
        const baseSkuUpdated = await tx.update(storeProductAttrValue).set({
          stock: sql`stock - ${num}`, sales: sql`sales + ${num}`,
        }).where(and(eq(storeProductAttrValue.id, baseSku.id),
          eq(storeProductAttrValue.productId, item.productId), eq(storeProductAttrValue.type, 0),
          eq(storeProductAttrValue.isRetired, 0), sql`stock >= ${num}`))
          .returning({ id: storeProductAttrValue.id });
        if (!baseSkuUpdated.length) throw new ValidateException('关联商品规格库存不足 (并发冲突)');
      }

      if (baseProduct) {
        const productUpdated = await tx
          .update(storeProduct)
          .set({ stock: sql`stock - ${num}`, sales: sql`sales + ${num}` })
          .where(
            and(
              eq(storeProduct.id, baseProduct.id),
              eq(storeProduct.isShow, 1),
              eq(storeProduct.isDel, 0),
              productPurchaseQuoteGuard(baseProduct),
              sql`stock >= ${num}`,
            ),
          )
          .returning({ id: storeProduct.id });
        if (!productUpdated.length) throw new ValidateException("关联商品库存不足 (并发冲突)");
      }

      const snapshotSku = modernSku ? baseSku : attr;
      const cartSnapshot = {
        ...(modernSku ? {
          financial_version: 'checkout-line-finance-v1', id: '', cart_num: num,
          member_savings_version: MEMBER_SAVINGS_VERSION, paid_member: 0, price_type: '',
          integral: unitIntegral, use_integral: '0', sum_price: '0.00', sum_true_price: '0.00',
          costPrice: unitCost, vip_truePrice: '0.00', promotions_true_price: '0.00',
          raw_postage_price: '0.00', postage_price: '0.00', member_postage_price: '0.00',
          member_coupon_price: '0.00', coupon_price: '0.00', integral_price: '0.00',
          first_order_price: '0.00', one_brokerage: '0.00', two_brokerage: '0.00',
          division_staff_brokerage: '0.00', division_agent_brokerage: '0.00', division_brokerage: '0.00',
          activitySku: { id: attr!.id, unique: attr!.unique.trimEnd(), suk: attr!.suk,
            price: String(attr!.price), integral: unitIntegral },
        } : {}),
        product: { id: item.productId, activityId: integralId, storeName: item.storeName,
          image: attr?.image || item.image, price: '0.00', integral: unitIntegral, giveIntegral: '0.00' },
        sku: snapshotSku ? { id: snapshotSku.id, unique: snapshotSku.unique.trimEnd(),
          suk: snapshotSku.suk, integral: unitIntegral, price: '0.00', write_times: Math.max(snapshotSku.writeTimes, 1),
          ...(item.productType === 1 ? { disk_info: snapshotSku.diskInfo ?? '' } : {}) } : null,
      };
      const [orderLine] = await tx.insert(storeOrderCartInfo).values({
        uid,
        oid: order.id,
        cartId: "0",
        type: item.type,
        relationId: item.relationId,
        productId: item.productId,
        productType: item.productType,
        skuUnique: snapshotSku?.unique.trimEnd() ?? skuUnique,
        cartNum: num,
        surplusNum: num,
        splitSurplusNum: num,
        settlePrice: modernSku ? String(attr!.settlePrice || baseSku!.settlePrice) : '0.00',
        ...(modernSku ? { writeTimes: Math.max(baseSku!.writeTimes, 1) * num,
          writeSurplusTimes: Math.max(baseSku!.writeTimes, 1) * num } : {}),
        cartInfo: JSON.stringify(cartSnapshot),
        unique: random,
        isSupportRefund: baseProduct?.isSupportRefund ?? 1,
        addTime: now,
      }).returning({ id: storeOrderCartInfo.id });
      if (modernSku) {
        if (!orderLine) throw new Error('积分订单商品创建失败');
        // Direct checkout has no store_cart row. Use its real order-line id as
        // the immutable, positive refund selector, without fabricating a cart.
        cartSnapshot.id = String(orderLine.id);
        const lines = await tx.update(storeOrderCartInfo).set({ cartId: cartSnapshot.id, cartInfo: JSON.stringify(cartSnapshot) })
          .where(and(eq(storeOrderCartInfo.id, orderLine.id), eq(storeOrderCartInfo.oid, order.id)))
          .returning({ id: storeOrderCartInfo.id });
        if (lines.length !== 1) throw new Error('积分订单商品凭据创建失败');
        const roots = await tx.update(storeOrder).set({ cartId: cartSnapshot.id })
          .where(and(eq(storeOrder.id, order.id), eq(storeOrder.uid, uid), eq(storeOrder.paid, 0)))
          .returning({ id: storeOrder.id });
        if (roots.length !== 1) throw new Error('积分订单原购凭据创建失败');
        // No store_cart ownership is inferred from this selector. SQL captures
        // the new root and its real immutable line before payment or delivery;
        // existing/replayed and legacy orders are never backfilled here.
        const origin = await recordPurchaseOriginEvidence(tx as unknown as DbClient, { orderId: order.id, buyerId: uid });
        await recordPurchasePhysicalOriginEvidence(tx as unknown as DbClient, origin);
        const [paidOrder] = await tx.update(storeOrder).set({ paid: 1 })
          .where(and(eq(storeOrder.id, order.id), eq(storeOrder.uid, uid), eq(storeOrder.paid, 0),
            eq(storeOrder.cartId, cartSnapshot.id)))
          .returning();
        if (!paidOrder) throw new Error('积分订单支付状态更新失败');
        order = paidOrder;
      }

      await tx.insert(storeOrderStatus).values({
        oid: order.id,
        changeType: "create",
        changeMessage: "积分兑换订单创建并支付",
        changeTime: now,
      });

      // Direct pure-points orders are already paid inside this transaction;
      // persist the same outbox event as every other paid order so virtual
      // delivery, supplier allocation and the remaining payment side effects
      // are replayable instead of being silently skipped.
      await enqueueOrderPaidEvent(tx as unknown as DbClient, order, now);

      await tx.insert(userBill).values({
        uid,
        linkId: String(order.id),
        pm: 0,
        title: "积分兑换",
        category: "integral",
        type: "storeIntegral_use_integral",
        number: String(needIntegral),
        balance: String(updated[0].integral),
        mark: `积分兑换「${item.storeName}」x${num}`,
        status: 1,
        addTime: now,
      });
      return order.orderId;
    });

    return { orderId: finalOrderId };
  }

  private async runInTx<T>(db: DbClient, fn: (tx: DB) => Promise<T>): Promise<T> {
    return db.transaction(async (tx) => fn(tx as unknown as DB));
  }
}
