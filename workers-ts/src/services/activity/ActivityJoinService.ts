/**
 * 活动参与 Service (拼团/砍价)
 *
 * 对应原版端点:
 *   - 拼团: pink, combination/remove (记录状态在 LegacyPinkStatusService)
 *   - 砍价: bargain/start, bargain/user/list, bargain/user/cancel
 */
import { eq, and, desc, gt, getTableColumns, inArray, or, sql } from "drizzle-orm";
import {
  storePink,
  storeSeckill,
  storeCombination,
  storeBargain,
  storeBargainUser,
  storeBargainUserHelp,
  storeProduct,
  storeOrder,
  storeOrderRefund,
  user,
} from "@/models/schema";
import { withTx, type Container } from "@/lib/di";
import type { Env } from "@/env";
import { ValidateException, NotFoundException } from "@/utils/errors";
import { centsToDecimal, decimalToCents } from "@/services/order/OrderBrokerageService";
import { StoreOrderRefundService } from "@/services/order/StoreOrderRefundService";
import { amountToCents } from "@/services/payment/RefundGateway";
import { authorizePinkCancellationApplication } from "@/services/activity/PinkCancellationIntent";
import { PublicCatalogService } from "@/services/product/PublicCatalogService";
import { SystemConfigService } from "@/services/system/SystemConfigService";
import { createQrSvgDataUrl } from "@/services/user/MembershipScanService";
import {
  WechatMiniProgramCodeService,
  type LegacyActivityCodeType,
} from "@/services/wechat/WechatMiniProgramCodeService";
import { emitOperationalEvent, operationalErrorCode } from "@/utils/observability";
import { isBargainParticipationReady } from "@/services/activity/BargainParticipationState";
import { findBargainParticipation } from "@/services/activity/BargainParticipationSelection";
import { lockBargainHelpRuleShared } from "@/services/activity/BargainHelpRuleLock";
import { lockBargainSourceProductAdmission } from "@/services/activity/BargainSourceProductLifecycle";
import { publicPinkAvatarPictures } from "@/services/activity/PinkAvatarMediaPolicy";
import { renderProductPictures } from "@/services/activity/ProductAssetPolicy";

const BARGAIN_HELP_LOCK_NAMESPACE = 731_627;
const BARGAIN_HELP_USER_LOCK_NAMESPACE = 731_628;

export function calculateBargainHelpCutCents(input: {
  remainingCents: number;
  remainingPeople: number;
  percent: number;
}): number {
  if (!Number.isSafeInteger(input.remainingCents) || input.remainingCents <= 0) {
    throw new ValidateException("砍价剩余金额无效");
  }
  if (!Number.isSafeInteger(input.remainingPeople) || input.remainingPeople <= 0) {
    throw new ValidateException("砍价剩余人数无效");
  }
  if (input.remainingPeople === 1) return input.remainingCents;
  const percent = Math.max(10, Math.min(30, Math.trunc(input.percent)));
  const distributableCents = Math.max(0, input.remainingCents - input.remainingPeople);
  const proportionalCut = Math.floor(distributableCents * percent / 100);
  const maxCut = input.remainingCents - (input.remainingPeople - 1);
  return Math.min(Math.max(1, proportionalCut), maxCut);
}

function randomBargainPercent(): number {
  const value = new Uint32Array(1);
  crypto.getRandomValues(value);
  return 10 + value[0] % 21;
}

export class ActivityJoinService {
  constructor(
    private readonly container: Container,
    private readonly env?: Env,
  ) {}

  private runtimeEnv(): Env {
    if (!this.env) throw new Error("活动兼容服务缺少运行环境");
    return this.env;
  }

  private async routineCode(
    type: LegacyActivityCodeType,
    id: number,
    uid: number,
  ): Promise<string> {
    try {
      return await new WechatMiniProgramCodeService(
        this.container,
        this.runtimeEnv(),
      ).createActivityDataUrl(type, id, uid) ?? "";
    } catch (error) {
      emitOperationalEvent("error", {
        event: "legacy_activity_code_failed",
        component: "http",
        operation: "activity_code",
        outcome: "failure",
        errorCode: operationalErrorCode(error),
      });
      return "";
    }
  }

  async bargainConfig(): Promise<Record<string, unknown>> {
    const groups = await new PublicCatalogService(
      this.container,
      this.runtimeEnv(),
    ).groupDataMany(["routine_lovely"]);
    return groups.routine_lovely?.[2] ?? {};
  }

  async combinationBanner(): Promise<Record<string, unknown>[]> {
    const groups = await new PublicCatalogService(
      this.container,
      this.runtimeEnv(),
    ).groupDataMany(["combination_banner"]);
    return groups.combination_banner ?? [];
  }

  async activityDetailCode(
    type: 1 | 3,
    id: number,
    uid: number,
    query: { time?: string; status?: string },
    requestIsSsl?: boolean,
  ): Promise<{ code_base: string }> {
    if (!Number.isSafeInteger(id) || id <= 0) throw new ValidateException("缺少参数");
    const exists = type === 1
      ? await this.container.db.select({ id: storeSeckill.id }).from(storeSeckill)
          .where(and(eq(storeSeckill.id, id), eq(storeSeckill.status, 1), eq(storeSeckill.isShow, 1), eq(storeSeckill.isDel, 0))).limit(1)
      : await this.container.db.select({ id: storeCombination.id }).from(storeCombination)
          .where(and(eq(storeCombination.id, id), eq(storeCombination.status, 1), eq(storeCombination.isShow, 1), eq(storeCombination.isDel, 0))).limit(1);
    if (!exists[0]) throw new NotFoundException(type === 1 ? "秒杀商品不存在" : "拼团商品不存在");

    const raw = await new SystemConfigService(this.container, this.runtimeEnv()).get("site_url");
    let url: URL;
    try {
      url = new URL(typeof raw === "string" ? raw.trim() : "");
    } catch {
      throw new ValidateException("站点地址 site_url 未正确配置");
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      throw new ValidateException("站点地址 site_url 必须使用 HTTP 或 HTTPS");
    }
    url.pathname = `${url.pathname.replace(/\/$/, "")}/pages/activity/goods_details/index`;
    url.hash = "";
    const params = new URLSearchParams({
      type: String(type),
      id: String(id),
      spid: String(uid),
    });
    if (type === 1) {
      // detailCode always uses the website QR. Its direct Request::param
      // defaults are empty strings, unlike the integer defaults in detail.
      if (url.username || url.password) throw new ValidateException("秒杀二维码站点地址无效");
      if (requestIsSsl !== undefined) url.protocol = requestIsSsl ? "https:" : "http:";
      const time = query.time ?? "", status = query.status ?? "";
      if (time.length > 64 || status.length > 32 || [time, status].some(value => /[\u0000-\u001f\u007f\ud800-\udfff]/u.test(value))) {
        throw new ValidateException("秒杀二维码展示参数无效");
      }
      params.set("time", time);
      params.set("status", status);
    }
    url.search = params.toString();
    return { code_base: createQrSvgDataUrl(url.toString()) };
  }

  async activityRoutineCode(
    type: 1 | 3,
    id: number,
    uid: number,
  ): Promise<{ code: string }> {
    if (!Number.isSafeInteger(id) || id <= 0) throw new ValidateException("缺少参数");
    const exists = type === 1
      ? await this.container.db.select({ id: storeSeckill.id }).from(storeSeckill)
          .where(and(eq(storeSeckill.id, id), eq(storeSeckill.status, 1), eq(storeSeckill.isShow, 1), eq(storeSeckill.isDel, 0))).limit(1)
      : await this.container.db.select({ id: storeCombination.id }).from(storeCombination)
          .where(and(eq(storeCombination.id, id), eq(storeCombination.status, 1), eq(storeCombination.isShow, 1), eq(storeCombination.isDel, 0))).limit(1);
    if (!exists[0]) throw new NotFoundException(type === 1 ? "秒杀商品不存在" : "拼团商品不存在");
    return { code: await this.routineCode(type, id, uid) };
  }

  // ═══ 拼团 ═════════════════════════════════════════════════

  /** PHP GET /pink: completed/all participant count and up to three avatars. */
  async pinkStats(type = 1): Promise<{ pink_count: number; avatars: string[] }> {
    const snapshot = await withTx(this.container, async tx => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      const conditions = [eq(storePink.isRefund, 0), gt(storePink.uid, 0)];
      if (type === 1) conditions.push(eq(storePink.status, 2));
      const [countRows, participantRows] = await Promise.all([
        tx.select({ count: sql<number>`COUNT(*)::int` }).from(storePink).where(and(...conditions)),
        tx.select({ uid: storePink.uid }).from(storePink).where(and(...conditions))
          .orderBy(desc(storePink.addTime), desc(storePink.id)).limit(20),
      ]);
      const uids = [...new Set(participantRows.map(row => row.uid))].slice(0, 3);
      const users = uids.length ? await tx.select({ uid: user.uid, avatar: user.avatar }).from(user).where(inArray(user.uid, uids)) : [];
      const byUid = new Map(users.map(row => [row.uid, row.avatar]));
      const references = await publicPinkAvatarPictures(tx, uids.map(uid => ({ uid, image: byUid.get(uid) ?? '' })));
      return { pink_count: Number(countRows[0]?.count ?? 0), references };
    });
    const avatars = await renderProductPictures(this.env?.APP_KEY, snapshot.references);
    return { pink_count: snapshot.pink_count, avatars: avatars.filter(Boolean) };
  }

  async combinationPoster(uid: number, pinkId: number) {
    if (!Number.isSafeInteger(uid) || uid <= 0 || !Number.isSafeInteger(pinkId) || pinkId <= 0) {
      throw new ValidateException("参数错误");
    }
    const pinkRows = await this.container.db
      .select()
      .from(storePink)
      .where(eq(storePink.id, pinkId))
      .limit(1);
    const pink = pinkRows[0];
    if (!pink) throw new NotFoundException("拼团记录不存在");
    const rootId = pink.kId > 0 ? pink.kId : pink.id;
    const [combinationRows, memberRows, ownMembershipRows] = await Promise.all([
      this.container.db
        .select({
          title: storeCombination.storeName,
          image: storeCombination.image,
          otPrice: storeCombination.otPrice,
        })
        .from(storeCombination)
        .where(and(
          eq(storeCombination.id, pink.combinationId),
          eq(storeCombination.isDel, 0),
        ))
        .limit(1),
      this.container.db
        .select({ count: sql<number>`COUNT(*)::int` })
        .from(storePink)
        .where(and(
          or(eq(storePink.id, rootId), eq(storePink.kId, rootId)),
          eq(storePink.isRefund, 0),
        )),
      this.container.db
        .select({ id: storePink.id })
        .from(storePink)
        .where(and(
          or(eq(storePink.id, rootId), eq(storePink.kId, rootId)),
          eq(storePink.uid, uid),
          eq(storePink.isRefund, 0),
        ))
        .limit(1),
    ]);
    const combination = combinationRows[0];
    if (!combination) throw new NotFoundException("拼团商品不存在");
    if (!ownMembershipRows[0]) throw new NotFoundException("拼团记录不存在");
    const memberCount = Number(memberRows[0]?.count ?? 0);
    return {
      title: combination.title,
      url: await this.routineCode(31, pinkId, uid),
      image: combination.image,
      price: pink.price,
      label: `${pink.people}人团`,
      msg: `划线价￥${combination.otPrice} 还差${Math.max(0, pink.people - memberCount)}人拼团成功`,
    };
  }

  /** 取消开团 (combination/remove) */
  async removePink(
    uid: number,
    pinkId: number,
    combinationId: number,
  ): Promise<{ completed: boolean; status: string }> {
    if ([uid, pinkId, combinationId].some((id) => !Number.isSafeInteger(id) || id <= 0 || id > 2_147_483_647)) {
      throw new ValidateException("拼团参数错误");
    }
    if (!this.env) throw new Error("取消拼团缺少运行环境");
    // A fresh, consistent preflight avoids Hyperdrive's transaction-external
    // read cache. First-time admission is repeated under the order and leader
    // locks by authorizeApplication when the durable intent is inserted.
    const { order, existingRefundId } = await withTx(this.container, async (tx) => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      const account = await tx.select({ uid: user.uid }).from(user).where(and(
        eq(user.uid, uid), eq(user.status, 1), eq(user.isDel, 0),
      )).limit(1);
      if (!account[0]) throw new NotFoundException("用户不存在或已停用");
      const pink = await tx
        .select({ ...getTableColumns(storePink), canCancel: sql<boolean | null>`${storePink.stopTime} > (NOW() AT TIME ZONE 'UTC')` })
        .from(storePink)
        .where(
          and(
            eq(storePink.id, pinkId),
            eq(storePink.uid, uid),
            eq(storePink.combinationId, combinationId),
            eq(storePink.kId, 0),
          ),
        )
        .limit(1);
      if (!pink[0]) throw new NotFoundException("未查到可取消的拼团记录");
      const key = pink[0].orderIdKey;
      if (!/^[1-9]\d{0,9}$/.test(key) || Number(key) > 2_147_483_647) {
        throw new ValidateException("拼团订单关联无效");
      }
      const orders = await tx.select().from(storeOrder).where(and(
        eq(storeOrder.id, Number(key)), eq(storeOrder.orderId, pink[0].orderId),
        eq(storeOrder.uid, uid), eq(storeOrder.type, 3), eq(storeOrder.activityId, combinationId),
        eq(storeOrder.pinkId, pinkId), eq(storeOrder.paid, 1),
        eq(storeOrder.isDel, 0), eq(storeOrder.isSystemDel, 0),
      )).limit(1);
      if (!orders[0]) throw new ValidateException("拼团订单不匹配或不可取消");
      const order = orders[0];
      const receipts = await tx.select().from(storeOrderRefund).where(and(
        eq(storeOrderRefund.storeOrderId, order.id),
        eq(storeOrderRefund.orderId, `pink_cancel_${pinkId}_${order.id}`),
      )).limit(2);
      if (receipts.length > 1) throw new ValidateException("拼团取消记录重复，请先核对");
      const receipt = receipts[0];
      if (receipt) {
        if (receipt.uid !== uid || receipt.applyType !== 1 || receipt.refundNum !== order.totalNum ||
            receipt.refundReason !== "用户手动取消拼团" ||
            receipt.refundExplain !== "用户手动取消未成团的拼团订单" ||
            amountToCents(receipt.refundPrice) !== amountToCents(order.payPrice)) {
          throw new ValidateException("拼团取消记录与原申请不一致");
        }
        if (receipt.isCancel || receipt.isDel || receipt.refundType === 3) {
          throw new ValidateException("拼团取消申请已撤销、删除或拒绝，请从订单售后处理");
        }
        if (receipt.refundType === 6) {
          if (order.refundStatus !== 2 || pink[0].isRefund !== pinkId ||
              amountToCents(receipt.refundedPrice) !== amountToCents(order.payPrice)) {
            throw new ValidateException("拼团退款完成记录不一致，请先核对");
          }
        } else if (order.status !== 0 || order.refundStatus !== 0) {
          throw new ValidateException("拼团订单不匹配或不可取消");
        }
        // The original identity remains on the refunded leader row. A retry
        // resumes the SAME application even after expiry or leader promotion;
        // the core repeats its locked execution checks and completed guard.
        return { order, existingRefundId: receipt.id };
      }
      if (pink[0].status !== 1 || pink[0].isRefund !== 0 || pink[0].canCancel !== true) {
        throw new NotFoundException("未查到可取消的拼团记录");
      }
      if (order.status !== 0 || order.refundStatus !== 0) {
        throw new ValidateException("拼团订单不匹配或不可取消");
      }

      const [activeMembers, pendingOrders] = await Promise.all([
        tx.select({ count: sql<number>`COUNT(*)::int` }).from(storePink)
          .where(and(eq(storePink.kId, pinkId), eq(storePink.isRefund, 0))),
        tx.select({ count: sql<number>`COUNT(*)::int` }).from(storeOrder)
          .where(and(
            eq(storeOrder.type, 3), eq(storeOrder.pinkId, pinkId), eq(storeOrder.paid, 0),
            eq(storeOrder.status, 0), eq(storeOrder.isDel, 0), eq(storeOrder.isSystemDel, 0),
          )),
      ]);
      if (pink[0].people <= 1 || Number(activeMembers[0]?.count ?? 0) + 1 >= pink[0].people) {
        throw new ValidateException("拼团人数已满或配置无效，不能取消");
      }
      if (Number(activeMembers[0]?.count ?? 0) === 0 && Number(pendingOrders[0]?.count ?? 0) > 0) {
        throw new ValidateException("该团仍有待支付参团订单，暂不能取消");
      }
      return { order, existingRefundId: null };
    });
    const refundCents = amountToCents(order.payPrice);
    if (refundCents === null || refundCents <= 0) throw new ValidateException("拼团订单实付金额无效");
    const refundService = new StoreOrderRefundService(this.container, this.env);
    // Reuse only this cancellation's application. The refund core serializes
    // creation on the order and rejects unrelated open customer after-sales.
    const applicationOrderId = `pink_cancel_${pinkId}_${order.id}`;
    const created = existingRefundId !== null ? { refundId: existingRefundId } : await refundService.applyRefund({
      uid,
      orderId: order.orderId,
      refundReason: "用户手动取消拼团",
      refundExplain: "用户手动取消未成团的拼团订单",
      applyType: 1,
      applicationOrderId,
      expectedRefundAmountCents: refundCents,
      authorizeApplication: (tx, lockedOrder) => authorizePinkCancellationApplication(
        tx, lockedOrder, { uid, pinkId, combinationId },
      ),
    });
    return refundService.agreeRefund(created.refundId, {
      expectedUid: uid,
      expectedStoreOrderId: order.id,
      expectedRefundOrderId: applicationOrderId,
      expectedRefundAmountCents: refundCents,
      requirePaid: true,
      requireSystemVisible: true,
    });
  }

  // ═══ 砍价 ═════════════════════════════════════════════════

  /** 发起砍价 (bargain/start) */
  async startBargain(uid: number, bargainId: number): Promise<{ id: number }> {
    if ([uid, bargainId].some(value => !Number.isSafeInteger(value) || value <= 0 || value > 2_147_483_647)) {
      throw new ValidateException("砍价参数错误");
    }
    return withTx(this.container, async (tx) => {
      // A new statement must see the predecessor's committed participation after
      // the admission lock. A caller's old repeatable snapshot cannot do that.
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL READ COMMITTED`);
      await tx.execute(sql.raw(`SELECT
        set_config('statement_timeout', LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='statement_timeout'),0),5000)::text || 'ms',true),
        set_config('idle_in_transaction_session_timeout', LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='idle_in_transaction_session_timeout'),0),5000)::text || 'ms',true),
        set_config('lock_timeout', LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='lock_timeout'),0),2000)::text || 'ms',true)`));
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${`bargain-start:${uid}:${bargainId}`}, 0))`,
      );
      // Discover the source without a row lock, then hold its retirement
      // boundary before either the activity or participation row is locked.
      const [source] = await tx.select({ productId: storeBargain.productId })
        .from(storeBargain).where(eq(storeBargain.id, bargainId)).limit(1);
      if (!source || source.productId <= 0) throw new NotFoundException("砍价活动不存在");
      await lockBargainSourceProductAdmission(tx, source.productId);
      const bargains = await tx
        .select()
        .from(storeBargain)
        .where(
          and(
            eq(storeBargain.id, bargainId),
            eq(storeBargain.status, 1),
            eq(storeBargain.isDel, 0),
            // Drizzle stores/decodes these timestamp-without-time-zone values
            // as UTC. Never implicitly reinterpret them in the session timezone.
            sql`(${storeBargain.startTime} IS NULL OR ${storeBargain.startTime} <= (clock_timestamp() AT TIME ZONE 'UTC'))`,
            sql`(${storeBargain.stopTime} IS NULL OR ${storeBargain.stopTime} >= (clock_timestamp() AT TIME ZONE 'UTC'))`,
          ),
        )
        .limit(1)
        .for("share");
      const bargain = bargains[0];
      if (!bargain) throw new NotFoundException("砍价活动不存在");
      if (bargain.productId !== source.productId) throw new ValidateException("砍价关联商品已变化，请重试");
      const [product] = await tx.select({
        isShow: storeProduct.isShow, isDel: storeProduct.isDel, isVerify: storeProduct.isVerify,
      }).from(storeProduct).where(eq(storeProduct.id, source.productId)).limit(1);
      if (!product || product.isDel !== 0) throw new NotFoundException("砍价关联商品不存在或已删除");
      if (product.isShow !== 1 || product.isVerify !== 1) {
        throw new NotFoundException("砍价关联商品不可见或未审核");
      }

      const existing = await tx
        .select({ id: storeBargainUser.id })
        .from(storeBargainUser)
        .where(
          and(
            eq(storeBargainUser.uid, uid),
            eq(storeBargainUser.bargainId, bargainId),
            inArray(storeBargainUser.status, [1, 3]),
            eq(storeBargainUser.isDel, 0),
          ),
        )
        .orderBy(desc(storeBargainUser.id))
        .limit(2)
        .for("update");
      if (existing.length > 1) throw new ValidateException("砍价有效记录不唯一，请先核对参与记录");
      // The participant row lock may also have waited. Recheck the wall clock
      // after that wait; the activity SHARE lock keeps its schedule unchanged.
      const [admission] = await tx.select({ open: sql<boolean>`
        (${storeBargain.startTime} IS NULL OR ${storeBargain.startTime} <= (clock_timestamp() AT TIME ZONE 'UTC')) AND
        (${storeBargain.stopTime} IS NULL OR ${storeBargain.stopTime} >= (clock_timestamp() AT TIME ZONE 'UTC'))` })
        .from(storeBargain).where(eq(storeBargain.id, bargainId)).limit(1);
      if (!admission?.open) throw new NotFoundException("砍价活动不存在或已结束");
      if (existing[0]) return { id: existing[0].id };

      const rows = await tx
        .insert(storeBargainUser)
        .values({
          uid,
          bargainId,
          bargainPriceMin: bargain.minPrice,
          bargainPrice: bargain.price,
          price: "0.00",
          status: 1,
          addTime: Math.floor(Date.now() / 1000),
        })
        .returning({ id: storeBargainUser.id });
      if (!rows[0]) throw new Error("砍价参与记录创建失败");
      return rows[0];
    });
  }

  async bargainStartUser(bargainId: number, ownerUid: number) {
    if (!Number.isSafeInteger(bargainId) || bargainId <= 0 || !Number.isSafeInteger(ownerUid) || ownerUid <= 0) {
      throw new ValidateException("参数错误");
    }
    const rows = await this.container.db
      .select({ nickname: user.nickname, avatar: user.avatar })
      .from(storeBargainUser)
      .innerJoin(user, and(
        eq(user.uid, storeBargainUser.uid),
        eq(user.status, 1),
        eq(user.isDel, 0),
      ))
      .where(and(
        eq(storeBargainUser.bargainId, bargainId),
        eq(storeBargainUser.uid, ownerUid),
        eq(storeBargainUser.isDel, 0),
      ))
      .orderBy(desc(storeBargainUser.id))
      .limit(1);
    if (!rows[0]) throw new NotFoundException("用户砍价信息未查到");
    return rows[0];
  }

  async bargainShare(bargainId: number) {
    if (!Number.isSafeInteger(bargainId) || bargainId <= 0) throw new ValidateException("参数错误");
    return withTx(this.container, async (tx) => {
      const updated = await tx
        .update(storeBargain)
        .set({ share: sql`${storeBargain.share} + 1` })
        .where(and(eq(storeBargain.id, bargainId), eq(storeBargain.isDel, 0)))
        .returning({ id: storeBargain.id });
      if (!updated[0]) throw new NotFoundException("砍价活动不存在");
      const [bargainTotals, userTotals, payTotals] = await Promise.all([
        tx.select({
          look: sql<string>`COALESCE(SUM(${storeBargain.look}), 0)::text`,
          share: sql<string>`COALESCE(SUM(${storeBargain.share}), 0)::text`,
        }).from(storeBargain),
        tx.select({ count: sql<number>`COUNT(*)::int` }).from(storeBargainUserHelp),
        tx.select({ count: sql<number>`COUNT(*)::int` }).from(storeOrder).where(and(
          eq(storeOrder.activityId, bargainId),
          eq(storeOrder.type, 2),
          eq(storeOrder.isDel, 0),
          eq(storeOrder.isSystemDel, 0),
        )),
      ]);
      return {
        lookCount: Number(bargainTotals[0]?.look ?? 0),
        userCount: Number(userTotals[0]?.count ?? 0),
        payCount: Number(payTotals[0]?.count ?? 0),
        shareCount: Number(bargainTotals[0]?.share ?? 0),
      };
    });
  }

  async bargainPoster(uid: number, bargainId: number) {
    if (!Number.isSafeInteger(uid) || uid <= 0 || !Number.isSafeInteger(bargainId) || bargainId <= 0) {
      throw new ValidateException("参数错误");
    }
    const [bargains, participations] = await Promise.all([
      this.container.db.select({
        title: storeBargain.title,
        image: storeBargain.image,
        price: storeBargain.price,
        minimum: storeBargain.minPrice,
        quota: storeBargain.quota,
      }).from(storeBargain).where(and(
        eq(storeBargain.id, bargainId),
        eq(storeBargain.isDel, 0),
      )).limit(1),
      this.container.db.select({
        price: storeBargainUser.price,
        original: storeBargainUser.bargainPrice,
        minimum: storeBargainUser.bargainPriceMin,
      }).from(storeBargainUser).where(and(
        eq(storeBargainUser.bargainId, bargainId),
        eq(storeBargainUser.uid, uid),
        eq(storeBargainUser.isDel, 0),
      )).orderBy(desc(storeBargainUser.id)).limit(1),
    ]);
    const bargain = bargains[0];
    if (!bargain) throw new NotFoundException("砍价信息没有查到");
    if (bargain.quota <= 0) throw new ValidateException("砍价已结束");
    const participation = participations[0];
    if (!participation) throw new NotFoundException("用户砍价信息未查到");
    const originalCents = decimalToCents(participation.original);
    const minimumCents = decimalToCents(participation.minimum);
    const cutCents = decimalToCents(participation.price);
    if (minimumCents > originalCents || cutCents > originalCents - minimumCents) {
      throw new ValidateException("砍价记录金额异常");
    }
    const currentCents = originalCents - cutCents;
    const remainingCents = currentCents - minimumCents;
    return {
      url: await this.routineCode(2, bargainId, uid),
      title: bargain.title,
      image: bargain.image,
      price: centsToDecimal(currentCents),
      label: "已砍至",
      msg: `还差${centsToDecimal(remainingCents)}元即可砍价成功`,
    };
  }

  /** 帮砍：每个参与记录串行处理，保留帮助明细并执行人数/次数限制。 */
  async helpBargain(uid: number, bargainUserId: number): Promise<{ price: string }> {
    if (!Number.isSafeInteger(uid) || uid <= 0 || uid > 2_147_483_647) throw new ValidateException("用户ID错误");
    if (!Number.isSafeInteger(bargainUserId) || bargainUserId <= 0 || bargainUserId > 2_147_483_647) {
      throw new ValidateException("砍价记录ID错误");
    }
    const user = await this.container.userDao.findForAuth(uid);
    if (!user) throw new NotFoundException("用户不存在");

    return withTx(this.container, async (tx) => {
      // The friend-help limit spans multiple participation rows. Serialize this
      // helper BEFORE taking any participant lock; a per-participant lock alone
      // allows simultaneous requests to each observe the same unused allowance.
      // READ COMMITTED gives the next count a fresh snapshot after a lock wait.
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL READ COMMITTED`);
      await tx.execute(sql.raw(`SELECT
        pg_catalog.set_config('statement_timeout', LEAST(NULLIF((SELECT setting::bigint FROM pg_catalog.pg_settings WHERE name='statement_timeout'),0),5000)::text || 'ms',true),
        pg_catalog.set_config('idle_in_transaction_session_timeout', LEAST(NULLIF((SELECT setting::bigint FROM pg_catalog.pg_settings WHERE name='idle_in_transaction_session_timeout'),0),5000)::text || 'ms',true),
        pg_catalog.set_config('lock_timeout', LEAST(NULLIF((SELECT setting::bigint FROM pg_catalog.pg_settings WHERE name='lock_timeout'),0),2000)::text || 'ms',true)`));
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${BARGAIN_HELP_USER_LOCK_NAMESPACE}, ${uid})`);
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(${BARGAIN_HELP_LOCK_NAMESPACE}, ${bargainUserId})`,
      );
      // Discover the activity without a row lock, then take its shared rule
      // boundary before the participant. A later row lock verifies the identity
      // again; no path may wait on this rule lock while owning a participant.
      const [identity] = await tx.select({ bargainId: storeBargainUser.bargainId })
        .from(storeBargainUser)
        .where(and(eq(storeBargainUser.id, bargainUserId), eq(storeBargainUser.isDel, 0)))
        .limit(1);
      if (!identity) throw new NotFoundException("砍价记录不存在");
      const [source] = await tx.select({ productId: storeBargain.productId })
        .from(storeBargain).where(eq(storeBargain.id, identity.bargainId)).limit(1);
      if (!source || source.productId <= 0) throw new ValidateException("砍价活动已结束");
      await lockBargainSourceProductAdmission(tx, source.productId);
      await lockBargainHelpRuleShared(tx, identity.bargainId);
      const records = await tx
        .select()
        .from(storeBargainUser)
        .where(and(eq(storeBargainUser.id, bargainUserId), eq(storeBargainUser.isDel, 0)))
        .limit(1)
        .for("update");
      const record = records[0];
      if (!record) throw new NotFoundException("砍价记录不存在");
      if (record.bargainId !== identity.bargainId) throw new ValidateException("砍价记录活动已变化，请重试");
      if (record.status !== 1) throw new ValidateException("砍价已结束");

      const bargainRows = await tx
        .select()
        .from(storeBargain)
        .where(eq(storeBargain.id, record.bargainId))
        .limit(1)
        .for("key share");
      const bargain = bargainRows[0];
      if (!bargain) throw new ValidateException("砍价活动已结束");
      if (bargain.productId !== source.productId) throw new ValidateException("砍价关联商品已变化，请重试");
      const [product] = await tx.select({
        isShow: storeProduct.isShow, isDel: storeProduct.isDel, isVerify: storeProduct.isVerify,
      }).from(storeProduct).where(eq(storeProduct.id, source.productId)).limit(1);
      if (!product || product.isDel !== 0) throw new ValidateException("砍价关联商品已删除");
      if (product.isShow !== 1 || product.isVerify !== 1) {
        throw new ValidateException("砍价关联商品不可见或未审核");
      }
      // Read the database wall clock AFTER the lock wait, not application time
      // or transaction-start NOW(). KEY SHARE must remain compatible with the
      // checkout activity lock; a fresh statement also observes schedule edits.
      const assertActivityOpen = async () => {
        const [open] = await tx.select({ id: storeBargain.id }).from(storeBargain).where(and(
          eq(storeBargain.id, record.bargainId), eq(storeBargain.status, 1), eq(storeBargain.isDel, 0),
          sql`(${storeBargain.startTime} IS NULL OR ${storeBargain.startTime} <= (clock_timestamp() AT TIME ZONE 'UTC'))`,
          sql`(${storeBargain.stopTime} IS NULL OR ${storeBargain.stopTime} >= (clock_timestamp() AT TIME ZONE 'UTC'))`,
        )).limit(1);
        if (!open) throw new ValidateException("砍价活动已结束");
      };
      await assertActivityOpen();

      const priorHelp = await tx
        .select({ id: storeBargainUserHelp.id })
        .from(storeBargainUserHelp)
        .where(and(
          eq(storeBargainUserHelp.uid, uid),
          eq(storeBargainUserHelp.bargainUserId, bargainUserId),
        ))
        .limit(1);
      if (priorHelp[0]) throw new ValidateException("您已经帮该用户砍过价");

      const isOwner = record.uid === uid;
      if (!isOwner) {
        const friendHelpRows = await tx
          .select({ count: sql<number>`COUNT(*)::int` })
          .from(storeBargainUserHelp)
          .where(and(
            eq(storeBargainUserHelp.uid, uid),
            eq(storeBargainUserHelp.bargainId, record.bargainId),
            eq(storeBargainUserHelp.type, 0),
          ));
        if ((friendHelpRows[0]?.count ?? 0) >= Math.max(0, bargain.bargainNum)) {
          throw new ValidateException("您不能再帮砍此件商品");
        }
      }

      const completedRows = await tx
        .select({ count: sql<number>`COUNT(*)::int` })
        .from(storeBargainUserHelp)
        .where(eq(storeBargainUserHelp.bargainUserId, bargainUserId));
      const completedPeople = completedRows[0]?.count ?? 0;
      const peopleLimit = Math.max(1, bargain.people);
      if (completedPeople >= peopleLimit) throw new ValidateException("砍价帮助人数已满");

      // The participation captured the start price when it was created. An
      // activity edit affects only future participations; malformed historical
      // rows require explicit reconciliation instead of guessing a new price.
      const originalCents = decimalToCents(record.bargainPrice);
      const minimumCents = decimalToCents(record.bargainPriceMin);
      const alreadyCutCents = decimalToCents(record.price);
      if (minimumCents > originalCents || alreadyCutCents > originalCents - minimumCents) {
        throw new ValidateException("砍价金额数据异常");
      }
      const maximumCutCents = originalCents - minimumCents;
      const remainingCents = maximumCutCents - alreadyCutCents;
      if (remainingCents <= 0) throw new ValidateException("已砍到最低价");
      const cutCents = calculateBargainHelpCutCents({
        remainingCents,
        remainingPeople: peopleLimit - completedPeople,
        percent: randomBargainPercent(),
      });
      const newAlreadyCutCents = alreadyCutCents + cutCents;
      const now = Math.floor(Date.now() / 1000);

      await tx.insert(storeBargainUserHelp).values({
        uid,
        bargainId: record.bargainId,
        bargainUserId,
        price: centsToDecimal(cutCents),
        addTime: now,
        type: isOwner ? 1 : 0,
      });
      await tx
        .update(storeBargainUser)
        .set({
          price: centsToDecimal(newAlreadyCutCents),
          status: newAlreadyCutCents >= maximumCutCents ? 3 : 1,
        })
        .where(eq(storeBargainUser.id, bargainUserId));
      // Counts and writes can cross the deadline too. Reject within the same
      // transaction so neither the help detail nor participation cut survives.
      await assertActivityOpen();
      return { price: centsToDecimal(cutCents) };
    });
  }

  async resolveBargainUserId(bargainId: number, ownerUid: number): Promise<number> {
    if (!Number.isSafeInteger(bargainId) || bargainId <= 0 || !Number.isSafeInteger(ownerUid) || ownerUid <= 0) {
      throw new ValidateException("砍价参数错误");
    }
    const participant = await findBargainParticipation(this.container.db, ownerUid, bargainId);
    if (participant) return participant.id;
    // Historical help/count/list links only carry activity + owner. Keep a
    // sole completed record readable, but never guess among several records.
    const historical = await this.container.db.select({ id: storeBargainUser.id })
      .from(storeBargainUser).where(and(eq(storeBargainUser.uid, ownerUid),
        eq(storeBargainUser.bargainId, bargainId), eq(storeBargainUser.isDel, 0)))
      .orderBy(desc(storeBargainUser.id)).limit(2);
    if (historical.length > 1) throw new ValidateException("砍价记录不唯一，请指定参与记录");
    if (!historical[0]) throw new NotFoundException("砍价记录不存在");
    return historical[0].id;
  }

  async bargainHelpPrice(uid: number, bargainUserId: number) {
    const rows = await this.container.db
      .select({
        price: storeBargainUserHelp.price,
        bargainPrice: storeBargainUser.bargainPrice,
        bargainPriceMin: storeBargainUser.bargainPriceMin,
        totalCut: storeBargainUser.price,
      })
      .from(storeBargainUser)
      .leftJoin(storeBargainUserHelp, and(
        eq(storeBargainUserHelp.bargainUserId, storeBargainUser.id),
        eq(storeBargainUserHelp.uid, uid),
      ))
      .where(and(eq(storeBargainUser.id, bargainUserId), eq(storeBargainUser.isDel, 0)))
      .orderBy(desc(storeBargainUserHelp.id))
      .limit(1);
    if (!rows[0]) throw new NotFoundException("砍价记录不存在");
    const originalCents = decimalToCents(rows[0].bargainPrice);
    const minimumCents = decimalToCents(rows[0].bargainPriceMin);
    const cutCents = decimalToCents(rows[0].totalCut);
    if (minimumCents > originalCents || cutCents > originalCents - minimumCents) {
      throw new ValidateException("砍价金额数据异常");
    }
    return {
      price: rows[0].price ?? "0.00",
      status: originalCents - cutCents === minimumCents,
    };
  }

  async bargainHelpCount(uid: number, bargainUserId: number) {
    const records = await this.container.db
      .select({
        bargainPrice: storeBargainUser.bargainPrice,
        bargainPriceMin: storeBargainUser.bargainPriceMin,
        price: storeBargainUser.price,
        status: storeBargainUser.status,
        count: sql<number>`(SELECT COUNT(*)::int FROM ${storeBargainUserHelp}
          WHERE ${storeBargainUserHelp.bargainUserId} = ${bargainUserId})`,
        hasOwnHelp: sql<boolean>`EXISTS (SELECT 1 FROM ${storeBargainUserHelp}
          WHERE ${storeBargainUserHelp.bargainUserId} = ${bargainUserId}
            AND ${storeBargainUserHelp.uid} = ${uid})`,
      })
      .from(storeBargainUser)
      .where(and(eq(storeBargainUser.id, bargainUserId), eq(storeBargainUser.isDel, 0)))
      .limit(1);
    const record = records[0];
    if (!record) throw new NotFoundException("砍价记录不存在");
    // One statement gives participation, count and this helper's history the
    // same READ COMMITTED snapshot, even if a cut commits during this read.
    const originalCents = decimalToCents(record.bargainPrice);
    const minimumCents = decimalToCents(record.bargainPriceMin);
    const alreadyCents = decimalToCents(record.price);
    if (minimumCents > originalCents || alreadyCents > originalCents - minimumCents) {
      throw new ValidateException("砍价金额数据异常");
    }
    const capacityCents = originalCents - minimumCents;
    const remainingCents = capacityCents - alreadyCents;
    const percentage = capacityCents > 0
      ? Math.min(100, Math.floor(alreadyCents * 100 / capacityCents))
      : 100;
    return {
      userBargainStatus: !record.hasOwnHelp,
      count: record.count,
      price: centsToDecimal(remainingCents),
      status: record.status,
      alreadyPrice: centsToDecimal(alreadyCents),
      pricePercent: Math.max(10, percentage),
    };
  }

  async bargainHelpList(bargainUserId: number, page = 1, limit = 20) {
    const safePage = Number.isSafeInteger(page) && page > 0 ? page : 1;
    const safeLimit = Number.isSafeInteger(limit) && limit > 0 ? Math.min(limit, 100) : 20;
    return this.container.db
      .select({
        id: storeBargainUserHelp.id,
        uid: storeBargainUserHelp.uid,
        bargain_id: storeBargainUserHelp.bargainId,
        bargain_user_id: storeBargainUserHelp.bargainUserId,
        price: storeBargainUserHelp.price,
        add_time: storeBargainUserHelp.addTime,
        type: storeBargainUserHelp.type,
        nickname: user.nickname,
        avatar: user.avatar,
      })
      .from(storeBargainUserHelp)
      .leftJoin(user, eq(user.uid, storeBargainUserHelp.uid))
      .where(eq(storeBargainUserHelp.bargainUserId, bargainUserId))
      .orderBy(desc(storeBargainUserHelp.id))
      .limit(safeLimit)
      .offset((safePage - 1) * safeLimit);
  }

  /** 我的砍价列表 (bargain/user/list) */
  async myBargains(uid: number, page = 1, limit = 20) {
    const safePage = Number.isSafeInteger(page) && page > 0 ? Math.min(page, 10_000) : 1;
    const safeLimit = Number.isSafeInteger(limit) && limit > 0 ? Math.min(limit, 100) : 20;
    const rows = await this.container.db
      .select({
        id: storeBargainUser.id,
        uid: storeBargainUser.uid,
        bargain_id: storeBargainUser.bargainId,
        bargain_price_min: storeBargainUser.bargainPriceMin,
        bargain_price: storeBargainUser.bargainPrice,
        price: storeBargainUser.price,
        status: storeBargainUser.status,
        add_time: sql<string>`to_char(to_timestamp(${storeBargainUser.addTime}) AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD HH24:MI:SS')`,
        title: storeBargain.title,
        image: storeBargain.image,
        datatime: sql<string>`CASE WHEN ${storeBargain.stopTime} IS NULL THEN '' ELSE to_char(${storeBargain.stopTime}, 'YYYY-MM-DD HH24:MI:SS') END`,
        stopTime: storeBargain.stopTime,
        startTime: storeBargain.startTime,
        activityStatus: storeBargain.status,
        activityIsDel: storeBargain.isDel,
        sourceIsDel: storeProduct.isDel,
        sourceIsShow: storeProduct.isShow,
      })
      .from(storeBargainUser)
      .leftJoin(storeBargain, eq(storeBargain.id, storeBargainUser.bargainId))
      .leftJoin(storeProduct, eq(storeProduct.id, storeBargain.productId))
      .where(and(eq(storeBargainUser.uid, uid), eq(storeBargainUser.isDel, 0)))
      .orderBy(desc(storeBargainUser.addTime), desc(storeBargainUser.id))
      .limit(safeLimit)
      .offset((safePage - 1) * safeLimit);
    const now = Date.now();
    return rows.map(({ stopTime, startTime, activityStatus, activityIsDel, sourceIsDel, sourceIsShow, ...row }) => {
      const residueCents = Math.max(0, decimalToCents(row.bargain_price) - decimalToCents(row.price));
      const effectiveStatus = [1, 3].includes(row.status) && stopTime && stopTime.getTime() < now ? 2 : row.status;
      const activityAvailable = activityStatus === 1 && activityIsDel === 0 && sourceIsDel === 0 && sourceIsShow === 1
        && (!startTime || startTime.getTime() <= now) && (!stopTime || stopTime.getTime() >= now);
      return {
        ...row,
        status: effectiveStatus,
        residue_price: centsToDecimal(residueCents),
        // This exact row can be selected by ID; another participation does not
        // invalidate it. Implicit cart/start selection still rejects ambiguity.
        pay_status: activityAvailable && isBargainParticipationReady({ status: effectiveStatus,
          bargainPrice: row.bargain_price, bargainPriceMin: row.bargain_price_min, price: row.price }),
      };
    });
  }

  /** 取消砍价 (bargain/user/cancel) */
  async cancelBargain(uid: number, input: { id?: number; bargainId?: number }): Promise<void> {
    const id = Number(input.id ?? 0);
    const bargainId = Number(input.bargainId ?? 0);
    if ((!Number.isSafeInteger(uid) || uid <= 0 || uid > 2_147_483_647)
      || (!Number.isSafeInteger(id) || id < 0 || id > 2_147_483_647)
      || (!Number.isSafeInteger(bargainId) || bargainId < 0 || bargainId > 2_147_483_647)
      || (!id && !bargainId)) {
      throw new ValidateException("参数错误");
    }
    await withTx(this.container, async (tx) => {
      // Match startBargain's bounded, fresh-read transaction. The activity-only
      // alias must serialize with start before it chooses a participation.
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL READ COMMITTED`);
      await tx.execute(sql.raw(`SELECT
        set_config('statement_timeout', LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='statement_timeout'),0),5000)::text || 'ms',true),
        set_config('idle_in_transaction_session_timeout', LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='idle_in_transaction_session_timeout'),0),5000)::text || 'ms',true),
        set_config('lock_timeout', LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='lock_timeout'),0),2000)::text || 'ms',true)`));
      if (!id) {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`bargain-start:${uid}:${bargainId}`}, 0))`);
      }
      const rows = await tx.select({ id: storeBargainUser.id, bargainId: storeBargainUser.bargainId,
        status: storeBargainUser.status })
        .from(storeBargainUser)
        .where(and(eq(storeBargainUser.uid, uid), eq(storeBargainUser.isDel, 0),
          id ? eq(storeBargainUser.id, id) : and(eq(storeBargainUser.bargainId, bargainId),
            inArray(storeBargainUser.status, [1, 3]))))
        .orderBy(desc(storeBargainUser.id)).limit(id ? 1 : 2).for("update");
      if (!id && rows.length > 1) throw new ValidateException("砍价有效记录不唯一，请指定参与记录");
      const participant = rows[0];
      if (!participant) throw new ValidateException("状态错误");
      if (bargainId && participant.bargainId !== bargainId) throw new ValidateException("砍价参与记录与活动不匹配");
      if (participant.status !== 1) throw new ValidateException("状态错误");
      const updated = await tx.update(storeBargainUser).set({ isDel: 1, status: 2 })
        .where(and(eq(storeBargainUser.id, participant.id), eq(storeBargainUser.uid, uid),
          eq(storeBargainUser.bargainId, participant.bargainId), eq(storeBargainUser.isDel, 0),
          eq(storeBargainUser.status, 1)))
        .returning({ id: storeBargainUser.id });
      if (updated.length !== 1) throw new ValidateException("状态错误");
    });
  }
}
