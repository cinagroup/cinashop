import { captureCheckoutInvoice, persistCheckoutInvoice, assertCheckoutInvoiceActor, type CheckoutInvoiceInput, type CheckoutInvoiceActor } from './CheckoutInvoice';
import { readOrderLifecycleLog } from './OrderLifecycleTimeline';
import { projectOrderPictures } from './OrderPictureProjection';
/**
 * 订单创建 Service (M3 最高风险模块)
 *
 * 对应 PHP app/services/order/StoreOrderCreateServices.php::createOrder
 *
 * 强一致链路:
 *   ① Hyperdrive/PostgreSQL 事务内原子认领购物车，阻止不同 key 并发重复下单
 *   ② 同一事务内完成:
 *      - INSERT order (unique 约束兜底幂等)
 *      - UPDATE store_product_attr_value SET stock=stock-n WHERE id=? AND stock>=n  ← 修复 PHP 超卖 bug
 *      - UPDATE store_product SET stock=stock-n, sales=sales+n WHERE id=? AND stock>=n
 *      - INSERT store_order_cart_info (商品快照)
 *      - (可选) UPDATE user SET integral=integral-n, INSERT user_bill
 *   ③ 取消未支付订单时，在一个事务中反向补偿库存、积分、优惠券和活动名额
 *
 * 关键修复 (相比 PHP):
 *   - 库存扣减加 WHERE stock>=n 守卫 (PHP decStockIncSales 缺失, 靠事务行锁兜底)
 *   - 不使用 Durable Object 包裹空操作来伪装数据库事务已串行化
 */
import { and, asc, desc, eq, ilike, inArray, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import {
  storeCart,
  storeOrder,
  storeProduct,
  storeProductAttrValue,
  storeOrderCartInfo,
  user as userTable,
  userBill,
  storeSeckill,
  storeCombination,
  storeIntegral,
  storePink,
  storeBargain,
  storeBargainUser,
  storeCouponUser,
  storeOrderEconomize,
  storeOrderInvoice,
  storeOrderPromotions,
  storePromotions,
  storeOrderWriteoff,
  storeOrderStatus,
  storeOrderRefund,
  storeNewcomer,
  storeDiscounts,
  systemStore,
} from "@/models/schema";
import { createContainerFromDb, withTx, type Container, type DbClient } from "@/lib/di";
import { readPermanentlyDeletedBaseInventory } from './PermanentlyDeletedBaseInventory';
import { lockOrderCompensationInventory } from "@/services/order/OrderCompensationInventoryLocks";
import { assertIntegralOnceLimit, assertIntegralTotalLimit, lockIntegralPurchaseScope, readIntegralPurchasedQuantity } from '@/services/activity/IntegralPurchaseAdmission';
import { assertProductPurchaseBatch, productPurchaseLimits, productPurchaseQuoteGuard } from './ProductPurchaseAdmission';
import type { Env } from "@/env";
import { ValidateException, NotFoundException, HttpApiException } from "@/utils/errors";
import {
  buildOrderBrokerageSnapshot,
  completeOrderReceipt,
  decimalToCents,
  lockOrderSettlement,
} from "@/services/order/OrderBrokerageService";
import { assertCheckoutBrokerageAuthority } from "@/services/order/CheckoutBrokerageAuthority";
import {
  calculateProductIntegralSnapshot,
  decimalToWholePoints,
} from "@/services/order/OrderRewardService";
import {
  calculateOrderPostageBreakdown,
  expandShippingRegionIds,
  ShippingConfigurationError,
} from "@/services/order/ShippingCalculator";
import { resolveOrderCoupon, eligibleOrderCoupons, type OrderCouponQuery, type OrderCouponPage } from "@/services/activity/OrderCouponService";
import { quoteOrderPromotions, lockAndRequoteOrderPromotions, type OrderPromotionQuote, type OrderPromotionQuoteLine } from '@/services/activity/OrderPromotionQuoteService';
import { quoteOrderPromotionGifts, requoteLockedOrderPromotionGifts, reserveOrderPromotionGifts,
  releaseUnpaidOrderPromotionGifts, type OrderPromotionGiftQuote,
  type OrderPromotionGiftQuoteInput } from '@/services/activity/OrderPromotionGiftService';
import { readOrderPromotionGiftIntent } from '@/services/activity/OrderPromotionGiftSnapshot';
import { MEMBER_SAVINGS_VERSION, orderMembershipSavings } from './OrderMembershipSavings';
import {
  allocateLegacyDiscountCents,
  calculateFirstOrderDiscountCents,
  firstOrderDiscountConfig,
  loadNewcomerEligibilityConfig,
  loadNewcomerEligibilityConfigFromDb,
  newcomerBaseProductIsEligible,
  type FirstOrderDiscountConfig,
  type NewcomerEligibilityConfig,
} from "@/services/activity/StoreNewcomerService";
import type { SystemConfigEnv } from "@/services/system/SystemConfigService";
import {
  collectOrderSystemForm,
  loadActiveOrderSystemForm,
  loadOrderSystemFormSubmission,
  readOrderSystemFormForOrder,
  OrderFormRejectedException,
} from "@/services/order/OrderSystemFormService";
import { AttachmentService } from "@/services/system/AttachmentService";
import { reservePinkJoin } from "@/services/activity/PinkLifecycleService";
import { lockPinkInventory } from "@/services/activity/PinkInventoryLocks";
import { readBargainOrderParticipation, type BargainOrderParticipation } from "@/services/activity/BargainOrderSnapshot";
import { isBargainParticipationReady } from "@/services/activity/BargainParticipationState";
import { lockBargainInventory, assertBargainCheckoutWindow } from "@/services/activity/BargainInventoryLocks";
import { generatePickupVerifyCode } from "@/services/order/StoreOrderWriteoffService";
import { parseVirtualDeliveryInfo } from "@/services/order/VirtualProductDeliveryService";
import { customerRefundEligibility } from "@/services/order/VirtualProductRefundPolicy";
import { assertProductCheckoutShippingType } from "@/services/order/ManualVirtualDeliveryPolicy";
import { resolveSecondCardValidityAtCheckout } from "@/services/order/SecondCardValidityService";
import {
  resolveDiscountPackageSelection,
  type ResolvedDiscountPackage,
  type ResolvedDiscountPackageItem,
} from "@/services/activity/StoreDiscountService";
import { enqueueAutomaticReceiptPrintJobs } from "@/services/printing/ReceiptPrintJobService";
import { readCheckoutPricingSources, protectCheckoutPricingSources } from './CheckoutPricingSources';
import { readCheckoutPickupPolicy, lockCheckoutPickupStore } from './CheckoutPickupPolicy';
import { assertCurrentBargainBaseSkuIdentity, assertCurrentSeckillBaseSkuIdentity, resolveLegacyActivitySkuPair } from "@/services/activity/ActivityOrderSkuService";
import { validSeckillStoredSkuAlias } from '@/services/activity/SeckillBaseSkuIdentity';
import { assertSeckillSchedule, loadSeckillSchedule } from "@/services/activity/SeckillScheduleService";
import { seckillProductQuoteGuard, seckillRuleQuoteGuard, seckillSkuQuoteGuard } from "@/services/activity/SeckillPurchaseSnapshot";
import { activityRuleQuoteGuard } from "@/services/activity/ActivityRuleQuoteGuard";
import { activityCartQuoteGuard } from "@/services/activity/ActivityCartQuoteGuard";
import { preparePresalePurchase, presaleProductQuoteGuard, presaleSkuQuoteGuard, protectPresalePrincipal, type PresalePurchaseSnapshot } from "@/services/activity/PresalePurchaseSnapshot";
import { assertMarketingOfflinePaymentAllowed } from "@/services/payment/OrderPaymentPolicy";
import { AssistedProviderPaymentPending, hasInitiatedAssistedProviderPayment } from "@/services/payment/AssistedProviderPaymentClaim";
import { cartBargainParticipation } from "@/services/activity/BargainParticipationSelection";
import { assertBargainShippingMethod, assertBargainShippingQuote, type BargainShippingQuote } from "@/services/activity/BargainShippingPolicy";
import { assertBargainPickup, assertBargainPickupQuote, boundBargainPickupTransaction } from "@/services/activity/BargainPickupPolicy";
import { readShippingTemplateSnapshot, shippingTemplateIds, assertShippingTemplateBindings, assertShippingTemplateSnapshot, boundShippingTemplateTransaction, type ShippingTemplateSnapshot } from "./ShippingTemplateSnapshot";
import { resolveDeliveryAddress, assertDeliveryAddressSnapshot, deliveryAddressText, checkoutContact, type DeliveryAddressSnapshot, type ManualDeliveryAddress } from './OrderDeliveryAddress';
import { checkoutFingerprint, readCheckoutConfirmation, assertCheckoutConfirmation, OrderQuoteReconfirmRequired } from './CheckoutConfirmation';
import { assertCheckoutMembershipSnapshot, type CheckoutMembershipSnapshot } from './CheckoutMembershipSnapshot';
import { assertCheckoutCouponTemplate } from './CheckoutCouponTemplateAuthority';
import { allocateCheckoutLineUnits, fitCheckoutLineCapacities } from './CheckoutLineAllocation';
import { verifyUnpaidCancellationLines } from './UnpaidOrderCancellationEvidence';
import { recordPurchaseOriginEvidence } from './PurchaseOriginEvidence';
import { recordPurchasePhysicalOriginEvidence } from './PurchasePhysicalOriginEvidence';
import { loadCashierFormSubmission, captureCashierFormConsumption } from '@/services/customer-work/CustomerCashierFormImages';
import { lockCashierOperationRequest, assertCashierNotAbandoned } from '@/services/customer-work/CustomerCashierAbandon';
import { cashierSecondCardCreationFacts, authorizeCashierSecondCardCreation, captureCashierSecondCardCreation,
  assertCashierSecondCardCreationReplay, type CashierSecondCardCreationCapability } from './CashierSecondCardOrigin';
import { cashierOrdinaryCreationFacts, assertCashierOrdinaryParams, authorizeCashierOrdinaryCreation,
  captureCashierOrdinaryCreation, assertCashierOrdinaryCreationReplay, type CashierOrdinaryCreationCapability } from './CashierOrdinaryOrigin';
import { lockOrdinaryCashierRequest } from '@/services/customer-work/CustomerOrdinaryCashierLedger';
import { loadOrdinaryCashierFormSubmission } from '@/services/customer-work/CustomerOrdinaryCashierForm';
import { repurchaseCustomerOrder } from './CustomerOrderRepurchase';
import { canonicalNewcomerBaseSkuUnique } from '@/services/activity/NewcomerSkuIdentity';

/** 下单入参 */
export interface CreateOrderParams extends CheckoutInvoiceInput {
  uid: number;
  /** 确认订单的 key (幂等防重) */
  key: string;
  cartIds: number[];
  /** Opaque server receipt; never a client-supplied total. */
  quoteToken?: unknown;
  /** Untrusted selection, resolved inside the core after existing-order replay. */
  addressId?: unknown;
  addressAlias?: unknown;
  /** Only an authenticated assisted checkout may supply a complete manual address. */
  manualAddress?: ManualDeliveryAddress;
  realName?: string;
  userPhone?: string;
  province?: string;
  cityId?: number;
  userAddress?: string;
  mark?: string;
  shippingType?: number;
  storeId?: number;
  /** Legacy contract: truthy means use the server-calculated maximum available points. */
  useIntegral?: boolean | number;
  /** Needed for PHP-compatible offline-postage policy. */
  payType?: string;
  /** Client channel; marketing orders allow offline payment only on PC. */
  from?: unknown;
  userIp: string;
  /** 活动类型: 0普通 1秒杀 2砍价 3拼团 4积分 5套餐 6全款预售 7新人专享 */
  type?: number;
  /** 拼团: 参团的团 ID (0=开团) */
  pinkId?: number;
  /** 拼团: 活动 ID (开团时必传) */
  combinationId?: number;
  /** 秒杀: 秒杀活动 ID */
  seckillId?: number;
  /** 砍价: 砍价记录 ID (store_bargain_user) */
  bargainUserId?: number;
  /** Legacy activity alias; must match cart.activityId and cannot select a participation. */
  bargainId?: number;
  /** 优惠券: 用户优惠券 ID (store_coupon_user) */
  couponId?: number;
  /** 系统自定义表单组件和值；表单 ID 始终由商品/活动记录决定。 */
  customForm?: unknown;
  /** Privileged assisted checkout. Cart ownership remains bound to this actor. */
  assisted?: {
    adminId: number;
    /** Required only for uid=0; this is a scope label, never an auth credential. */
    touristUid: string;
  };
}

/** Infrastructure needed by the real order-creation core. */
export interface StoreOrderCreationRuntime extends SystemConfigEnv {
  /** Admitted HTTP identity; undefined is reserved for trusted core fixtures. */
  checkoutInvoiceActor?: CheckoutInvoiceActor | null;
  /** Live server capability issued exclusively by the customer cashier adapter. */
  cashierSecondCardCreation?: CashierSecondCardCreationCapability;
  /** Independent ordinary/multi-SKU Customer capability. Never request JSON. */
  cashierOrdinaryCreation?: CashierOrdinaryCreationCapability;
  /** All public service entry points require a server-issued receipt. Pure core fixtures may omit this adapter policy. */
  requireConfirmation?: boolean;
  /** Public checkout always captures. Omission is reserved for isolated core/legacy fixtures, never an HTTP or env option. */
  requirePurchaseOrigin?: true;
  nextOrderId(): Promise<string>;
}

export function customerVisibleManualVirtualContent(order: {
  paid: number;
  status: number;
  productType: number;
  deliveryType: string;
  fictitiousContent: string;
}): string {
  return order.paid === 1
    && order.status >= 1
    && (order.productType === 3 || order.productType === 2)
    && order.deliveryType === "fictitious"
    ? order.fictitiousContent
    : "";
}

export interface OrderPricingQuote {
  invoiceSelection?: { id: number; revision: string };
  confirmationFingerprint: string;
  deliveryAddress: DeliveryAddressSnapshot['saved'];
  /** Validated fields also exist for an unsaved assisted address. */
  deliveryAddressFields: DeliveryAddressSnapshot['fields'] | null;
  integralPolicy: { enabled: boolean; ratio: string };
  systemFormId: number;
  /** The actual template bound into a customer cashier confirmation. */
  systemForm?: Awaited<ReturnType<typeof loadActiveOrderSystemForm>> | null;
  /** Cashier-only rights from the same current items used for this quote. */
  card?: { product_id: number; sku_unique: string; quantity: number; unit_write_times: number; total_write_times: number;
    write_valid: 1 | 2 | 3; write_days: number; write_start: number; write_end: number };
  /** Only returned to an explicit read-only order-coupon request. Never a reservation. */
  couponPage?: OrderCouponPage;
  rawTotalCents: number;
  totalCents: number;
  payCents: number;
  totalPostageCents: number;
  payPostageCents: number;
  postageDiscountCents: number;
  couponPriceCents: number;
  firstOrderPriceCents: number;
  deductionCents: number;
  usedIntegralPoints: number;
  requiredIntegralPoints: number;
  surplusIntegralPoints: number;
  memberDiscountCents: number;
  levelDiscountCents: number;
  paidMemberDiscountCents: number;
  promotionSavingsCents: number;
  giveIntegral: number;
  /** New ordinary quote only; the mature quote wire remains unchanged. */
  productIntegral?: number;
  giveCoupon: number[];
  giveCouponInfo: Array<{ id: number; title: string; price: string; minPrice: string }>;
  promotionsDetail: Array<{ id: number; tierId: number; name: string; threshold: string; repetitions: number; thresholdType?:1|2 }>;
  giveCartInfo: Array<{ cartId: string; productId: number; skuUnique: string; quantity: number; promotionId: number }>;
  storeFreePostageCents: number;
  isStoreFreePostage: boolean;
  totalNum: number;
  items: Array<{
    cartId: number;
    rawUnitPriceCents: number;
    unitPriceCents: number;
    discountCents: number;
    priceType: "" | "level" | "member" | "promotions";
    totalPriceCents: number;
    promotion: OrderPromotionQuoteLine | null;
  }>;
}

interface OrderPricingConfig {
  firstOrder: FirstOrderDiscountConfig | null;
  memberFunctionEnabled: boolean;
  paidMemberEnabled: boolean;
  paidMemberPriceEnabled: boolean;
  integralEnabled: boolean;
  integralRatio: string;
  integralMaxType: number;
  integralMaxNum: number;
  integralMaxRate: number;
  wholeFreeShipping: boolean;
  storeFreePostageCents: number;
  offlinePostage: boolean;
  expressDiscountPercent: number;
}

function configInteger(value: string, fallback: number): number {
  const normalized = value.trim();
  if (!normalized) return fallback;
  if (!/^-?\d+$/.test(normalized)) throw new ValidateException("订单金额配置无效");
  const result = Number(normalized);
  if (!Number.isSafeInteger(result)) throw new ValidateException("订单金额配置超出安全范围");
  return result;
}

async function loadOrderPricingConfig(
  db: DbClient,
  includeFirstOrder: boolean,
): Promise<OrderPricingConfig> {
  const { values, rightRows } = await readCheckoutPricingSources(db);
  const rights = new Map<string, (typeof rightRows)[number]>();
  for (const right of rightRows) {
    if (!rights.has(right.rightType)) rights.set(right.rightType, right);
  }
  const paidMemberEnabled = configInteger(values.member_card_status, 1) === 1;
  const vipPriceRight = rights.get("vip_price");
  const expressRight = rights.get("express");
  let storeFreePostageCents = 0;
  try {
    storeFreePostageCents = decimalToCents(values.store_free_postage || "0");
  } catch {
    throw new ValidateException("满额包邮配置无效");
  }
  return {
    firstOrder: includeFirstOrder ? firstOrderDiscountConfig(values) : null,
    memberFunctionEnabled: configInteger(values.member_func_status, 1) === 1,
    paidMemberEnabled,
    paidMemberPriceEnabled: paidMemberEnabled &&
      configInteger(values.svip_price_status, 1) === 1 &&
      vipPriceRight?.status === 1 && vipPriceRight.number > 0,
    integralEnabled: configInteger(values.integral_ratio_status, 0) === 1,
    integralRatio: values.integral_ratio || "0",
    integralMaxType: configInteger(values.integral_max_type, 1),
    integralMaxNum: configInteger(values.integral_max_num, 200),
    integralMaxRate: configInteger(values.integral_max_rate, 0),
    wholeFreeShipping: configInteger(values.whole_free_shipping, 0) === 1,
    storeFreePostageCents,
    offlinePostage: configInteger(values.offline_postage, 0) === 1,
    expressDiscountPercent: paidMemberEnabled && expressRight?.status === 1
      ? expressRight.number
      : 0,
  };
}

export function isPaidMembershipActive(
  account: Pick<typeof userTable.$inferSelect, "isMoneyLevel" | "isEverLevel" | "overdueTime">,
  now: number,
): boolean {
  return account.isEverLevel === 1 || (
    account.isMoneyLevel > 0 && account.overdueTime > now
  );
}

async function usableIntegralPoints(
  db: DbClient,
  uid: number,
  balance: number,
  now: number,
): Promise<number> {
  const rows = await db
    .select({
      frozen: sql<number>`COALESCE(FLOOR(SUM(${userBill.number})), 0)::int`,
    })
    .from(userBill)
    .where(and(eq(userBill.uid, uid), sql`${userBill.frozenTime} > ${now}`));
  const frozen = Number(rows[0]?.frozen ?? 0);
  if (!Number.isSafeInteger(frozen)) throw new ValidateException("冻结积分金额无效");
  return Math.max(0, balance - Math.max(0, frozen));
}

export function calculateMemberUnitPriceCents(input: {
  basePriceCents: number;
  levelDiscountPercent: number;
  paidMemberPriceCents: number;
  paidMemberActive: boolean;
  paidMemberPriceEnabled: boolean;
  productPaidMemberPriceEnabled: boolean;
}): { unitPriceCents: number; discountCents: number; priceType: "" | "level" | "member" } {
  if (!Number.isSafeInteger(input.basePriceCents) || input.basePriceCents < 0) {
    throw new ValidateException("商品价格无效");
  }
  if (input.basePriceCents === 0) {
    return { unitPriceCents: 0, discountCents: 0, priceType: "" };
  }
  const percent = Number.isFinite(input.levelDiscountPercent)
    ? Math.max(0, Math.min(100, Math.trunc(input.levelDiscountPercent)))
    : 100;
  const levelPrice = Math.max(1, Math.floor(input.basePriceCents * percent / 100));
  let unitPriceCents = levelPrice;
  let priceType: "" | "level" | "member" = levelPrice < input.basePriceCents ? "level" : "";
  if (
    input.paidMemberActive && input.paidMemberPriceEnabled &&
    input.productPaidMemberPriceEnabled && input.paidMemberPriceCents > 0 &&
    input.paidMemberPriceCents < unitPriceCents
  ) {
    unitPriceCents = input.paidMemberPriceCents;
    priceType = "member";
  }
  return {
    unitPriceCents,
    discountCents: Math.max(0, input.basePriceCents - unitPriceCents),
    priceType,
  };
}

function decimalToMillionths(value: string): bigint {
  const normalized = value.trim();
  if (!/^\d+(?:\.\d{1,6})?$/.test(normalized)) {
    throw new ValidateException("积分抵扣比例配置无效");
  }
  const [whole, fraction = ""] = normalized.split(".");
  return BigInt(whole) * 1_000_000n + BigInt(fraction.padEnd(6, "0"));
}

export function calculateIntegralDeduction(input: {
  requested: boolean;
  enabled: boolean;
  usablePoints: number;
  payableCents: number;
  ratio: string;
  maxType: number;
  maxNum: number;
  maxRate: number;
}): { deductionCents: number; usedPoints: number; surplusPoints: number } {
  if (
    !Number.isSafeInteger(input.usablePoints) || input.usablePoints < 0 ||
    !Number.isSafeInteger(input.payableCents) || input.payableCents < 0
  ) {
    throw new ValidateException("积分余额或订单金额无效");
  }
  if (!input.requested || !input.enabled || input.usablePoints === 0 || input.payableCents === 0) {
    return { deductionCents: 0, usedPoints: 0, surplusPoints: input.usablePoints };
  }
  const ratio = decimalToMillionths(input.ratio);
  if (ratio <= 0n) return { deductionCents: 0, usedPoints: 0, surplusPoints: input.usablePoints };
  const centsForPoints = (points: number): number => {
    const cents = BigInt(points) * ratio * 100n / 1_000_000n;
    const result = Number(cents);
    if (!Number.isSafeInteger(result)) throw new ValidateException("积分抵扣金额超出安全范围");
    return result;
  };
  let candidatePoints = input.usablePoints;
  let deductionCents: number;
  if (input.maxType === 1) {
    if (input.maxNum > 0) candidatePoints = Math.min(candidatePoints, input.maxNum);
    deductionCents = Math.min(input.payableCents, centsForPoints(candidatePoints));
  } else if (input.maxType === 2) {
    deductionCents = centsForPoints(candidatePoints);
    if (input.maxRate > 0 && input.maxRate <= 100) {
      deductionCents = Math.min(deductionCents, Math.floor(input.payableCents * input.maxRate / 100));
    }
    deductionCents = Math.min(deductionCents, input.payableCents);
  } else {
    throw new ValidateException("积分抵扣上限类型配置无效");
  }
  const usedPoints = deductionCents === 0
    ? 0
    : Math.min(candidatePoints, Number(
        (BigInt(deductionCents) * 1_000_000n + ratio * 100n - 1n) / (ratio * 100n),
      ));
  return {
    deductionCents,
    usedPoints,
    surplusPoints: Math.max(0, input.usablePoints - usedPoints),
  };
}

export interface CancelStoreOrderInput {
  uid: number;
  orderId: string;
}

/**
 * Cancel one unpaid order and restore every reserved resource in the same
 * PostgreSQL transaction, including the cancellation status row.
 */
export async function cancelStoreOrder(
  container: Container,
  params: CancelStoreOrderInput,
  action: 'cancel' | 'delete' = 'cancel',
): Promise<void> {
  const { uid, orderId } = params;
  await withTx(container, async (tx) => {
    // A pink refund can relink this unpaid order. Take its inventory boundary
    // before the order row, matching create/refund rather than restoring late.
    const [initial] = await tx.select({ uid: storeOrder.uid, type: storeOrder.type,
      activityId: storeOrder.activityId, promotionsGive: storeOrder.promotionsGive })
      .from(storeOrder).where(eq(storeOrder.orderId, orderId)).limit(1);
    if (!initial || initial.uid !== uid) throw new NotFoundException("订单不存在");
    if (readOrderPromotionGiftIntent(initial.promotionsGive)) await tx.execute(sql`
      SELECT pg_advisory_xact_lock_shared(hashtext('time_discount_catalog'),hashtext('platform_type_1'))`);
    if (initial?.type === 3) await lockPinkInventory(tx, initial.activityId);
    const orderRows = await tx
      .select()
      .from(storeOrder)
      .where(eq(storeOrder.orderId, orderId))
      .limit(1)
      .for("update");
    const order = orderRows[0];
    if (!order || order.uid !== uid || order.isSystemDel) throw new NotFoundException("订单不存在");
    if (order.promotionsGive !== initial.promotionsGive)
      throw new ValidateException('满送订单权益在取消期间发生变化，请重试');
    if ((initial?.type === 3 || order.type === 3) &&
        (initial?.type !== order.type || initial.activityId !== order.activityId)) {
      throw new ValidateException("拼团订单活动已变化，请重试");
    }
    // Mixed-owner checkout marks the original unpaid root as awaiting allocation
    // (1). That is a reservation, not a paid fulfillment split. Allocation itself
    // holds this root lock, so recheck paid/ancestry after any competing writer.
    if (order.pid !== 0 || ![0, 1].includes(order.supplierAllocationStatus)) {
      throw new ValidateException("拆分审计订单不能取消");
    }
    if (order.paid) throw new ValidateException("已支付订单不能取消");
    if (order.status !== 0 || order.isDel) throw new ValidateException("订单状态不允许取消");
    if (order.isChannel === 2 && await hasInitiatedAssistedProviderPayment(tx, order.orderId)) {
      throw new AssistedProviderPaymentPending();
    }
    const [child] = await tx.select({ id: storeOrder.id }).from(storeOrder)
      .where(eq(storeOrder.pid, order.id)).limit(1);
    if (child) throw new ValidateException('订单已存在履约子单，不能取消');

    const usedIntegral = decimalToWholePoints(order.useIntegral);
    if (usedIntegral > 0) {
      // Points checkout holds user -> cart -> SKU, including mixed-owner orders. Never restore stock
      // first and then wait for that user, which would reverse this lock order.
      // An unrelated user-first writer may also need this order: do not wait.
      try {
        const [account] = await tx.select({ uid: userTable.uid }).from(userTable)
          .where(eq(userTable.uid, uid)).limit(1).for('update', { noWait: true });
        if (!account) throw new NotFoundException('用户不存在');
      } catch (error) {
        let cause: unknown = error;
        for (let depth = 0; depth < 8 && cause && typeof cause === 'object'; depth++) {
          if ('code' in cause && cause.code === '55P03') throw new ValidateException('积分余额正在更新，请稍后重试取消');
          if (!('cause' in cause) || cause.cause === cause) break;
          cause = cause.cause;
        }
        throw error;
      }
    }

    const cartInfos = await tx
      .select({ id: storeOrderCartInfo.id, oid: storeOrderCartInfo.oid, uid: storeOrderCartInfo.uid,
        cartId: storeOrderCartInfo.cartId, oldCartId: storeOrderCartInfo.oldCartId, productId: storeOrderCartInfo.productId, productType: storeOrderCartInfo.productType,
        type: storeOrderCartInfo.type, relationId: storeOrderCartInfo.relationId,
        skuUnique: storeOrderCartInfo.skuUnique, cartNum: storeOrderCartInfo.cartNum, refundNum: storeOrderCartInfo.refundNum,
        splitStatus: storeOrderCartInfo.splitStatus, splitSurplusNum: storeOrderCartInfo.splitSurplusNum,
        surplusNum: storeOrderCartInfo.surplusNum, isWriteoff: storeOrderCartInfo.isWriteoff,
        isGift: storeOrderCartInfo.isGift,
        cartInfo: sql<string | null>`CASE WHEN octet_length(${storeOrderCartInfo.cartInfo}) <= 65536 THEN ${storeOrderCartInfo.cartInfo} ELSE NULL END`,
      })
      .from(storeOrderCartInfo)
      .where(eq(storeOrderCartInfo.oid, order.id))
      .orderBy(storeOrderCartInfo.id).limit(201).for('update');
    if (!cartInfos.length) throw new Error(`订单 ${orderId} 缺少商品快照，无法安全取消`);
    verifyUnpaidCancellationLines(order, cartInfos);

    let missingLegacyActivityMain = false;
    let bargainParticipant: { id: number; bargainId: number } | null = null;
    if (order.type === 1) {
      // Serialize same-activity cancellation with create BEFORE touching SKU stock.
      // Otherwise cancel holds base SKU while waiting for the child held by create,
      // and create waits for that SKU. Cancellation never requires active schedule.
      const rows = order.activityId > 0
        ? await tx.select({ id: storeSeckill.id }).from(storeSeckill)
            .where(eq(storeSeckill.id, order.activityId)).limit(1).for("update")
        : [];
      missingLegacyActivityMain = !rows[0];
    } else if (order.type === 2) {
      const participation = readBargainOrderParticipation(cartInfos, uid, order.activityId);
      const bargainUsers = await tx
        .select({ id: storeBargainUser.id, bargainId: storeBargainUser.bargainId })
        .from(storeBargainUser)
        .where(
          and(
            eq(storeBargainUser.uid, uid),
            eq(storeBargainUser.status, 4),
            eq(storeBargainUser.isDel, 0),
            participation ? and(
              eq(storeBargainUser.id, participation.participantId),
              eq(storeBargainUser.bargainId, participation.activityId),
            ) : or(
              eq(storeBargainUser.bargainId, order.activityId),
              eq(storeBargainUser.id, order.activityId),
            ),
          ),
        )
        .limit(2);
      if (bargainUsers.length !== 1) {
        throw new Error(`订单 ${orderId} 的砍价参与记录无法唯一定位`);
      }
      bargainParticipant = bargainUsers[0];
      missingLegacyActivityMain = !(await lockBargainInventory(tx, bargainParticipant.bargainId));
    } else if (order.type === 3) {
      const rows = order.activityId > 0
        ? await tx.select({ id: storeCombination.id }).from(storeCombination)
            .where(eq(storeCombination.id, order.activityId)).limit(1)
        : [];
      missingLegacyActivityMain = !rows[0];
    }

    const cancelled = await tx
      .update(storeOrder)
      .set({ status: -2, isDel: 1 })
      .where(
        and(
          eq(storeOrder.id, order.id),
          eq(storeOrder.uid, uid),
          eq(storeOrder.paid, 0),
          eq(storeOrder.status, 0),
          eq(storeOrder.isDel, 0),
        ),
      )
      .returning({ id: storeOrder.id });
    if (!cancelled.length) throw new ValidateException("订单已被处理");

    await releaseUnpaidOrderPromotionGifts(tx, order);

    const restorationLines: Array<{
      item: typeof cartInfos[number]; snapshotSkuId: number;
      snapshotActivitySkuId: number; legacyActivitySnapshot: boolean; skipBase: boolean;
    }> = [];
    for (const item of cartInfos) {
      let snapshotSkuId = 0;
      let snapshotActivitySkuId = 0;
      let legacyActivitySnapshot = false;
      try {
        const snapshot = JSON.parse(item.cartInfo ?? "{}") as {
          sku?: { id?: unknown };
          activitySku?: { id?: unknown };
        };
        const parsedId = Number(snapshot.sku?.id ?? 0);
        if (Number.isSafeInteger(parsedId) && parsedId > 0) snapshotSkuId = parsedId;
        const parsedActivitySkuId = Number(snapshot.activitySku?.id ?? 0);
        if (Number.isSafeInteger(parsedActivitySkuId) && parsedActivitySkuId > 0) {
          snapshotActivitySkuId = parsedActivitySkuId;
        }
        legacyActivitySnapshot = !Object.prototype.hasOwnProperty.call(snapshot, "activitySku")
          && Number.isSafeInteger(parsedId) && parsedId > 0;
      } catch {
        snapshotSkuId = 0;
        snapshotActivitySkuId = 0;
        legacyActivitySnapshot = false;
      }
      const deleted = item.type === 2 && Number.isSafeInteger(item.relationId) && item.relationId > 0
        && (order.supplierId === 0 || order.supplierId === item.relationId)
        ? await readPermanentlyDeletedBaseInventory(tx, {
          productId: item.productId, skuUnique: item.skuUnique, productType: item.productType,
          supplierId: item.relationId, skuId: snapshotSkuId || undefined,
        }) : null;
      if (deleted) snapshotSkuId = deleted.skuId;
      if (!snapshotSkuId) {
        const legacySkus = await tx
          .select({ id: storeProductAttrValue.id })
          .from(storeProductAttrValue)
          .where(
            and(
              eq(storeProductAttrValue.productId, item.productId),
              eq(storeProductAttrValue.unique, item.skuUnique),
              eq(storeProductAttrValue.type, 0),
            ),
          )
          .limit(2);
        if (legacySkus.length !== 1) {
          throw new Error(`订单 ${orderId} 的历史 SKU 无法唯一定位`);
        }
        snapshotSkuId = legacySkus[0].id;
      }
      restorationLines.push({ item, snapshotSkuId, snapshotActivitySkuId, legacyActivitySnapshot, skipBase: Boolean(deleted) });
    }
    // Inventory writes below follow the frozen line order. A competing checkout
    // may hold these rows in the opposite order, so every required SKU and
    // product must be acquired without waiting before the first stock update.
    if (order.type === 1) await lockOrderCompensationInventory(tx, restorationLines.filter(line => !line.skipBase).map(({ item, snapshotSkuId }) => ({
      baseSkuId: snapshotSkuId, productId: item.productId,
    })), () => new Error(`订单 ${orderId} 的商品库存无法完整恢复`));
    for (const { item, snapshotSkuId, snapshotActivitySkuId, legacyActivitySnapshot, skipBase } of restorationLines) {
      if (!skipBase) {
        const skuRestored = await tx
          .update(storeProductAttrValue)
          .set({
            stock: sql`stock + ${item.cartNum}`,
            sales: sql`GREATEST(sales - ${item.cartNum}, 0)`,
          })
          .where(and(
            eq(storeProductAttrValue.id, snapshotSkuId),
            eq(storeProductAttrValue.productId, item.productId),
            eq(storeProductAttrValue.type, 0),
          ))
          .returning({
            id: storeProductAttrValue.id,
            isRetired: storeProductAttrValue.isRetired,
          });
        const baseSkuRetired = skuRestored[0]?.isRetired === 1;
        const productRestored = await tx
          .update(storeProduct)
          .set(baseSkuRetired ? {
            sales: sql`GREATEST(sales - ${item.cartNum}, 0)`,
          } : {
            stock: sql`stock + ${item.cartNum}`,
            sales: sql`GREATEST(sales - ${item.cartNum}, 0)`,
          })
          .where(eq(storeProduct.id, item.productId))
          .returning({ id: storeProduct.id });
        if (!skuRestored.length || !productRestored.length) {
          throw new Error(`订单 ${orderId} 的商品库存无法完整恢复`);
        }
      }
      if ([1, 2, 3, 4].includes(order.type)) {
        if (!snapshotActivitySkuId && !(missingLegacyActivityMain && legacyActivitySnapshot)) {
          throw new Error(`订单 ${orderId} 的活动 SKU 快照缺失，无法安全取消`);
        }
        if (snapshotActivitySkuId) {
          const activitySkuProductId = order.type === 2
            ? (bargainParticipant?.bargainId ?? 0)
            : order.activityId;
          const activitySkuRestored = await tx
            .update(storeProductAttrValue)
            .set({
              stock: sql`stock + ${item.cartNum}`,
              quota: sql`quota + ${item.cartNum}`,
              sales: sql`GREATEST(sales - ${item.cartNum}, 0)`,
            })
            .where(
              and(
                eq(storeProductAttrValue.id, snapshotActivitySkuId),
                eq(storeProductAttrValue.productId, activitySkuProductId),
                eq(storeProductAttrValue.type, order.type),
              ),
            )
            .returning({ id: storeProductAttrValue.id });
          if (!activitySkuRestored.length) {
            throw new Error(`订单 ${orderId} 的活动 SKU 库存无法恢复`);
          }
        }
      }

      const cartId = Number(item.cartId);
      if (Number.isSafeInteger(cartId) && cartId > 0) {
        await tx
          .update(storeCart)
          .set({ isPay: 0 })
          .where(and(eq(storeCart.id, cartId), eq(storeCart.uid, uid)));
      }
    }

    if (usedIntegral > 0) {
      const integralRows = await tx
        .update(userTable)
        .set({ integral: sql`integral + ${usedIntegral}` })
        .where(eq(userTable.uid, uid))
        .returning({ integral: userTable.integral });
      if (!integralRows.length) throw new Error(`订单 ${orderId} 的积分无法恢复`);
      await tx.insert(userBill).values({
        uid,
        linkId: String(order.id),
        pm: 1,
        title: "取消订单返还积分",
        category: "integral",
        type: "order_cancel",
        eventKey: "order_cancel_integral_back",
        number: usedIntegral.toFixed(2),
        balance: String(integralRows[0].integral),
        mark: `取消订单返还, 订单号 ${orderId}`,
        status: 1,
        addTime: Math.floor(Date.now() / 1000),
      });
    }

    if (order.couponId) {
      await tx
        .update(storeCouponUser)
        .set({ status: 0, useTime: null })
        .where(
          and(
            eq(storeCouponUser.id, order.couponId),
            eq(storeCouponUser.uid, uid),
            eq(storeCouponUser.status, 3),
          ),
        );
    }

    if (order.type === 1 && order.activityId) {
      const restored = await tx
        .update(storeSeckill)
        .set({
          quota: sql`quota + ${order.totalNum}`,
          stock: sql`stock + ${order.totalNum}`,
          sales: sql`GREATEST(sales - ${order.totalNum}, 0)`,
        })
        .where(eq(storeSeckill.id, order.activityId))
        .returning({ id: storeSeckill.id });
      if (!restored.length && !missingLegacyActivityMain) {
        throw new Error(`订单 ${orderId} 的秒杀库存无法恢复`);
      }
    } else if (order.type === 2 && order.activityId) {
      if (!bargainParticipant) throw new Error(`订单 ${orderId} 的砍价参与记录无法唯一定位`);
      const restored = await tx
        .update(storeBargain)
        .set({
          quota: sql`quota + ${order.totalNum}`,
          stock: sql`stock + ${order.totalNum}`,
          sales: sql`GREATEST(sales - ${order.totalNum}, 0)`,
        })
        .where(eq(storeBargain.id, bargainParticipant.bargainId))
        .returning({ id: storeBargain.id });
      if (!restored.length && !missingLegacyActivityMain) {
        throw new Error(`订单 ${orderId} 的砍价库存无法恢复`);
      }
      const bargainUserRestored = await tx
        .update(storeBargainUser)
        .set({ status: 3 })
        .where(
          and(
            eq(storeBargainUser.id, bargainParticipant.id),
            eq(storeBargainUser.uid, uid),
            eq(storeBargainUser.bargainId, bargainParticipant.bargainId),
            eq(storeBargainUser.isDel, 0),
            eq(storeBargainUser.status, 4),
          ),
        )
        .returning({ id: storeBargainUser.id });
      if (!bargainUserRestored.length) {
        throw new Error(`订单 ${orderId} 的砍价参与状态无法恢复`);
      }
    } else if (order.type === 3 && order.activityId) {
      const restored = await tx
        .update(storeCombination)
        .set({
          quota: sql`quota + ${order.totalNum}`,
          stock: sql`stock + ${order.totalNum}`,
          sales: sql`GREATEST(sales - ${order.totalNum}, 0)`,
        })
        .where(eq(storeCombination.id, order.activityId))
        .returning({ id: storeCombination.id });
      if (!restored.length && !missingLegacyActivityMain) {
        throw new Error(`订单 ${orderId} 的拼团库存无法恢复`);
      }
    } else if (order.type === 4 && order.activityId) {
      const restored = await tx
        .update(storeIntegral)
        .set({
          quota: sql`quota + ${order.totalNum}`,
          stock: sql`stock + ${order.totalNum}`,
          sales: sql`GREATEST(sales - ${order.totalNum}, 0)`,
        })
        .where(eq(storeIntegral.id, order.activityId))
        .returning({ id: storeIntegral.id });
      if (!restored.length && !missingLegacyActivityMain) {
        throw new Error(`订单 ${orderId} 的积分商品库存无法恢复`);
      }
    } else if (order.type === 5 && order.activityId) {
      const restored = await tx
        .update(storeDiscounts)
        .set({ limitNum: sql`limit_num + 1` })
        .where(
          and(
            eq(storeDiscounts.id, order.activityId),
            eq(storeDiscounts.isLimit, 1),
          ),
        )
        .returning({ id: storeDiscounts.id });
      const limitedRows = await tx
        .select({ isLimit: storeDiscounts.isLimit })
        .from(storeDiscounts)
        .where(eq(storeDiscounts.id, order.activityId))
        .limit(1);
      if (!limitedRows[0] || (limitedRows[0].isLimit === 1 && !restored.length)) {
        throw new Error(`订单 ${orderId} 的套餐限额无法恢复`);
      }
    }

    await tx.insert(storeOrderStatus).values({
      oid: order.id,
      changeType: "cancel",
      changeMessage: missingLegacyActivityMain
        ? "用户取消历史失效活动订单并恢复现存占用资源"
        : "用户取消订单并恢复占用资源",
      changeTime: Math.floor(Date.now() / 1000),
    });
    if (action === 'delete') {
      // Unpaid deletion is cancellation, not a second compensation path.
      // A late audit failure must roll back the resource release as well.
      await tx.insert(storeOrderStatus).values({
        oid: order.id, changeType: 'remove_order', changeMessage: '删除未付款订单',
        changeTime: Math.floor(Date.now() / 1000),
      });
    }
  });
}

function firstOrderAccountEligible(
  account: Pick<typeof userTable.$inferSelect, "addTime" | "isFirstOrder">,
  config: FirstOrderDiscountConfig,
  now: number,
): boolean {
  if (!config.enabled || account.isFirstOrder !== 0) return false;
  return !(
    config.limitEnabled &&
    config.limitDays > 0 &&
    account.addTime + config.limitDays * 86_400 < now
  );
}

async function hasPaidNonNewcomerOrder(
  db: DbClient,
  uid: number,
): Promise<boolean> {
  const rows = await db
    .select({ id: storeOrder.id })
    .from(storeOrder)
    .where(and(eq(storeOrder.uid, uid), eq(storeOrder.paid, 1), ne(storeOrder.type, 7)))
    .limit(1);
  return rows.length > 0;
}


interface BuyerOrderReadOptions {
  type?: number;
  status?: number;
  paid?: number;
  page?: number;
  limit?: number;
  search?: string;
  refundType?: number;
  integralHistory?: boolean;
  legacyPcRoot?: boolean;
}

export class StoreOrderCreateService {
  constructor(
    private readonly container: Container,
    private readonly env: Env,
  ) {}

  /**
   * 创建订单 (对应 PHP StoreOrderCreateServices::createOrder)
   *
   * 购物车认领和库存扣减都在 PostgreSQL 事务内完成。
   */
  async createOrder(params: CreateOrderParams, invoiceActor?: CheckoutInvoiceActor): Promise<{ orderId: string; key: string }> {
    try { return await StoreOrderCreateService.createWithRuntime(
      this.container,
      {
        CONFIG_KV: this.env.CONFIG_KV,
        requireConfirmation: true,
        requirePurchaseOrigin: true,
        checkoutInvoiceActor: invoiceActor ?? null,
        nextOrderId: async () => {
          const seqId = this.env.SEQUENCE.idFromName("seq");
          const seq = this.env.SEQUENCE.get(seqId);
          const response = await seq.fetch("https://internal/next-order-id?prefix=wx");
          return (await response.text()).trim();
        },
      },
      params,
    ); } catch (error) {
      // Business rejection before a successful commit is definitive; SQL/transport failures are not.
      if (params.quoteToken !== undefined && !(error instanceof OrderFormRejectedException)
        && (error instanceof ValidateException || error instanceof NotFoundException)) {
        throw new OrderQuoteReconfirmRequired(params.key);
      }
      throw error;
    }
  }

  /** Read-only checkout quote that executes the same pre-transaction pricing path as createOrder. */
  async quoteOrder(
    params: Omit<CreateOrderParams, "key" | "userIp">,
    couponQuery?: OrderCouponQuery,
  ): Promise<OrderPricingQuote> {
    return StoreOrderCreateService.createWithRuntime(
      this.container,
      {
        CONFIG_KV: this.env.CONFIG_KV,
        nextOrderId: async () => {
          throw new Error("只读报价不应生成订单号");
        },
      },
      {
        ...params,
        key: `preview_${crypto.randomUUID().replaceAll("-", "")}`,
        userIp: "0.0.0.0",
      },
      { preview: true, couponQuery },
    );
  }

  /** 真实创建逻辑 (DB 事务内) */
  static createWithRuntime(
    c: Container,
    runtime: StoreOrderCreationRuntime,
    params: CreateOrderParams,
  ): Promise<{ orderId: string; key: string }>;
  static createWithRuntime(
    c: Container,
    runtime: StoreOrderCreationRuntime,
    params: CreateOrderParams,
    options: { preview: true; couponQuery?: OrderCouponQuery },
  ): Promise<OrderPricingQuote>;
  static async createWithRuntime(
    c: Container,
    runtime: StoreOrderCreationRuntime,
    params: CreateOrderParams,
    options?: { preview?: boolean; couponQuery?: OrderCouponQuery },
  ): Promise<{ orderId: string; key: string } | OrderPricingQuote> {
    const { uid, key, cartIds } = params;
    const assisted = params.assisted;
    const cashier = cashierSecondCardCreationFacts(runtime.cashierSecondCardCreation);
    const ordinary = cashierOrdinaryCreationFacts(runtime.cashierOrdinaryCreation);
    if(ordinary){if(cashier)throw new ValidateException('不能混用普通商品与次卡收银来源');assertCashierOrdinaryParams(ordinary,params);}
    if(cashier && (assisted || uid!==cashier.buyer_uid || key!==cashier.request_key.replaceAll('-','')
      ||cartIds.length!==1||cartIds[0]!==cashier.cart_ids[0]||params.shippingType!==2||params.storeId!==0
      ||(params.type??0)!==0||params.manualAddress!==undefined))throw new ValidateException('客户次卡收银来源与下单参数不一致');
    if (!Number.isSafeInteger(uid) || uid < 0) throw new ValidateException("用户参数无效");
    if (assisted) {
      if (!Number.isSafeInteger(assisted.adminId) || assisted.adminId <= 0) {
        throw new ValidateException("管理员身份无效");
      }
      if (uid > 0 && assisted.touristUid !== "") {
        throw new ValidateException("实名用户不能携带游客标识");
      }
      if (
        uid === 0 && (
          !assisted.touristUid || assisted.touristUid.length > 50 ||
          !/^[A-Za-z0-9_-]+$/.test(assisted.touristUid)
        )
      ) throw new ValidateException("游客标识无效");
    } else if (uid === 0 && !cashier && !ordinary) {
      throw new ValidateException("游客订单必须通过代客下单创建");
    }

    const assertExistingScope = async (order: typeof storeOrder.$inferSelect,db=c.db) => {
      if(cashier){await assertCashierSecondCardCreationReplay(db,runtime.cashierSecondCardCreation!,order);return;}
      if(ordinary){await assertCashierOrdinaryCreationReplay(db,runtime.cashierOrdinaryCreation!,order);return;}
      if (!assisted) return;
      if (order.staffId !== assisted.adminId || order.isChannel !== 2) {
        throw new ValidateException("订单确认标识已被其他代客会话使用");
      }
    };

    // 幂等检查 (对应 PHP StoreOrder::create 第 188 行)
    if (!options?.preview) {
      const existing = await c.storeOrderDao.findByUnique(uid, key);
      if (existing) {
        await assertExistingScope(existing);
        return { orderId: existing.orderId, key };
      }
    }

    if (!cartIds.length) throw new ValidateException("请选择要购买的商品");
    if (cartIds.length > 200) throw new ValidateException("单次下单商品不能超过200项");
    const shippingType = params.shippingType ?? 1;
    if (!Number.isSafeInteger(shippingType) || ![1, 2].includes(shippingType)) {
      throw new ValidateException("配送方式只能选择快递或门店自提");
    }
    const pickupStoreId = shippingType === 2 ? Number(params.storeId ?? 0) : 0;
    // Legacy coupon selection can precede choosing a pickup store. Normal quote/create still require one.
    const couponPreview = options?.preview === true && options.couponQuery !== undefined;
    const ordinaryCounter = Boolean(ordinary && shippingType === 2 && pickupStoreId === 0);
    if (shippingType === 2 && (!Number.isSafeInteger(pickupStoreId) || pickupStoreId < (cashier || ordinaryCounter || couponPreview ? 0 : 1))) {
      throw new ValidateException("请选择有效的自提门店");
    }

    // 1. 取购物车 + 校验所有权
    if (new Set(cartIds).size !== cartIds.length) {
      throw new ValidateException("购物车参数包含重复项");
    }
    const carts = await c.storeCartDao.getByIds(cartIds);
    if (carts.length !== cartIds.length) throw new NotFoundException("购物车商品不存在");
    for (const cart of carts) {
      if (cart.uid !== uid) throw new ValidateException("购物车商品不属于当前用户");
      if(cashier){
        if(cart.staffId!==cashier.actor.uid||cart.touristUid!==cashier.tourist_key||cart.productType!==4||cart.type!==0)
          throw new ValidateException('购物行不属于实际客户次卡收银来源');
      } else if(ordinary){
        if(cart.staffId!==ordinary.actor.uid||cart.touristUid!==ordinary.intent.tourist_key||cart.productType!==0||cart.type!==0||cart.activityId!==0)
          throw new ValidateException('购物行不属于实际普通商品收银来源');
      } else if (assisted) {
        if (
          cart.staffId !== assisted.adminId ||
          cart.touristUid !== (uid === 0 ? assisted.touristUid : "")
        ) throw new ValidateException("购物车商品不属于当前代客会话");
      } else if (cart.staffId !== 0 || cart.touristUid !== "") {
        throw new ValidateException("代客购物车不能通过用户下单接口创建订单");
      }
      if (cart.isPay || cart.isDel || cart.status !== 1 || cart.cartNum <= 0) {
        throw new ValidateException("购物车商品已失效或已下单");
      }
    }

    // 2. 预加载商品 + SKU + 计算总价 (整数分, 避免浮点误差)
    //    活动单 (秒杀/砍价/拼团) 用活动价替换 SKU 价
    const type = params.type ?? 0;
    if (type !== 2 && [params.bargainUserId, params.bargainId].some(value => value !== undefined && value !== 0)) {
      throw new ValidateException("非砍价订单不能选择砍价记录");
    }
    if (uid === 0 && type !== 0) throw new ValidateException("游客仅支持普通商品代客下单");
    if (carts.some((cart) => cart.type !== type)) {
      throw new ValidateException("购物车活动类型与订单类型不匹配");
    }
    if (
      !options?.preview &&
      String(params.payType ?? "").trim().toLowerCase() === "offline"
    ) {
      assertMarketingOfflinePaymentAllowed(type, params.from);
    }
    if (type > 0 && type !== 5 && carts.length !== 1) {
      throw new ValidateException("活动订单一次只能购买一种商品");
    }
    if (type === 1 && (!Number.isSafeInteger(params.seckillId) || (params.seckillId ?? 0) <= 0)) {
      throw new ValidateException("缺少秒杀活动信息");
    }
    let seckillConfirmationSchedule: Awaited<ReturnType<typeof loadSeckillSchedule>> | null = null;
    if (type === 1) {
      const schedule = await loadSeckillSchedule(c.db, params.seckillId!);
      assertSeckillSchedule(schedule);
      if (schedule.child.productId !== carts[0]?.productId) throw new ValidateException("秒杀商品不匹配");
      seckillConfirmationSchedule = schedule;
    }
    if (
      type === 3 &&
      (!Number.isSafeInteger(params.pinkId ?? 0) || !Number.isSafeInteger(params.combinationId ?? 0))
    ) {
      throw new ValidateException("拼团活动信息错误");
    }
    if (type === 4 && (carts[0]?.activityId ?? 0) <= 0) {
      throw new ValidateException("缺少积分商品信息");
    }
    if (type === 4 && params.couponId) {
      throw new ValidateException("积分商品不能使用优惠券");
    }
    let discountActivityId = 0;
    let discountPackage: ResolvedDiscountPackage | null = null;
    let discountItemByCart = new Map<string, ResolvedDiscountPackageItem>();
    if (type === 5) {
      if (carts.some((cart) => cart.cartNum !== 1 || cart.activityId <= 0)) {
        throw new ValidateException("套餐购物车信息无效");
      }
      const activityIds = new Set(carts.map((cart) => cart.activityId));
      if (activityIds.size !== 1) throw new ValidateException("套餐购物车不能混合不同套餐");
      discountActivityId = carts[0]?.activityId ?? 0;
      discountPackage = await resolveDiscountPackageSelection(c, {
        discountId: discountActivityId,
        selections: carts.map((cart) => ({
          productId: cart.productId,
          unique: cart.productAttrUnique,
        })),
        uniqueKind: "base",
      });
      discountItemByCart = new Map(
        discountPackage.items.map((item) => [
          `${item.product.id}:${item.baseSku.unique}`,
          item,
        ]),
      );
    }
    let newcomerConfig: NewcomerEligibilityConfig | null = null;
    let newcomerActivityId = 0;
    let newcomerActivitySkuId = 0;
    if (type === 7) {
      const cart = carts[0];
      if (cart.type !== 7 || cart.activityId <= 0 || cart.cartNum !== 1) {
        throw new ValidateException("新人专享购物车信息无效");
      }
      newcomerActivityId = cart.activityId;
      newcomerConfig = await loadNewcomerEligibilityConfig(c, runtime);
      if (!newcomerConfig.enabled || !newcomerConfig.priceEnabled) {
        throw new ValidateException("新人专享活动未开启");
      }
    }
    const [user, pricingConfig] = await Promise.all([
      uid > 0 ? c.userDao.findForAuth(uid) : Promise.resolve(null),
      loadOrderPricingConfig(c.db, type === 0 && uid > 0),
    ]);
    if (uid > 0 && !user) throw new NotFoundException("用户不存在");
    const activeLevel = pricingConfig.memberFunctionEnabled && user?.levelStatus === 1;
    const level = user && activeLevel && user.level > 0
      ? await c.systemUserLevelDao.getById(user.level)
      : null;
    const levelDiscountPercent = level && level.isShow === 1 && level.isDel === 0
      ? (Number(level.discount) || 100)
      : 100;
    const pricingNow = Math.floor(Date.now() / 1000);
    const activePaidMember = user
      ? pricingConfig.paidMemberEnabled && isPaidMembershipActive(user, pricingNow)
      : false;
    const considersPaidMemberPrice = (type === 0 || type === 6) && activePaidMember && pricingConfig.paidMemberPriceEnabled;
    const membershipSnapshot: CheckoutMembershipSnapshot | null = user && (pricingConfig.memberFunctionEnabled || pricingConfig.paidMemberEnabled)
      ? { uid, paidActive: pricingConfig.paidMemberEnabled ? activePaidMember : null,
          levelActive: pricingConfig.memberFunctionEnabled ? activeLevel : null,
          // Inactive definitions do not price this order. Bind activation itself
          // so a later grant/revocation cannot silently change its entitlement.
          levelId: activeLevel ? user.level : null,
          level: level ? { id: level.id, discount: level.discount, isShow: level.isShow, isDel: level.isDel } : null }
      : null;
    let totalNum = 0;
    let totalCents = 0;
    let rawTotalCents = 0;
    let memberDiscountCents = 0;
    let levelDiscountCents = 0;
    let paidMemberDiscountCents = 0;
    let bargainActivityId = 0;
    let bargainParticipantId = 0;
    let bargainShippingQuote: BargainShippingQuote | null = null;
    let bargainConfirmationRules: Pick<typeof storeBargain.$inferSelect,
      'deliveryType' | 'startTime' | 'stopTime' | 'num' | 'isSupportRefund' | 'systemFormId' | 'giveIntegral'> | null = null;
    let bargainParticipantQuote: Pick<typeof storeBargainUser.$inferSelect, "bargainPrice" | "bargainPriceMin" | "price"> | null = null;
    let orderSystemFormId = 0;
    let pinkCombinationId = 0;
    let combinationConfirmationRules: Pick<typeof storeCombination.$inferSelect,
      'people' | 'effectiveTime' | 'onceNum' | 'num' | 'startTime' | 'stopTime' | 'deliveryType' | 'systemFormId' | 'isSupportRefund'> | null = null;
    let legacyActivityOnceNum = 0;
    let legacyActivityTotalNum = 0;
    let seckillPricingSnapshot: typeof storeSeckill.$inferSelect | null = null;
    let integralActivityId = 0;
    let requiredIntegral = 0;
    const orderItems: OrderItem[] = [];
    const supplierIds = new Set<number>();
    for (const cart of carts) {
      const product = await c.storeProductDao.getById(cart.productId);
      if (!product) throw new NotFoundException(`商品 ${cart.productId} 不存在`);
      if (!product.isShow || product.isDel) {
        throw new ValidateException(`商品「${product.storeName}」已下架`);
      }
      if (type === 7 && !newcomerBaseProductIsEligible(product)) {
        throw new ValidateException("新人专享基础商品已下架、未审核或变更为特殊商品");
      }
      if (type === 1 && product.isVerify !== 1) throw new ValidateException("秒杀基础商品未审核通过");
      if (type === 2 && product.isVerify !== 1) throw new ValidateException("砍价基础商品未审核通过");
      if (cart.productType !== product.productType) {
        throw new ValidateException(`商品「${product.storeName}」类型已变化，请重新购买`);
      }
      if (type !== 6 && product.isPresaleProduct !== 0) {
        throw new ValidateException('预售商品不能通过普通或其它活动订单购买，请重新选择');
      }
      // Presale has its own established membership contract and final guard.
      // For every other order kind, the base product's paid-member restriction
      // applies independently of whether a member price is configured.
      if (type !== 6) {
        if (product.isVipProduct !== 0 && product.isVipProduct !== 1) throw new ValidateException('商品付费会员资格配置无效');
        // PHP's ordinary cart checks paid membership only for a logged-in
        // buyer. UID 0 has already been limited above to an authorized
        // assisted/cashier origin; preserve that distinct guest contract.
        if (product.isVipProduct === 1 && uid > 0 && (!activePaidMember || user?.status !== 1)) {
          throw new ValidateException('该商品仅限有效付费会员购买');
        }
      }
      let itemSystemFormId = product.systemFormId;
      if (type === 1 && !validSeckillStoredSkuAlias(cart.productAttrUnique))
        throw new ValidateException('秒杀购物车规格标识无效，请重新选择商品');
      let activitySku: typeof storeProductAttrValue.$inferSelect | null = null;
      const selectedBaseSkus = type === 6 || type === 7
        ? await c.db.select().from(storeProductAttrValue).where(and(
            eq(storeProductAttrValue.productId, product.id),
            eq(storeProductAttrValue.type, 0),
            eq(storeProductAttrValue.unique, cart.productAttrUnique),
            eq(storeProductAttrValue.isRetired, 0),
          )).limit(2)
        : null;
      if (selectedBaseSkus && selectedBaseSkus.length !== 1) {
        throw new ValidateException(type === 6 ? "预售基础规格标识无效或重复" : "新人专享基础规格标识无效或重复");
      }
      let sku = selectedBaseSkus
        ? selectedBaseSkus[0]
        : await c.storeProductAttrValueDao.getByUnique(
            cart.productAttrUnique, 0, product.id);
      if (!sku && [1, 2, 3].includes(type)) {
        const pair = await resolveLegacyActivitySkuPair(c.db, {
          activityId: cart.activityId,
          productId: product.id,
          type: type as 1 | 2 | 3,
          unique: cart.productAttrUnique,
        });
        sku = pair.baseSku;
        activitySku = pair.activitySku;
      }
      if (!sku) throw new NotFoundException(`商品规格不存在`);
      if (type === 7 && !canonicalNewcomerBaseSkuUnique(sku.unique))
        throw new ValidateException("新人专享基础规格标识无效，请重新选择商品");
      if (sku.productId !== product.id) {
        throw new ValidateException("商品规格与商品不匹配");
      }
      if(cashier&&(product.pid!==0||product.isVerify!==1||sku.isRetired!==0||sku.writeTimes<=0
        ||![1,2,3].includes(sku.writeValid)||(sku.writeValid===2&&sku.writeDays<=0)
        ||(sku.writeValid===3&&(sku.writeStart<=0||sku.writeEnd<=sku.writeStart||sku.writeEnd<=Math.floor(Date.now()/1000)))))
        throw new ValidateException('收银次卡商品或规格已失效，请重新选品');
      if(ordinary&&(product.pid!==0||product.productType!==0||product.isVerify!==1||sku.isRetired!==0))
        throw new ValidateException('普通收银商品或规格已失效，请重新选品');
      const presale = type === 6 ? preparePresalePurchase(cart, product, sku, user) : null;

      // 活动价 (M17: 秒杀/砍价/拼团替换 SKU 价)
      const rawUnitPriceCents = decimalToCents(sku.price);
      let unitPriceCents = rawUnitPriceCents;
      let priceType: "" | "level" | "member" = "";
      let memberUnitDiscountCents = 0;
      let integralActivity: typeof storeIntegral.$inferSelect | null = null;
      let discountItem: ResolvedDiscountPackageItem | null = null;
      let activityName = "";
      let activityImage = "";
      let activityFreight: number | null = null;
      let activityPostage: string | null = null;
      let activityTempId: number | null = null;
      let activityGiveIntegral: string | null = null;
      if (type === 1 && params.seckillId) {
        const seckill = await c.db
          .select()
          .from(storeSeckill)
          .where(eq(storeSeckill.id, params.seckillId))
          .limit(1);
        if (
          !seckill[0] || seckill[0].status !== 1 || seckill[0].isShow !== 1 || seckill[0].isDel !== 0
        ) throw new ValidateException("秒杀活动不存在或已结束");
        if (seckill[0].productId !== product.id) throw new ValidateException("秒杀商品不匹配");
        if (cart.activityId !== seckill[0].id) throw new ValidateException("秒杀购物车与活动不匹配");
        seckillPricingSnapshot = seckill[0];
        itemSystemFormId = seckill[0].systemFormId;
        legacyActivityOnceNum = seckill[0].onceNum;
        legacyActivityTotalNum = seckill[0].num;
        if (legacyActivityOnceNum <= 0 || legacyActivityTotalNum <= 0) {
          throw new ValidateException("秒杀限购配置无效");
        }
        if (cart.cartNum > legacyActivityOnceNum) {
          throw new ValidateException(`每个订单限购 ${legacyActivityOnceNum} 件`);
        }
        if (!activitySku) {
          const pair = await resolveLegacyActivitySkuPair(c.db, {
            activityId: seckill[0].id,
            productId: product.id,
            type: 1,
            unique: cart.productAttrUnique,
            suk: sku.suk,
          });
          if (pair.baseSku.id !== sku.id) throw new ValidateException("秒杀规格与基础规格不匹配");
          activitySku = pair.activitySku;
        }
        const available = Math.min(
          seckill[0].stock, seckill[0].quota, activitySku.stock, activitySku.quota,
          sku.stock, product.stock,
        );
        if (available < cart.cartNum) throw new ValidateException("秒杀库存不足");
        unitPriceCents = decimalToCents(activitySku.price);
        activityName = seckill[0].storeName;
        activityImage = seckill[0].image;
        activityFreight = seckill[0].freight;
        activityPostage = seckill[0].postage;
        activityTempId = seckill[0].tempId;
        activityGiveIntegral = seckill[0].giveIntegral;
      } else if (type === 2) {
        const participant = await cartBargainParticipation(c.db, uid, cart, params);
        if (!isBargainParticipationReady(participant)) throw new ValidateException("还未砍到最低价或砍价金额异常, 请刷新后重试");
        bargainParticipantId = participant.id;
        bargainParticipantQuote = { bargainPrice: participant.bargainPrice, bargainPriceMin: participant.bargainPriceMin, price: participant.price };
        const bargain = await c.db
          .select()
          .from(storeBargain)
          .where(eq(storeBargain.id, participant.bargainId))
          .limit(1);
        if (
          !bargain[0] || bargain[0].status !== 1 || bargain[0].isDel !== 0 ||
          (bargain[0].startTime !== null && bargain[0].startTime.getTime() > Date.now()) ||
          (bargain[0].stopTime !== null && bargain[0].stopTime.getTime() < Date.now())
        ) {
          throw new ValidateException("砍价活动不存在或已结束");
        }
        if (bargain[0].productId !== product.id) {
          throw new ValidateException("砍价商品不匹配");
        }
        if (cart.activityId !== bargain[0].id) throw new ValidateException("砍价购物车与活动不匹配");
        assertBargainShippingMethod(bargain[0], product.productType, shippingType);
        bargainShippingQuote = bargain[0];
        bargainConfirmationRules = { deliveryType: bargain[0].deliveryType, startTime: bargain[0].startTime,
          stopTime: bargain[0].stopTime, num: bargain[0].num, isSupportRefund: bargain[0].isSupportRefund,
          systemFormId: bargain[0].systemFormId, giveIntegral: bargain[0].giveIntegral };
        itemSystemFormId = bargain[0].systemFormId;
        bargainActivityId = bargain[0].id;
        if (!activitySku) {
          const pair = await resolveLegacyActivitySkuPair(c.db, {
            activityId: bargain[0].id,
            productId: product.id,
            type: 2,
            unique: cart.productAttrUnique,
            suk: sku.suk,
          });
          if (pair.baseSku.id !== sku.id) throw new ValidateException("砍价规格与基础规格不匹配");
          activitySku = pair.activitySku;
        }
        const available = Math.min(
          bargain[0].stock, bargain[0].quota, activitySku.stock, activitySku.quota,
          sku.stock, product.stock,
        );
        if (available < cart.cartNum) throw new ValidateException("砍价库存不足");
        const bargainOriginalCents = decimalToCents(participant.bargainPrice);
        const bargainMinimumCents = decimalToCents(participant.bargainPriceMin);
        unitPriceCents = Math.max(
          bargainMinimumCents,
          bargainOriginalCents - decimalToCents(participant.price),
        );
        activityName = bargain[0].storeName || bargain[0].title;
        activityImage = bargain[0].image;
        activityFreight = bargain[0].freight;
        activityPostage = bargain[0].postage;
        activityTempId = bargain[0].tempId;
        activityGiveIntegral = bargain[0].giveIntegral;
      } else if (type === 3) {
        // 参团从已有团解析活动；开团直接使用 combinationId。
        if (params.pinkId && params.pinkId > 0) {
          const pink = await c.db
            .select({ combinationId: storePink.combinationId })
            .from(storePink)
            .where(eq(storePink.id, params.pinkId))
            .limit(1);
          if (!pink[0]) throw new ValidateException("拼团信息不存在");
          pinkCombinationId = pink[0].combinationId;
        } else {
          pinkCombinationId = params.combinationId ?? 0;
        }
        if (!pinkCombinationId) throw new ValidateException("缺少拼团活动信息");
        const comboRow = await c.db
          .select()
          .from(storeCombination)
          .where(eq(storeCombination.id, pinkCombinationId))
          .limit(1);
        if (
          !comboRow[0] || comboRow[0].status !== 1 || comboRow[0].isShow !== 1 || comboRow[0].isDel !== 0 ||
          (comboRow[0].startTime !== null && comboRow[0].startTime.getTime() > Date.now()) ||
          (comboRow[0].stopTime !== null && comboRow[0].stopTime.getTime() < Date.now())
        ) throw new ValidateException("拼团活动不存在或已结束");
        if (comboRow[0].productId !== product.id) throw new ValidateException("拼团商品不匹配");
        if (cart.activityId !== comboRow[0].id) throw new ValidateException("拼团购物车与活动不匹配");
        combinationConfirmationRules = { people: comboRow[0].people, effectiveTime: comboRow[0].effectiveTime,
          onceNum: comboRow[0].onceNum, num: comboRow[0].num, startTime: comboRow[0].startTime, stopTime: comboRow[0].stopTime,
          deliveryType: comboRow[0].deliveryType, systemFormId: comboRow[0].systemFormId, isSupportRefund: comboRow[0].isSupportRefund };
        itemSystemFormId = comboRow[0].systemFormId;
        legacyActivityOnceNum = comboRow[0].onceNum;
        legacyActivityTotalNum = comboRow[0].num;
        if (legacyActivityOnceNum <= 0 || legacyActivityTotalNum <= 0) {
          throw new ValidateException("拼团限购配置无效");
        }
        if (cart.cartNum > legacyActivityOnceNum) {
          throw new ValidateException(`每个订单限购 ${legacyActivityOnceNum} 件`);
        }
        if (!activitySku) {
          const pair = await resolveLegacyActivitySkuPair(c.db, {
            activityId: comboRow[0].id,
            productId: product.id,
            type: 3,
            unique: cart.productAttrUnique,
            suk: sku.suk,
          });
          if (pair.baseSku.id !== sku.id) throw new ValidateException("拼团规格与基础规格不匹配");
          activitySku = pair.activitySku;
        }
        const available = Math.min(
          comboRow[0].stock, comboRow[0].quota, activitySku.stock, activitySku.quota,
          sku.stock, product.stock,
        );
        if (available < cart.cartNum) throw new ValidateException("拼团库存不足");
        unitPriceCents = decimalToCents(activitySku.price);
        activityName = comboRow[0].storeName;
        activityImage = comboRow[0].image;
        activityFreight = comboRow[0].freight;
        activityPostage = comboRow[0].postage;
        activityTempId = comboRow[0].tempId;
      } else if (type === 4) {
        integralActivityId = cart.activityId;
        const activityRows = await c.db
          .select()
          .from(storeIntegral)
          .where(eq(storeIntegral.id, integralActivityId))
          .limit(1);
        integralActivity = activityRows[0] ?? null;
        if (
          !integralActivity || integralActivity.status !== 1 ||
          integralActivity.isShow !== 1 || integralActivity.isDel !== 0
        ) {
          throw new ValidateException("积分商品不存在或已下架");
        }
        if (integralActivity.productId !== product.id) {
          throw new ValidateException("积分商品与关联商品不匹配");
        }
        activitySku = await c.storeProductAttrValueDao.getBySuk(
          integralActivity.id,
          sku.suk,
          4,
        );
        if (!activitySku) throw new ValidateException("积分商品规格已失效");
        assertIntegralOnceLimit(integralActivity.onceNum, cart.cartNum);
        assertIntegralTotalLimit(integralActivity.num, cart.cartNum,
          await readIntegralPurchasedQuantity(c.db, uid, integralActivity.id));
        const available = Math.min(
          integralActivity.stock,
          integralActivity.quota,
          activitySku.stock,
          activitySku.quota,
          sku.stock,
          product.stock,
        );
        if (available < cart.cartNum) throw new ValidateException("积分商品库存不足");
        itemSystemFormId = integralActivity.systemFormId;
        unitPriceCents = Math.round(Number(activitySku.price) * 100);
        requiredIntegral += activitySku.integral * cart.cartNum;
      } else if (type === 5) {
        discountItem = discountItemByCart.get(`${product.id}:${sku.unique}`) ?? null;
        if (
          !discountItem || discountItem.product.id !== product.id ||
          discountItem.baseSku.id !== sku.id
        ) {
          throw new ValidateException("套餐商品与购物车规格不匹配");
        }
        activitySku = discountItem.packageSku;
        unitPriceCents = discountItem.priceCents;
      } else if (type === 7) {
        const newcomerRows = await c.db
          .select()
          .from(storeNewcomer)
          .where(
            and(
              eq(storeNewcomer.id, newcomerActivityId),
              eq(storeNewcomer.productId, product.id),
              eq(storeNewcomer.isDel, 0),
            ),
          )
          .limit(1);
        if (!newcomerRows[0]) throw new ValidateException("新人专享商品已下架或删除");
        const activitySkuRows = await c.db
          .select()
          .from(storeProductAttrValue)
          .where(
            and(
              eq(storeProductAttrValue.productId, newcomerActivityId),
              eq(storeProductAttrValue.type, 7),
              eq(storeProductAttrValue.suk, sku.suk),
              eq(storeProductAttrValue.isRetired, 0),
            ),
          )
          .limit(2);
        // Keep the actual type=7 SKU for ledger and line snapshots, like PHP
        // checkNewcomerStock's attrInfo. A local declaration would shadow it.
        activitySku = activitySkuRows.length === 1 ? activitySkuRows[0] : null;
        if (!activitySku) throw new ValidateException("新人专享规格已失效");
        newcomerActivitySkuId = activitySku.id;
        unitPriceCents = Math.round(Number(activitySku.price) * 100);
      }

      if ((type === 0 || type === 6) && cart.activityId === 0) {
        const memberPrice = calculateMemberUnitPriceCents({
          basePriceCents: rawUnitPriceCents,
          levelDiscountPercent,
          paidMemberPriceCents: decimalToCents(sku.vipPrice),
          paidMemberActive: activePaidMember,
          paidMemberPriceEnabled: pricingConfig.paidMemberPriceEnabled,
          productPaidMemberPriceEnabled: product.isVip === 1,
        });
        unitPriceCents = memberPrice.unitPriceCents;
        priceType = memberPrice.priceType;
        memberUnitDiscountCents = memberPrice.discountCents;
      }

      if (itemSystemFormId > 0) {
        if (orderSystemFormId > 0 && orderSystemFormId !== itemSystemFormId) {
          throw new ValidateException("同一订单不能包含不同的自定义表单");
        }
        orderSystemFormId = itemSystemFormId;
      }

      totalNum += cart.cartNum;
      totalCents += unitPriceCents * cart.cartNum;
      rawTotalCents += rawUnitPriceCents * cart.cartNum;
      // Activity reductions are not membership benefits. Keep the admitted
      // membership calculator's unit saving as the quote and stored source.
      const lineMemberDiscount = memberUnitDiscountCents * cart.cartNum;
      memberDiscountCents += lineMemberDiscount;
      if (priceType === "level") levelDiscountCents += lineMemberDiscount;
      if (priceType === "member") paidMemberDiscountCents += lineMemberDiscount;
      supplierIds.add(product.type === 2 ? product.relationId : 0);
      orderItems.push({
        cart,
        presale,
        product,
        sku,
        activitySku,
        integralActivity,
        discountItem,
        rawUnitPriceCents,
        unitPriceCents,
        priceType,
        memberUnitDiscountCents,
        activityName,
        activityImage,
        activityFreight,
        activityPostage,
        activityTempId,
        activityGiveIntegral,
      });
    }
    assertProductPurchaseBatch(orderItems.map(item => ({ product: item.product, quantity: item.cart.cartNum })));
    const requiresSupplierAllocation = supplierIds.size > 1;
    const supplierId = requiresSupplierAllocation
      ? 0
      : supplierIds.values().next().value ?? 0;
    if ([1, 3].includes(type)) {
      const activityId = type === 1 ? (params.seckillId ?? 0) : pinkCombinationId;
      const purchaseRows = await c.db
        .select({ total: sql<number>`COALESCE(SUM(${storeOrder.totalNum}), 0)::int` })
        .from(storeOrder)
        .where(and(
          eq(storeOrder.uid, uid),
          eq(storeOrder.type, type),
          eq(storeOrder.activityId, activityId),
          inArray(storeOrder.pid, [0, -1]),
          or(
            eq(storeOrder.paid, 1),
            and(eq(storeOrder.paid, 0), eq(storeOrder.isDel, 0)),
          ),
        ));
      if ((purchaseRows[0]?.total ?? 0) + totalNum > legacyActivityTotalNum) {
        throw new ValidateException(`每人总共限购 ${legacyActivityTotalNum} 件`);
      }
    }
    const gainIntegral = ordinary && uid === 0 ? 0 : calculateProductIntegralSnapshot(
      orderItems.map(({ cart, product, activityGiveIntegral }) => ({
        giveIntegral: activityGiveIntegral ?? product.giveIntegral,
        quantity: cart.cartNum,
      })),
    );
    const totalCostCents = orderItems.reduce(
      (sum, { cart, sku, activitySku }) =>
        sum + decimalToCents(activitySku?.cost ?? sku.cost) * cart.cartNum,
      0,
    );
    const productTypes = new Set(orderItems.map(({ cart }) => cart.productType));
    if (productTypes.has(1) && productTypes.size > 1) {
      throw new ValidateException("卡密商品不能与其他类型商品同单购买");
    }
    if (productTypes.size > 1) {
      throw new ValidateException("不同履约类型商品不能同单购买");
    }
    const orderProductType = productTypes.size === 1 ? [...productTypes][0] : 0;
    if(cashier && (orderProductType!==4||type!==0||orderItems.length!==1))throw new ValidateException('客户收银仅接受一个真实普通次卡规格');
    if(ordinary&&(orderProductType!==0||type!==0||orderItems.length!==ordinary.cart_ids.length))throw new ValidateException('普通收银需要完整实体商品购物行');
    assertProductCheckoutShippingType(orderProductType, shippingType);
    let pickupPolicy = shippingType === 2 && !cashier && !ordinaryCounter
      ? await readCheckoutPickupPolicy(c.db, pickupStoreId, couponPreview) : null;
    if (type === 2 && shippingType === 2) await assertBargainPickupQuote(c, orderItems[0].product, pickupStoreId);
    const deliveryAddress = shippingType === 1 && ![1, 2, 3].includes(orderProductType)
      ? await resolveDeliveryAddress(c.db, { uid, addressId: params.addressId, addressAlias: params.addressAlias,
          manual: params.manualAddress, assisted: Boolean(assisted || ordinary), required: !options?.preview })
      : null;
    // Never mutate the caller's DTO. Saved-address fields, not client overrides,
    // are the shared source of pricing and the persisted delivery snapshot.
    if (shippingType === 1 && ![1, 2, 3].includes(orderProductType)) params = { ...params,
      realName: deliveryAddress?.fields.realName, userPhone: deliveryAddress?.fields.phone,
      province: deliveryAddress?.fields.province, cityId: deliveryAddress?.fields.cityId,
      userAddress: deliveryAddress ? deliveryAddressText(deliveryAddress.fields) : undefined };
    else params = { ...params, ...checkoutContact(params.realName, params.userPhone, shippingType === 2 && !options?.preview && (!ordinary || uid>0)),
      province: undefined, cityId: undefined, userAddress: undefined };
    const staffIds = new Set(
      orderItems.map(({ cart }) => cart.staffId).filter((staffId) => staffId > 0),
    );
    const orderStaffId = staffIds.size === 1 ? [...staffIds][0] : 0;
    const merIds = new Set(
      orderItems.map(({ product }) => product.merId).filter((merId) => merId > 0),
    );
    const orderMerId = merIds.size === 1 ? [...merIds][0] : 0;

    const firstOrderConfig: FirstOrderDiscountConfig = type === 0 && user
      ? pricingConfig.firstOrder!
      : { enabled: false, limitEnabled: true, limitDays: 0, payPercent: 100, limitCents: 0 };
    const preliminaryNow = Math.floor(Date.now() / 1000);
    const preliminaryUsableIntegral = user
      ? await usableIntegralPoints(c.db, uid, user.integral, preliminaryNow)
      : 0;
    const preliminaryFirstOrderEligible = user
      ? firstOrderAccountEligible(user, firstOrderConfig, preliminaryNow) &&
        !(await hasPaidNonNewcomerOrder(c.db, uid))
      : false;
    // A single authoritative quote is shared by carts, confirmation and creation.
    // Partial caps have distinct unit segments; only exact line totals enter finance.
    const promotionInput = {
      uid, firstOrderEligible: preliminaryFirstOrderEligible,
      lines: orderItems.map(item => ({ key: item.cart.id, productId: item.product.id,
        skuUnique: item.sku.unique.trimEnd(), quantity: item.cart.cartNum,
        rawUnitPriceCents: item.rawUnitPriceCents, memberUnitPriceCents: item.unitPriceCents })),
    };
    const promotionQuote: OrderPromotionQuote | null = type === 0
      ? await quoteOrderPromotions(c, { ...promotionInput, now: preliminaryNow }) : null;
    if (promotionQuote) {
      const byCart = new Map(promotionQuote.lines.map(line => [String(line.key), line]));
      memberDiscountCents = 0; levelDiscountCents = 0; paidMemberDiscountCents = 0;
      for (const item of orderItems) {
        item.promotion = byCart.get(String(item.cart.id))!;
        item.couponEligibleGrossCents = item.promotion.couponEligibleGrossCents;
        // Keep a display unit amount for legacy readers; every monetary consumer
        // below uses orderItemGrossCents instead of multiplying this projection.
        item.unitPriceCents = item.promotion.unitPriceCents ?? Math.floor(item.promotion.totalPriceCents / item.cart.cartNum);
        item.memberUnitDiscountCents = Math.floor(item.promotion.membershipSavingsCents / item.cart.cartNum);
        if (!item.promotion.membershipSavingsCents) item.priceType = '';
        memberDiscountCents += item.promotion.membershipSavingsCents;
        if (item.priceType === 'member') paidMemberDiscountCents += item.promotion.membershipSavingsCents;
        if (item.priceType === 'level') levelDiscountCents += item.promotion.membershipSavingsCents;
      }
      totalCents = promotionQuote.totalPriceCents;
    }
    let firstOrderPriceCents = preliminaryFirstOrderEligible
      ? calculateFirstOrderDiscountCents(totalCents, firstOrderConfig)
      : 0;

    // PHP 的首单优惠优先于且排斥优惠券/营销活动；营销订单会静默忽略普通优惠券。
    if (!user && Number(params.couponId ?? 0) > 0) {
      throw new ValidateException("游客订单不能使用用户优惠券");
    }
    let couponResolution = !user || preliminaryFirstOrderEligible || type !== 0
      ? { priceCents: 0, row: null, quoteFacts: null, template: null, lineEligibleCents: null }
      : await resolveOrderCoupon(c, uid, params.couponId, orderItems);
    let couponPriceCents = couponResolution.priceCents;
    let couponRow = couponResolution.row;

    const giftPricePromotions = [...new Map((promotionQuote?.lines ?? []).flatMap(line =>
      line.promotionAllocations.map(allocation => [allocation.rootId,
        { id: allocation.rootId, label_id: allocation.labelIds, name: allocation.name }] as const))).values()];
    const giftInputFor = (firstOrderEligible: boolean): OrderPromotionGiftQuoteInput => {
      const gross = orderItems.map(orderItemGrossCents);
      const couponEligible = couponResolution.lineEligibleCents ?? gross;
      const apportioned = fitCheckoutLineCapacities(
        allocateCheckoutLineUnits(couponPriceCents, couponEligible, 4), couponEligible);
      return { uid, firstOrderEligible, shippingType, pricePromotions: giftPricePromotions,
        lines: orderItems.map((item, index) => ({ key: item.cart.id, productId: item.product.id,
          skuUnique: item.sku.unique.trimEnd(), quantity: item.cart.cartNum,
          postPromotionGrossCents: gross[index], couponDiscountCents: apportioned[index] })) };
    };
    const giftInput = giftInputFor(preliminaryFirstOrderEligible);
    const giftQuote: OrderPromotionGiftQuote | null = type === 0
      ? await quoteOrderPromotionGifts(c, giftInput) : null;
    if (giftQuote) totalNum += giftQuote.totalGiftQuantity;

    // 3. 积分抵扣。PHP 的 useIntegral 是布尔开关，具体使用数量必须由
    // 账户余额、兑换比例与系统上限共同决定，客户端不能指定扣多少积分。
    const rawUseIntegral = params.useIntegral ?? false;
    if (
      typeof rawUseIntegral !== "boolean" &&
      (!Number.isSafeInteger(rawUseIntegral) || rawUseIntegral < 0)
    ) {
      throw new ValidateException("积分抵扣开关无效");
    }
    const wantsIntegral = rawUseIntegral === true || (
      typeof rawUseIntegral === "number" && rawUseIntegral > 0
    );
    // Confirmed full-payment presale policy: use the same quote, locked balance
    // recalculation and atomic points ledger as ordinary orders; not type-4 redemption.
    const supportsIntegralDeduction = type === 0 || type === 6;
    if (type === 4 && wantsIntegral) {
      throw new ValidateException("积分商品不能叠加普通订单积分抵扣");
    }
    if (type === 4 && (!user || user.integral < requiredIntegral)) {
      throw new ValidateException(`积分不足, 需要 ${requiredIntegral} 积分`);
    }
    let integralQuote = calculateIntegralDeduction({
      requested: wantsIntegral && supportsIntegralDeduction,
      enabled: pricingConfig.integralEnabled,
      usablePoints: preliminaryUsableIntegral,
      payableCents: Math.max(0, totalCents - couponPriceCents - firstOrderPriceCents),
      ratio: pricingConfig.integralRatio,
      maxType: pricingConfig.integralMaxType,
      maxNum: pricingConfig.integralMaxNum,
      maxRate: pricingConfig.integralMaxRate,
    });
    let deductionCents = integralQuote.deductionCents;
    let usedIntegralPoints = integralQuote.usedPoints;
    let surplusIntegralPoints = integralQuote.surplusPoints;

    // 4. 运费计算: 原始运费、满额/线下包邮和 SVIP 运费权益分层保存。
    let totalPostageCents = 0;
    let rawLinePostageCents = orderItems.map(() => 0);
    let postageCents = 0;
    let postageDiscountCents = 0;
    let memberPostageDiscountCents = 0;
    let isStoreFreePostage = false;
    const postageExempt = orderItems.every(({ product }) => [1, 2, 3].includes(product.productType));
    const hasDeliveryAddress = Boolean(
      (params.cityId ?? 0) > 0 || params.province?.trim() || params.userAddress?.trim(),
    );
    isStoreFreePostage = shippingType === 1 && pricingConfig.wholeFreeShipping
      && totalCents >= pricingConfig.storeFreePostageCents;
    let shippingSnapshot: ShippingTemplateSnapshot | null = null;
    const shippingBindings = orderItems.map(({ product, integralActivity, activityTempId, activityFreight }) => ({
      tempId: activityTempId ?? integralActivity?.tempId ?? product.tempId,
      freight: activityFreight ?? integralActivity?.freight ?? product.freight,
      ownerType: product.type, relationId: product.relationId,
    }));
    const templateIds = shippingTemplateIds(shippingBindings);
    if (
      shippingType === 1 && hasDeliveryAddress && !postageExempt
    ) {
      shippingSnapshot = templateIds.length ? await readShippingTemplateSnapshot(c.db, templateIds, params.cityId)
        : { templates: [], regions: [], free: [], noDelivery: [], cityPath: null };
      assertShippingTemplateBindings(shippingSnapshot, shippingBindings);
      try {
        const regionIds = expandShippingRegionIds(params.cityId, shippingSnapshot?.cityPath ?? undefined);
        const postageBreakdown = calculateOrderPostageBreakdown(
          orderItems.map(({
            cart, product, sku, integralActivity, unitPriceCents, promotion,
            activityFreight, activityPostage, activityTempId,
          }) => ({
            freight: activityFreight ?? integralActivity?.freight ?? product.freight,
            postage: activityPostage ?? integralActivity?.postage ?? product.postage,
            tempId: activityTempId ?? integralActivity?.tempId ?? product.tempId,
            quantity: cart.cartNum,
            unitPrice: (unitPriceCents / 100).toFixed(2),
            subtotalCents: promotion?.totalPriceCents,
            weight: sku.weight,
            volume: sku.volume,
          })),
          shippingSnapshot?.templates ?? [],
          shippingSnapshot?.regions ?? [],
          { cityId: params.cityId, province: params.province, regionIds },
          shippingSnapshot?.free ?? [],
          shippingSnapshot?.noDelivery ?? [],
          { waivePostage: isStoreFreePostage || (type === 5 && discountPackage?.discount.freeShipping === 1) },
        );
        totalPostageCents = postageBreakdown.totalCents;
        rawLinePostageCents = postageBreakdown.lineCents;
      } catch (error) {
        if (error instanceof ShippingConfigurationError) {
          throw new ValidateException(error.message);
        }
        throw error;
      }
    }
    postageCents = totalPostageCents;
    const payType = String(params.payType ?? "").trim().toLowerCase();
    if (payType === "offline" && pricingConfig.offlinePostage) {
      postageCents = 0;
    } else if (postageCents > 0 && activePaidMember) {
      const percent = pricingConfig.expressDiscountPercent;
      if (percent > 0 && percent < 100) {
        postageCents = Math.floor(postageCents * percent / 100);
        memberPostageDiscountCents = totalPostageCents - postageCents;
      }
    }
    postageDiscountCents = Math.max(0, totalPostageCents - postageCents);
    let payCents = Math.max(
      0,
      totalCents - couponPriceCents - firstOrderPriceCents - deductionCents + postageCents,
    );
    let actualProductCents = Math.max(0, payCents - postageCents);
    // A form ID alone does not bind an assisted quote to the fields the staff
    // actually saw. Keep the parsed, bounded definition in the confirmation
    // projection; the receipt stores only the outer SHA-256 fingerprint.
    let assistedFormConfirmation: Awaited<ReturnType<typeof loadActiveOrderSystemForm>> | null = null;
    // Re-evaluated after final first-order/integral admission inside the transaction.
    // Mutable inventory and address-default metadata are deliberately not quote facts.
    const invoiceSelection = await captureCheckoutInvoice(c.db, uid, params);
    if (invoiceSelection && payCents <= 0) throw new ValidateException('实付金额为0，不能申请发票');
    let bindInvoiceToQuote = true;
    const confirmationFingerprint = () => checkoutFingerprint({
      ...(invoiceSelection && bindInvoiceToQuote ? { invoiceSelection } : {}),
      version: 1, uid, adminId: assisted?.adminId ?? 0, touristUid: assisted?.touristUid ?? '',
      ...(cashier?{customerCashier:{creatorUid:cashier.actor.uid,serviceId:cashier.service_id,scopeKey:cashier.scope_key,
        requestKey:cashier.request_key,requestHash:cashier.request_hash,touristUid:cashier.tourist_key,mode:'second-card-counter-v1'}}:{}),
      ...(ordinary?{customerOrdinaryCashier:{creatorUid:ordinary.actor.uid,serviceId:ordinary.service_id,scopeKey:ordinary.intent.scope_key,
        requestKey:ordinary.request_key,requestHash:ordinary.request_hash,draftKey:ordinary.intent.draft_key,draftHash:ordinary.intent.draft_hash,
        touristUid:ordinary.intent.tourist_key,mode:'ordinary-products-v1'}}:{}),
      type, shippingType, pickupStoreId, pickupPolicy, offlinePricing: payType === 'offline',
      couponId: params.couponId ?? 0, wantsIntegral, pinkId: params.pinkId ?? 0,
      bargainActivityId, bargainParticipantId, bargainParticipantQuote, pinkCombinationId,
      bargainConfirmationRules, discountRules: discountPackage?.confirmationRules ?? null,
      couponRules: couponResolution.quoteFacts,
      seckillConfirmationSchedule,
      seckillRules: seckillPricingSnapshot ? { onceNum: seckillPricingSnapshot.onceNum, num: seckillPricingSnapshot.num,
        giveIntegral: seckillPricingSnapshot.giveIntegral, systemFormId: seckillPricingSnapshot.systemFormId,
        deliveryType: seckillPricingSnapshot.deliveryType, isSupportRefund: seckillPricingSnapshot.isSupportRefund } : null,
      combinationConfirmationRules, newcomerConfig, orderSystemFormId,
      ...(assisted ? { assistedForm: assistedFormConfirmation } : {}),
      ...(cashier ? { cashierForm: assistedFormConfirmation } : {}),
      ...(ordinary ? { ordinaryCashierForm: assistedFormConfirmation } : {}),
      integralActivityId, discountActivityId, newcomerActivityId, newcomerActivitySkuId,
      address: deliveryAddress ? { id: deliveryAddress.saved?.id ?? 0, fields: deliveryAddress.fields, regions: deliveryAddress.regions } : null,
      shippingSnapshot, pricingConfig, firstOrderConfig, levelDiscountPercent, activePaidMember, membershipSnapshot,
      // Contacts for pickup are intentionally editable independently of pricing. The selected store is bound.
      items: orderItems.map(item => ({ cartId: item.cart.id, quantity: item.cart.cartNum,
        isNew: item.cart.isNew, productId: item.product.id, productType: item.product.productType,
        ownerType: item.product.type, relationId: item.product.relationId, activityId: item.cart.activityId,
        isSupportRefund: item.product.isSupportRefund,
        purchaseLimits: productPurchaseLimits(item.product),
        // Preserve historical non-member-only confirmation hashes while
        // invalidating stale quotes when the restriction changes either way.
        ...(type !== 6 && item.product.isVipProduct === 1 ? { paidMemberOnly: true } : {}),
        ...(item.presale ? { presale: item.presale } : {}),
        integralRules: item.integralActivity ? { onceNum: item.integralActivity.onceNum, num: item.integralActivity.num,
          deliveryType: item.integralActivity.deliveryType, systemFormId: item.integralActivity.systemFormId } : null,
        skuId: item.sku.id, unique: item.sku.unique, suk: item.sku.suk, activitySkuId: item.activitySku?.id ?? 0,
        ...(item.cart.productType === 4 ? { secondCardUnitEntitlements: Math.max(item.sku.writeTimes, 1) } : {}),
        ...(!cashier && item.cart.productType === 4 ? { secondCardValidity: { mode: item.sku.writeValid, days: item.sku.writeDays,
          startsAt: item.sku.writeStart, endsAt: item.sku.writeEnd } } : {}),
        ...(cashier ? { cashierSecondCardValidity: { mode: item.sku.writeValid, days: item.sku.writeDays,
          startsAt: item.sku.writeStart, endsAt: item.sku.writeEnd } } : {}),
        weight: item.sku.weight, volume: item.sku.volume, rawUnitPriceCents: item.rawUnitPriceCents,
        unitPriceCents: item.unitPriceCents, priceType: item.priceType,
        promotion: item.promotion ?? null,
        memberPriceRules: considersPaidMemberPrice && item.cart.activityId === 0 && item.rawUnitPriceCents > 0
          ? { isVip: item.product.isVip, vipPrice: item.product.isVip === 1 ? item.sku.vipPrice : null } : null,
        giveIntegral: item.activityGiveIntegral ?? item.product.giveIntegral,
        freight: item.activityFreight ?? item.integralActivity?.freight ?? item.product.freight,
        postage: item.activityPostage ?? item.integralActivity?.postage ?? item.product.postage,
        tempId: item.activityTempId ?? item.integralActivity?.tempId ?? item.product.tempId,
      })).sort((a, b) => a.cartId - b.cartId),
      rawTotalCents, totalCents, payCents, totalPostageCents, postageCents, postageDiscountCents,
      couponPriceCents, firstOrderPriceCents, deductionCents, usedIntegralPoints, requiredIntegral,
      memberDiscountCents, levelDiscountCents, paidMemberDiscountCents,
      promotionFingerprint: promotionQuote?.materialsFingerprint ?? null,
      promotionGiftFingerprint: giftQuote?.materialsFingerprint ?? null,
      totalNum, isStoreFreePostage, gainIntegral,
    });
    if (options?.preview) {
      if ((assisted || cashier || ordinary) && orderSystemFormId > 0) {
        assistedFormConfirmation = await loadActiveOrderSystemForm(c.db, orderSystemFormId);
      }
      return {
        confirmationFingerprint: await confirmationFingerprint(),
        ...(invoiceSelection ? { invoiceSelection: { id: invoiceSelection.id, revision: invoiceSelection.revision } } : {}),
        deliveryAddress: deliveryAddress?.saved ?? null,
        deliveryAddressFields: deliveryAddress?.fields ?? null,
        integralPolicy: { enabled: Boolean(user) && supportsIntegralDeduction && pricingConfig.integralEnabled,
          ratio: pricingConfig.integralRatio },
        systemFormId: orderSystemFormId,
        ...((cashier||ordinary)?{systemForm:assistedFormConfirmation}:{}),
        ...(cashier?{card:{product_id:orderItems[0].product.id,sku_unique:orderItems[0].sku.unique,
          quantity:orderItems[0].cart.cartNum,unit_write_times:orderItems[0].sku.writeTimes,
          total_write_times:orderItems[0].sku.writeTimes*orderItems[0].cart.cartNum,
          write_valid:orderItems[0].sku.writeValid as 1|2|3,write_days:orderItems[0].sku.writeDays,
          write_start:orderItems[0].sku.writeStart,write_end:orderItems[0].sku.writeEnd}}:{}),
        ...(options.couponQuery ? { couponPage: !user || preliminaryFirstOrderEligible || type !== 0
          ? { list: [], nextCursor: null }
          : await eligibleOrderCoupons(c, uid, orderItems, options.couponQuery) } : {}),
        rawTotalCents,
        totalCents,
        payCents,
        totalPostageCents,
        payPostageCents: postageCents,
        postageDiscountCents,
        couponPriceCents,
        firstOrderPriceCents,
        deductionCents,
        usedIntegralPoints,
        requiredIntegralPoints: requiredIntegral,
        surplusIntegralPoints,
        memberDiscountCents,
        levelDiscountCents,
        paidMemberDiscountCents,
        promotionSavingsCents: promotionQuote?.totalSavingsCents ?? 0,
        giveIntegral: giftQuote?.totalIntegral ?? 0,
        ...(ordinary?{productIntegral:gainIntegral}:{}),
        giveCoupon: giftQuote?.couponIssueIds ?? [],
        giveCouponInfo: giftQuote?.intent?.promotions.flatMap(campaign => campaign.coupons.map(coupon => ({
          id: coupon.issue_id, title: coupon.title, price: coupon.price, minPrice: coupon.min_price,
        }))) ?? [],
        promotionsDetail: giftQuote?.intent?.promotions.map(campaign => ({ id: campaign.id,
          tierId: campaign.tier_id, name: campaign.name, threshold: campaign.threshold,
          repetitions: campaign.repetitions,...(ordinary?{thresholdType:campaign.threshold_type}:{}) })) ?? [],
        giveCartInfo: giftQuote?.intent?.promotions.flatMap(campaign => campaign.products.map(product => ({
          cartId: product.cart_id, productId: product.product_id, skuUnique: product.unique,
          quantity: product.quantity, promotionId: campaign.id,
        }))) ?? [],
        storeFreePostageCents: pricingConfig.storeFreePostageCents,
        isStoreFreePostage,
        totalNum,
        items: orderItems.map(item => ({
          cartId: item.cart.id,
          rawUnitPriceCents: item.rawUnitPriceCents,
          unitPriceCents: item.unitPriceCents,
          discountCents: item.memberUnitDiscountCents,
          priceType: item.promotion?.promotionIds.length ? 'promotions' : item.priceType,
          totalPriceCents: orderItemGrossCents(item),
          promotion: item.promotion ?? null,
        })),
      };
    }

    if(cashier&&!cashier.confirmation)throw new OrderQuoteReconfirmRequired(key);
    if(ordinary&&!ordinary.confirmation)throw new OrderQuoteReconfirmRequired(key);
    const confirmation = ordinary ? ordinary.confirmation! : cashier ? cashier.confirmation! : runtime.requireConfirmation || params.quoteToken !== undefined
      ? await readCheckoutConfirmation(runtime.CONFIG_KV, { uid, key, adminId: assisted?.adminId, touristUid: assisted?.touristUid }, params.quoteToken)
      : null;
    if (confirmation) {
      const expected = confirmation.invoiceSelection;
      if (expected && (!invoiceSelection || invoiceSelection.id !== expected.id || invoiceSelection.revision !== expected.revision)) throw new OrderQuoteReconfirmRequired(key);
      // PHP's old checkout posts invoice_id only at the final create call. A
      // receipt with no invoice binding preserves that late selection; its
      // template is still captured now and locked/rechecked before the INSERT.
      // Versioned clients and any invoice-bearing quote retain full binding.
      bindInvoiceToQuote = !!expected || params.invoiceRevision !== undefined || params.invoiceRevisionAlias !== undefined;
    }
    if (confirmation && (assisted || cashier || ordinary) && orderSystemFormId > 0) {
      assistedFormConfirmation = await loadActiveOrderSystemForm(c.db, orderSystemFormId);
    }
    if (confirmation) assertCheckoutConfirmation(confirmation, await confirmationFingerprint(), key);

    // 5. 订单号只在真实创建时生成；只读报价不会消耗 Sequence DO 编号。
    const orderId = (await runtime.nextOrderId()).trim();
    if (!orderId) throw new Error("订单号生成失败");
    let brokerage = user
      ? await buildOrderBrokerageSnapshot(c, runtime, {
          orderType: type,
          buyer: user,
          actualProductCents,
          items: orderItems.map(item => ({
            grossCents: orderItemGrossCents(item),
            costCents: decimalToCents(item.sku.cost) * item.cart.cartNum,
            quantity: item.cart.cartNum,
            specified: item.product.isSub === 1,
            specifiedOneCents: decimalToCents(item.sku.brokerage),
            specifiedTwoCents: decimalToCents(item.sku.brokerageTwo),
          })),
        })
      : {
          authority: null,
          lineAmounts: orderItems.map(() => ({ oneCents: 0, twoCents: 0, staffCents: 0, agentCents: 0, divisionCents: 0 })),
          itemRuleUsage: null,
          spreadUid: 0,
          spreadTwoUid: 0,
          oneBrokerageCents: 0,
          twoBrokerageCents: 0,
          divisionId: 0,
          divisionBrokerageCents: 0,
          divisionAgentId: 0,
          divisionAgentBrokerageCents: 0,
          divisionStaffId: 0,
          divisionStaffBrokerageCents: 0,
        };

    // 4b. 拼团: 开团/参团团信息 (事务内处理人数, 这里预取组合 ID)
    if (type === 3) {
      if (!pinkCombinationId) throw new ValidateException("缺少拼团活动信息");
    }

    // 5. 事务 (ACID): 订单 + 库存 + 快照 + 积分
    const orderRow = await withTx(c, async (tx) => {
      if(cashier){await lockCashierOperationRequest(tx,cashier.actor.uid,cashier.request_key);
        await assertCashierNotAbandoned(tx,cashier.actor.uid,cashier.request_key,'creation',cashier.request_hash);}
      if(ordinary)await lockOrdinaryCashierRequest(tx,ordinary.actor.uid,ordinary.request_key,ordinary.intent.draft_key);
      // Bound values come from activity rows locked/compared below. Their terms stay
      // stable, but time must be evaluated again after every possible business wait.
      let finalActivityWindow: SQL | undefined;
      if (shippingSnapshot || deliveryAddress || type === 6) await boundShippingTemplateTransaction(tx);
      if (type === 2 && shippingType === 2) await boundBargainPickupTransaction(tx);
      // 同一用户/幂等键必须在事务内串行化并复查。仅依赖唯一索引会把
      // 并发重试暴露为数据库异常，而不是返回第一次创建的订单。
      await tx.execute(sql`
        SELECT pg_advisory_xact_lock(
          hashtextextended(${`cinashop:create-order:${uid}:${key}`}, 0::bigint)
        )
      `);
      const concurrentExistingRows = await tx
        .select()
        .from(storeOrder)
        .where(and(eq(storeOrder.uid, uid), eq(storeOrder.unique, key)))
        .limit(1);
      if (concurrentExistingRows[0]) await assertExistingScope(concurrentExistingRows[0],tx);
      if (concurrentExistingRows[0]) return concurrentExistingRows[0];
      if (type === 4) await lockIntegralPurchaseScope(tx, uid, integralActivityId);
      if(cashier)await authorizeCashierSecondCardCreation(tx,runtime.cashierSecondCardCreation!);
      if(ordinary)await authorizeCashierOrdinaryCreation(tx,runtime.cashierOrdinaryCreation!);

      if (promotionQuote) {
        try {
          await lockAndRequoteOrderPromotions(createContainerFromDb(tx), promotionInput,
            promotionQuote.materialsFingerprint, giftQuote ?? undefined);
          if (giftQuote) await requoteLockedOrderPromotionGifts(createContainerFromDb(tx),
            giftInput, giftQuote.materialsFingerprint);
        } catch (error) {
          if (error instanceof HttpApiException && error.httpStatus === 409) throw new OrderQuoteReconfirmRequired(key);
          throw error;
        }
      }

      if (type === 7) {
        // Admin replaces newcomer configuration and activity SKUs under this
        // same lock. Acquire it before business row locks, then bypass KV and
        // hold the config decision until commit. A stale quote must reconfirm.
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('admin-newcomer-register-config'))`);
        const currentConfig = await loadNewcomerEligibilityConfigFromDb(createContainerFromDb(tx));
        if (!currentConfig.enabled || !currentConfig.priceEnabled) {
          if (confirmation) throw new OrderQuoteReconfirmRequired(key);
          throw new ValidateException("新人专享活动未开启");
        }
        if (!newcomerConfig ||
          currentConfig.enabled !== newcomerConfig.enabled ||
          currentConfig.priceEnabled !== newcomerConfig.priceEnabled ||
          currentConfig.limitEnabled !== newcomerConfig.limitEnabled ||
          currentConfig.limitDays !== newcomerConfig.limitDays) {
          if (confirmation) throw new OrderQuoteReconfirmRequired(key);
          throw new ValidateException("新人专享规则已变化，请重新确认订单");
        }
        newcomerConfig = currentConfig;
      }

      // Before cart claims as well as SKU/group writes: cancellation restores
      // carts and refunds can relink pending orders under this same boundary.
      if (type === 3) await lockPinkInventory(tx, pinkCombinationId);
      if (type === 2) {
        await lockBargainInventory(tx, bargainActivityId);
        await assertBargainShippingQuote(tx, bargainActivityId, bargainShippingQuote, orderProductType, shippingType);
        if (shippingType === 2) await assertBargainPickup(tx, orderItems[0].product, pickupStoreId, true);
      }

      // Lock parent -> child -> sorted slots before the other business locks. Time is rechecked
      // at inventory admission; the initial preview cannot authorize a later expired purchase.
      const seckillSchedule = type === 1 ? await loadSeckillSchedule(tx, params.seckillId!, true) : null;
      if (seckillSchedule) {
        assertSeckillSchedule(seckillSchedule);
        if (seckillSchedule.child.productId !== orderItems[0]?.product.id) throw new ValidateException("秒杀商品已变化");
        // Compare the projection of the parent/child/slot rows already locked here.
        // Current eligibility alone does not authorize a different confirmed schedule.
        if (confirmation && await checkoutFingerprint(seckillSchedule) !== await checkoutFingerprint(seckillConfirmationSchedule)) {
          throw new OrderQuoteReconfirmRequired(key);
        }
        const quotedSku = orderItems[0]?.activitySku;
        if (!quotedSku) throw new ValidateException("秒杀规格信息无效");
        // A legacy admin/import can insert another active row with the same suk
        // while the buyer waits for the parent. The old row's inventory CAS
        // cannot detect that new identity, so recheck the complete match set.
        const currentSkus = await tx.select({ id: storeProductAttrValue.id }).from(storeProductAttrValue)
          .where(and(eq(storeProductAttrValue.productId, params.seckillId!), eq(storeProductAttrValue.type, 1),
            eq(storeProductAttrValue.suk, quotedSku.suk), eq(storeProductAttrValue.isRetired, 0)))
          .orderBy(asc(storeProductAttrValue.id)).limit(2);
        if (currentSkus.length !== 1 || currentSkus[0].id !== quotedSku.id) {
          throw new ValidateException("秒杀规格身份已变化，请刷新后重试");
        }
      }
      const now = Math.floor(Date.now() / 1000);
      if (user && (preliminaryFirstOrderEligible || (wantsIntegral && pricingConfig.integralEnabled && supportsIntegralDeduction))) {
        // 不同幂等键也必须按用户串行化首单资格。资格、订单和消费标记同事务提交，
        // 因此库存/快照等后续步骤失败时不会永久吃掉首单优惠。
        const lockedUsers = await tx
          .select()
          .from(userTable)
          .where(and(eq(userTable.uid, uid), eq(userTable.isDel, 0)))
          .limit(1)
          .for("update");
        const lockedUser = lockedUsers[0];
        if (!lockedUser) throw new NotFoundException("用户不存在");
        const finalFirstOrderEligible = preliminaryFirstOrderEligible &&
          firstOrderAccountEligible(lockedUser, firstOrderConfig, now) &&
          !(await hasPaidNonNewcomerOrder(tx, uid));

        if (preliminaryFirstOrderEligible && !finalFirstOrderEligible) {
          // A lost first-order right may admit a different marketing quote.
          // Require a fresh confirmation rather than silently buying on new terms.
          if (promotionQuote && (await quoteOrderPromotions(createContainerFromDb(tx), {
            ...promotionInput, firstOrderEligible: false,
          })).totalSavingsCents > 0) throw new OrderQuoteReconfirmRequired(key);
          couponResolution = await resolveOrderCoupon(
            createContainerFromDb(tx),
            uid,
            params.couponId,
            orderItems,
          );
          couponPriceCents = couponResolution.priceCents;
          couponRow = couponResolution.row;
          firstOrderPriceCents = 0;
          if (giftQuote) {
            const finalGiftQuote = await quoteOrderPromotionGifts(createContainerFromDb(tx), giftInputFor(false));
            const hasNoGiftEffects = (quote: OrderPromotionGiftQuote) => quote.intent === null
              && quote.totalGiftQuantity === 0 && quote.totalIntegral === 0
              && quote.auxiliaryIds.length === 0 && quote.giftProductIds.length === 0
              && quote.couponIssueIds.length === 0;
            const effectFreeLegacyQualificationFlip = !confirmation
              && hasNoGiftEffects(giftQuote) && hasNoGiftEffects(finalGiftQuote);
            if (finalGiftQuote.materialsFingerprint !== giftQuote.materialsFingerprint
              && !effectFreeLegacyQualificationFlip) throw new OrderQuoteReconfirmRequired(key);
          }
        }
        const lockedUsableIntegral = await usableIntegralPoints(
          tx,
          uid,
          lockedUser.integral,
          now,
        );
        integralQuote = calculateIntegralDeduction({
          requested: wantsIntegral && supportsIntegralDeduction,
          enabled: pricingConfig.integralEnabled,
          usablePoints: lockedUsableIntegral,
          payableCents: Math.max(0, totalCents - couponPriceCents - firstOrderPriceCents),
          ratio: pricingConfig.integralRatio,
          maxType: pricingConfig.integralMaxType,
          maxNum: pricingConfig.integralMaxNum,
          maxRate: pricingConfig.integralMaxRate,
        });
        deductionCents = integralQuote.deductionCents;
        usedIntegralPoints = integralQuote.usedPoints;
        surplusIntegralPoints = integralQuote.surplusPoints;
        payCents = Math.max(
          0,
          totalCents - couponPriceCents - firstOrderPriceCents - deductionCents + postageCents,
        );
        actualProductCents = Math.max(0, payCents - postageCents);
        brokerage = await buildOrderBrokerageSnapshot(createContainerFromDb(tx), runtime, {
          orderType: type,
          buyer: lockedUser,
          actualProductCents,
          items: orderItems.map(item => ({
            grossCents: orderItemGrossCents(item),
            costCents: decimalToCents(item.sku.cost) * item.cart.cartNum,
            quantity: item.cart.cartNum,
            specified: item.product.isSub === 1,
            specifiedOneCents: decimalToCents(item.sku.brokerage),
            specifiedTwoCents: decimalToCents(item.sku.brokerageTwo),
          })),
        });
        if (finalFirstOrderEligible && firstOrderPriceCents > 0) {
          const consumed = await tx
            .update(userTable)
            .set({ isFirstOrder: 1 })
            .where(and(eq(userTable.uid, uid), eq(userTable.isFirstOrder, 0)))
            .returning({ uid: userTable.uid });
          if (!consumed.length) throw new ValidateException("首单优惠资格已被使用");
        }
      }
      let verifyCode = "";
      if (shippingType === 2) {
        if(!cashier&&!ordinaryCounter)await lockCheckoutPickupStore(tx, pickupStoreId);
        verifyCode = await generatePickupVerifyCode(tx);
      }
      if (confirmation && (assisted || cashier || ordinary) && orderSystemFormId > 0) {
        // The early read is only a fast rejection. This NOWAIT row lock is the
        // decisive check: form management cannot edit between validation and
        // commit, and changed fields demand a fresh quote before answers are
        // interpreted against the new template.
        assistedFormConfirmation = await loadActiveOrderSystemForm(tx, orderSystemFormId, true);
        assertCheckoutConfirmation(confirmation, await confirmationFingerprint(), key);
      }
      const preparedSystemForm = ordinary ? await loadOrdinaryCashierFormSubmission(tx,ordinary,orderSystemFormId,params.customForm)
        : cashier ? await loadCashierFormSubmission(tx,cashier,orderSystemFormId,params.customForm) : await loadOrderSystemFormSubmission(
        tx,
        orderSystemFormId,
        params.customForm,
        uid,
        params.assisted ? { ...params.assisted, key: params.key } : undefined,
      );

      // PHP 在订单创建事件中立即消耗新人资格（不是支付后）。这里先锁用户，
      // 再复查历史已付订单并原子置为已使用，阻断不同购物车的并发双下单。
      if (type === 7) {
        if (!newcomerConfig?.enabled || !newcomerConfig.priceEnabled) {
          throw new ValidateException("新人专享活动未开启");
        }
        const newcomerUsers = await tx
          .select({
            uid: userTable.uid,
            addTime: userTable.addTime,
            isNewcomer: userTable.isNewcomer,
          })
          .from(userTable)
          .where(and(eq(userTable.uid, uid), eq(userTable.isDel, 0), isNull(userTable.deleteTime)))
          .limit(1)
          .for("update");
        const newcomerUser = newcomerUsers[0];
        if (!newcomerUser || newcomerUser.isNewcomer !== 0) {
          throw new ValidateException("您已无法享受新人专享价");
        }
        if (
          newcomerConfig.limitEnabled &&
          newcomerConfig.limitDays > 0 &&
          newcomerUser.addTime + newcomerConfig.limitDays * 86_400 < now
        ) {
          throw new ValidateException("新人专享资格已过期");
        }
        const previousPaid = await tx
          .select({ id: storeOrder.id })
          .from(storeOrder)
          .where(and(eq(storeOrder.uid, uid), eq(storeOrder.type, 7), eq(storeOrder.paid, 1)))
          .limit(1);
        if (previousPaid.length) throw new ValidateException("您已无法享受新人专享价");

        const lockedNewcomer = await tx
          .select({ id: storeNewcomer.id, productId: storeNewcomer.productId })
          .from(storeNewcomer)
          .where(
            and(
              eq(storeNewcomer.id, newcomerActivityId),
              eq(storeNewcomer.isDel, 0),
            ),
          )
          .limit(1)
          .for("update");
        if (!lockedNewcomer[0] || lockedNewcomer[0].productId !== orderItems[0]?.product.id) {
          throw new ValidateException("新人专享商品已下架或删除");
        }
        const lockedActivitySkus = await tx
          .select({ id: storeProductAttrValue.id, price: storeProductAttrValue.price,
            cost: storeProductAttrValue.cost, settlePrice: storeProductAttrValue.settlePrice,
            unique: storeProductAttrValue.unique })
          .from(storeProductAttrValue)
          .where(
            and(
              eq(storeProductAttrValue.productId, newcomerActivityId),
              eq(storeProductAttrValue.type, 7),
              eq(storeProductAttrValue.suk, orderItems[0]?.sku.suk ?? ""),
              eq(storeProductAttrValue.isRetired, 0),
            ),
          )
          .orderBy(asc(storeProductAttrValue.id))
          .limit(2)
          .for("update");
        const lockedActivitySku = lockedActivitySkus.length === 1 ? lockedActivitySkus[0] : null;
        if (
          !lockedActivitySku || lockedActivitySku.id !== newcomerActivitySkuId ||
          lockedActivitySku.unique !== orderItems[0]?.activitySku?.unique ||
          Math.round(Number(lockedActivitySku.price) * 100) !== orderItems[0]?.unitPriceCents ||
          lockedActivitySku.cost !== orderItems[0]?.activitySku?.cost ||
          lockedActivitySku.settlePrice !== orderItems[0]?.activitySku?.settlePrice
        ) {
          if (confirmation) throw new OrderQuoteReconfirmRequired(key);
          throw new ValidateException("新人专享价格或结算信息已变化，请刷新后重试");
        }
        const consumed = await tx
          .update(userTable)
          .set({ isNewcomer: 1 })
          .where(and(eq(userTable.uid, uid), eq(userTable.isNewcomer, 0)))
          .returning({ uid: userTable.uid });
        if (!consumed.length) throw new ValidateException("新人专享资格已被使用");
      }

      if (type === 5) {
        if (!discountPackage || !discountActivityId) {
          throw new ValidateException("套餐信息无效");
        }
        const lockedPackage = await resolveDiscountPackageSelection(createContainerFromDb(tx), {
          discountId: discountActivityId,
          selections: carts.map((cart) => ({
            productId: cart.productId,
            unique: cart.productAttrUnique,
          })),
          uniqueKind: "base",
          lockRows: true,
          now,
        });
        // Reuse the explicit quote projection, including unselected member rules.
        // Keep the original parent/entry/product/SKU lock ordering unchanged.
        if (confirmation && await checkoutFingerprint(lockedPackage.confirmationRules)
          !== await checkoutFingerprint(discountPackage.confirmationRules)) {
          throw new OrderQuoteReconfirmRequired(key);
        }
        finalActivityWindow = and(
          lockedPackage.discount.startTime > 0
            ? sql`clock_timestamp() >= to_timestamp(${lockedPackage.discount.startTime})` : undefined,
          // Legacy integer-second stopTime includes its entire last second.
          lockedPackage.discount.stopTime > 0
            ? sql`clock_timestamp() < to_timestamp(${lockedPackage.discount.stopTime + 1})` : undefined,
        );
        if (
          lockedPackage.discount.type !== discountPackage.discount.type ||
          lockedPackage.discount.freeShipping !== discountPackage.discount.freeShipping ||
          lockedPackage.discount.isSupportRefund !== discountPackage.discount.isSupportRefund
        ) {
          throw new ValidateException("套餐规则已变化，请刷新后重试");
        }
        const lockedByCart = new Map(
          lockedPackage.items.map((item) => [
            `${item.product.id}:${item.baseSku.unique}`,
            item,
          ]),
        );
        for (const item of orderItems) {
          const lockedItem = lockedByCart.get(
            `${item.product.id}:${item.sku.unique}`,
          );
          if (
            !lockedItem || lockedItem.baseSku.id !== item.sku.id ||
            lockedItem.packageSku.id !== item.discountItem?.packageSku.id ||
            lockedItem.priceCents !== item.unitPriceCents
          ) {
            throw new ValidateException("套餐价格或规格已变化，请刷新后重试");
          }
          // Internal ledger facts are refreshed for each create request, not part
          // of the customer's quote. Compare the already locked package SKU.
          if (lockedItem.packageSku.cost !== item.activitySku?.cost ||
            lockedItem.packageSku.settlePrice !== item.activitySku?.settlePrice) {
            throw new ValidateException("套餐结算信息已变化，请刷新后重试");
          }
        }
        if (lockedPackage.discount.isLimit === 1) {
          const reserved = await tx
            .update(storeDiscounts)
            .set({ limitNum: sql`limit_num - 1` })
            .where(
              and(
                eq(storeDiscounts.id, discountActivityId),
                eq(storeDiscounts.status, 1),
                eq(storeDiscounts.isDel, 0),
                eq(storeDiscounts.isLimit, 1),
                sql`limit_num > 0`,
              ),
            )
            .returning({ id: storeDiscounts.id });
          if (!reserved.length) throw new ValidateException("套餐已售罄");
        }
      }

      // 同一批购物车只能被一个事务认领，不同 key 的并发请求也无法重复扣库存。
      const claimedCarts = await tx
        .update(storeCart)
        .set({ isPay: 1 })
        .where(
          and(
            inArray(storeCart.id, cartIds),
            eq(storeCart.uid, uid),
            eq(storeCart.staffId, ordinary?.actor.uid ?? cashier?.actor.uid ?? assisted?.adminId ?? 0),
            eq(storeCart.touristUid, ordinary?.intent.tourist_key ?? cashier?.tourist_key ?? (assisted && uid === 0 ? assisted.touristUid : "")),
            eq(storeCart.isPay, 0),
            eq(storeCart.isDel, 0),
            eq(storeCart.status, 1),
            // Single-cart activities recheck the quote in the write itself,
            // including after PostgreSQL waits for a concurrent cart editor.
            shippingSnapshot ? or(...carts.map(activityCartQuoteGuard))
              : type === 1 || type === 2 || type === 6 ? activityCartQuoteGuard(carts[0]) : undefined,
            type === 6 ? and(eq(storeCart.bargainUserId, 0), eq(storeCart.storeId, 0)) : undefined,
          ),
        )
        .returning({ id: storeCart.id });
      if (claimedCarts.length !== cartIds.length) {
        throw new ValidateException(shippingSnapshot ? "配送购物车已变化或被占用，请刷新后重试" : type === 1 ? "秒杀购物车已变化或被占用，请刷新后重试"
          : type === 2 ? "砍价购物车已变化或被占用，请刷新后重试" : "购物车商品已被其他订单占用");
      }

      // 5a0. 活动库存与拼团团 (M17: 事务内保证一致)
      let finalPinkId = 0;
      const reserveLegacyActivitySku = async (
        activityType: 1 | 2 | 3,
        activityId: number,
        label: string,
      ) => {
        const activitySku = orderItems[0]?.activitySku;
        if (!activitySku) throw new ValidateException(`${label}规格信息无效`);
        const updated = await tx
          .update(storeProductAttrValue)
          .set({
            stock: sql`stock - ${totalNum}`,
            quota: sql`quota - ${totalNum}`,
            sales: sql`sales + ${totalNum}`,
          })
          .where(and(
            eq(storeProductAttrValue.id, activitySku.id),
            eq(storeProductAttrValue.productId, activityId),
            eq(storeProductAttrValue.type, activityType),
            eq(storeProductAttrValue.unique, activitySku.unique),
            eq(storeProductAttrValue.suk, activitySku.suk),
            eq(storeProductAttrValue.isRetired, 0),
            // Bargain price comes from the activity/participation formula, not this SKU price.
            activityType === 3 ? eq(storeProductAttrValue.price, activitySku.price) : undefined,
            activityType !== 1 ? and(eq(storeProductAttrValue.cost, activitySku.cost),
              eq(storeProductAttrValue.settlePrice, activitySku.settlePrice)) : undefined,
            activityType === 1 ? seckillSkuQuoteGuard(activitySku) : undefined,
            sql`stock >= ${totalNum}`,
            sql`quota >= ${totalNum}`,
          ))
          .returning({ id: storeProductAttrValue.id });
        if (!updated[0]) throw new ValidateException(activityType === 1 ? "秒杀规格已变化或库存不足，请刷新后重试" : `${label}规格库存不足`);
      };
      if ([1, 3].includes(type)) {
        const activityId = type === 1 ? (params.seckillId ?? 0) : pinkCombinationId;
        await tx.execute(sql`
          SELECT pg_advisory_xact_lock(
            hashtextextended(${`cinashop:activity-limit:${type}:${uid}:${activityId}`}, 0::bigint)
          )
        `);
        const purchaseRows = await tx
          .select({ total: sql<number>`COALESCE(SUM(${storeOrder.totalNum}), 0)::int` })
          .from(storeOrder)
          .where(and(
            eq(storeOrder.uid, uid),
            eq(storeOrder.type, type),
            eq(storeOrder.activityId, activityId),
            inArray(storeOrder.pid, [0, -1]),
            or(
              eq(storeOrder.paid, 1),
              and(eq(storeOrder.paid, 0), eq(storeOrder.isDel, 0)),
            ),
          ));
        if (legacyActivityOnceNum <= 0 || totalNum > legacyActivityOnceNum) {
          throw new ValidateException(`每个订单限购 ${legacyActivityOnceNum} 件`);
        }
        if (
          legacyActivityTotalNum <= 0 ||
          (purchaseRows[0]?.total ?? 0) + totalNum > legacyActivityTotalNum
        ) {
          throw new ValidateException(`每人总共限购 ${legacyActivityTotalNum} 件`);
        }
      }
      if (type === 1 && params.seckillId) {
        if (!seckillSchedule) throw new ValidateException("缺少秒杀排期");
        if (!seckillPricingSnapshot) throw new ValidateException("缺少秒杀计价快照");
        const window = assertSeckillSchedule(seckillSchedule);
        finalActivityWindow = and(
          sql`clock_timestamp() >= ${new Date(window.startsAt!).toISOString()}::timestamptz`,
          sql`clock_timestamp() < ${new Date(window.endsAt!).toISOString()}::timestamptz`,
        );
        // 秒杀: 扣活动 quota (守卫)
        const sk = await tx
          .update(storeSeckill)
          .set({
            quota: sql`quota - ${totalNum}`,
            stock: sql`stock - ${totalNum}`,
            sales: sql`sales + ${totalNum}`,
          })
          .where(
            and(
              eq(storeSeckill.id, params.seckillId),
              eq(storeSeckill.status, 1),
              eq(storeSeckill.isShow, 1),
              eq(storeSeckill.isDel, 0),
              seckillRuleQuoteGuard(seckillPricingSnapshot),
              // NOW() is transaction-start time, not wall-clock time after lock waits.
              finalActivityWindow,
              sql`quota >= ${totalNum}`,
              sql`stock >= ${totalNum}`,
            ),
          )
          .returning({ id: storeSeckill.id });
        if (!sk.length) {
          if (confirmation) throw new OrderQuoteReconfirmRequired(key);
          throw new ValidateException("秒杀库存不足、排期或计价规则已变化，请刷新后重试");
        }
        await reserveLegacyActivitySku(1, params.seckillId, "秒杀");
      } else if (type === 2) {
        if (!bargainParticipantQuote) throw new ValidateException("砍价参与报价缺失");
        if (!bargainConfirmationRules) throw new ValidateException("砍价活动规则快照缺失");
        // 砍价: 扣活动库存 + 标记记录已购买 (status=4)
        const bargain = await tx
          .update(storeBargain)
          .set({
            quota: sql`quota - ${totalNum}`,
            stock: sql`stock - ${totalNum}`,
            sales: sql`sales + ${totalNum}`,
          })
          .where(
            and(
              eq(storeBargain.id, bargainActivityId),
              activityRuleQuoteGuard(bargainConfirmationRules, storeBargain),
              eq(storeBargain.status, 1),
              eq(storeBargain.isDel, 0),
              sql`(${storeBargain.startTime} IS NULL OR ${storeBargain.startTime} <= (clock_timestamp() AT TIME ZONE 'UTC'))`,
              sql`(${storeBargain.stopTime} IS NULL OR ${storeBargain.stopTime} >= (clock_timestamp() AT TIME ZONE 'UTC'))`,
              sql`quota >= ${totalNum}`,
              sql`stock >= ${totalNum}`,
            ),
          )
          .returning({ id: storeBargain.id });
        if (!bargain.length) {
          if (confirmation) throw new OrderQuoteReconfirmRequired(key);
          throw new ValidateException("砍价活动库存不足");
        }
        const bargainUser = await tx
          .update(storeBargainUser)
          .set({ status: 4 })
          .where(
            and(
              eq(storeBargainUser.id, bargainParticipantId),
              eq(storeBargainUser.uid, uid),
              eq(storeBargainUser.bargainId, bargainActivityId),
              eq(storeBargainUser.isDel, 0),
              inArray(storeBargainUser.status, [1, 3]),
              eq(storeBargainUser.bargainPrice, bargainParticipantQuote.bargainPrice),
              eq(storeBargainUser.bargainPriceMin, bargainParticipantQuote.bargainPriceMin),
              eq(storeBargainUser.price, bargainParticipantQuote.price),
            ),
          )
          .returning({ id: storeBargainUser.id });
        if (!bargainUser.length) throw new ValidateException("砍价记录已被使用或参与报价已变化，请刷新后重试");
        await reserveLegacyActivitySku(2, bargainActivityId, "砍价");
      } else if (type === 3) {
        // 拼团: 扣活动库存 (守卫)
        if (!combinationConfirmationRules) throw new ValidateException("拼团活动规则快照缺失");
        finalActivityWindow = and(
          combinationConfirmationRules.startTime
            ? sql`clock_timestamp() >= ${combinationConfirmationRules.startTime.toISOString()}::timestamptz` : undefined,
          combinationConfirmationRules.stopTime
            ? sql`clock_timestamp() <= ${combinationConfirmationRules.stopTime.toISOString()}::timestamptz` : undefined,
        );
        const comb = await tx
          .update(storeCombination)
          .set({
            quota: sql`quota - ${totalNum}`,
            stock: sql`stock - ${totalNum}`,
            sales: sql`sales + ${totalNum}`,
          })
          .where(
            and(
              eq(storeCombination.id, pinkCombinationId),
              activityRuleQuoteGuard(combinationConfirmationRules, storeCombination),
              shippingSnapshot ? and(eq(storeCombination.freight, orderItems[0].activityFreight!), eq(storeCombination.postage, orderItems[0].activityPostage!), eq(storeCombination.tempId, orderItems[0].activityTempId!)) : undefined,
              eq(storeCombination.status, 1),
              eq(storeCombination.isShow, 1),
              eq(storeCombination.isDel, 0),
              finalActivityWindow,
              sql`quota >= ${totalNum}`,
              sql`stock >= ${totalNum}`,
            ),
          )
          .returning({ id: storeCombination.id });
        if (!comb.length) {
          if (confirmation) throw new OrderQuoteReconfirmRequired(key);
          throw new ValidateException("拼团库存不足");
        }
        await reserveLegacyActivitySku(3, pinkCombinationId, "拼团");

        const comboRow = await tx
          .select()
          .from(storeCombination)
          .where(eq(storeCombination.id, pinkCombinationId))
          .limit(1);
        if (!comboRow[0]) throw new ValidateException("拼团活动不存在");
        // PHP 在下单时只预占 Redis 名额，store_pink 团员记录在支付后创建。
        // PostgreSQL 以未支付订单本身作为可恢复的预占记录，并在团长行上串行化容量检查。
        finalPinkId = params.pinkId ?? 0;
        if (finalPinkId > 0) {
          await reservePinkJoin(tx, {
            uid,
            leaderId: finalPinkId,
            combinationId: pinkCombinationId,
          });
        }
      } else if (type === 4) {
        const item = orderItems[0];
        if (!item?.integralActivity || !item.activitySku || !integralActivityId) {
          throw new ValidateException("积分商品规格信息无效");
        }
        const lockedUsers = await tx
          .select({ integral: userTable.integral })
          .from(userTable)
          .where(and(eq(userTable.uid, uid), eq(userTable.isDel, 0)))
          .limit(1)
          .for("update");
        if (!lockedUsers[0]) throw new NotFoundException("用户不存在");
        if (lockedUsers[0].integral < requiredIntegral) {
          throw new ValidateException(`积分不足, 需要 ${requiredIntegral} 积分`);
        }
        const [currentActivity] = await tx.select().from(storeIntegral)
          .where(eq(storeIntegral.id, integralActivityId)).for('update');
        if (!currentActivity || currentActivity.onceNum !== item.integralActivity.onceNum || currentActivity.num !== item.integralActivity.num) {
          if (confirmation) throw new OrderQuoteReconfirmRequired(key);
          throw new ValidateException('积分商品购买上限已变化，请重新确认');
        }
        assertIntegralOnceLimit(currentActivity.onceNum, totalNum);
        assertIntegralTotalLimit(currentActivity.num, totalNum, await readIntegralPurchasedQuantity(tx, uid, integralActivityId));
        const activityUpdated = await tx
          .update(storeIntegral)
          .set({
            stock: sql`stock - ${totalNum}`,
            quota: sql`quota - ${totalNum}`,
            sales: sql`sales + ${totalNum}`,
          })
          .where(
            and(
              eq(storeIntegral.id, integralActivityId),
              activityRuleQuoteGuard({
                onceNum: item.integralActivity.onceNum,
                num: item.integralActivity.num,
                deliveryType: item.integralActivity.deliveryType,
                systemFormId: item.integralActivity.systemFormId,
              }, storeIntegral),
              shippingSnapshot ? and(eq(storeIntegral.freight, item.integralActivity.freight), eq(storeIntegral.postage, item.integralActivity.postage), eq(storeIntegral.tempId, item.integralActivity.tempId)) : undefined,
              eq(storeIntegral.productId, item.product.id),
              eq(storeIntegral.status, 1),
              eq(storeIntegral.isShow, 1),
              eq(storeIntegral.isDel, 0),
              sql`stock >= ${totalNum}`,
              sql`quota >= ${totalNum}`,
            ),
          )
          .returning({ id: storeIntegral.id });
        if (!activityUpdated.length) {
          if (confirmation) throw new OrderQuoteReconfirmRequired(key);
          throw new ValidateException("积分商品库存不足");
        }

        // Acquire the same product-before-SKU boundary as ordinary checkout.
        // Keep the existing user -> integral activity order used by integralRedeem.
        // Quoted-rule, stock and ownership checks stay at their guarded UPDATEs.
        await tx.select({ id: storeProduct.id }).from(storeProduct)
          .where(eq(storeProduct.id, item.product.id))
          .orderBy(asc(storeProduct.id)).for("update");
        const activitySkuUpdated = await tx
          .update(storeProductAttrValue)
          .set({
            stock: sql`stock - ${totalNum}`,
            quota: sql`quota - ${totalNum}`,
            sales: sql`sales + ${totalNum}`,
          })
          .where(
            and(
              eq(storeProductAttrValue.id, item.activitySku.id),
              eq(storeProductAttrValue.productId, integralActivityId),
              eq(storeProductAttrValue.type, 4),
              eq(storeProductAttrValue.unique, item.activitySku.unique),
              eq(storeProductAttrValue.suk, item.activitySku.suk),
              eq(storeProductAttrValue.isRetired, 0),
              eq(storeProductAttrValue.price, item.activitySku.price),
              eq(storeProductAttrValue.integral, item.activitySku.integral),
              eq(storeProductAttrValue.cost, item.activitySku.cost),
              eq(storeProductAttrValue.settlePrice, item.activitySku.settlePrice),
              sql`stock >= ${totalNum}`,
              sql`quota >= ${totalNum}`,
            ),
          )
          .returning({ id: storeProductAttrValue.id });
        if (!activitySkuUpdated.length) throw new ValidateException("积分商品规格库存不足");
      }

      // No KV/network call under the transaction. A changed final discount must roll back all prior claims.
      if (confirmation) assertCheckoutConfirmation(confirmation, await confirmationFingerprint(), key);

      // 5a. INSERT 订单 (unique(uid,unique) 约束兜底)
      const orderInsert = await tx
        .insert(storeOrder)
        .values({
          type,
          orderId,
          uid,
          supplierId,
          supplierAllocationStatus: requiresSupplierAllocation ? 1 : 0,
          storeId: pickupStoreId,
          realName: params.realName ?? "",
          userPhone: params.userPhone ?? "",
          province: params.province ?? "",
          userAddress: params.userAddress ?? "",
          cartId: cartIds.join(","),
          // The append-only purchase-origin trigger captures purchased lines
          // before physical gift rows are added. The final order count includes
          // those gifts, matching fulfillment and the legacy checkout total.
          totalNum: totalNum - (giftQuote?.totalGiftQuantity ?? 0),
          totalPrice: (totalCents / 100).toFixed(2),
          totalPostage: (totalPostageCents / 100).toFixed(2),
          payPrice: (payCents / 100).toFixed(2),
          deductionPrice: (deductionCents / 100).toFixed(2),
          firstOrderPrice: (firstOrderPriceCents / 100).toFixed(2),
          payPostage: (postageCents / 100).toFixed(2),
          payIntegral: requiredIntegral,
          shippingType,
          verifyCode,
          useIntegral: usedIntegralPoints.toFixed(2),
          gainIntegral: String(gainIntegral),
          cost: (totalCostCents / 100).toFixed(2),
          productType: orderProductType,
          // Assisted carts were already exact-set validated against assisted.adminId;
          // deriving from the immutable cart set keeps the ordinary order path unchanged.
          staffId: orderStaffId,
          isChannel: assisted || cashier || ordinary ? 2 : 0,
          merId: orderMerId,
          spreadUid: brokerage.spreadUid,
          spreadTwoUid: brokerage.spreadTwoUid,
          oneBrokerage: (brokerage.oneBrokerageCents / 100).toFixed(2),
          twoBrokerage: (brokerage.twoBrokerageCents / 100).toFixed(2),
          divisionId: brokerage.divisionId,
          divisionBrokerage: (brokerage.divisionBrokerageCents / 100).toFixed(2),
          divisionAgentId: brokerage.divisionAgentId,
          divisionAgentBrokerage: (brokerage.divisionAgentBrokerageCents / 100).toFixed(2),
          divisionStaffId: brokerage.divisionStaffId,
          divisionStaffBrokerage: (brokerage.divisionStaffBrokerageCents / 100).toFixed(2),
          customForm: preparedSystemForm?.snapshotJson ?? "[]",
          mark: params.mark ?? "",
          paid: 0,
          status: 0,
          unique: key,
          addTime: now,
          userIp: params.userIp,
          // M17: 活动/优惠券字段
          couponId: couponRow?.id ?? 0,
          couponPrice: (couponPriceCents / 100).toFixed(2),
          promotionsPrice: ((promotionQuote?.totalSavingsCents ?? 0) / 100).toFixed(2),
          promotionsGive: giftQuote?.intent ? JSON.stringify(giftQuote.intent)
            : promotionQuote?.totalSavingsCents ? JSON.stringify({ version: 'order-promotion-labels-v1',
            promotions: promotionQuote.lines.flatMap(line => line.promotionAllocations
              .map(allocation => ({ id: allocation.rootId, label_id: allocation.labelIds, name: allocation.name }))) }) : null,
          giveIntegral: giftQuote?.totalIntegral ?? 0,
          giveCoupon: giftQuote?.couponIssueIds.join(',') || null,
          pinkId: finalPinkId,
          activityId: type === 1
            ? (params.seckillId ?? 0)
            : type === 2
              ? bargainActivityId
              : type === 3
                ? pinkCombinationId
                 : type === 4
                   ? integralActivityId
                  : type === 5
                    ? discountActivityId
                   : type === 7
                     ? newcomerActivityId
                    : 0,
        })
        .returning();
      const order = orderInsert[0];
      if (!order) throw new Error("订单插入失败");
      // PHP order.create -> OrderStatusJob(create). Only a newly inserted root
      // reaches here; replay and read-only quotes have already returned. Keep
      // the event in the creation transaction, including its later rejections.
      await tx.insert(storeOrderStatus).values({
        oid: order.id,
        changeType: "cache_key_create_order",
        changeMessage: "订单生成",
        changeTime: now,
      });
      if (assisted) {
        await tx.insert(storeOrderStatus).values({
          oid: order.id,
          changeType: "admin_assisted_create",
          changeMessage: `管理员 ${assisted.adminId} 为用户 ${uid} 创建代客订单`,
          changeTime: now,
        });
      }
      await collectOrderSystemForm(tx, preparedSystemForm, uid, order.id, now);

      const itemGrossCents = orderItems.map(orderItemGrossCents);
      const couponEligibleCents = couponResolution.lineEligibleCents ?? itemGrossCents;
      const couponAllocations = fitCheckoutLineCapacities(
        allocateCheckoutLineUnits(couponPriceCents, couponEligibleCents, 4), couponEligibleCents);
      const afterCouponCents = itemGrossCents.map((amount, index) => amount - couponAllocations[index]);
      const firstOrderAllocations = fitCheckoutLineCapacities(
        allocateLegacyDiscountCents(firstOrderPriceCents, itemGrossCents), afterCouponCents);
      const afterFirstOrderCents = afterCouponCents.map((amount, index) => amount - firstOrderAllocations[index]);
      const deductionAllocations = fitCheckoutLineCapacities(
        allocateLegacyDiscountCents(deductionCents, itemGrossCents), afterFirstOrderCents);
      // Preserve the actual admitted pricing sources, after the final user/
      // discount check. These share the order transaction; no new DB/remote read.
      const pointAllocations = allocateCheckoutLineUnits(usedIntegralPoints, itemGrossCents, 4);
      const postageAllocations = allocateCheckoutLineUnits(postageCents, rawLinePostageCents, null);

      // 5b. 库存扣减 (关键: WHERE stock>=n 守卫, 修复 PHP 超卖 bug)
      for (const [itemIndex, item] of orderItems.entries()) {
        const {
          cart,
          product,
          sku,
          activitySku,
          integralActivity,
          discountItem,
          unitPriceCents,
          activityName,
          activityImage,
          activityGiveIntegral,
        } = item;
        // SKU 库存 — 守卫失败抛异常, 事务回滚
        const skuUpdated = await tx
          .update(storeProductAttrValue)
          .set({
            stock: sql`stock - ${cart.cartNum}`,
            sales: sql`sales + ${cart.cartNum}`,
          })
          .where(and(eq(storeProductAttrValue.id, sku.id), sql`stock >= ${cart.cartNum}`,
            // Base price is also the confirmed reference total for activity orders.
            eq(storeProductAttrValue.productId, product.id), eq(storeProductAttrValue.type, 0),
            eq(storeProductAttrValue.unique, sku.unique), eq(storeProductAttrValue.suk, sku.suk), eq(storeProductAttrValue.isRetired, 0),
            eq(storeProductAttrValue.price, sku.price),
            cart.productType === 4 ? eq(storeProductAttrValue.writeTimes, sku.writeTimes) : undefined,
            cart.productType === 4 && !cashier ? and(eq(storeProductAttrValue.writeValid, sku.writeValid),
              eq(storeProductAttrValue.writeDays, sku.writeDays), eq(storeProductAttrValue.writeStart, sku.writeStart),
              eq(storeProductAttrValue.writeEnd, sku.writeEnd)) : undefined,
            cashier ? and(eq(storeProductAttrValue.writeValid,sku.writeValid),eq(storeProductAttrValue.writeDays,sku.writeDays),
              eq(storeProductAttrValue.writeStart,sku.writeStart),eq(storeProductAttrValue.writeEnd,sku.writeEnd),
              sql`${storeProductAttrValue.writeTimes}>0`,sql`(${storeProductAttrValue.writeValid}<>3 OR ${storeProductAttrValue.writeEnd}>floor(extract(epoch from clock_timestamp()))::bigint)`) : undefined,
            // Activity ledger sources are guarded at their own write/lock above.
            // Do not freeze unused base costs or turn internal amounts into quote terms.
            !activitySku ? and(eq(storeProductAttrValue.cost, sku.cost),
              eq(storeProductAttrValue.settlePrice, sku.settlePrice)) : undefined,
            // Only amounts used by eligible commission recipients are dependencies.
            product.isSub === 1 && brokerage.itemRuleUsage?.oneEligible
              ? eq(storeProductAttrValue.brokerage, sku.brokerage) : undefined,
            product.isSub === 1 && brokerage.itemRuleUsage?.twoEligible
              ? eq(storeProductAttrValue.brokerageTwo, sku.brokerageTwo) : undefined,
            considersPaidMemberPrice && cart.activityId === 0 && item.rawUnitPriceCents > 0 && product.isVip === 1
              ? eq(storeProductAttrValue.vipPrice, sku.vipPrice) : undefined,
            shippingSnapshot ? and(eq(storeProductAttrValue.weight,sku.weight),eq(storeProductAttrValue.volume,sku.volume)) : undefined,
            type === 1 ? seckillSkuQuoteGuard(sku, true) : undefined,
            type === 6 ? presaleSkuQuoteGuard(sku, cart.productType) : undefined))
          .returning({ id: storeProductAttrValue.id, code: storeProductAttrValue.code });
        if (!skuUpdated.length) {
          if (cart.productType === 4 && confirmation) throw new OrderQuoteReconfirmRequired(key);
          throw new ValidateException(shippingSnapshot ? "配送商品规格已变化或库存不足，请刷新后重试" : type === 1 ? "秒杀基础规格已变化或库存不足，请刷新后重试" : `商品「${product.storeName}」库存不足`);
        }

        if (type === 1) {
          // The raw SKU write may have waited. Recheck the same selected base
          // identity set used at quote time before acquiring the product lock.
          if (!activitySku) throw new ValidateException('秒杀规格信息无效');
          await assertCurrentSeckillBaseSkuIdentity(tx, sku, activitySku.unique);
        }
        if (type === 2) {
          // A committed alias inserted during this raw SKU wait must not turn
          // the quoted first row into authority. Keep the original raw key.
          if (!activitySku) throw new ValidateException('砍价规格信息无效');
          await assertCurrentBargainBaseSkuIdentity(tx, sku, activitySku.unique);
        }
        if (type === 6 || type === 7) {
          // The guarded SKU write may have waited. Re-read the active identity
          // set before taking the product lock; a newly committed duplicate
          // must not let the quoted first row become purchase authority.
          const currentSkus = await tx.select({ id: storeProductAttrValue.id }).from(storeProductAttrValue)
            .where(and(eq(storeProductAttrValue.productId, product.id), eq(storeProductAttrValue.type, 0),
              eq(storeProductAttrValue.unique, cart.productAttrUnique), eq(storeProductAttrValue.isRetired, 0)))
            .orderBy(asc(storeProductAttrValue.id)).limit(2);
          if (currentSkus.length !== 1 || currentSkus[0].id !== sku.id) {
            throw new ValidateException(type === 6 ? "预售基础规格身份已变化，请重新确认" : "新人专享基础规格身份已变化，请重新确认");
          }
        }

        // 主商品库存 (也带守卫)
        const productUpdated = await tx
          .update(storeProduct)
          .set({
            stock: sql`stock - ${cart.cartNum}`,
            sales: sql`sales + ${cart.cartNum}`,
          })
          .where(and(eq(storeProduct.id, product.id), sql`stock >= ${cart.cartNum}`,
            productPurchaseQuoteGuard(product),
            type !== 6 ? eq(storeProduct.isVipProduct, product.isVipProduct) : undefined,
            // The assisted form row is pinned above. Also pin the product's
            // choice of that row at its inventory UPDATE, so an editor cannot
            // swap form IDs between the pre-transaction quote and this commit.
            (assisted || cashier || ordinary) && type === 0 && cart.activityId === 0
              ? eq(storeProduct.systemFormId, product.systemFormId) : undefined,
            cashier ? and(eq(storeProduct.pid,0),eq(storeProduct.type,product.type),eq(storeProduct.relationId,product.relationId),
              eq(storeProduct.productType,4),eq(storeProduct.isShow,1),eq(storeProduct.isDel,0),eq(storeProduct.isVerify,1),eq(storeProduct.isPresaleProduct,0)) : undefined,
            ordinary ? and(eq(storeProduct.pid,0),eq(storeProduct.type,product.type),eq(storeProduct.relationId,product.relationId),
              eq(storeProduct.productType,0),eq(storeProduct.isShow,1),eq(storeProduct.isDel,0),eq(storeProduct.isVerify,1),eq(storeProduct.isPresaleProduct,0)) : undefined,
            // Activity overrides are protected by their existing activity UPDATE.
            // Only freeze the base gift amount when it actually supplies the snapshot.
            activityGiveIntegral === null ? eq(storeProduct.giveIntegral, product.giveIntegral) : undefined,
            brokerage.itemRuleUsage ? eq(storeProduct.isSub, product.isSub) : undefined,
            considersPaidMemberPrice && cart.activityId === 0 && item.rawUnitPriceCents > 0
              ? eq(storeProduct.isVip, product.isVip) : undefined,
            shippingSnapshot ? and(eq(storeProduct.type,product.type),eq(storeProduct.relationId,product.relationId),
              eq(storeProduct.productType,product.productType),eq(storeProduct.isShow,1),eq(storeProduct.isDel,0),
              activityFreightIsInherited(item) ? and(eq(storeProduct.freight,product.freight),eq(storeProduct.postage,product.postage),eq(storeProduct.tempId,product.tempId)) : undefined) : undefined,
            // Every bargain delivery mode must recheck the source at the final
            // inventory write. A virtual or non-shipping order has no shipping
            // snapshot, and visibility, review, or retirement may change after
            // the earlier quote read.
            type === 2 ? and(
              eq(storeProduct.type, product.type), eq(storeProduct.relationId, product.relationId),
              eq(storeProduct.productType, product.productType), eq(storeProduct.isShow, 1),
              eq(storeProduct.isDel, 0), eq(storeProduct.isVerify, 1),
            ) : undefined,
            type === 1 ? seckillProductQuoteGuard(product) : undefined,
            type === 7 ? and(
              eq(storeProduct.type, product.type),
              eq(storeProduct.relationId, product.relationId),
              eq(storeProduct.productType, product.productType),
              eq(storeProduct.merId, product.merId),
              eq(storeProduct.isSupportRefund, product.isSupportRefund),
              eq(storeProduct.systemFormId, product.systemFormId),
              eq(storeProduct.isShow, 1), eq(storeProduct.isDel, 0),
              eq(storeProduct.isVerify, 1), eq(storeProduct.isVipProduct, 0),
              eq(storeProduct.isPresaleProduct, 0),
            ) : undefined,
            type === 6 ? presaleProductQuoteGuard(product) : eq(storeProduct.isPresaleProduct, 0)))
          .returning({ id: storeProduct.id });
        if (!productUpdated.length) {
          if (type === 7 && confirmation) throw new OrderQuoteReconfirmRequired(key);
          throw new ValidateException(shippingSnapshot ? "配送商品归属或规则已变化，请刷新后重试" : type === 1 ? "秒杀基础商品已变化或库存不足，请刷新后重试"
            : type === 2 && shippingType === 2 ? "砍价自提商品归属、上架状态已变化或库存不足，请刷新后重试"
            : type === 2 ? "砍价商品归属、上架状态已变化或库存不足，请刷新后重试" : `商品「${product.storeName}」总库存不足`);
        }

        // 5c. 订单商品快照
        const lineGrossCents = itemGrossCents[itemIndex];
        const lineCouponCents = couponAllocations[itemIndex];
        const lineFirstOrderCents = firstOrderAllocations[itemIndex];
        const lineDeductionCents = deductionAllocations[itemIndex];
        const lineNetCents = Math.max(
          0,
          lineGrossCents - lineCouponCents - lineFirstOrderCents - lineDeductionCents,
        );
        const secondCardValidity = cart.productType === 4
          ? resolveSecondCardValidityAtCheckout({
              writeValid: sku.writeValid === 2 ? 2 : sku.writeValid === 3 ? 3 : 1,
              writeDays: sku.writeDays,
              writeStart: sku.writeStart,
              writeEnd: sku.writeEnd,
            })
          : { writeStart: sku.writeStart, writeEnd: sku.writeEnd };
        // New ordinary/presale/newcomer roots freeze one selected base-SKU identity in
        // the row and snapshot. Preserve raw source/CAS and other activity contracts;
        // the immutable origin validator still requires exact equality.
        const persistedSkuUnique = type === 7 ? canonicalNewcomerBaseSkuUnique(sku.unique)!
          : type === 0 || type === 6 ? sku.unique.trimEnd() : cart.productAttrUnique;
        // Freeze the code from the actual inventory write. A later SKU edit
        // must never retarget an ERP callback for this paid parcel.
        const parcelCode = type === 0 && shippingType === 1 && !supplierId && !requiresSupplierAllocation &&
          !product.type && !product.relationId && !cart.productType && !cart.activityId && !activitySku &&
          !assisted && !ordinary && !cashier && skuUpdated[0].id === sku.id ? skuUpdated[0].code : '';
        const cartInfoJson = JSON.stringify({
          ...(item.presale ? { presale: item.presale } : {}),
          ...(type === 2 ? { bargainParticipation: {
            version: 1, participantId: bargainParticipantId, activityId: bargainActivityId, uid,
          } satisfies BargainOrderParticipation } : {}),
          financial_version: 'checkout-line-finance-v1',
          id: String(cart.id),
          cart_num: cart.cartNum,
          sum_price: (unitPriceCents / 100).toFixed(2),
          ...(item.promotion?.promotionIds.length ? {
            promotion_quote_version: 'order-promotion-quote-v1',
            promotion_line_price: (lineGrossCents / 100).toFixed(2),
            promotion_line_savings: (item.promotion.promotionSavingsCents / 100).toFixed(2),
            promotion_line_member_savings: (item.promotion.membershipSavingsCents / 100).toFixed(2),
            promotion_discount_quantity: item.promotion.promotionAllocations.find(allocation => allocation.type === 1)?.discountQuantity ?? 0,
            promotion_allocations: item.promotion.promotionAllocations,
            promotion_segments: item.promotion.segments,
          } : {}),
          // PHP-compatible per-unit benefit: splitting quantities copies this
          // unchanged, then readers multiply by each child row's own quantity.
          vip_truePrice: (item.memberUnitDiscountCents / 100).toFixed(2),
          price_type: item.priceType,
          member_savings_version: MEMBER_SAVINGS_VERSION,
          paid_member: activePaidMember ? 1 : 0,
          // Line totals: distinguish the admitted member freight reduction
          // from offline/package/threshold waivers and preserve coupon origin.
          member_postage_price: (memberPostageDiscountCents > 0
            ? (rawLinePostageCents[itemIndex] - postageAllocations[itemIndex]) / 100 : 0).toFixed(2),
          member_coupon_price: (activePaidMember && couponResolution.template?.memberCoupon
            ? lineCouponCents / 100 : 0).toFixed(2),
          costPrice: String(activitySku?.cost ?? sku.cost),
          integral: type === 4 ? (activitySku?.integral ?? 0) : 0,
          promotions_true_price: ((item.promotion?.promotionSavingsCents ?? 0) / cart.cartNum / 100).toFixed(2),
          raw_postage_price: (rawLinePostageCents[itemIndex] / 100).toFixed(2),
          postage_price: (postageAllocations[itemIndex] / 100).toFixed(2),
          use_integral: String(pointAllocations[itemIndex]),
          one_brokerage: (brokerage.lineAmounts[itemIndex].oneCents / 100).toFixed(2),
          two_brokerage: (brokerage.lineAmounts[itemIndex].twoCents / 100).toFixed(2),
          division_staff_brokerage: (brokerage.lineAmounts[itemIndex].staffCents / 100).toFixed(2),
          division_agent_brokerage: (brokerage.lineAmounts[itemIndex].agentCents / 100).toFixed(2),
          division_brokerage: (brokerage.lineAmounts[itemIndex].divisionCents / 100).toFixed(2),
          coupon_price: (lineCouponCents / 100).toFixed(2),
          integral_price: (lineDeductionCents / 100).toFixed(2),
          first_order_price: (lineFirstOrderCents / 100).toFixed(2),
          sum_true_price: (lineNetCents / 100).toFixed(2),
          product: {
            id: product.id,
            activityId: cart.activityId,
            storeName:
              activityName || discountItem?.entry.title || integralActivity?.storeName ||
              product.storeName,
            image: activityImage || activitySku?.image || integralActivity?.image || product.image,
            giveIntegral: ordinary && uid === 0 ? '0' : activityGiveIntegral ?? String(product.giveIntegral),
            integral: activitySku?.integral ?? 0,
          },
          sku: {
            id: sku.id,
            ...(parcelCode && parcelCode !== '0' && parcelCode.trim() === parcelCode &&
              !/[\u0000-\u001f\u007f]/u.test(parcelCode) ? { code: parcelCode } : {}),
            unique: type === 0 || type === 6 || type === 7 ? persistedSkuUnique : sku.unique,
            suk: sku.suk,
            price: (unitPriceCents / 100).toFixed(2),
            write_times: Math.max(sku.writeTimes, 1),
            ...(cart.productType === 1 ? {
              // Fulfillment must use this immutable checkout snapshot rather
              // than mutable SKU data after the customer has ordered.
              disk_info: sku.diskInfo ?? "",
            } : {}),
            ...(cart.productType === 4 ? {
              write_valid: sku.writeValid,
              write_days: sku.writeDays,
              write_start: sku.writeStart,
              write_end: sku.writeEnd,
            } : {}),
          },
          activitySku: activitySku
            ? {
                id: activitySku.id,
                unique: activitySku.unique,
                suk: activitySku.suk,
                price: String(activitySku.price),
                integral: activitySku.integral,
              }
            : null,
          discount: discountItem && discountPackage
            ? {
                id: discountPackage.discount.id,
                entryId: discountItem.entry.id,
                type: discountPackage.discount.type,
                freeShipping: discountPackage.discount.freeShipping,
                isSupportRefund: discountPackage.discount.isSupportRefund,
              }
            : null,
        });
        const writeTimes = Math.max(sku.writeTimes, 1) * cart.cartNum;
        await tx.insert(storeOrderCartInfo).values({
          uid,
          oid: order.id,
          cartId: String(cart.id),
          type: product.type,
          relationId: product.relationId,
          productId: cart.productId,
          productType: cart.productType,
          skuUnique: persistedSkuUnique,
          cartNum: cart.cartNum,
          surplusNum: cart.cartNum,
          splitSurplusNum: cart.cartNum,
          settlePrice: String(activitySku?.settlePrice || sku.settlePrice || product.settlePrice),
          promotionsId: [...new Set([...(item.promotion?.promotionIds ?? []),
            ...(giftQuote?.intent?.promotions.filter(campaign => campaign.eligible_cart_ids.includes(String(cart.id)))
              .map(campaign => campaign.id) ?? [])])].join(',') || null,
          writeTimes,
          writeSurplusTimes: writeTimes,
          writeStart: secondCardValidity.writeStart,
          writeEnd: secondCardValidity.writeEnd,
          cartInfo: cartInfoJson,
          unique: crypto.randomUUID().replaceAll("-", ""),
          isSupportRefund: type === 5
            ? (discountPackage?.discount.isSupportRefund ?? 0)
            : type === 3
              ? combinationConfirmationRules!.isSupportRefund
              : product.isSupportRefund,
          addTime: now,
        });
        for (const allocation of item.promotion?.promotionAllocations ?? []) {
          await tx.insert(storeOrderPromotions).values({ oid: order.id, uid, promotionsId: allocation.rootId,
            productId: product.id, promotionsPrice: (allocation.savingsCents / 100).toFixed(2), addTime: now });
        }
      }

      // 5d. 积分扣减 + 账单
      if (usedIntegralPoints > 0) {
        const integralUpdated = await tx
          .update(userTable)
          .set({ integral: sql`integral - ${usedIntegralPoints}` })
          .where(and(eq(userTable.uid, uid), sql`integral >= ${usedIntegralPoints}`))
          .returning({ integral: userTable.integral });
        if (!integralUpdated.length) {
          throw new ValidateException("积分不足 (并发冲突)");
        }
        await tx.insert(userBill).values({
          uid,
          linkId: String(order.id),
          pm: 0,
          title: "购买商品",
          category: "integral",
          type: "deduction",
          eventKey: "order_integral_deduction",
          number: usedIntegralPoints.toFixed(2),
          balance: String(integralUpdated[0].integral),
          mark: `下单抵扣, 订单号 ${orderId}`,
          status: 1,
          addTime: now,
        });
      }

      // 下单时先占用优惠券，避免多个未支付订单同时享受同一张券。
      if (couponRow) {
        const reserved = await tx
          .update(storeCouponUser)
          .set({ status: 3, useTime: null })
          .where(
            and(
              eq(storeCouponUser.id, couponRow.id),
              eq(storeCouponUser.uid, uid),
              eq(storeCouponUser.status, 0),
              // Compare the owned-coupon facts at the atomic reservation boundary.
              // The UPDATE lock keeps these fields stable through commit; a second
              // unlocked quote read would leave another edit window.
              eq(storeCouponUser.isFail, 0),
              eq(storeCouponUser.issueCouponId, couponRow.issueCouponId),
              eq(storeCouponUser.couponPrice, couponRow.couponPrice),
              eq(storeCouponUser.useMinPrice, couponRow.useMinPrice),
              sql`${storeCouponUser.startTime} IS NOT DISTINCT FROM ${couponRow.startTime?.toISOString() ?? null}::timestamp`,
              sql`${storeCouponUser.endTime} IS NOT DISTINCT FROM ${couponRow.endTime?.toISOString() ?? null}::timestamp`,
            ),
          )
          .returning({ id: storeCouponUser.id });
        if (!reserved.length) {
          if (confirmation) throw new OrderQuoteReconfirmRequired(key);
          throw new ValidateException("优惠券状态或使用规则已变化，请重新确认");
        }
      }

      // New root only: preview and both idempotent-return paths have already exited.
      // Capture after resource claims, before final qualification/time guards. Any
      // missing schema/authority or later rejection must roll back this same transaction.
      const purchaseOrigin = runtime.requirePurchaseOrigin
        ? await recordPurchaseOriginEvidence(tx, { orderId: order.id, buyerId: uid }) : null;

      if (giftQuote) {
        await reserveOrderPromotionGifts(tx, { quote: giftQuote,
          orderId: order.id, uid, now, paidMember: activePaidMember });
        const giftCartIds = giftQuote.intent?.promotions.flatMap(campaign =>
          campaign.products.map(product => product.cart_id)) ?? [];
        const physicalCartIds = [...cartIds.map(String), ...giftCartIds].join(',');
        if (physicalCartIds.length > 2199) throw new ValidateException('满送订单行标识过长');
        const [physicalOrder] = await tx.update(storeOrder).set({ totalNum, cartId: physicalCartIds })
          .where(and(eq(storeOrder.id, order.id), eq(storeOrder.paid, 0), eq(storeOrder.status, 0)))
          .returning({ totalNum: storeOrder.totalNum });
        if (!physicalOrder || physicalOrder.totalNum !== totalNum)
          throw new ValidateException('满送赠品订单数量无法完整保存');
        order.totalNum = totalNum;
        order.cartId = physicalCartIds;
      }

      if (purchaseOrigin) await recordPurchasePhysicalOriginEvidence(tx, purchaseOrigin);

      // Persist the PHP "下单后打印" intent after every physical gift row and
      // the final order quantity are present. This remains in the same commit.
      await enqueueAutomaticReceiptPrintJobs(tx, [order], "created", now);

      if (couponResolution.template) await assertCheckoutCouponTemplate(tx, couponResolution.template, runtime.cashierOrdinaryCreation);
      const presaleTerms = orderItems[0]?.presale;
      const finalPresaleWindow = presaleTerms ? await protectPresalePrincipal(tx, uid, presaleTerms) : undefined;
      const finalMembershipWindow = membershipSnapshot ? await assertCheckoutMembershipSnapshot(tx, membershipSnapshot, runtime.cashierOrdinaryCreation) : undefined;
      const finalBrokerageWindow = brokerage.authority ? await assertCheckoutBrokerageAuthority(tx, brokerage.authority) : undefined;
      if (deliveryAddress) await assertDeliveryAddressSnapshot(tx, deliveryAddress);
      if (shippingSnapshot) await assertShippingTemplateSnapshot(tx, shippingSnapshot, templateIds, params.cityId);
      if (type === 2) await assertBargainCheckoutWindow(tx, bargainActivityId);
      // Protect duplicate-winner changes and absent/default keys until commit.
      // Re-read the same semantic projection; never consult KV inside this fence.
      await protectCheckoutPricingSources(tx);
      if (shippingType === 2 && !cashier && !ordinaryCounter) {
        const currentPickup = await readCheckoutPickupPolicy(tx, pickupStoreId);
        if (JSON.stringify(currentPickup) !== JSON.stringify(pickupPolicy))
          throw new ValidateException('自提门店信息已变化，请重新确认');
        pickupPolicy = currentPickup;
      }
      if (JSON.stringify(await loadOrderPricingConfig(tx, type === 0 && uid > 0)) !== JSON.stringify(pricingConfig)) {
        throw new ValidateException("订单计价配置或会员权益已变化，请重新确认");
      }
      if (confirmation) assertCheckoutConfirmation(confirmation, await confirmationFingerprint(), key);
      if (invoiceSelection) await persistCheckoutInvoice(tx, invoiceSelection, order, now);
      if (couponRow && (couponRow.startTime || couponRow.endTime)) {
        // A lock-only writer need not change the tuple, so an UPDATE predicate's
        // pre-wait clock is not sufficient. Check again after reservation and all
        // other blocking guards, on the database wall clock (legacy UTC timestamp).
        const valid = await tx.select({ id: storeCouponUser.id }).from(storeCouponUser).where(and(
          eq(storeCouponUser.id, couponRow.id), eq(storeCouponUser.uid, uid), eq(storeCouponUser.status, 3),
          sql`(${storeCouponUser.startTime} IS NULL OR ${storeCouponUser.startTime} <= (clock_timestamp() AT TIME ZONE 'UTC'))`,
          sql`(${storeCouponUser.endTime} IS NULL OR ${storeCouponUser.endTime} >= (clock_timestamp() AT TIME ZONE 'UTC'))`,
        )).limit(1);
        if (!valid.length) {
          if (confirmation) throw new OrderQuoteReconfirmRequired(key);
          throw new ValidateException("优惠券尚未生效或已过期");
        }
      }
      const promotionIds = [...new Set([...(promotionQuote?.lines.flatMap(line => line.promotionIds) ?? []),
        ...(giftQuote?.intent?.promotions.map(campaign => campaign.id) ?? [])])];
      if (promotionIds.length) {
        // Catalog/row locks protect the terms; the wall clock is checked after
        // all business waits, so an activity cannot expire during admission.
        const live = await tx.select({ id: storePromotions.id }).from(storePromotions).where(and(
          inArray(storePromotions.id, promotionIds), eq(storePromotions.pid, 0), eq(storePromotions.type, 1),
          eq(storePromotions.storeId, 0), eq(storePromotions.status, 1), eq(storePromotions.isDel, 0),
          sql`${storePromotions.startTime} <= floor(extract(epoch from clock_timestamp()))`,
          sql`${storePromotions.stopTime} >= floor(extract(epoch from clock_timestamp()))`,
        ));
        if (live.length !== promotionIds.length) throw new OrderQuoteReconfirmRequired(key);
      }
      // Origin/audit INSERTs can also wait. Persist them before the last pure
      // clock guard so a cashier card cannot expire during those waits.
      if(cashier)await captureCashierSecondCardCreation(tx,runtime.cashierSecondCardCreation!,order,await confirmationFingerprint());
      if(ordinary)await captureCashierOrdinaryCreation(tx,runtime.cashierOrdinaryCreation!,order,await confirmationFingerprint());
      if(cashier)await captureCashierFormConsumption(tx,cashier,order,preparedSystemForm);
      const finalCashierWindow = cashier && orderItems[0].sku.writeValid === 3
        ? sql`clock_timestamp() < to_timestamp(${orderItems[0].sku.writeEnd})` : undefined;
      const finalPricingWindow = and(finalActivityWindow, finalMembershipWindow, finalBrokerageWindow, finalPresaleWindow, finalCashierWindow);
      if (finalPricingWindow) {
        // No user/activity table read or new lock here: only the database wall clock
        // against the already protected bounds, after INSERT/SKU/address/form waits.
        const [window] = await tx.select({ valid: sql<boolean>`${finalPricingWindow}` })
          .from(sql`(VALUES (1)) AS activity_checkout_clock(n)`);
        if (!window?.valid) {
          if (confirmation) throw new OrderQuoteReconfirmRequired(key);
          throw new ValidateException("活动时间、会员或分佣资格已变化，请重新确认");
        }
      }
      // The earlier auth read can predate cancellation. Check after every
      // business wait and hold this row until commit. NOWAIT rolls the whole
      // transaction back if a user editor owns the row, avoiding SKU -> user
      // waits that would invert ordinary and points checkout or refund locks.
      if (uid > 0) {
        try {
          const [activeAccount] = await tx.select({ uid: userTable.uid, pwd: userTable.pwd }).from(userTable)
            .where(and(
              eq(userTable.uid, uid), eq(userTable.status, 1),
              eq(userTable.isDel, 0), isNull(userTable.deleteTime),
            ))
            .limit(1).for("update", { noWait: true });
          if (!activeAccount) throw new NotFoundException("用户不存在或已失效");
          if (invoiceSelection) assertCheckoutInvoiceActor(activeAccount, runtime.checkoutInvoiceActor);
        } catch (error) {
          let cause: unknown = error;
          for (let depth = 0; depth < 8 && cause && typeof cause === "object"; depth++) {
            if ("code" in cause && cause.code === "55P03") {
              throw new ValidateException("用户状态正在变化，请稍后重新确认");
            }
            if (!("cause" in cause) || cause.cause === cause) break;
            cause = cause.cause;
          }
          throw error;
        }
      }
      return order;
    });

    return { orderId: orderRow.orderId, key };
  }

  private orderListConditions(
    uid: number,
    opts: BuyerOrderReadOptions,
  ): SQL[] {
    const conditions: SQL[] = [
      eq(storeOrder.uid, uid),
      eq(storeOrder.isDel, 0),
      eq(storeOrder.isSystemDel, 0),
    ];
    if (opts.legacyPcRoot) {
      if (opts.status === undefined || ![-1, -2, -3].includes(opts.status)) {
        // PHP StoreOrder::searchPidAttr(0) expands to pid >= 0, including children.
        conditions.push(sql`${storeOrder.pid} >= 0`);
      }
    } else if (!opts.integralHistory) {
      if (opts.status === undefined || (opts.status >= 0 && opts.status <= 4)) {
        conditions.push(sql`${storeOrder.pid} >= 0`);
      } else if (opts.status < 0) {
        conditions.push(sql`${storeOrder.pid} <> -1`);
      }
    }
    if (opts.type === 105) conditions.push(eq(storeOrder.shippingType, 2));
    else if (opts.type === 106) conditions.push(eq(storeOrder.shippingType, 4));
    else if (opts.type === 107) conditions.push(inArray(storeOrder.shippingType, [1, 3]));
    else if (opts.type !== undefined) conditions.push(eq(storeOrder.type, opts.type));
    if (opts.refundType !== undefined) {
      const stages = [[0, 1, 2], [4], [5], [6], [0, 1, 2, 4, 5]][opts.refundType - 1];
      if (!stages) throw new ValidateException("退款筛选无效");
      conditions.push(inArray(storeOrder.refundType, stages));
    }
    if (opts.paid !== undefined) conditions.push(eq(storeOrder.paid, opts.paid));
    if (opts.search?.trim()) {
      const pattern = `%${opts.search.trim()}%`;
      conditions.push(or(
        ilike(storeOrder.orderId, pattern),
        ilike(storeOrder.realName, pattern),
        ilike(storeOrder.userPhone, pattern),
        sql`EXISTS (
          SELECT 1 FROM "user" AS account
          WHERE account.uid = ${storeOrder.uid}
            AND (account.nickname ILIKE ${pattern} OR account.phone ILIKE ${pattern}
              OR account.uid::text ILIKE ${pattern})
        )`,
        sql`EXISTS (
          SELECT 1 FROM store_order_cart_info AS cart
          JOIN store_product AS product ON product.id = cart.product_id
          WHERE cart.oid = ${storeOrder.id}
            AND (product.store_name ILIKE ${pattern} OR product.keyword ILIKE ${pattern})
        )`,
      )!);
    }
    if (opts.status !== undefined) {
      switch (opts.status) {
        case 0:
          conditions.push(
            eq(storeOrder.paid, 0),
            eq(storeOrder.status, 0),
            eq(storeOrder.refundStatus, 0),
          );
          break;
        case 1:
          conditions.push(
            eq(storeOrder.paid, 1),
            inArray(storeOrder.status, [0, 4]),
            inArray(storeOrder.refundStatus, [0, 3]),
            inArray(storeOrder.shippingType, [1, 3]),
          );
          break;
        case 2:
          conditions.push(
            eq(storeOrder.paid, 1),
            or(
              and(inArray(storeOrder.status, [1, 5]), eq(storeOrder.shippingType, 1)),
              and(inArray(storeOrder.status, [0, 5]), eq(storeOrder.shippingType, 2)),
            )!,
            inArray(storeOrder.refundStatus, [0, 3]),
          );
          break;
        case 3:
          conditions.push(
            eq(storeOrder.paid, 1),
            eq(storeOrder.status, 2),
            inArray(storeOrder.refundStatus, [0, 3]),
          );
          break;
        case 4:
          conditions.push(
            eq(storeOrder.paid, 1),
            eq(storeOrder.status, 3),
            inArray(storeOrder.refundStatus, [0, 3]),
          );
          break;
        case 5:
          conditions.push(
            eq(storeOrder.paid, 1),
            inArray(storeOrder.status, [0, 1, 5]),
            eq(storeOrder.shippingType, 2),
            inArray(storeOrder.refundStatus, [0, 3]),
          );
          break;
        case 6:
          conditions.push(
            eq(storeOrder.paid, 1),
            eq(storeOrder.status, 2),
            eq(storeOrder.shippingType, 2),
            inArray(storeOrder.refundStatus, [0, 3]),
          );
          break;
        case 7:
          conditions.push(
            eq(storeOrder.paid, 1),
            eq(storeOrder.status, 4),
            inArray(storeOrder.refundStatus, [0, 3]),
          );
          break;
        case 8:
          conditions.push(
            eq(storeOrder.paid, 1),
            inArray(storeOrder.status, [0, 1, 2, 5]),
            eq(storeOrder.shippingType, 2),
            inArray(storeOrder.refundStatus, [0, 3]),
          );
          break;
        case 9:
          conditions.push(
            eq(storeOrder.paid, 1),
            inArray(storeOrder.status, [2, 3]),
            inArray(storeOrder.refundStatus, [0, 3]),
          );
          break;
        case -1:
          conditions.push(eq(storeOrder.paid, 1), inArray(storeOrder.refundStatus, [1, 4]));
          break;
        case -2:
          conditions.push(eq(storeOrder.paid, 1), eq(storeOrder.refundStatus, 2));
          break;
        case -3:
          conditions.push(eq(storeOrder.paid, 1), inArray(storeOrder.refundStatus, [1, 2, 4]));
          break;
        default:
          throw new ValidateException("订单状态筛选无效");
      }
    }
    return conditions;
  }

  /** 订单列表 */
  async list(uid: number, opts: BuyerOrderReadOptions) {
    return this.readSnapshot((service) => service.readList(uid, opts));
  }

  /** Order headers, cart generations and pagination must share one MVCC snapshot.
   * Only database reads/local attachment signing belong inside this transaction. */
  private async readSnapshot<T>(read: (service: StoreOrderCreateService) => Promise<T>): Promise<T> {
    return withTx(this.container, async (db) => {
      await db.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      await db.execute(sql`SELECT set_config('statement_timeout',
        LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='statement_timeout'),0),5000)::text || 'ms',true)`);
      return read(new StoreOrderCreateService(createContainerFromDb(db), this.env));
    });
  }

  private async readList(uid: number, opts: BuyerOrderReadOptions) {
    const page = Math.max(1, Math.trunc(opts.page ?? 1));
    const limit = Math.max(1, Math.min(Math.trunc(opts.limit ?? 10), 100));
    const conditions = this.orderListConditions(uid, opts);
    const sort = opts.legacyPcRoot
      ? [desc(storeOrder.addTime), desc(storeOrder.id)]
      : opts.status === undefined && !opts.integralHistory
        ? [desc(storeOrder.id)]
        : [desc(storeOrder.addTime), desc(storeOrder.payTime), desc(storeOrder.id)];
    const orders = await this.container.db
      .select()
      .from(storeOrder)
      .where(and(...conditions))
      .orderBy(...sort)
      .limit(limit)
      .offset((page - 1) * limit);
    if (!orders.length) return [];
    const cartRows = await this.container.db
      .select()
      .from(storeOrderCartInfo)
      .where(inArray(storeOrderCartInfo.oid, orders.map((order) => order.id)))
      .orderBy(storeOrderCartInfo.id);
    const cartsByOrder = new Map<number, Array<Record<string, unknown>>>();
    const presentedCarts = await projectOrderPictures(this.container.db, this.env.APP_KEY,
      cartRows.map(cart => ({ ...cart, cartInfo: parseCartSnapshot(cart.cartInfo) })));
    for (const cart of presentedCarts) {
      const list = cartsByOrder.get(cart.oid) ?? [];
      list.push(cart);
      cartsByOrder.set(cart.oid, list);
    }
    return orders.map((order) => ({
      ...order,
      // 卡密只在经过订单归属校验的详情接口返回，避免列表接口批量暴露。
      virtualInfo: null,
      cartInfo: cartsByOrder.get(order.id) ?? [],
    }));
  }

  /** PHP PC order-list envelope with an exact count and owner-scoped rows. */
  async listLegacyPc(
    uid: number,
    opts: { status?: number; search?: string; page?: number; limit?: number },
  ) {
    const scoped = { ...opts, legacyPcRoot: true };
    return this.readSnapshot(async (service) => {
      const [list, countRows] = await Promise.all([
        service.readList(uid, scoped),
        service.container.db
          .select({ count: sql<number>`COUNT(*)::int` })
          .from(storeOrder)
          .where(and(...service.orderListConditions(uid, scoped))),
      ]);
      return { list, count: Number(countRows[0]?.count ?? 0) };
    });
  }

  /** 订单详情 */
  async detail(uid: number, orderId: string, integralHistory = false) {
    return this.readSnapshot((service) => service.readDetail(uid, orderId, integralHistory));
  }

  private async readDetail(uid: number, orderId: string, integralHistory: boolean) {
    const physical = /^[1-9]\d{0,9}$/.test(orderId) && Number(orderId) <= 2_147_483_647
      ? Number(orderId) : undefined;
    const identity = eq(storeOrder.orderId, orderId);
    // A public order number takes precedence over a physical ID or checkout key with the same spelling.
    const [order] = await this.container.db.select().from(storeOrder).where(and(
      eq(storeOrder.uid, uid), eq(storeOrder.isDel, 0), eq(storeOrder.isSystemDel, 0),
      integralHistory ? and(identity, eq(storeOrder.type, 4), eq(storeOrder.paid, 1))
        : or(identity, physical ? eq(storeOrder.id, physical) : undefined,
          orderId.trim() ? eq(storeOrder.unique, orderId) : undefined),
    )).orderBy(sql`CASE WHEN ${identity} THEN 0 WHEN ${storeOrder.id} = ${physical ?? 0} THEN 1 ELSE 2 END`,
      desc(storeOrder.id)).limit(1);
    if (!order) {
      throw new NotFoundException(integralHistory ? "积分订单不存在" : "订单不存在");
    }
    const cartInfos = await this.container.storeOrderCartInfoDao.getByOid(order.id);
    const splitOrders =
      order.pid === -1
        ? await this.container.db
            .select()
            .from(storeOrder)
            .where(
              and(
                eq(storeOrder.pid, order.id),
                eq(storeOrder.uid, uid),
                eq(storeOrder.isDel, 0),
                eq(storeOrder.isSystemDel, 0),
                integralHistory ? and(eq(storeOrder.type, 4), eq(storeOrder.paid, 1)) : undefined,
              ),
            )
            .orderBy(storeOrder.id)
        : [];
    const splitCartRows = splitOrders.length
      ? await this.container.db
          .select()
          .from(storeOrderCartInfo)
          .where(inArray(storeOrderCartInfo.oid, splitOrders.map((child) => child.id)))
          .orderBy(storeOrderCartInfo.id)
      : [];
    const splitCartsByOrder = new Map<number, Array<Record<string, unknown>>>();
    const presentedSplitCarts = await projectOrderPictures(this.container.db, this.env.APP_KEY,
      splitCartRows.map(cart => ({ ...cart, cartInfo: parseCartSnapshot(cart.cartInfo) })));
    for (const cart of presentedSplitCarts) {
      const list = splitCartsByOrder.get(cart.oid) ?? [];
      list.push(cart);
      splitCartsByOrder.set(cart.oid, list);
    }
    const [economizeRows, invoiceRows, promotionsDetail, writeoffRecords, pinkRows, pickupStoreRows] = await Promise.all([
      this.container.db
        .select()
        .from(storeOrderEconomize)
        .where(
          and(
            eq(storeOrderEconomize.orderId, order.orderId),
            eq(storeOrderEconomize.uid, uid),
          ),
        )
        .orderBy(desc(storeOrderEconomize.id))
        .limit(1),
      this.container.db
        .select()
        .from(storeOrderInvoice)
        .where(
          and(
            eq(storeOrderInvoice.orderId, order.id),
            eq(storeOrderInvoice.uid, uid),
            eq(storeOrderInvoice.isDel, 0),
          ),
        )
        .orderBy(desc(storeOrderInvoice.id))
        .limit(1),
      this.container.db
        .select({ allocation: storeOrderPromotions, promotion: storePromotions })
        .from(storeOrderPromotions)
        .leftJoin(storePromotions, eq(storePromotions.id, storeOrderPromotions.promotionsId))
        .where(eq(storeOrderPromotions.oid, order.id))
        .orderBy(storeOrderPromotions.id),
      this.container.db
        .select()
        .from(storeOrderWriteoff)
        .where(eq(storeOrderWriteoff.oid, order.id))
        .orderBy(desc(storeOrderWriteoff.addTime), desc(storeOrderWriteoff.id)),
      order.type === 3 && order.pinkId > 0
        ? this.container.db
            .select()
            .from(storePink)
            .where(eq(storePink.id, order.pinkId))
            .limit(1)
        : Promise.resolve([]),
      order.shippingType === 2 && order.storeId > 0
        ? this.container.db
            .select({
              id: systemStore.id,
              name: systemStore.name,
              phone: systemStore.phone,
              address: systemStore.address,
              detailedAddress: systemStore.detailedAddress,
              image: systemStore.image,
              latitude: systemStore.latitude,
              longitude: systemStore.longitude,
              validTime: systemStore.validTime,
              dayTime: systemStore.dayTime,
            })
            .from(systemStore)
            .where(eq(systemStore.id, order.storeId))
            .limit(1)
        : Promise.resolve([]),
    ]);
    const economize = economizeRows[0] ?? null;
    const membershipSavings = order.paid === 1 ? orderMembershipSavings(order, cartInfos) : null;
    const customForm = await readOrderSystemFormForOrder(
      this.container.db,
      new AttachmentService(this.container, this.env),
      order,
    );
    const orderLog = await readOrderLifecycleLog(this.container.db, order.id);
    return {
      ...order,
      order_log: orderLog,
      fictitiousContent: customerVisibleManualVirtualContent(order),
      virtualInfo:
        order.productType === 1 && order.paid === 1 && order.deliveryType === "fictitious"
          ? parseVirtualDeliveryInfo(order.virtualInfo)
          : null,
      customForm,
      economize,
      postagePrice: membershipSavings?.postagePrice ?? economize?.postagePrice ?? "0.00",
      memberPrice: membershipSavings?.memberPrice ?? economize?.memberPrice ?? "0.00",
      invoice: invoiceRows[0] ?? null,
      promotionsDetail: promotionsDetail.map(({ allocation, promotion }) => ({
        ...allocation,
        promotion,
      })),
      writeoffRecords,
      pinkStatus: pinkRows[0]?.status ?? null,
      pinkInfo: pinkRows[0] ?? null,
      pickupStore: pickupStoreRows[0] ?? null,
      refundEligibility: customerRefundEligibility(order, cartInfos),
      cartInfo: await projectOrderPictures(this.container.db, this.env.APP_KEY, cartInfos.map((ci) => ({
        ...ci,
        cartInfo: parseCartSnapshot(ci.cartInfo),
      }))),
      splitOrders: await Promise.all(splitOrders.map(async (child) => ({
        ...child,
        customForm: await readOrderSystemFormForOrder(this.container.db, new AttachmentService(this.container, this.env), child),
        fictitiousContent: customerVisibleManualVirtualContent(child),
        virtualInfo:
          child.productType === 1 && child.paid === 1 && child.deliveryType === "fictitious"
            ? parseVirtualDeliveryInfo(child.virtualInfo)
            : null,
        cartInfo: splitCartsByOrder.get(child.id) ?? [],
      }))),
    };
  }

  // ═══ 订单操作 (补全) ═════════════════════════════════════

  /** 确认收货 (order/take) */
  async take(uid: number, orderId: string): Promise<void> {
    const order = await this.container.storeOrderDao.findByOrderId(orderId);
    if (!order || order.uid !== uid) throw new NotFoundException("订单不存在");
    if (order.pid === -1 || order.supplierAllocationStatus === 1) {
      throw new ValidateException("请从拆分后的履约订单确认收货");
    }
    if (!order.paid) throw new ValidateException("订单未支付");
    if (order.shippingType === 2 || order.deliveryType === "send") {
      throw new ValidateException("该订单必须使用核销码完成履约");
    }
    if (order.status !== 1) throw new ValidateException("订单状态不允许收货");

    const completed = await completeOrderReceipt(this.container, this.env, {
      orderId: order.id,
      actor: "user",
      actorId: uid,
      message: "用户确认收货",
    });
    if (!completed) throw new ValidateException("订单已被处理");
  }

  /** 取消订单 (order/cancel, 未支付可取消) */
  async cancel(uid: number, orderId: string): Promise<void> {
    await cancelStoreOrder(this.container, { uid, orderId });
  }

  /** PHP deletion states: unpaid (cancel atomically), fully refunded, completed.
   * Never compensate a paid/refunded order or delete its payment audit root. */
  async del(uid: number, orderId: string): Promise<void> {
    if (!Number.isSafeInteger(uid) || uid <= 0 || typeof orderId !== 'string'
      || !orderId.trim() || orderId.length > 50) throw new ValidateException('订单标识无效');
    const initial = await this.container.storeOrderDao.findByOrderId(orderId);
    if (!initial || initial.uid !== uid || initial.isSystemDel) throw new NotFoundException("订单不存在");
    if (initial.isDel) throw new ValidateException('订单已删除');
    if (initial.paid === 0 && initial.status === 0) {
      // The cancellation service rechecks after its own activity/order locks.
      // Do not lock an order before the pink inventory boundary here.
      return cancelStoreOrder(this.container, { uid, orderId }, 'delete');
    }
    await withTx(this.container, async (tx) => {
      const rootId = initial.pid > 0 ? initial.pid : initial.id;
      await lockOrderSettlement(tx, rootId);
      const [root] = await tx.select().from(storeOrder).where(eq(storeOrder.id, rootId)).limit(1).for('update');
      if (rootId !== initial.id) await lockOrderSettlement(tx, initial.id);
      const [order] = rootId === initial.id ? [root] : await tx.select().from(storeOrder)
        .where(eq(storeOrder.id, initial.id)).limit(1).for('update');
      if (!order || order.uid !== uid || order.isSystemDel || order.orderId !== orderId) throw new NotFoundException('订单不存在');
      if (order.isDel) throw new ValidateException('订单已删除');
      if (!root || order.pid !== initial.pid || root.uid !== uid || root.isSystemDel || root.isDel
        || (order.pid > 0 && (root.pid !== -1 || order.paid !== root.paid || order.payType !== root.payType))
        || (root.supplierId !== order.supplierId && !(root.supplierId === 0 && root.supplierAllocationStatus === 2))
        || (root.storeId !== order.storeId && root.supplierAllocationStatus !== 2)) {
        throw new ValidateException('订单关联已变化，请刷新后重试');
      }
      if (order.pid < 0 || order.supplierAllocationStatus === 1) throw new ValidateException('请从拆分后的履约子单删除订单');
      // Refund execution owns its refund lock BEFORE order locks. A plain
      // snapshot read here avoids the reverse lock edge; new applications
      // serialize on the order settlement lock and recheck isDel afterward.
      const [pending] = await tx.select({ id: storeOrderRefund.id }).from(storeOrderRefund).where(and(
        eq(storeOrderRefund.storeOrderId, order.id), eq(storeOrderRefund.isCancel, 0), eq(storeOrderRefund.isDel, 0),
        inArray(storeOrderRefund.refundType, [0, 1, 2, 4, 5]),
      )).limit(1);
      if (pending || [1, 4].includes(order.refundStatus)) throw new ValidateException('退款处理中，不能删除订单');
      const cancelled = order.paid === 0 && order.status === -2;
      const terminal = order.paid === 1 && (order.refundStatus === 2 || (order.status === 3 && order.refundStatus === 0));
      if (!cancelled && !terminal) throw new ValidateException('订单状态不允许删除');
      const updated = await tx
        .update(storeOrder)
        .set({ isDel: 1 })
        .where(and(eq(storeOrder.id, order.id), eq(storeOrder.uid, uid), eq(storeOrder.isDel, 0), eq(storeOrder.isSystemDel, 0)))
        .returning({ id: storeOrder.id });
      if (!updated.length) throw new ValidateException("订单已删除");
      await tx.insert(storeOrderStatus).values({
        oid: order.id,
        changeType: "remove_order",
        changeMessage: "删除订单",
        changeTime: Math.floor(Date.now() / 1000),
      });
    });
  }

  /** Prepare fresh direct-buy selections using current catalogue authority. */
  async again(uid: number, orderId: unknown) {
    return repurchaseCustomerOrder(this.container, this.env, uid, orderId);
  }
}

function activityFreightIsInherited(item: OrderItem): boolean {
  return item.activityFreight === null && item.integralActivity === null;
}

interface OrderItem {
  presale: PresalePurchaseSnapshot | null;
  cart: Awaited<ReturnType<Container["storeCartDao"]["getByIds"]>>[number];
  product: NonNullable<Awaited<ReturnType<Container["storeProductDao"]["getById"]>>>;
  sku: NonNullable<Awaited<ReturnType<Container["storeProductAttrValueDao"]["getByUnique"]>>>;
  activitySku: typeof storeProductAttrValue.$inferSelect | null;
  integralActivity: typeof storeIntegral.$inferSelect | null;
  discountItem: ResolvedDiscountPackageItem | null;
  rawUnitPriceCents: number;
  unitPriceCents: number;
  priceType: "" | "level" | "member";
  memberUnitDiscountCents: number;
  promotion?: OrderPromotionQuoteLine;
  couponEligibleGrossCents?: number;
  activityName: string;
  activityImage: string;
  activityFreight: number | null;
  activityPostage: string | null;
  activityTempId: number | null;
  activityGiveIntegral: string | null;
}

function orderItemGrossCents(item: OrderItem): number {
  return item.promotion?.totalPriceCents ?? item.unitPriceCents * item.cart.cartNum;
}

function parseCartSnapshot(value: string | null): unknown {
  if (!value) return null;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return null;
  }
}
