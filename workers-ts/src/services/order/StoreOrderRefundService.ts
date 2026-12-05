import { recordWalletOrderRefundHistory } from './WalletOrderMoneyHistory';
import { loadUnpaidOrderGainIntegralProof } from './UnpaidOrderGainIntegralProof';
/**
 * 售后退款 Service (M4)
 *
 * 对应 PHP app/services/order/StoreOrderRefundServices.php
 *
 * 三个核心方法 (经探针验证):
 *   - applyRefund:  用户申请 (创建 refund 记录, 不改 order.refund_status)
 *   - agreeRefund:  管理员同意 → 已接通渠道实际退款 + 库存回退 + 积分回退
 *   - refuseRefund: 管理员拒绝
 *
 * 关键一致性:
 *   - 第三方渠道未接通时拒绝操作，绝不提前把订单标记为已退款
 *   - 库存回退 (regressionStock): 只在 order.status==0 且首次退款时执行 (防双退)
 *   - 积分回退: 新版按已退商品行累计补偿；无版本旧单兼容现金比例
 *   - 余额退 (yueRefund): user.now_money += refundPrice, 带 user_bill 流水
 */
import { and, asc, desc, eq, exists, gt, inArray, ne, notInArray, or, sql } from "drizzle-orm";
import {
  storeOrder,
  storeOrderCartInfo,
  storeOrderInvoice,
  storeOrderRefund,
  storeOrderRefundPayment,
  storeOrderStatus,
  storeDiscounts,
  storeSeckill,
  storeBargain,
  storeBargainUser,
  storeCombination,
  storeIntegral,
  storeProduct,
  storeProductAttrValue,
  user as userTable,
  userBill as userBillTable,
} from "@/models/schema";
import { withTx, type Container, type DbClient } from "@/lib/di";
import { readPermanentlyDeletedBaseInventory } from './PermanentlyDeletedBaseInventory';
import { lockOrderCompensationInventory } from "@/services/order/OrderCompensationInventoryLocks";
import type { Env } from "@/env";
import { ValidateException, NotFoundException } from "@/utils/errors";
import { emitOperationalEvent, operationalErrorCode } from "@/utils/observability";
import { recordSupplierRefund } from "@/services/supplier/SupplierFinanceService";
import {
  centsToDecimal,
  lockOrderSettlement,
  lockOrderSettlementUsers,
  reverseOrderBrokerage,
} from "@/services/order/OrderBrokerageService";
import { reverseOrderRewards } from "@/services/order/OrderRewardService";
import { AlipayRefundService } from "@/services/payment/AlipayRefundService";
import {
  amountToCents,
  type RefundProvider,
  type RefundProviderRequest,
  type RefundProviderResult,
  type RefundProviderStatus,
} from "@/services/payment/RefundGateway";
import { WechatApiError, WechatPayService } from "@/services/wechat/WechatPayService";
import { reconcileRefundedPink } from "@/services/activity/PinkLifecycleService";
import { lockPinkRefundOrders } from "@/services/activity/PinkInventoryLocks";
import { refundSuccessNoticeCommissionedTx } from '@/migrations/refundSuccessNotice';
import { enqueueOrderRefundSuccessNoticeEvent, enqueueOrderRefundRefusedNoticeEvent } from "@/services/order/OrderNotificationOutboxService";
import { resolveRefundReturnContact } from "@/services/order/RefundReturnContactService";
import { SystemConfigService } from "@/services/system/SystemConfigService";
import { assertVirtualProductRefundPolicy } from "@/services/order/VirtualProductRefundPolicy";
import { lockBargainInventory } from "@/services/activity/BargainInventoryLocks";
import { readBargainOrderParticipation } from "@/services/activity/BargainOrderSnapshot";
import { assertRefundQuantitiesHeld, releaseRefundQuantities, reserveRefundQuantities,
  readRefundQuantityReservation, MATERIALIZED_REFUND_VERSION,CUSTOMER_ROW_REFUND_VERSION,refundClaimCartKey,isMaterializedRefundClaim } from './RefundQuantityReservation';
import { quoteOrderRefundLineFinance } from './OrderSplitFinance';
import { loadRefundLineCompensation } from './RefundLineCompensation';
import { currentGenerationRefunds, loadRefundOrderGeneration } from './RefundOrderGeneration';
import { assertCashierZeroRefundOrigin, assertCashierZeroRefundRequest, authorizeCashierZeroRefund,
  type CashierZeroRefundCapability } from './CashierSecondCardOrigin';
import { assertAtomicRefundAdmission, assertAtomicRefundCompleted, lockAtomicRefundOrder } from './RefundAtomicMaterialization';
import { materializeCompletedRefundOrder } from './RefundOrderMaterialization';
import { assertFullGiftRefundAdmission, reverseWholeOrderPromotionGiftPoints } from './OrderPromotionGiftRefund';
import { readOrderPromotionGiftIntent } from '@/services/activity/OrderPromotionGiftSnapshot';
import {authorizeCustomerManualRefundApplication,persistCustomerManualRefundProof,isManualRefundOrder,type CustomerManualRefundApplicationCapability,type CustomerManualRefundExecutionCapability} from './CustomerManualRefund';
import {authorizeSupplierManualRefundApplication,persistSupplierManualRefundProof,type SupplierManualRefundApplicationCapability,type SupplierManualRefundExecutionCapability} from '@/services/supplier/SupplierManualRefundProof';
import {assertSupplierProactiveRefundAuthority,authorizeSupplierProactiveRefundApplication,type SupplierProactiveRefundApplicationCapability} from '@/services/supplier/SupplierProactiveRefundCapability';
import {supplierProactiveRefundApplicationNumber} from '@/services/supplier/SupplierProactiveRefundIdentity';
import {supplierProactiveRefundConflict} from '@/services/supplier/SupplierProactiveRefundInput';
import { assertRoutineRefundInstalledTx,assertRoutineRefundReadInTx } from '@/migrations/routineRefund';
import { admitRoutineRefundDispatchTx,readRoutineRefundDispatchTx,readRoutineRefundDispatchIdTx,routineRefundRootTx,
  type RoutineRefundDispatch } from '@/services/payment/RoutineRefundDispatch';
import { acceptRoutineRefundResultTx,assertRoutineRefundProjectionTx,assertRoutineRefundRetryTx,
  hasRoutineRefundResult } from '@/services/payment/RoutineRefundProvider';

const REFUND_LOCK_NAMESPACE = 63841;
const REQUEST_LEASE_SECONDS = 120;

export type RefundFinalizationOutcome = "completed" | "already-completed";

export interface RefundExecutionResult {
  completed: boolean;
  status: RefundProviderStatus | "BALANCE_SUCCESS" | "CASH_SUCCESS" | "ZERO_SUCCESS";
}

/**
 * Optional caller boundary for privileged refund execution.
 *
 * Supplier and Out API callers must bind the refund they authorized to the
 * exact business identity and amount that the core later executes.  The
 * checks are repeated inside the short database phase immediately before a
 * balance finalization or third-party payment intent is created.
 */
export interface RefundExecutionScope {
  /** Live, server-issued global customer admission; never a JSON request flag. */
  manualRefund?: CustomerManualRefundExecutionCapability;
  /** Independent genuine Supplier realm; conflicting admissions are rejected. */
  supplierManualRefund?: SupplierManualRefundExecutionCapability;
  supplierProactiveRefundCapability?: SupplierProactiveRefundApplicationCapability;
  expectedStoreId?: number;
  expectedSupplierId?: number;
  expectedUid?: number;
  expectedRefundOrderId?: string;
  expectedStoreOrderId?: number;
  expectedRefundAmountCents?: number;
  expectedRefundedAmountCents?: number;
  requireSystemVisible?: boolean;
  requirePaid?: boolean;
  /** Customer work alone accepts 255 Unicode code points; legacy callers keep
   * their existing UTF-16 limit. This server policy requires locked authority. */
  reasonCodePoints?: boolean;
  /** Idempotent privileged actor evidence recorded before provider I/O. */
  executionAudit?: RefundDecisionAudit;
  /**
   * Optional caller authorization that must run before the refund/order locks.
   * Kefu uses this to serialize against conversation transfer and prove that
   * the agent still owns the customer at the exact refund decision boundary.
   */
  authorizeBeforeRefundLock?: (
    tx: DbClient,
    refund: typeof storeOrderRefund.$inferSelect,
  ) => Promise<void>;
  /** SQL-only privileged admission after refund/order locks. Repeated before
   * balance settlement or provider admission, never on provider callbacks. */
  authorizeLockedDecision?: (
    tx: DbClient,
    refund: typeof storeOrderRefund.$inferSelect,
    order: typeof storeOrder.$inferSelect,
  ) => Promise<void>;
  /** Optional SQL-only durable decision evidence, committed atomically with the
   * business transition or provider admission. Never called by provider callbacks. */
  recordLockedDecision?: (
    tx: DbClient,
    outcome: 'return-approved' | 'refused' | 'balance-settled' | 'provider-admitted',
  ) => Promise<void>;
}

type RefundExecutionScopeInput = number | RefundExecutionScope;

export interface ApplyOrderRefundInput {
  manualRefundCapability?: CustomerManualRefundApplicationCapability;
  supplierManualRefundCapability?: SupplierManualRefundApplicationCapability;
  supplierProactiveRefundCapability?: SupplierProactiveRefundApplicationCapability;
  uid: number;
  orderId: string;
  refundReason: string;
  refundExplain: string;
  refundImg?: string;
  applyType: number;
  /** Server-only business policy. Authentication remains the caller's locked
   * authorizeApplication callback; a store manager is never a system_admin. */
  privilegedActor?: "admin" | "store-manager" | "customer-work" | "erp" | "supplier";
  /** Trusted customer policy, never forwarded from public HTTP payloads. */
  selectorNamespace?: 'row';
  cartIds?: number[];
  cartSelections?: Array<{ cartId: number; cartNum: number }>;
  /** Privileged callers can require the server-side quote to match exactly. */
  expectedRefundAmountCents?: number;
  /** Stable internal identifier for privileged at-least-once applications. */
  applicationOrderId?: string;
  /** A separate durable creation ledger owns replay. An unexpected business
   * row with this number is an inconsistency, not proof of this operation. */
  requireNewApplication?: boolean;
  /** Explicit Admin goodwill/partial cash amount, at most the authoritative
   * selected-goods quote. Requires locked authorization; never customer input
   * forwarded verbatim. expectedRefundAmountCents still binds the quote. */
  requestedRefundAmountCents?: number;
  /** Internal SQL-only authorization, under the order lock and before a NEW
   * application. A committed idempotent replay does not re-run admission. */
  authorizeApplication?: (tx: DbClient, order: typeof storeOrder.$inferSelect) => Promise<void>;
  /** SQL-only final admission after the exact quote has been prepared, before
   * inserting any application/audit. Used to bind an Admin's reviewed snapshot. */
  authorizePreparedApplication?: (tx: DbClient, quote: OrderRefundApplicationQuote) => Promise<void>;
  /** SQL-only policy resolution after acquiring the order lock. */
  resolveRefundTimeDays?: (tx: DbClient) => Promise<number>;
  /** Optional immutable actor audit committed with the application row. */
  audit?: {
    changeType: string;
    changeMessage: string;
  };
}

export interface RefundDecisionAudit {
  changeType: string;
  changeMessage: string;
}

interface RefundCartSelection {
  cartId: number;
  cartNum?: number;
  rowOnly?: true;
}

interface RefundApplicationOptions {
  reuseExisting: boolean;
  refundTimeDays: number;
  quoteOnly?: boolean;
  /** Server-only candidate admission, persisted in the reservation version. */
  materializeOrders?: true;
  /** Fixed customer/Admin entry policy, never taken from request or config. */
  admitWholeOrderFullGifts?: true;
  /** Live server object, only admitted by the dedicated internal creator. */
  cashierZeroRefund?: CashierZeroRefundCapability;
}

/** Internal read result, not an HTTP response: order/cart rows may contain
 * private fields. Public callers must explicitly project their response. */
export interface OrderRefundApplicationQuote {
  order: typeof storeOrder.$inferSelect;
  carts: Array<typeof storeOrderCartInfo.$inferSelect>;
  previousRefunds: Array<typeof storeOrderRefund.$inferSelect>;
  refundTimeDays: number;
  receivedAt: number | null;
  refundNum: number;
  quotedPrice: string;
  items: Array<{ cartId: number; cartNum: number }>;
}

interface RefundPricingLine {
  cartId: number;
  cartNum: number;
  lineCents: number;
}

export function isRefundWindowOpen(
  receivedAt: number,
  refundTimeDays: number,
  now: number,
): boolean {
  if (!Number.isSafeInteger(refundTimeDays) || refundTimeDays < 0) {
    throw new ValidateException("售后期限配置无效");
  }
  if (refundTimeDays === 0 || receivedAt <= 0) return true;
  if (!Number.isSafeInteger(receivedAt) || !Number.isSafeInteger(now) || now < 0) {
    throw new ValidateException("订单收货时间无效");
  }
  return receivedAt + refundTimeDays * 86_400 >= now;
}

function parseRefundTimeDays(value: string): number {
  const normalized = value.trim() || "0";
  if (!/^\d+$/.test(normalized)) throw new ValidateException("售后期限配置无效");
  const days = Number(normalized);
  if (!Number.isSafeInteger(days) || days > 36_500) {
    throw new ValidateException("售后期限配置无效");
  }
  return days;
}

/**
 * Allocate the authoritative order cash total over immutable cart snapshots,
 * then return only the newly selected quantity. BigInt keeps the proportional
 * allocation exact even near PostgreSQL numeric limits.
 */
export function calculateAuthoritativeRefundCents(
  paidCents: number,
  lines: RefundPricingLine[],
  completedQuantities: ReadonlyMap<number, number>,
  selections: ReadonlyArray<{ cartId: number; cartNum: number }>,
): number {
  if (!Number.isSafeInteger(paidCents) || paidCents < 0 || !lines.length) {
    throw new ValidateException("订单退款金额快照无效");
  }
  const seen = new Set<number>();
  for (const line of lines) {
    if (
      !Number.isSafeInteger(line.cartId) || line.cartId <= 0 || seen.has(line.cartId) ||
      !Number.isSafeInteger(line.cartNum) || line.cartNum <= 0 ||
      !Number.isSafeInteger(line.lineCents) || line.lineCents < 0
    ) {
      throw new ValidateException("订单退款商品快照无效");
    }
    seen.add(line.cartId);
  }

  const rawWeights = lines.map((line) => line.lineCents);
  const weights = rawWeights.some((weight) => weight > 0)
    ? rawWeights
    : lines.map((line) => line.cartNum);
  const totalWeight = weights.reduce((sum, weight) => sum + BigInt(weight), 0n);
  if (totalWeight <= 0n) throw new ValidateException("订单退款商品金额无效");
  const total = BigInt(paidCents);
  const allocations = weights.map((weight) => Number(total * BigInt(weight) / totalWeight));
  const fractions = weights.map((weight, index) => ({
    index,
    remainder: total * BigInt(weight) % totalWeight,
  }));
  let centsLeft = paidCents - allocations.reduce((sum, value) => sum + value, 0);
  fractions.sort((left, right) =>
    left.remainder === right.remainder
      ? left.index - right.index
      : left.remainder > right.remainder ? -1 : 1);
  for (let index = 0; index < centsLeft; index += 1) {
    allocations[fractions[index].index] += 1;
  }

  const lineById = new Map(lines.map((line, index) => [line.cartId, { line, allocation: allocations[index] }]));
  let refundCents = 0;
  for (const selection of selections) {
    const entry = lineById.get(selection.cartId);
    if (!entry) throw new ValidateException("退款商品不属于当前订单");
    const completed = completedQuantities.get(selection.cartId) ?? 0;
    const end = completed + selection.cartNum;
    if (
      !Number.isSafeInteger(completed) || completed < 0 ||
      !Number.isSafeInteger(selection.cartNum) || selection.cartNum <= 0 ||
      end > entry.line.cartNum
    ) {
      throw new ValidateException("退款商品件数超过可退数量");
    }
    const allocation = BigInt(entry.allocation);
    const denominator = BigInt(entry.line.cartNum);
    const before = allocation * BigInt(completed) / denominator;
    const after = allocation * BigInt(end) / denominator;
    refundCents += Number(after - before);
  }
  if (!Number.isSafeInteger(refundCents) || refundCents < 0 || refundCents > paidCents) {
    throw new ValidateException("退款金额计算失败");
  }
  return refundCents;
}

function refundSnapshotLineCents(cart: typeof storeOrderCartInfo.$inferSelect): number {
  let snapshot: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(cart.cartInfo ?? "{}");
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      snapshot = parsed as Record<string, unknown>;
    }
  } catch {
    snapshot = {};
  }
  const summed = amountToCents(String(snapshot.sum_true_price ?? snapshot.sumTruePrice ?? ""));
  if (summed !== null && summed >= 0) return summed;
  const product = snapshot.productInfo && typeof snapshot.productInfo === "object"
    ? snapshot.productInfo as Record<string, unknown>
    : {};
  const sku = snapshot.sku && typeof snapshot.sku === "object"
    ? snapshot.sku as Record<string, unknown>
    : {};
  const unit = amountToCents(String(
    snapshot.truePrice ?? snapshot.true_price ?? product.truePrice ?? product.price ?? sku.price ?? "",
  ));
  if (unit === null || unit < 0 || !Number.isSafeInteger(unit * cart.cartNum)) return 0;
  return unit * cart.cartNum;
}

function normalizeRefundExecutionScope(
  input?: RefundExecutionScopeInput,
): RefundExecutionScope | undefined {
  if (input === undefined) return undefined;
  const scope=typeof input === "number" ? { expectedSupplierId: input } : input;
  if(scope.manualRefund&&scope.supplierManualRefund)throw new ValidateException('不能混用两种人工退款主体');
  return scope;
}

function assertRefundExecutionScope(
  refund: typeof storeOrderRefund.$inferSelect,
  order: typeof storeOrder.$inferSelect,
  scope?: RefundExecutionScope,
): void {
  if (!scope) return;
  if (
    (scope.expectedStoreId !== undefined &&
      (refund.storeId !== scope.expectedStoreId || order.storeId !== scope.expectedStoreId)) ||
    (scope.expectedSupplierId !== undefined &&
      (refund.supplierId !== scope.expectedSupplierId ||
        order.supplierId !== scope.expectedSupplierId)) ||
    (scope.expectedUid !== undefined &&
      (refund.uid !== scope.expectedUid || order.uid !== scope.expectedUid)) ||
    (scope.expectedRefundOrderId !== undefined &&
      refund.orderId !== scope.expectedRefundOrderId) ||
    (scope.expectedStoreOrderId !== undefined &&
      (refund.storeOrderId !== scope.expectedStoreOrderId ||
        order.id !== scope.expectedStoreOrderId)) ||
    (scope.requireSystemVisible && (order.isSystemDel !== 0 || order.isDel !== 0))
  ) {
    throw new NotFoundException("退款记录不存在或不属于当前操作范围");
  }
  if (refund.supplierId !== order.supplierId || refund.uid !== order.uid) {
    throw new ValidateException("售后记录与订单归属不一致，请先完成数据核对");
  }
  if (scope.requirePaid && order.paid !== 1) {
    throw new ValidateException("原订单未支付，不能执行退款");
  }
  if (scope.expectedRefundAmountCents !== undefined) {
    const refundCents = amountToCents(refund.refundPrice);
    if (refundCents !== scope.expectedRefundAmountCents) {
      throw new ValidateException("退款金额与售后单可退金额不一致");
    }
    if (
      refund.refundType === 6 &&
      amountToCents(refund.refundedPrice) !== scope.expectedRefundAmountCents
    ) {
      throw new ValidateException("历史已退款金额与售后单金额不一致，请先人工核对");
    }
  }
  if (
    scope.expectedRefundedAmountCents !== undefined &&
    amountToCents(refund.refundedPrice) !== scope.expectedRefundedAmountCents
  ) {
    throw new ValidateException("历史已退款金额已变化，请刷新后重试");
  }
}

function assertPaymentOrderScope(
  paymentOrder: typeof storeOrder.$inferSelect,
  scope?: RefundExecutionScope,
): void {
  if (!scope) return;
  if (
    (scope.expectedStoreId !== undefined && paymentOrder.storeId !== scope.expectedStoreId) ||
    (scope.expectedUid !== undefined && paymentOrder.uid !== scope.expectedUid) ||
    (scope.requireSystemVisible &&
      (paymentOrder.isSystemDel !== 0 || paymentOrder.isDel !== 0))
  ) {
    throw new ValidateException("原支付订单与售后操作范围不一致，请先完成数据核对");
  }
}

async function recordRefundExecutionAuditOnce(
  tx: DbClient,
  orderId: number,
  auditInput?: RefundDecisionAudit,
): Promise<void> {
  if (!auditInput) return;
  const audit = normalizeRefundDecisionAudit(auditInput, auditInput);
  const existing = await tx
    .select({ id: storeOrderStatus.id })
    .from(storeOrderStatus)
    .where(and(
      eq(storeOrderStatus.oid, orderId),
      eq(storeOrderStatus.changeType, audit.changeType),
      eq(storeOrderStatus.changeMessage, audit.changeMessage),
    ))
    .limit(1);
  if (existing[0]) return;
  await tx.insert(storeOrderStatus).values({
    oid: orderId,
    changeType: audit.changeType,
    changeMessage: audit.changeMessage,
    changeTime: Math.floor(Date.now() / 1_000),
  });
}

/** Every entry, including the exported local finalizer, must independently
 * bind this execution to its real whole-goods application and original UUID. */
async function assertSupplierProactiveRefundExecution(tx:DbClient,refund:typeof storeOrderRefund.$inferSelect,
  order:typeof storeOrder.$inferSelect,scope?:RefundExecutionScope):Promise<void> {
  if(!scope?.supplierProactiveRefundCapability)return;
  if(scope.manualRefund)throw new ValidateException('供应商主动退款不能借用Customer执行能力');
  const claim=readRefundQuantityReservation(refund);
  const carts=await tx.select().from(storeOrderCartInfo).where(eq(storeOrderCartInfo.oid,order.id)).orderBy(asc(storeOrderCartInfo.id)).limit(201).for('update');
  const admission=await authorizeSupplierProactiveRefundApplication(tx,scope.supplierProactiveRefundCapability,order,carts);
  if(admission.phase!=='execution'||!admission.intent||admission.intent.refund_price!==refund.refundPrice||refund.applyType!==4
    ||refund.orderId!==supplierProactiveRefundApplicationNumber(admission.intent.actor_id,admission.intent.operation_id)
    ||claim?.version!==CUSTOMER_ROW_REFUND_VERSION||refund.refundNum!==order.totalNum||claim.items.length!==carts.length
    ||carts.some(row=>claim.items.find(item=>item.rowId===row.id)?.cartNum!==row.cartNum))
    throw new ValidateException('主动退款执行须保留原操作、整单商品及实际金额凭据');
}

async function lockRefundExecutionSnapshot(
  tx: DbClient,
  refundId: number,
  scope?: RefundExecutionScope,
  requireMaterializationAdmission = true,
) {
  const preliminary = (await tx
    .select()
    .from(storeOrderRefund)
    .where(eq(storeOrderRefund.id, refundId))
    .limit(1))[0];
  if (!preliminary) throw new NotFoundException("退款记录不存在");
  await scope?.authorizeBeforeRefundLock?.(tx, preliminary);
  await lockRefundExecution(tx, refundId);
  const refunds = await tx
    .select()
    .from(storeOrderRefund)
    .where(eq(storeOrderRefund.id, refundId))
    .limit(1)
    .for("update");
  const refund = refunds[0];
  if (!refund) throw new NotFoundException("退款记录不存在");
  const claim = readRefundQuantityReservation(refund);
  if (isMaterializedRefundClaim(claim) && refund.refundType !== 6) {
    await lockAtomicRefundOrder(tx, refund.storeOrderId);
  }
  await lockOrderSettlement(tx, refund.storeOrderId);
  const orders = await tx
    .select()
    .from(storeOrder)
    .where(eq(storeOrder.id, refund.storeOrderId))
    .limit(1)
    .for("update");
  const order = orders[0];
  if (!order) throw new NotFoundException("订单不存在");
  assertRefundExecutionScope(refund, order, scope);
  await assertSupplierProactiveRefundExecution(tx,refund,order,scope);
  await scope?.authorizeLockedDecision?.(tx, refund, order);
  if (refund.refundType !== 6) {
    if (!refund.isCancel && !refund.isDel && [0, 1, 2, 4, 5].includes(refund.refundType)) {
      await assertRefundQuantitiesHeld(tx, refund);
    }
    await loadRefundOrderGeneration(tx, order);
    if (requireMaterializationAdmission && readOrderPromotionGiftIntent(order.promotionsGive)) {
      const giftRows = await tx.select().from(storeOrderCartInfo).where(eq(storeOrderCartInfo.oid, order.id))
        .orderBy(asc(storeOrderCartInfo.id)).limit(201).for('update');
      await assertFullGiftRefundAdmission(tx, order, giftRows,
        new Map(claim?.items.map(item => [refundClaimCartKey(item), item.cartNum]) ?? []),
        refund.refundPrice, isMaterializedRefundClaim(claim));
    }
    if (requireMaterializationAdmission && isMaterializedRefundClaim(claim)) {
      await assertAtomicRefundAdmission(tx, order, new Map(claim.items.map(item => [refundClaimCartKey(item), item.cartNum])), true, refund.refundPrice,undefined,scope?.supplierProactiveRefundCapability);
    }
    await assertPersistedVirtualProductRefundPolicy(tx, order, refund);
  } else if (isMaterializedRefundClaim(claim)) {
    await assertAtomicRefundCompleted(tx, refund);
  }
  return { refund, order };
}

async function assertPersistedVirtualProductRefundPolicy(
  tx: DbClient,
  order: typeof storeOrder.$inferSelect,
  refund: typeof storeOrderRefund.$inferSelect,
): Promise<void> {
  const carts = await tx
    .select()
    .from(storeOrderCartInfo)
    .where(eq(storeOrderCartInfo.oid, order.id))
    .orderBy(asc(storeOrderCartInfo.id));
  if (!carts.length) throw new Error("订单缺少商品快照，不能安全退款");
  const selections = parseRefundCartSelections(refund.cartInfo);
  const selected = selections.length
    ? selections.map((selection) => {
        const matches = carts.filter((cart) =>
          selection.rowOnly?cart.id===selection.cartId:cart.id === selection.cartId || Number(cart.cartId) === selection.cartId);
        if (matches.length !== 1) throw new ValidateException("退款商品快照无法唯一定位");
        return matches[0];
      })
    : carts;
  if (new Set(selected.map((cart) => cart.id)).size !== selected.length) {
    throw new ValidateException("退款商品快照重复");
  }
  await assertVirtualProductRefundPolicy(tx, order, selected, {
    applyType: refund.applyType,
    allowIrreversibleSecretRefund: refund.applyType === 4,
  });
}

/**
 * Commit the business side effects of a provider-confirmed or balance refund.
 *
 * This is exported so the exact production transaction can be exercised against
 * PostgreSQL/Hyperdrive. The refund and order advisory locks serialize duplicate
 * callbacks and distinct partial refunds for the same order.
 */
export async function finalizeStoreOrderRefund(
  container: Container,
  refundId: number,
  now = Math.floor(Date.now() / 1000),
  scopeInput?: RefundExecutionScopeInput,
  env?: Env,
): Promise<RefundFinalizationOutcome> {
  const scope = normalizeRefundExecutionScope(scopeInput);
  return withTx(container, async (tx) => {
    const preliminary = (await tx
      .select()
      .from(storeOrderRefund)
      .where(eq(storeOrderRefund.id, refundId))
      .limit(1))[0];
    if (!preliminary) throw new NotFoundException("退款记录不存在");
    await scope?.authorizeBeforeRefundLock?.(tx, preliminary);
    await lockRefundExecution(tx, refundId);
    const refunds = await tx
      .select()
      .from(storeOrderRefund)
      .where(eq(storeOrderRefund.id, refundId))
      .limit(1)
      .for("update");
    const refund = refunds[0];
    if (!refund) throw new NotFoundException("退款记录不存在");

    // Distinct refund rows can complete concurrently. The order lock makes the
    // cumulative amount check and all proportional compensation deterministic.
    const claim = readRefundQuantityReservation(refund);
    const materializeOrders = claim?.version === MATERIALIZED_REFUND_VERSION || claim?.version === CUSTOMER_ROW_REFUND_VERSION;
    const pendingMaterialization = materializeOrders && refund.refundType !== 6;
    const pinkOrdersLocked = pendingMaterialization ? false : await lockPinkRefundOrders(tx, refund.storeOrderId);
    if (pendingMaterialization) await lockAtomicRefundOrder(tx, refund.storeOrderId);
    await lockOrderSettlement(tx, refund.storeOrderId);
    if (refund.isCancel || refund.isDel) throw new ValidateException("退款申请已取消或删除");

    const orders = await tx
      .select()
      .from(storeOrder)
      .where(eq(storeOrder.id, refund.storeOrderId))
      .limit(1)
      .for("update");
    const order = orders[0];
    if (!order) throw new NotFoundException("订单不存在");
    if (order.type === 3 && !pinkOrdersLocked) throw new ValidateException("拼团订单类型已变化，请重试");
    assertRefundExecutionScope(refund, order, scope);
    await assertSupplierProactiveRefundExecution(tx,refund,order,scope);
    await scope?.authorizeLockedDecision?.(tx, refund, order);
    if(order.payType==='weixin'&&amountToCents(refund.refundPrice)!>0&&await assertRoutineRefundReadInTx(tx)){
      if(!env)throw new ValidateException('原账号退款完成凭据缺少服务端验证环境');
      await assertRoutineRefundProjectionTx(tx,env,refund.id);
    }
    if (refund.refundType === 6) {
      if (materializeOrders) await assertAtomicRefundCompleted(tx, refund);
      return "already-completed";
    }
    if (![0, 1, 2, 4, 5].includes(refund.refundType)) {
      throw new ValidateException("售后状态不允许完成退款");
    }
    const quantitiesAlreadyReserved = await assertRefundQuantitiesHeld(tx, refund);
    if (readOrderPromotionGiftIntent(order.promotionsGive)) {
      const giftRows = await tx.select().from(storeOrderCartInfo).where(eq(storeOrderCartInfo.oid, order.id))
        .orderBy(asc(storeOrderCartInfo.id)).limit(201).for('update');
      await assertFullGiftRefundAdmission(tx, order, giftRows,
        new Map(claim?.items.map(item => [refundClaimCartKey(item), item.cartNum]) ?? []), refund.refundPrice, materializeOrders);
    }
    await assertPersistedVirtualProductRefundPolicy(tx, order, refund);

    const refundCents = amountToCents(refund.refundPrice);
    const paidCents = amountToCents(order.payPrice);
    if (refundCents === null || refundCents < 0) throw new ValidateException("退款金额无效");
    if (paidCents === null || paidCents < 0) throw new ValidateException("订单实付金额无效");

    if(scope?.manualRefund&&scope.supplierManualRefund)throw new ValidateException('不能混用两种人工退款主体');
    const manualRefund=scope?.manualRefund??scope?.supplierManualRefund;
    if(scope?.manualRefund)await persistCustomerManualRefundProof(tx,scope.manualRefund,refund,order);
    if(scope?.supplierManualRefund)await persistSupplierManualRefundProof(tx,scope.supplierManualRefund,refund,order);
    if (refundCents > 0 && order.payType !== "yue" && !manualRefund) {
      const payment = await getRefundPaymentRow(tx, refundId);
      if (!payment || payment.providerStatus !== "SUCCESS") {
        throw new ValidateException("支付渠道尚未确认退款成功");
      }
      if (payment.requestAmount !== refundCents) {
        throw new ValidateException("退款金额与支付渠道确认金额不一致");
      }
    }

    const generation = await loadRefundOrderGeneration(tx, order);
    // The resolver validates surviving rows before excluding exact materialized
    // claims. No ID/time cutoff or rewritten association defines this scope.
    const totals = await tx
      .select({
        amount: sql<string>`COALESCE(SUM(${storeOrderRefund.refundedPrice}), 0)`,
        num: sql<number>`COALESCE(SUM(${storeOrderRefund.refundNum}), 0)::int`,
      })
      .from(storeOrderRefund)
      .where(
        and(
          eq(storeOrderRefund.storeOrderId, order.id),
          eq(storeOrderRefund.refundType, 6),
          eq(storeOrderRefund.isCancel, 0),
          eq(storeOrderRefund.isDel, 0),
          generation?.materialized.size ? notInArray(storeOrderRefund.id, [...generation.materialized.keys()]) : undefined,
        ),
      );
    const previousCents = amountToCents(totals[0]?.amount ?? "0.00");
    if (previousCents === null || previousCents < 0) {
      throw new ValidateException("历史累计退款金额无效");
    }
    const cumulativeCents = previousCents + refundCents;
    if (!Number.isSafeInteger(cumulativeCents) || cumulativeCents > paidCents) {
      throw new ValidateException("累计退款金额超过订单实付金额");
    }
    const previousNum = totals[0]?.num ?? 0;
    const cumulativeNum = previousNum + refund.refundNum;
    if (!Number.isSafeInteger(cumulativeNum) || cumulativeNum > order.totalNum) {
      throw new ValidateException("累计退款数量超过订单商品数量");
    }
    const pureIntegralOrder = paidCents === 0 && order.type === 4 && order.payIntegral > 0;

    const zeroCashierQuantityReturn=materializeOrders&&paidCents===0&&order.payType==='cash';
    if(zeroCashierQuantityReturn&&!manualRefund){
      const zeroRows=await tx.select().from(storeOrderCartInfo).where(eq(storeOrderCartInfo.oid,order.id))
        .orderBy(asc(storeOrderCartInfo.id)).limit(201).for('update');
      await assertCashierZeroRefundOrigin(tx,order,zeroRows,true);
    }

    // Validate the locked claim against every line before activity/user locks
    // and financial writes. Keep the original refund/payment/ledger identities.
    const lineCompensation = await loadRefundLineCompensation(tx, order.id, {
      order: { ...order, refundPrice: centsToDecimal(cumulativeCents) }, refund,
    });
    const invoiceSnapshot = materializeOrders ? await assertAtomicRefundAdmission(tx, order,
      new Map(claim.items.map(item => [refundClaimCartKey(item), item.cartNum])), true, refund.refundPrice,undefined,scope?.supplierProactiveRefundCapability) : undefined;

    // Seckill create/cancel serialize inventory on the child activity. Take that
    // lock BEFORE settlement users as well as SKU writes, not inside late stock
    // restoration. Stopped/missing activities retain the existing refund policy.
    if (order.type === 1 && order.status === 0 && order.activityId > 0) {
      await tx.select({ id: storeSeckill.id }).from(storeSeckill)
        .where(eq(storeSeckill.id, order.activityId)).limit(1).for("update");
    }
    // Resolve legacy aliases once, and keep exactly that activity locked before
    // settlement users/SKUs. A later lookup must not choose another inventory.
    const bargainInventory = order.type === 2 && order.status === 0
      ? await lockBargainRefundInventory(tx, order) : null;

    const refundAmount = centsToDecimal(refundCents);
    const cumulativeAmount = centsToDecimal(cumulativeCents);
    const updated = await tx
      .update(storeOrderRefund)
      .set({ refundType: 6, refundedTime: now, refundedPrice: refundAmount })
      .where(
        and(
          eq(storeOrderRefund.id, refundId),
          ne(storeOrderRefund.refundType, 6),
          eq(storeOrderRefund.isCancel, 0),
          eq(storeOrderRefund.isDel, 0),
        ),
      )
      .returning({ id: storeOrderRefund.id });
    if (!updated[0]) return "already-completed";

    await lockOrderSettlementUsers(tx, order, lineCompensation?.earnedIncome?.orderId);
    const fullyRefunded = pureIntegralOrder || zeroCashierQuantityReturn || Boolean(manualRefund)&&paidCents===0
      ? cumulativeNum >= order.totalNum
      : cumulativeCents >= paidCents;
    await tx
      .update(storeOrder)
      .set({
        refundStatus: fullyRefunded ? 2 : 3,
        refundType: 6,
        refundPrice: cumulativeAmount,
      })
      .where(eq(storeOrder.id, order.id));
    await reconcileRefundedPink(
      tx,
      { ...order, refundStatus: fullyRefunded ? 2 : 3 },
      now,
    );
    if (!materializeOrders) await tx
      .update(storeOrderInvoice)
      .set({ isRefund: 1 })
      .where(eq(storeOrderInvoice.orderId, order.id));
    await reverseOrderRewards(tx, order, cumulativeCents, now, cumulativeNum, lineCompensation);
    await reverseWholeOrderPromotionGiftPoints(tx, order, now);
    await reverseOrderBrokerage(tx, order, cumulativeCents, now, lineCompensation);

    const finalizedSelections = parseRefundCartSelections(refund.cartInfo);
    if (!quantitiesAlreadyReserved && finalizedSelections.length) {
      let remaining = refund.refundNum;
      for (const selection of finalizedSelections) {
        const cartRows = await tx
          .select()
          .from(storeOrderCartInfo)
          .where(and(
            eq(storeOrderCartInfo.oid, order.id),
            or(
              eq(storeOrderCartInfo.id, selection.cartId),
              eq(storeOrderCartInfo.cartId, String(selection.cartId)),
            ),
          ))
          .limit(2);
        if (cartRows.length !== 1) throw new ValidateException("退款商品快照无法唯一定位");
        const quantity = selection.cartNum ?? Math.min(cartRows[0].cartNum, remaining);
        if (!Number.isSafeInteger(quantity) || quantity <= 0 || quantity > remaining) {
          throw new ValidateException("退款商品数量与退款单不一致");
        }
        const updatedCart = await tx
          .update(storeOrderCartInfo)
          .set({ refundNum: sql`${storeOrderCartInfo.refundNum} + ${quantity}` })
          .where(and(
            eq(storeOrderCartInfo.id, cartRows[0].id),
            sql`${storeOrderCartInfo.refundNum} + ${quantity} <= ${storeOrderCartInfo.cartNum}`,
          ))
          .returning({ id: storeOrderCartInfo.id });
        if (!updatedCart[0]) throw new ValidateException("退款商品数量超过可退数量");
        remaining -= quantity;
      }
      if (remaining !== 0) throw new ValidateException("退款商品数量与退款单不一致");
    }

    if (order.status === 0) {
      await restoreRefundStock(tx, order, refund.refundNum, refund.cartInfo, bargainInventory);
      if (fullyRefunded && order.type === 5 && order.activityId > 0) {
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
        const packages = await tx
          .select({ isLimit: storeDiscounts.isLimit })
          .from(storeDiscounts)
          .where(eq(storeDiscounts.id, order.activityId))
          .limit(1);
        if (!packages[0] || (packages[0].isLimit === 1 && !restored.length)) {
          throw new ValidateException("套餐限额无法完整回退");
        }
      }
    }
    if (order.payType === "yue" && refundCents > 0) {
      const balanceRows = await tx
        .update(userTable)
        .set({ nowMoney: sql`now_money + ${refundAmount}` })
        .where(eq(userTable.uid, order.uid))
        .returning({ nowMoney: userTable.nowMoney });
      if (!balanceRows[0]) throw new NotFoundException("退款用户不存在");
      const [bill] = await tx.insert(userBillTable).values({
        uid: order.uid,
        linkId: refund.orderId,
        pm: 1,
        title: "订单退款",
        category: "now_money",
        type: "pay_product_refund",
        number: refundAmount,
        balance: balanceRows[0].nowMoney,
        mark: `退款到余额, 订单 ${order.orderId}`,
        status: 1,
        addTime: now,
      }).returning({ id: userBillTable.id });
      if (!bill) throw new ValidateException("余额退款账单未写入");
      await recordWalletOrderRefundHistory(tx, order, refundAmount, balanceRows[0].nowMoney, now);
    }
    await tx.insert(storeOrderStatus).values({
      oid: order.id,
      changeType: "refund_price",
      changeMessage: `退款给用户：${refundAmount}元`,
      changeTime: now,
    });
    await recordSupplierRefund(tx, order, refundId, refundAmount, cumulativeCents, now, lineCompensation);
    const materialization = materializeOrders ? await materializeCompletedRefundOrder(tx, refund, now, invoiceSnapshot) : undefined;
    await scope?.recordLockedDecision?.(tx, 'balance-settled');
    // The explicit event upgrade enables new completions. Mature physical
    // receipts use format6; the old first-full v1 format5 stays unchanged.
    // The already-completed return above never backfills history.
    if (materialization && order.uid > 0 && order.payType === 'weixin' && refundCents > 0 && await refundSuccessNoticeCommissionedTx(tx)) {
      const [selected] = await tx.select({ id: storeOrder.id, payPrice: storeOrder.payPrice }).from(storeOrder)
        .where(eq(storeOrder.id, materialization.selectedOrderId)).limit(1);
      if (!selected) throw new ValidateException('退款实体通知订单不存在');
      await enqueueOrderRefundSuccessNoticeEvent(tx, { orderId: selected.id, orderNo: refund.orderId, refundId: refund.id,
        userId: refund.uid, payPrice: selected.payPrice, materializedRefund: { sourceOrderId: materialization.sourceOrderId,
          paymentOrderId: materialization.paymentOrderId, refundAmount } }, now, env);
    } else if (!materializeOrders && claim?.version === 'refund-quantity-reservation-v1' && order.pid === 0 && order.type === 0
      && order.uid > 0 && order.payType === 'weixin' && refundCents > 0 && refundCents === paidCents && previousCents === 0
      && refund.refundNum === order.totalNum && await refundSuccessNoticeCommissionedTx(tx)) {
      await enqueueOrderRefundSuccessNoticeEvent(tx, { orderId: order.id, orderNo: refund.orderId,
        refundId: refund.id, userId: refund.uid, payPrice: order.payPrice }, now, env);
    }
    return "completed";
  });
}

/**
 * Apply for after-sale service without requiring payment-provider bindings.
 * Refund applications, writeoff, receipt, and refund execution share one order lock.
 */
async function createOrderRefundApplication(
  container: Container,
  params: ApplyOrderRefundInput,
  options: RefundApplicationOptions & { quoteOnly: true },
): Promise<OrderRefundApplicationQuote>;
async function createOrderRefundApplication(
  container: Container,
  params: ApplyOrderRefundInput,
  options: RefundApplicationOptions & { quoteOnly?: false },
): Promise<{ refundId: number }>;
async function createOrderRefundApplication(
  container: Container,
  params: ApplyOrderRefundInput,
  options: RefundApplicationOptions,
): Promise<{ refundId: number } | OrderRefundApplicationQuote> {
  const { uid, orderId } = params;
  if ((params.privilegedActor === 'store-manager' || params.privilegedActor === 'customer-work' || params.privilegedActor === 'erp' || params.privilegedActor === 'supplier') && !params.authorizeApplication) {
    throw new ValidateException('门店主动退款必须提供真实锁内管理身份授权');
  }
  if (
    ![1, 2].includes(params.applyType) &&
    !(params.applyType === 4 && (params.privilegedActor === "admin" || params.privilegedActor === "store-manager" || params.privilegedActor === "customer-work" || params.privilegedActor === "erp" || params.privilegedActor === "supplier"))
  ) {
    throw new ValidateException("退款申请类型无效");
  }
  const refundReason = params.refundReason.trim();
  const refundExplain = params.refundExplain.trim();
  const refundImg = (params.refundImg ?? "").trim();
  const applicationOrderId = params.applicationOrderId?.trim() ?? "";
  const requestedRefundAmountCents = params.requestedRefundAmountCents;
  if (options.quoteOnly && (applicationOrderId || options.reuseExisting || requestedRefundAmountCents !== undefined || params.audit)) {
    throw Error('Quote preparation cannot replay or write a refund application');
  }
  if (requestedRefundAmountCents !== undefined && (
    !['admin','store-manager','customer-work','supplier'].includes(params.privilegedActor ?? '') || params.applyType !== 4 || !params.authorizeApplication
    || !Number.isSafeInteger(requestedRefundAmountCents) || requestedRefundAmountCents < 0
  )) throw new ValidateException('主动退款金额必须经过锁内管理员授权');
  if (!refundReason || (params.privilegedActor === 'customer-work' ? Array.from(refundReason).length : refundReason.length) > 255) throw new ValidateException("请填写有效的退款原因");
  if ((params.privilegedActor === 'customer-work' ? Array.from(refundExplain).length : refundExplain.length) > 255 || refundImg.length > 8_192) {
    throw new ValidateException("退款说明或凭证信息过长");
  }
  if (applicationOrderId && (
    applicationOrderId.length > 50 ||
    !/^[A-Za-z0-9_-]+$/.test(applicationOrderId)
  )) {
    throw new ValidateException("退款申请幂等标识无效");
  }
  const candidate = await container.storeOrderDao.findByOrderId(orderId);
  if (!candidate) throw new NotFoundException("订单不存在");

  return withTx(container, async (tx) => {
    if (options.materializeOrders) await lockAtomicRefundOrder(tx, candidate.id, Boolean(applicationOrderId));
    await lockOrderSettlement(tx, candidate.id);
    const orderRows = await tx
      .select()
      .from(storeOrder)
      .where(and(eq(storeOrder.id, candidate.id), eq(storeOrder.orderId, orderId)))
      .limit(1)
      .for("update");
    const order = orderRows[0];
    if (!order) throw new NotFoundException("订单不存在");
    if (order.uid !== uid) throw new ValidateException("订单不属于当前用户");
    if (order.isDel !== 0 || order.isSystemDel !== 0) throw new NotFoundException("订单不存在");
    if (!order.paid) throw new ValidateException("订单未支付");
    if (order.supplierAllocationStatus === 1) {
      throw new ValidateException("订单正在按供应商分配，请稍后刷新");
    }
    const publicFullGift = Boolean(options.admitWholeOrderFullGifts && readOrderPromotionGiftIntent(order.promotionsGive));
    const materializeOrders = Boolean(options.materializeOrders || publicFullGift);
    if (publicFullGift) {
      // This bounded branch keeps the original physical order/cart identities.
      // Refuse a child before attempting its different payment-root lock graph.
      if (order.pid !== 0 || order.type !== 0 || order.status !== 0
        || ![1, 4].includes(params.applyType)) {
        throw new ValidateException('满送售后目前仅支持未发货、未拆分订单的全额整单退款');
      }
      if (!['yue', 'weixin', 'alipay'].includes(order.payType)) {
        throw new ValidateException('该满送订单支付方式暂不支持当前退款入口');
      }
      await lockAtomicRefundOrder(tx, order.id);
    }
    if (order.pid === -1 && !materializeOrders) throw new ValidateException("请从拆分后的履约子单申请售后");
    const refundTimeDays = params.resolveRefundTimeDays
      ? await params.resolveRefundTimeDays(tx) : options.refundTimeDays;
    if(params.supplierProactiveRefundCapability){
      const admission=await assertSupplierProactiveRefundAuthority(tx,params.supplierProactiveRefundCapability,order);
      if(params.privilegedActor!=='supplier'||params.selectorNamespace!=='row'||!params.authorizeApplication||!options.materializeOrders
        ||params.applyType!==4||refundTimeDays!==0||params.resolveRefundTimeDays||params.cartIds?.length
        ||params.manualRefundCapability||params.supplierManualRefundCapability)
        throw new ValidateException('供应商主动退款须绑定整单真实商品、独立经营权和原子退款');
      if(admission.phase!==(options.quoteOnly?'quote':'application')||!options.quoteOnly&&(!admission.intent
        ||admission.intent.refund_price!==(requestedRefundAmountCents===undefined?undefined:centsToDecimal(requestedRefundAmountCents))
        ||applicationOrderId!==supplierProactiveRefundApplicationNumber(admission.intent.actor_id,admission.intent.operation_id)))
        throw supplierProactiveRefundConflict('主动退款申请与原操作、阶段或实际金额不一致');
    }
    let receivedAt: number | null = null;
    // PHP Supplier proactive order actions have no customer after-sale window.
    // Only the opaque server policy may omit this otherwise mandatory receipt
    // lock; its full authority/source admission is still checked before writes.
    if (refundTimeDays > 0 || !params.supplierProactiveRefundCapability && (options.quoteOnly || params.authorizePreparedApplication)) {
      const receiptRows = await tx
        .select({ changeTime: storeOrderStatus.changeTime })
        .from(storeOrderStatus)
        .where(and(
          eq(storeOrderStatus.oid, order.id),
          inArray(storeOrderStatus.changeType, ["user_take_delivery", "take_delivery"]),
        ))
        .orderBy(desc(storeOrderStatus.changeTime), desc(storeOrderStatus.id))
        .limit(1).for('share');
      receivedAt = receiptRows[0]?.changeTime ?? null;
      if (
        refundTimeDays > 0 && receivedAt !== null &&
        !isRefundWindowOpen(
          receivedAt,
          refundTimeDays,
          Math.floor(Date.now() / 1000),
        )
      ) {
        throw new ValidateException("订单已超过售后期限");
      }
    }

    const previousRefunds = await tx
      .select()
      .from(storeOrderRefund)
      .where(eq(storeOrderRefund.storeOrderId, order.id))
      .orderBy(asc(storeOrderRefund.id));
    if (applicationOrderId) {
      const replayRows = previousRefunds.filter((item) => item.orderId === applicationOrderId);
      if (replayRows.length > 1) {
        throw new ValidateException("退款申请幂等记录重复，请先完成数据核对");
      }
      const replay = replayRows[0];
      if (replay) {
        // Recovery belongs to the protected operation receipt. The mature
        // creator's early replay must never bypass this capability's source
        // and same-transaction authority, or stand in for durable recovery.
        if(params.supplierProactiveRefundCapability)throw supplierProactiveRefundConflict('原主动退款申请已存在，请核对原操作回执');
        if (params.requireNewApplication) throw new ValidateException('退款创建回执与业务记录不一致，请人工核对');
        if (materializeOrders) {
          const claim = readRefundQuantityReservation(replay);
          const selected = params.cartSelections ?? [];
          const matched = new Set<number>();
          if (!isMaterializedRefundClaim(claim) || selected.length !== claim.items.length
            || selected.some(item => {
              const row = claim.items.find(row => row.cartId === item.cartId || row.rowId === item.cartId);
              if (!row || matched.has(row.rowId) || row.cartNum !== item.cartNum) return true;
              matched.add(row.rowId); return false;
            }) || (replay.refundImg ?? '') !== refundImg) {
            throw new ValidateException('退款申请幂等参数与首次请求不一致');
          }
          if (replay.refundType === 6) await assertAtomicRefundCompleted(tx, replay);
        }
        if (
          replay.uid !== uid || replay.applyType !== params.applyType ||
          replay.refundReason !== refundReason || replay.refundExplain !== refundExplain ||
          (params.expectedRefundAmountCents !== undefined &&
            amountToCents(replay.refundPrice) !== params.expectedRefundAmountCents)
        ) {
          throw new ValidateException("退款申请幂等参数与首次请求不一致");
        }
        return { refundId: replay.id };
      }
    }
    if (order.pid === -1) throw new ValidateException("请从拆分后的履约子单申请售后");
    const openRefund = previousRefunds.find(
      (item) => [0, 1, 2, 4, 5].includes(item.refundType) && !item.isCancel && !item.isDel,
    );
    if (openRefund) {
      if (options.reuseExisting) return { refundId: openRefund.id };
      throw new ValidateException("该订单已有进行中的退款申请");
    }
    await params.authorizeApplication?.(tx, order);
    const cartInfos = await tx.select().from(storeOrderCartInfo).where(eq(storeOrderCartInfo.oid, order.id))
      .orderBy(asc(storeOrderCartInfo.id)).for('update');
    if(options.cashierZeroRefund)await authorizeCashierZeroRefund(tx,options.cashierZeroRefund,order,cartInfos);
    if(params.manualRefundCapability&&params.supplierManualRefundCapability)throw new ValidateException('不能混用两种人工退款申请主体');
    if(params.supplierProactiveRefundCapability&&(params.manualRefundCapability||params.supplierManualRefundCapability))
      throw new ValidateException('不能混用不同经营主体的退款申请能力');
    if(params.supplierProactiveRefundCapability){
      if(params.privilegedActor!=='supplier'||params.selectorNamespace!=='row'||!params.authorizeApplication||!options.materializeOrders
        ||params.applyType!==4||refundTimeDays!==0||params.resolveRefundTimeDays||params.cartIds?.length)
        throw new ValidateException('供应商主动退款须绑定整单真实商品、独立经营权和原子退款');
      const admission=await authorizeSupplierProactiveRefundApplication(tx,params.supplierProactiveRefundCapability,order,cartInfos);
      if(admission.phase!==(options.quoteOnly?'quote':'application')||!options.quoteOnly&&admission.intent?.refund_price!==(
        requestedRefundAmountCents===undefined?undefined:centsToDecimal(requestedRefundAmountCents)))
        throw new ValidateException('主动退款申请与原操作阶段或实际金额不一致');
      const selections=params.cartSelections;
      if(!selections||selections.length!==cartInfos.length||new Set(selections.map(row=>row.cartId)).size!==cartInfos.length
        ||cartInfos.some(row=>selections.find(item=>item.cartId===row.id)?.cartNum!==row.cartNum))
        throw new ValidateException('订单级主动退款须选择全部原商品数量，补退资金不能伪造商品选择');
    }
    if(params.supplierManualRefundCapability){
      if(params.privilegedActor!=='supplier'||!params.authorizeApplication||!options.materializeOrders)throw new ValidateException('供应商人工退款须绑定真实经营授权与实体退款');
      await authorizeSupplierManualRefundApplication(tx,params.supplierManualRefundCapability,order,cartInfos);
    }
    if(params.manualRefundCapability){
      if(params.privilegedActor!=='customer-work'||!params.authorizeApplication||!options.materializeOrders)throw new ValidateException('人工退款必须绑定真实经营授权与成熟实体退款');
      await authorizeCustomerManualRefundApplication(tx,params.manualRefundCapability,order,cartInfos);
    }
    const zeroCashierQuantityReturn=Boolean(options.cashierZeroRefund||params.manualRefundCapability||params.supplierManualRefundCapability||params.supplierProactiveRefundCapability)&&isManualRefundOrder(order)&&amountToCents(order.payPrice)===0;
    const customerRows=params.selectorNamespace==='row';
    if(customerRows&&(!['customer-work','erp','supplier'].includes(params.privilegedActor??'')||!params.authorizeApplication))throw new ValidateException('真实行退款选择策略缺少经营授权');
    if(params.privilegedActor==='customer-work'&&!customerRows)throw new ValidateException('经营退款必须使用真实行标识');
    if(params.privilegedActor==='supplier'&&(!customerRows||!params.supplierManualRefundCapability&&!params.supplierProactiveRefundCapability))throw new ValidateException('供应商真实行退款须有独立经营退款能力');
    if(params.privilegedActor==='erp'&&!customerRows)throw new ValidateException('ERP退款必须使用真实行标识');
    const canonicalCart=(cart:typeof cartInfos[number])=>customerRows?cart.id:Number(cart.cartId);
    const financialCartKey=(id:number)=>customerRows?cartInfos.find(x=>x.id===id)!.cartId:String(id);
    if (!cartInfos.length) throw new Error("订单缺少商品快照，不能安全申请退款");
    const generation = await loadRefundOrderGeneration(tx, order, cartInfos);
    const currentRefunds = await currentGenerationRefunds(previousRefunds, generation);
    const completedRefunds = currentRefunds.filter(
      (item) => item.refundType === 6 && !item.isCancel && !item.isDel,
    );
    const paidCents = amountToCents(order.payPrice);
    if (paidCents === null || paidCents < 0) {
      throw new ValidateException("订单支付金额无效");
    }
    const pureIntegralOrder = paidCents === 0 && order.type === 4 && order.payIntegral > 0;
    const alreadyRefundedCents = completedRefunds.reduce((sum, item) => {
      const itemCents = amountToCents(item.refundedPrice || item.refundPrice);
      if (itemCents === null || itemCents < 0) {
        throw new ValidateException("历史退款金额无效");
      }
      const next = sum + itemCents;
      if (!Number.isSafeInteger(next)) throw new ValidateException("累计退款金额超出安全范围");
      return next;
    }, 0);
    const remainingCents = Math.max(0, paidCents - alreadyRefundedCents);
    if (remainingCents <= 0 && !pureIntegralOrder && !zeroCashierQuantityReturn) {
      throw new ValidateException("订单支付金额已全部退款");
    }

    let refundNum = Math.max(
      0,
      order.totalNum - completedRefunds.reduce((sum, item) => sum + item.refundNum, 0),
    );
    let refundCents = remainingCents;
    let refundCartIds: number[] = [];
    let refundCartSnapshot: Array<number | { cartId: number; cartNum: number }> = [];
    const cartByIdentifier = new Map<number, typeof cartInfos[number]>();
    for (const cart of cartInfos) {
      const legacyId = Number(cart.cartId);
      for (const identifier of customerRows?[cart.id]:[cart.id, legacyId]) {
        if (!Number.isSafeInteger(identifier) || identifier <= 0) continue;
        const existing = cartByIdentifier.get(identifier);
        if (existing && existing.id !== cart.id) {
          throw new ValidateException("订单退款商品标识存在歧义，请先完成数据核对");
        }
        cartByIdentifier.set(identifier, cart);
      }
    }
    const completedQuantities = new Map<number, number>();
    let completedWithoutCartSnapshot = false;
    for (const item of completedRefunds) {
      const selections = parseRefundCartSelections(item.cartInfo);
      if (!selections.length) {
        completedWithoutCartSnapshot = true;
        continue;
      }
      let remaining = item.refundNum;
      for (const selection of selections) {
        const cart = selection.rowOnly?cartInfos.find(x=>x.id===selection.cartId):cartByIdentifier.get(selection.cartId);
        if (!cart) throw new ValidateException("历史退款商品快照无法定位");
        const canonicalId = canonicalCart(cart);
        if (!Number.isSafeInteger(canonicalId) || canonicalId <= 0) {
          throw new ValidateException("历史退款商品标识无效");
        }
        const quantity = selection.cartNum ?? Math.min(cart.cartNum, remaining);
        if (!Number.isSafeInteger(quantity) || quantity <= 0 || quantity > remaining) {
          throw new ValidateException("历史退款商品数量无效");
        }
        completedQuantities.set(canonicalId, (completedQuantities.get(canonicalId) ?? 0) + quantity);
        remaining -= quantity;
      }
      if (remaining !== 0) throw new ValidateException("历史退款商品数量与退款单不一致");
    }
    if (completedWithoutCartSnapshot) {
      throw new ValidateException("历史整单退款已完成，不能再次申请退款");
    }
    const pricingLines = cartInfos.map((cart) => {
      const cartId = canonicalCart(cart);
      if (!Number.isSafeInteger(cartId) || cartId <= 0) {
        throw new ValidateException("订单退款商品标识无效");
      }
      return {
        cartId,
        cartNum: cart.cartNum,
        lineCents: refundSnapshotLineCents(cart),
      };
    });
    const remainingQuantity = pricingLines.reduce(
      (sum, line) => sum + line.cartNum - (completedQuantities.get(line.cartId) ?? 0),
      0,
    );
    if (!Number.isSafeInteger(remainingQuantity) || remainingQuantity <= 0) {
      throw new ValidateException("订单商品已全部退款");
    }

    const requested = params.cartSelections?.length
      ? params.cartSelections.map((item) => ({ cartId: Number(item.cartId), cartNum: Number(item.cartNum) }))
      : params.cartIds?.length
        ? params.cartIds.map((cartId) => ({ cartId: Number(cartId), cartNum: undefined }))
        : [];
    if (requested.length) {
      const selected = requested.map((selection) => {
        if (!Number.isSafeInteger(selection.cartId) || selection.cartId <= 0) {
          throw new ValidateException("退款商品无效或已经退款");
        }
        const cart = cartByIdentifier.get(selection.cartId);
        if (!cart) throw new ValidateException("退款商品不属于当前订单");
        const canonicalId = canonicalCart(cart);
        if (!Number.isSafeInteger(canonicalId) || canonicalId <= 0) {
          throw new ValidateException("退款商品标识无效");
        }
        return { selection, cart, canonicalId };
      });
      if (new Set(selected.map((item) => item.canonicalId)).size !== selected.length) {
        throw new ValidateException("退款商品不能重复选择");
      }
      if (selected.some(({ cart }) => cart.isSupportRefund !== 1)) {
        throw new ValidateException("所选商品不支持退款");
      }
      if (selected.some(({ cart }) => cart.writeTimes > cart.writeSurplusTimes)) {
        throw new ValidateException("所选商品已有核销记录，不能申请退款");
      }
      refundCartSnapshot = selected.map(({ selection, cart, canonicalId }) => {
        const available = cart.cartNum - (completedQuantities.get(canonicalId) ?? 0);
        const quantity = selection.cartNum ?? available;
        if (!Number.isSafeInteger(quantity) || quantity <= 0 || quantity > available) {
          throw new ValidateException("退款商品件数超过可退数量");
        }
        return params.cartSelections?.length
          ? { cartId: canonicalId, cartNum: quantity }
          : canonicalId;
      });
      refundCartIds = selected.map((item) => item.canonicalId);
      refundNum = refundCartSnapshot.reduce<number>(
        (sum, item, index) => sum + (typeof item === "number"
          ? selected[index].cart.cartNum - (completedQuantities.get(item) ?? 0)
          : item.cartNum),
        0,
      );
      if (refundNum > order.totalNum) throw new ValidateException("退款数量超过订单商品总数");
      refundCents = pureIntegralOrder
        ? 0
        // Automatic failure recovery still owes the whole remaining payment.
        // A user/Admin selection instead binds the selected goods allocation.
        : options.reuseExisting && refundNum === remainingQuantity
          ? remainingCents
          : Math.min(
              remainingCents,
              calculateAuthoritativeRefundCents(
                paidCents,
                pricingLines,
                completedQuantities,
                selected.map(({ canonicalId, selection, cart }) => ({
                  cartId: canonicalId,
                  cartNum: selection.cartNum
                    ?? cart.cartNum - (completedQuantities.get(canonicalId) ?? 0),
                })),
              ),
            );
    } else if (completedQuantities.size > 0) {
      const remainingCartInfos = cartInfos.filter(
        (item) => (completedQuantities.get(canonicalCart(item)) ?? 0) < item.cartNum,
      );
      if (remainingCartInfos.some((item) => item.isSupportRefund !== 1)) {
        throw new ValidateException("剩余商品不支持退款");
      }
      refundCartIds = remainingCartInfos.map(canonicalCart);
      if (
        refundCartIds.some((id) => !Number.isSafeInteger(id) || id <= 0)
        || new Set(refundCartIds).size !== refundCartIds.length
      ) {
        throw new ValidateException("历史退款商品快照不完整，不能安全补齐剩余退款");
      }
      refundCartSnapshot = remainingCartInfos.map((item) => ({
        cartId: canonicalCart(item),
        cartNum: item.cartNum - (completedQuantities.get(canonicalCart(item)) ?? 0),
      }));
      refundNum = refundCartSnapshot.reduce<number>(
        (sum, item) => sum + (typeof item === "number" ? 0 : item.cartNum),
        0,
      );
      // A prior explicit Admin cash concession may be below that quantity's
      // allocation. Do not transfer the unrefunded difference to other goods.
      refundCents = pureIntegralOrder ? 0 : options.reuseExisting ? remainingCents : Math.min(remainingCents,
        calculateAuthoritativeRefundCents(paidCents,pricingLines,completedQuantities,
          remainingCartInfos.map(item=>({cartId:canonicalCart(item),cartNum:item.cartNum-(completedQuantities.get(canonicalCart(item))??0)}))));
    } else {
      if (cartInfos.some((item) => item.isSupportRefund !== 1)) {
        throw new ValidateException("订单包含不支持退款的商品");
      }
      if (cartInfos.some((item) => item.writeTimes > item.writeSurplusTimes)) {
        throw new ValidateException("订单已有核销记录，请仅选择未核销商品申请售后");
      }
      refundCartSnapshot = cartInfos.map((item) => {
        const cartId = canonicalCart(item);
        if (!Number.isSafeInteger(cartId) || cartId <= 0) {
          throw new ValidateException("订单退款商品标识无效");
        }
        return { cartId, cartNum: item.cartNum };
      });
      refundCartIds = refundCartSnapshot.map((item) => typeof item === "number" ? item : item.cartId);
    }
    const lineQuote = quoteOrderRefundLineFinance(order, cartInfos, completedRefunds,
      new Map(refundCartSnapshot.map(item => typeof item === 'number'
        ? [financialCartKey(item), cartByIdentifier.get(item)!.cartNum - (completedQuantities.get(item) ?? 0)]
        : [financialCartKey(item.cartId), item.cartNum])), await loadUnpaidOrderGainIntegralProof(tx,order,cartInfos));
    if (lineQuote !== null && !(options.reuseExisting && refundNum === remainingQuantity)) {
      // New evidence must reconcile even for whole/zero-cash quotes. Preserve
      // mandatory automatic full-refund recovery as an explicit exception;
      // user/Admin goods selections never inherit earlier cash concessions.
      const lineCents = amountToCents(lineQuote);
      if (lineCents === null) throw new ValidateException('退款行级报价格式无效');
      refundCents = Math.min(remainingCents, lineCents);
    }
    const refundPolicyCarts = refundCartIds.map((cartId) => {
      const cart = cartByIdentifier.get(cartId);
      if (!cart) throw new ValidateException("退款商品快照无法定位");
      return cart;
    });
    await assertVirtualProductRefundPolicy(tx, order, refundPolicyCarts, {
      applyType: params.applyType,
      allowIrreversibleSecretRefund: params.privilegedActor === "admin" || params.privilegedActor === "store-manager" || params.privilegedActor === "customer-work" || params.privilegedActor === "supplier" && Boolean(params.supplierManualRefundCapability||params.supplierProactiveRefundCapability),
    });
    if (refundNum <= 0 || (!pureIntegralOrder && !zeroCashierQuantityReturn && refundCents <= 0)) {
      throw new ValidateException("没有可退款的商品或金额");
    }
    if (
      params.expectedRefundAmountCents !== undefined &&
      refundCents !== params.expectedRefundAmountCents
    ) {
      throw new ValidateException("退款金额与服务端可退金额不一致");
    }
    if (options.quoteOnly || params.authorizePreparedApplication) {
      await assertFullGiftRefundAdmission(tx, order, cartInfos,
        new Map(refundCartSnapshot.map(item => typeof item === 'number'
          ? [financialCartKey(item), cartByIdentifier.get(item)!.cartNum - (completedQuantities.get(item) ?? 0)]
          : [financialCartKey(item.cartId), item.cartNum])), centsToDecimal(refundCents),
        materializeOrders);
      // Quotation must prove the same durable execution contract as creation,
      // including the invoice/schema and already-completed-claim boundaries.
      if (materializeOrders) {
        if (completedRefunds.length) throw new ValidateException('已有退款尚未实体归属，不能切换为原子拆单');
        await assertAtomicRefundAdmission(tx, order,
          new Map(refundCartSnapshot.map(item => typeof item === 'number'
            ? [financialCartKey(item), cartByIdentifier.get(item)!.cartNum - (completedQuantities.get(item) ?? 0)]
            : [financialCartKey(item.cartId), item.cartNum])), false, centsToDecimal(refundCents), cartInfos,params.supplierProactiveRefundCapability);
      }
      const quote: OrderRefundApplicationQuote = {
        order, carts: cartInfos, previousRefunds, refundTimeDays, receivedAt,
        refundNum, quotedPrice: centsToDecimal(refundCents),
        items: refundCartSnapshot.map(item => typeof item === 'number'
          ? { cartId: item, cartNum: cartByIdentifier.get(item)!.cartNum - (completedQuantities.get(item) ?? 0) }
          : { ...item }),
      };
      if (options.quoteOnly) return quote;
      await params.authorizePreparedApplication?.(tx, quote);
    }
    if (requestedRefundAmountCents !== undefined) {
      if (requestedRefundAmountCents > refundCents || (!pureIntegralOrder && !zeroCashierQuantityReturn && requestedRefundAmountCents === 0)) {
        throw new ValidateException('主动退款金额必须大于零且不超过所选商品可退金额');
      }
      refundCents = requestedRefundAmountCents;
    }
    const refundPrice = centsToDecimal(refundCents);

    const reservedSelections = refundCartSnapshot.map(item => typeof item === 'number'
      ? { cartId: item, cartNum: cartByIdentifier.get(item)!.cartNum - (completedQuantities.get(item) ?? 0) }
      : { ...item });
    await assertFullGiftRefundAdmission(tx, order, cartInfos,
      new Map(reservedSelections.map(item => [financialCartKey(item.cartId), item.cartNum])), refundPrice,
      materializeOrders);
    if (materializeOrders) {
      if (completedRefunds.length) throw new ValidateException('已有退款尚未实体归属，不能切换为原子拆单');
      await assertAtomicRefundAdmission(tx, order, new Map(reservedSelections.map(item => [financialCartKey(item.cartId), item.cartNum])), false, refundPrice, cartInfos,params.supplierProactiveRefundCapability);
    }
    const cartInfo = await reserveRefundQuantities(tx, order, customerRows?reservedSelections.map(x=>({...x,sourceCartId:financialCartKey(x.cartId)})):reservedSelections,
      customerRows?CUSTOMER_ROW_REFUND_VERSION:materializeOrders ? MATERIALIZED_REFUND_VERSION : undefined);

    const now = Math.floor(Date.now() / 1000);
    const inserted = await tx
      .insert(storeOrderRefund)
      .values({
        storeOrderId: order.id,
        uid,
        storeId: order.storeId,
        supplierId: order.supplierId,
        orderId: applicationOrderId || `r${order.id}${now}`,
        applyType: params.applyType,
        applyPrice: refundPrice,
        refundType: 0,
        refundNum,
        refundPrice,
        refundReason,
        refundExplain,
        refundImg,
        cartInfo,
        addTime: now,
      })
      .returning({ id: storeOrderRefund.id });
    if (!inserted[0]) throw new Error("退款申请写入失败");
    await tx.insert(storeOrderStatus).values({
      oid: order.id,
      changeType: "apply_refund",
      changeMessage: `用户申请退款，原因：${refundReason}`,
      changeTime: now,
    });
    if (params.audit) {
      if (
        !params.audit.changeType.trim() || params.audit.changeType.length > 32 ||
        !params.audit.changeMessage.trim() || params.audit.changeMessage.length > 256
      ) {
        throw new ValidateException("退款审计信息无效");
      }
      await tx.insert(storeOrderStatus).values({
        oid: order.id,
        changeType: params.audit.changeType,
        changeMessage: params.audit.changeMessage,
        changeTime: now,
      });
    }
    return { refundId: inserted[0].id };
  });
}

export async function applyOrderRefund(
  container: Container,
  params: ApplyOrderRefundInput,
  refundTimeDays = 0,
): Promise<{ refundId: number }> {
  return createOrderRefundApplication(container, params, { reuseExisting: false, refundTimeDays });
}

/** Reviewed local customer/Admin entry. Only a locked, versioned full-gift
 * original order selects the whole-order v2 contract; other orders retain v1.
 * No client flag or runtime configuration can activate broad physical splits. */
export async function applyOrderRefundFromPublicEntry(
  container: Container, params: ApplyOrderRefundInput, refundTimeDays = 0,
): Promise<{ refundId: number }> {
  return createOrderRefundApplication(container, params,
    { reuseExisting: false, refundTimeDays, admitWholeOrderFullGifts: true });
}

/** Explicit server-only candidate creator. NOT mounted by any HTTP route or
 * chosen from request/config data. Guarded schema installation and reader
 * rollout must precede caller activation. Once admitted, the durable v2 claim
 * drives the SAME finalizer on balance, provider response, callback and recovery. */
export async function applyOrderRefundWithMaterialization(
  container: Container, params: ApplyOrderRefundInput, refundTimeDays = 0,
): Promise<{ refundId: number }> {
  if (!params.cartSelections?.length) throw new ValidateException('原子退款必须显式选择商品数量');
  return createOrderRefundApplication(container, params, { reuseExisting: false, refundTimeDays, materializeOrders: true });
}

/** Internal zero cash quantity return. Ordinary/public refund entry retains its
 * existing amount and provider rules; no serialized flag selects this policy. */
export async function applyCashierZeroRefundWithMaterialization(container:Container,params:ApplyOrderRefundInput,
  capability:CashierZeroRefundCapability,refundTimeDays=0):Promise<{refundId:number}>{
  assertCashierZeroRefundRequest(capability,params.uid,params.orderId);
  if(params.privilegedActor!=='customer-work'||params.selectorNamespace!=='row'||params.applyType!==4
    ||!params.authorizeApplication||!params.cartSelections?.length||params.requestedRefundAmountCents!==0
    ||params.expectedRefundAmountCents!==0)throw new ValidateException('零元次卡退回必须绑定真实经营授权、商品数量和零金额');
  return createOrderRefundApplication(container,params,{reuseExisting:false,refundTimeDays,materializeOrders:true,cashierZeroRefund:capability});
}

/** Executes the SAME locked eligibility/quantity/price preparation as creation,
 * but returns before every INSERT/UPDATE. No temporary application, sequence
 * allocation, rollback-as-quote, operation key or audit event is manufactured. */
export async function quoteOrderRefundApplication(
  container: Container,
  params: Pick<ApplyOrderRefundInput, 'uid' | 'orderId' | 'applyType' | 'privilegedActor' | 'selectorNamespace' | 'cartSelections' | 'authorizeApplication' | 'resolveRefundTimeDays' | 'manualRefundCapability' | 'supplierManualRefundCapability'>,
  refundTimeDays: number,
): Promise<OrderRefundApplicationQuote> {
  return createOrderRefundApplication(container, {
    uid: params.uid, orderId: params.orderId, applyType: params.applyType,
    privilegedActor: params.privilegedActor, selectorNamespace:params.selectorNamespace, cartSelections: params.cartSelections,
    authorizeApplication: params.authorizeApplication,
    resolveRefundTimeDays: params.resolveRefundTimeDays,
    // Required only by shared input validation; never persisted or exposed.
    refundReason: 'Quote preparation only', refundExplain: '',
  }, { reuseExisting: false, refundTimeDays, quoteOnly: true, admitWholeOrderFullGifts: true });
}

/** Server-only manager quotation for the reviewed physical refund generation.
 * Admission uses the same catalog, invoice, promotion and quantity checks as
 * the materialized creator. Ordinary customer entry remains unchanged. */
export async function quoteOrderRefundWithMaterialization(
  container: Container,
  params: Pick<ApplyOrderRefundInput, 'uid' | 'orderId' | 'applyType' | 'privilegedActor' | 'selectorNamespace' | 'cartSelections' | 'authorizeApplication' | 'resolveRefundTimeDays' | 'manualRefundCapability' | 'supplierManualRefundCapability' | 'supplierProactiveRefundCapability'>,
  refundTimeDays: number,
): Promise<OrderRefundApplicationQuote> {
  return createOrderRefundApplication(container, {
    ...params, refundReason: 'Manager materialization quote only', refundExplain: '',
  }, { reuseExisting: false, refundTimeDays, quoteOnly: true, materializeOrders: true });
}

/**
 * At-least-once system jobs reuse the one active refund application under the
 * order settlement lock. Once that refund completes, a later call creates the
 * exact remaining amount, so a pre-existing partial after-sale cannot suppress
 * a mandatory full refund.
 */
export async function ensureAutomaticOrderRefund(
  container: Container,
  params: ApplyOrderRefundInput,
): Promise<{ refundId: number }> {
  return createOrderRefundApplication(container, params, { reuseExisting: true, refundTimeDays: 0 });
}

function normalizeRefundDecisionAudit(
  audit: RefundDecisionAudit | undefined,
  fallback: RefundDecisionAudit,
): RefundDecisionAudit {
  const value = audit ?? fallback;
  if (
    !value.changeType.trim() || value.changeType.length > 32 ||
    !value.changeMessage.trim() || value.changeMessage.length > 256
  ) {
    throw new ValidateException("退款审计信息无效");
  }
  return value;
}

/** Approve a return shipment without initiating a monetary refund. */
export async function approveStoreOrderReturn(
  container: Container,
  refundId: number,
  scopeInput?: RefundExecutionScopeInput,
  auditInput?: RefundDecisionAudit,
): Promise<{ changed: boolean }> {
  if (!Number.isSafeInteger(refundId) || refundId <= 0) {
    throw new ValidateException("退款记录 ID 无效");
  }
  const scope = normalizeRefundExecutionScope(scopeInput);
  const audit = normalizeRefundDecisionAudit(auditInput, {
    changeType: "agree_refund_return",
    changeMessage: "管理员同意退货，等待用户寄回",
  });
  return withTx(container, async (tx) => {
    const { refund, order } = await lockRefundExecutionSnapshot(tx, refundId, scope);
    if (refund.isCancel || refund.isDel) throw new ValidateException("退款申请已取消或删除");
    if (![2, 3].includes(refund.applyType)) throw new ValidateException("该售后类型不需要退货");
    if (refund.refundType === 4) return { changed: false };
    if (![0, 1, 2].includes(refund.refundType)) {
      throw new ValidateException("售后状态不允许同意退货");
    }
    const payment = await getRefundPaymentRow(tx, refundId);
    if (payment && !["CREATED", "FAILED", "CLOSED"].includes(payment.providerStatus)) {
      throw new ValidateException("渠道退款已发起或结果待确认，不能同意退货");
    }
    const updated = await tx
      .update(storeOrderRefund)
      .set({ refundType: 4 })
      .where(and(
        eq(storeOrderRefund.id, refund.id),
        eq(storeOrderRefund.storeOrderId, order.id),
        eq(storeOrderRefund.refundType, refund.refundType),
        eq(storeOrderRefund.isCancel, 0),
        eq(storeOrderRefund.isDel, 0),
      ))
      .returning({ id: storeOrderRefund.id });
    if (!updated[0]) throw new ValidateException("售后记录已被处理");
    const orderUpdated = await tx
      .update(storeOrder)
      .set({ refundStatus: 1, refundType: 4 })
      .where(and(
        eq(storeOrder.id, order.id),
        eq(storeOrder.uid, order.uid),
        eq(storeOrder.isSystemDel, order.isSystemDel),
        eq(storeOrder.isDel, order.isDel),
      ))
      .returning({ id: storeOrder.id });
    if (!orderUpdated[0]) throw new ValidateException("订单已被处理");
    await tx.insert(storeOrderStatus).values({
      oid: order.id,
      changeType: audit.changeType,
      changeMessage: audit.changeMessage,
      changeTime: Math.floor(Date.now() / 1_000),
    });
    await scope?.recordLockedDecision?.(tx, 'return-approved');
    return { changed: true };
  });
}

export class StoreOrderRefundService {
  constructor(
    private readonly container: Container,
    private readonly env: Env,
  ) {}

  private async resolveUserRefund(uid: number, identifier: string) {
    const value = identifier.trim();
    if (!value || value.length > 50) throw new ValidateException("退款单号无效");
    const numericId = Number(value);
    const predicate = Number.isSafeInteger(numericId) && numericId > 0
      ? or(eq(storeOrderRefund.id, numericId), eq(storeOrderRefund.orderId, value))
      : eq(storeOrderRefund.orderId, value);
    const rows = await this.container.db
      .select()
      .from(storeOrderRefund)
      .where(and(eq(storeOrderRefund.uid, uid), predicate))
      .limit(2);
    if (rows.length !== 1) throw new NotFoundException("退款记录不存在");
    return rows[0];
  }

  /**
   * 用户申请退款 (对应 PHP applyRefund)
   *
   * 注意: 不改 store_order.refund_status (与 PHP 一致, 仅创建 refund 记录)
   */
  async applyRefund(params: ApplyOrderRefundInput): Promise<{ refundId: number }> {
    const configured = await new SystemConfigService(this.container, this.env)
      .get("refund_time_available");
    return applyOrderRefundFromPublicEntry(this.container, params, parseRefundTimeDays(configured));
  }

  /**
   * 管理员同意退款 (对应 PHP agreeRefund)
   *
   * 事务内 (ACID):
   *   1. 更新 refund 记录: refundType=6(已退款), refundedTime
   *   2. 更新 order: refundStatus=2(已退款), refundType=6
   *   3. 库存回退 (首次退款守卫)
   *   4. 余额退 (yue) 或记录待微信/支付宝退
   *   5. 积分回退 (use_integral)
   *   6. 状态日志
   */
  async agreeRefund(
    refundId: number,
    scopeInput?: RefundExecutionScopeInput,
  ): Promise<RefundExecutionResult> {
    const c = this.container;
    const scope = normalizeRefundExecutionScope(scopeInput);
    // Start from locked database rows before provider admission or replay.
    // Deployed Hyperdrive freshness is an independent acceptance gate.
    const { refund, order } = await this.runInTx(c.db, async (tx) => {
      const snapshot = await lockRefundExecutionSnapshot(tx, refundId, scope);
      if (snapshot.refund.isCancel || snapshot.refund.isDel) {
        throw new ValidateException("退款申请已取消或删除");
      }
      if (
        snapshot.refund.refundType !== 6 &&
        ![0, 1, 2, 4, 5].includes(snapshot.refund.refundType)
      ) {
        throw new ValidateException("售后状态不允许退款");
      }
      await recordRefundExecutionAuditOnce(tx, snapshot.order.id, scope?.executionAudit);
      if(snapshot.refund.refundType===6&&snapshot.order.payType==='weixin'&&await assertRoutineRefundReadInTx(tx))
        await assertRoutineRefundProjectionTx(tx,this.env,refundId);
      return snapshot;
    });
    if (refund.refundType === 6) return { completed: true, status: "SUCCESS" };
    if (refund.isCancel || refund.isDel) throw new ValidateException("退款申请已取消或删除");
    if (![0, 1, 2, 4, 5].includes(refund.refundType)) {
      throw new ValidateException("售后状态不允许退款");
    }

    const refundCents = amountToCents(refund.refundPrice);
    if (refundCents === null || refundCents < 0) throw new ValidateException("退款金额无效");
    if(scope?.manualRefund&&scope.supplierManualRefund)throw new ValidateException('不能混用两种人工退款主体');
    if (refundCents === 0 || order.payType === "yue" || scope?.manualRefund || scope?.supplierManualRefund) {
      await finalizeStoreOrderRefund(
        this.container,
        refundId,
        Math.floor(Date.now() / 1000),
        scope,
        this.env,
      );
      return { completed: true, status: scope?.manualRefund||scope?.supplierManualRefund ? refundCents===0 ? 'ZERO_SUCCESS' : 'CASH_SUCCESS' : "BALANCE_SUCCESS" };
    }
    if (order.payType !== "weixin" && order.payType !== "alipay") {
      throw new ValidateException(`支付方式 ${order.payType || "未知"} 不支持原路退款`);
    }
    return this.processThirdPartyRefund(
      refundId,
      order.payType === "weixin" ? "wechat" : "alipay",
      scope,
    );
  }

  private async processThirdPartyRefund(
    refundId: number,
    provider: RefundProvider,
    scope?: RefundExecutionScope,
  ): Promise<RefundExecutionResult> {
    const request = await this.buildProviderRequest(refundId, provider, scope);
    let action = await this.prepareProviderAction(refundId, provider, request, scope);
    if (action === "SUCCESS") {
      await this.finalizeRefund(refundId);
      return { completed: true, status: "SUCCESS" };
    }
    if (action === "WAIT") return { completed: false, status: "PROCESSING" };
    if (action === "TERMINAL") {
      throw new ValidateException("该渠道退款已关闭或异常，需人工核对后处理");
    }

    const dispatch=provider==='wechat'?await this.routineDispatch(refundId):null;
    const gateway = this.refundGateway(provider,dispatch);
    if (action === "QUERY") {
      const queryResult = await this.invokeProvider(
        refundId,
        () => gateway.queryRefund(request),
        "查询",
      );
      if (queryResult.status !== "NOT_FOUND") {
        await this.recordProviderResult(refundId, queryResult, true);
        return this.consumeProviderResult(refundId, queryResult);
      }
      if(dispatch)await this.recordProviderResult(refundId,queryResult,true);
      action = await this.claimProviderRequest(refundId, scope,queryResult,provider);
      if (action === "SUCCESS") {
        await this.finalizeRefund(refundId);
        return { completed: true, status: "SUCCESS" };
      }
      if (action === "WAIT") return { completed: false, status: "PROCESSING" };
    }

    const requestResult = await this.invokeProvider(
      refundId,
      () => gateway.requestRefund(request),
      "申请",
    );
    await this.recordProviderResult(refundId, requestResult, false);
    return this.consumeProviderResult(refundId, requestResult);
  }

  private refundGateway(provider: RefundProvider,dispatch:RoutineRefundDispatch|null=null): {
    requestRefund(request: RefundProviderRequest): Promise<RefundProviderResult>;
    queryRefund(request: RefundProviderRequest): Promise<RefundProviderResult>;
  } {
    if(provider!=="wechat")return new AlipayRefundService(this.env);
    const service=new WechatPayService(this.container,this.env);
    return dispatch?{requestRefund:request=>service.requestRoutineRefund(dispatch.dispatch_id,request),
      queryRefund:request=>service.queryRoutineRefund(dispatch.dispatch_id,request)}:service;
  }

  private async routineDispatch(refundId:number):Promise<RoutineRefundDispatch|null>{
    return withTx(this.container,async tx=>{
      const d=await readRoutineRefundDispatchTx(tx,this.env,refundId);
      if(!d&&await assertRoutineRefundReadInTx(tx))await assertRoutineRefundProjectionTx(tx,this.env,refundId);
      return d;
    });
  }

  private async buildProviderRequest(
    refundId: number,
    provider: RefundProvider,
    scope?: RefundExecutionScope,
  ): Promise<RefundProviderRequest> {
    const refund = await this.container.storeOrderRefundDao.get(refundId);
    if (!refund) throw new NotFoundException("退款记录不存在");
    const order = await this.container.storeOrderDao.get(refund.storeOrderId);
    if (!order) throw new NotFoundException("订单不存在");
    assertRefundExecutionScope(refund, order, scope);
    const paymentOrder = order.pid > 0
      ? await this.container.storeOrderDao.get(order.pid)
      : order;
    if (!paymentOrder || !paymentOrder.paid) throw new ValidateException("原支付订单不存在或未支付");
    assertPaymentOrderScope(paymentOrder, scope);
    const providerPayType = provider === "wechat" ? "weixin" : "alipay";
    if (paymentOrder.payType !== providerPayType) {
      throw new ValidateException("原支付渠道与退款渠道不一致");
    }

    const refundAmount = amountToCents(refund.refundPrice);
    const totalAmount = amountToCents(paymentOrder.payPrice);
    if (
      refundAmount === null ||
      totalAmount === null ||
      refundAmount <= 0 ||
      totalAmount <= 0 ||
      refundAmount > totalAmount
    ) {
      throw new ValidateException("退款金额超过原支付金额或格式无效");
    }
    return {
      outTradeNo: paymentOrder.orderId,
      transactionId:
        paymentOrder.tradeNo && paymentOrder.tradeNo !== paymentOrder.orderId
          ? paymentOrder.tradeNo
          : undefined,
      outRefundNo: `CNSR${refundId}`,
      refundAmount,
      totalAmount,
      reason: refund.refundReason || "订单售后退款",
    };
  }

  private async prepareProviderAction(
    refundId: number,
    provider: RefundProvider,
    request: RefundProviderRequest,
    scope?: RefundExecutionScope,
  ): Promise<"REQUEST" | "QUERY" | "WAIT" | "SUCCESS" | "TERMINAL"> {
    return this.runInTx(this.container.db, async (tx) => {
      if(provider==='wechat')await assertRoutineRefundInstalledTx(tx);
      const { refund, order } = await lockRefundExecutionSnapshot(tx, refundId, scope);
      if (refund.isCancel || refund.isDel) {
        throw new ValidateException("退款申请已取消或删除");
      }
      if (refund.refundType !== 6 && ![0, 1, 2, 4, 5].includes(refund.refundType)) {
        throw new ValidateException("售后状态不允许退款");
      }
      const paymentOrder = await routineRefundRootTx(tx,order);
      if (!paymentOrder || paymentOrder.paid !== 1) {
        throw new ValidateException("原支付订单不存在或未支付");
      }
      assertPaymentOrderScope(paymentOrder, scope);
      const providerPayType = provider === "wechat" ? "weixin" : "alipay";
      const currentRefundAmount = amountToCents(refund.refundPrice);
      const currentTotalAmount = amountToCents(paymentOrder.payPrice);
      const currentTransactionId =
        paymentOrder.tradeNo && paymentOrder.tradeNo !== paymentOrder.orderId
          ? paymentOrder.tradeNo
          : undefined;
      if (
        paymentOrder.payType !== providerPayType ||
        currentRefundAmount === null ||
        currentTotalAmount === null ||
        request.outTradeNo !== paymentOrder.orderId ||
        request.transactionId !== currentTransactionId ||
        request.outRefundNo !== `CNSR${refundId}` ||
        request.refundAmount !== currentRefundAmount ||
        request.totalAmount !== currentTotalAmount||request.reason!==(refund.refundReason||'订单售后退款')
      ) {
        throw new ValidateException("退款渠道请求与当前订单状态不一致，请重试");
      }
      const now = Math.floor(Date.now() / 1000);
      let payment = await this.getPaymentRow(tx, refundId);
      if (!payment) {
        await tx.insert(storeOrderRefundPayment).values({
          refundId,
          storeOrderId: refund.storeOrderId,
          provider,
          outRefundNo: request.outRefundNo,
          providerStatus: "CREATED",
          requestAmount: request.refundAmount,
          totalAmount: request.totalAmount,
          addTime: now,
          updateTime: now,
        });
        payment = await this.getPaymentRow(tx, refundId);
      }
      if (!payment) throw new Error("退款支付状态创建失败");
      this.assertImmutablePayment(payment, provider, request);
      await scope?.recordLockedDecision?.(tx, 'provider-admitted');
      if(provider==='wechat')await admitRoutineRefundDispatchTx(tx,this.env,refund,order,paymentOrder,payment,request);

      if (payment.providerStatus === "SUCCESS") return "SUCCESS";
      if (["CLOSED", "ABNORMAL"].includes(payment.providerStatus)) return "TERMINAL";
      if (
        payment.providerStatus === "REQUESTING" &&
        now - payment.requestTime < REQUEST_LEASE_SECONDS
      ) {
        return "WAIT";
      }
      if (["PROCESSING", "UNKNOWN", "REQUESTING"].includes(payment.providerStatus)) {
        await tx
          .update(storeOrderRefundPayment)
          .set({ queryTime: now, updateTime: now })
          .where(eq(storeOrderRefundPayment.refundId, refundId));
        return "QUERY";
      }
      await this.markRequesting(tx, refundId, now);
      return "REQUEST";
    });
  }

  private async claimProviderRequest(
    refundId: number,
    scope?: RefundExecutionScope,
    negative?:RefundProviderResult,
    provider?:RefundProvider,
  ): Promise<"REQUEST" | "WAIT" | "SUCCESS"> {
    return this.runInTx(this.container.db, async (tx) => {
      if(provider==='wechat')await assertRoutineRefundInstalledTx(tx);
      if (scope) await lockRefundExecutionSnapshot(tx, refundId, scope);
      else await this.lockRefund(tx, refundId);
      const payment = await this.getPaymentRow(tx, refundId);
      if (!payment) throw new NotFoundException("退款支付状态不存在");
      if (payment.providerStatus === "SUCCESS") return "SUCCESS";
      const dispatch=provider==='wechat'?await readRoutineRefundDispatchTx(tx,this.env,refundId):null;
      if(dispatch){if(!negative)throw new ValidateException('原账号退款重试缺少已验签的未受理结果');
        await assertRoutineRefundRetryTx(tx,this.env,dispatch,negative);}
      const now = Math.floor(Date.now() / 1000);
      if (
        payment.providerStatus === "REQUESTING" &&
        now - payment.requestTime < REQUEST_LEASE_SECONDS
      ) {
        return "WAIT";
      }
      await this.markRequesting(tx, refundId, now);
      return "REQUEST";
    });
  }

  private async invokeProvider(
    refundId: number,
    invoke: () => Promise<RefundProviderResult>,
    operation: string,
  ): Promise<RefundProviderResult> {
    try {
      return await invoke();
    } catch (error) {
      const message = `${operation}退款失败: ${errorMessage(error)}`;
      const status = isDefinitiveProviderError(error) ? "FAILED" : "UNKNOWN";
      await this.recordProviderResult(refundId, { status, message }, operation === "查询");
      throw new ValidateException(
        status === "UNKNOWN"
          ? `${message}；结果未知，系统已保留原退款单号，重试前会先查询渠道`
          : message,
      );
    }
  }

  private async consumeProviderResult(
    refundId: number,
    result: RefundProviderResult,
  ): Promise<RefundExecutionResult> {
    if (result.status === "SUCCESS") {
      await this.finalizeRefund(refundId);
      return { completed: true, status: "SUCCESS" };
    }
    if (result.status === "PROCESSING") {
      return { completed: false, status: "PROCESSING" };
    }
    if (result.status === "UNKNOWN") {
      throw new ValidateException(result.message || "退款结果未知，请稍后重试查询");
    }
    throw new ValidateException(result.message || `渠道退款失败 (${result.status})`);
  }

  private async recordProviderResult(
    refundId: number,
    result: RefundProviderResult,
    queried: boolean,
    notified=false,
  ): Promise<void> {
    const now = Math.floor(Date.now() / 1000);
    const values: Partial<typeof storeOrderRefundPayment.$inferInsert> = {
      providerStatus: result.status === "NOT_FOUND" ? "CREATED" : result.status,
      lastError: (result.message ?? "").slice(0, 512),
      updateTime: now,
      ...(queried ? { queryTime: now } : {}),
      ...(notified?{notifyTime:now}:{}),
    };
    if (result.providerRefundId) values.providerRefundId = result.providerRefundId;
    if (result.status === "SUCCESS") values.successTime = result.successTime ?? now;
    const base=(await this.container.db.select().from(storeOrderRefundPayment).where(eq(storeOrderRefundPayment.refundId,refundId)).limit(1))[0];
    const dispatch=base?.provider==='wechat'?await withTx(this.container,tx=>readRoutineRefundDispatchTx(tx,this.env,refundId)):null;
    if(dispatch){
      // The query claim time is part of the prepared observation's lease.
      // Completion time lives in immutable evidence, not a rewritten claim.
      if(queried)delete values.queryTime;
      await withTx(this.container,async tx=>{
        await assertRoutineRefundReadInTx(tx);
        await this.lockRefund(tx,refundId);
        await tx.select().from(storeOrderRefund).where(eq(storeOrderRefund.id,refundId)).for('update');
        const payment=await this.getPaymentRow(tx,refundId);
        if(!payment)throw new NotFoundException('退款支付状态不存在');
        if(hasRoutineRefundResult(result)){
          const accepted=await acceptRoutineRefundResultTx(tx,this.env,dispatch,result);
          if(accepted.replayed&&payment.providerStatus===values.providerStatus
            &&(!result.providerRefundId||payment.providerRefundId===result.providerRefundId)
            &&(result.status!=='SUCCESS'||payment.successTime===result.successTime))return;
        }
        else if(['UNKNOWN','FAILED'].includes(result.status))values.providerStatus='UNKNOWN';
        else throw new ValidateException('原账号退款结果缺少渠道验签凭据');
        await tx.update(storeOrderRefundPayment).set(values).where(result.status==='SUCCESS'
          ?eq(storeOrderRefundPayment.refundId,refundId):and(eq(storeOrderRefundPayment.refundId,refundId),ne(storeOrderRefundPayment.providerStatus,'SUCCESS')));
      });return;
    }
    await this.container.db
      .update(storeOrderRefundPayment)
      .set(values)
      .where(
        result.status === "SUCCESS"
          ? eq(storeOrderRefundPayment.refundId, refundId)
          : and(
              eq(storeOrderRefundPayment.refundId, refundId),
              ne(storeOrderRefundPayment.providerStatus, "SUCCESS"),
            ),
      );
  }

  private async finalizeRefund(refundId: number): Promise<void> {
    await finalizeStoreOrderRefund(this.container, refundId,undefined,undefined,this.env);
  }

  async handleRoutineRefundNotification(dispatchId:string,result:RefundProviderResult):Promise<void>{
    const d=await withTx(this.container,tx=>readRoutineRefundDispatchIdTx(tx,this.env,dispatchId));
    await this.recordProviderResult(d.refund_id,result,false,true);
    if(result.status==='SUCCESS')await this.finalizeRefund(d.refund_id);
  }

  async handleWechatRefundNotification(notification: {
    outTradeNo: string;
    transactionId: string;
    outRefundNo: string;
    providerRefundId: string;
    status: RefundProviderStatus;
    refundAmount: number;
    totalAmount: number;
    successTime?: number;
  }): Promise<void> {
    const rows = await this.container.db
      .select()
      .from(storeOrderRefundPayment)
      .where(eq(storeOrderRefundPayment.outRefundNo, notification.outRefundNo))
      .limit(1);
    const payment = rows[0];
    if (!payment || payment.provider !== "wechat") {
      throw new NotFoundException("微信退款单不存在");
    }
    if(await this.routineDispatch(payment.refundId))throw new ValidateException('原账号退款必须使用已固定的独立回调与验签凭据');
    if (
      payment.requestAmount !== notification.refundAmount ||
      payment.totalAmount !== notification.totalAmount
    ) {
      throw new ValidateException("微信退款回调金额不匹配");
    }
    const order = await this.container.storeOrderDao.get(payment.storeOrderId);
    if (!order) throw new NotFoundException("退款订单不存在");
    const paymentOrder = order.pid > 0
      ? await this.container.storeOrderDao.get(order.pid)
      : order;
    if (
      !paymentOrder ||
      paymentOrder.orderId !== notification.outTradeNo ||
      (paymentOrder.tradeNo && paymentOrder.tradeNo !== notification.transactionId)
    ) {
      throw new ValidateException("微信退款回调原支付信息不匹配");
    }

    const now = Math.floor(Date.now() / 1000);
    await this.container.db
      .update(storeOrderRefundPayment)
      .set({
        providerStatus: notification.status,
        providerRefundId: notification.providerRefundId,
        notifyTime: now,
        successTime:
          notification.status === "SUCCESS" ? notification.successTime ?? now : payment.successTime,
        lastError: ["CLOSED", "ABNORMAL"].includes(notification.status)
          ? `微信退款状态 ${notification.status}`
          : "",
        updateTime: now,
      })
      .where(
        notification.status === "SUCCESS"
          ? eq(storeOrderRefundPayment.id, payment.id)
          : and(
              eq(storeOrderRefundPayment.id, payment.id),
              ne(storeOrderRefundPayment.providerStatus, "SUCCESS"),
            ),
      );
    if (notification.status === "SUCCESS") await this.finalizeRefund(payment.refundId);
  }

  /** 定时查询可能丢失回调或网络结果未知的退款，不依赖回调作为唯一真相来源。 */
  async reconcilePendingRefunds(limit = 20, afterId = 0): Promise<{
    checked: number;
    completed: number;
    errors: number;
    nextCursor: number;
    hasMore: boolean;
  }> {
    if (!Number.isSafeInteger(afterId) || afterId < 0) {
      throw new ValidateException("退款对账游标无效");
    }
    const now = Math.floor(Date.now() / 1000);
    const boundedLimit = Math.max(1, Math.min(Math.trunc(limit), 100));
    const candidates = await withTx(this.container, async (tx) => {
      const rows = await tx
        .select()
        .from(storeOrderRefundPayment)
        .where(
          and(
            gt(storeOrderRefundPayment.id, afterId),
            or(
              and(sql`${storeOrderRefundPayment.providerStatus} IN ('REQUESTING', 'PROCESSING', 'UNKNOWN')`,
                sql`${storeOrderRefundPayment.requestTime} <= ${now - REQUEST_LEASE_SECONDS}`),
              and(eq(storeOrderRefundPayment.providerStatus, 'SUCCESS'), exists(tx.select({ id: storeOrderRefund.id }).from(storeOrderRefund)
                .where(and(eq(storeOrderRefund.id, storeOrderRefundPayment.refundId), ne(storeOrderRefund.refundType, 6))))),
            ),
            sql`(${storeOrderRefundPayment.queryTime} = 0 OR ${storeOrderRefundPayment.queryTime} <= ${now - 60})`,
          ),
        )
        .orderBy(asc(storeOrderRefundPayment.id))
        .limit(boundedLimit)
        .for("update", { skipLocked: true });
      if (rows.length) {
        await tx
          .update(storeOrderRefundPayment)
          .set({ queryTime: now, updateTime: now })
          .where(inArray(storeOrderRefundPayment.id, rows.map((row) => row.id)));
      }
      return rows;
    });

    let completed = 0;
    let errors = 0;
    for (const payment of candidates) {
      try {
        if (payment.provider !== "wechat" && payment.provider !== "alipay") {
          throw new Error(`未知退款渠道 ${payment.provider}`);
        }
        const request = await this.buildProviderRequest(payment.refundId, payment.provider);
        this.assertImmutablePayment(payment, payment.provider, request);
        if (payment.providerStatus === 'SUCCESS') {
          // Provider success survives a failed local transaction. Recover only
          // the business completion; never query or request another refund.
          await this.finalizeRefund(payment.refundId);
          completed += 1;
          continue;
        }
        const dispatch=payment.provider==='wechat'?await this.routineDispatch(payment.refundId):null;
        const result = await this.refundGateway(payment.provider,dispatch).queryRefund(request);
        await this.recordProviderResult(payment.refundId, result, true);
        if (result.status === "SUCCESS") {
          await this.finalizeRefund(payment.refundId);
          completed += 1;
        }
      } catch (error) {
        errors += 1;
        await this.recordProviderResult(
          payment.refundId,
          { status: "UNKNOWN", message: `自动对账失败: ${errorMessage(error)}` },
          true,
        ).catch(() => undefined);
        emitOperationalEvent("error", {
          event: "refund_reconciliation_failed",
          component: "refund",
          operation: "reconciliation",
          outcome: "failure",
          errorCode: operationalErrorCode(error),
        });
      }
    }
    return {
      checked: candidates.length,
      completed,
      errors,
      nextCursor: candidates.at(-1)?.id ?? afterId,
      hasMore: candidates.length === boundedLimit,
    };
  }

  private async getPaymentRow(tx: DbClient, refundId: number) {
    return getRefundPaymentRow(tx, refundId);
  }

  private assertImmutablePayment(
    payment: typeof storeOrderRefundPayment.$inferSelect,
    provider: RefundProvider,
    request: RefundProviderRequest,
  ): void {
    if (
      payment.provider !== provider ||
      payment.outRefundNo !== request.outRefundNo ||
      payment.requestAmount !== request.refundAmount ||
      payment.totalAmount !== request.totalAmount
    ) {
      throw new ValidateException("退款幂等参数与首次请求不一致，已拒绝重复扣款风险");
    }
  }

  private async markRequesting(tx: DbClient, refundId: number, now: number): Promise<void> {
    await tx
      .update(storeOrderRefundPayment)
      .set({
        providerStatus: "REQUESTING",
        requestTime: now,
        attemptCount: sql`${storeOrderRefundPayment.attemptCount} + 1`,
        lastError: "",
        updateTime: now,
      })
      .where(eq(storeOrderRefundPayment.refundId, refundId));
  }

  private async lockRefund(tx: DbClient, refundId: number): Promise<void> {
    await lockRefundExecution(tx, refundId);
  }


  /** 管理员拒绝退款 (对应 PHP refuseRefund) */
  async refuseRefund(
    refundId: number,
    refuseReason: string,
    scopeInput?: RefundExecutionScopeInput,
    auditInput?: RefundDecisionAudit,
  ): Promise<void> {
    if (!Number.isSafeInteger(refundId) || refundId <= 0) {
      throw new ValidateException("退款记录 ID 无效");
    }
    const reason = refuseReason.trim();
    const scope = normalizeRefundExecutionScope(scopeInput);
    if (scope?.reasonCodePoints && !scope.authorizeLockedDecision) throw new ValidateException("退款原因策略缺少实际授权");
    if (!reason || (scope?.reasonCodePoints ? Array.from(reason).length : reason.length) > 255) throw new ValidateException("请输入有效的拒绝原因");
    const audit = normalizeRefundDecisionAudit(auditInput, {
      changeType: "refund_n",
      changeMessage: `管理员拒绝退款：${reason}`.slice(0, 256),
    });
    await this.runInTx(this.container.db, async (tx) => {
      const now = Math.floor(Date.now() / 1_000);
      // Refusal releases a hold: a newly added invoice or promotion must not
      // require successful materialization admission just to reject payment.
      const { refund, order } = await lockRefundExecutionSnapshot(tx, refundId, scope, false);
      if (refund.isCancel || refund.isDel) throw new ValidateException("退款申请已取消或删除");
      if (refund.refundType === 3) {
        if (refund.refuseReason !== reason) {
          throw new ValidateException("售后已按其他原因拒绝，不能覆盖原决策");
        }
        return;
      }
      if (![0, 1, 2, 4, 5].includes(refund.refundType)) {
        throw new ValidateException("售后状态不允许拒绝");
      }
      const payment = await this.getPaymentRow(tx, refundId);
      if (
        payment &&
        !["CREATED", "FAILED", "CLOSED"].includes(payment.providerStatus)
      ) {
        throw new ValidateException("渠道退款已发起或结果待确认，不能拒绝售后");
      }
      const updated = await tx
        .update(storeOrderRefund)
        .set({ refundType: 3, refuseReason: reason, refundedTime: now })
        .where(
          and(
            eq(storeOrderRefund.id, refundId),
            eq(storeOrderRefund.storeOrderId, order.id),
            eq(storeOrderRefund.refundType, refund.refundType),
            eq(storeOrderRefund.isCancel, 0),
            eq(storeOrderRefund.isDel, 0),
          ),
        )
        .returning({ id: storeOrderRefund.id });
      if (!updated[0]) throw new ValidateException("退款申请已被处理");
      await releaseRefundQuantities(tx, refund);
      await tx
        .update(storeOrder)
        .set({ refundStatus: 0, refundType: 3 })
        .where(and(
          eq(storeOrder.id, order.id),
          eq(storeOrder.uid, order.uid),
          eq(storeOrder.isSystemDel, order.isSystemDel),
          eq(storeOrder.isDel, order.isDel),
        ));
      await tx.insert(storeOrderStatus).values({
        oid: order.id,
        changeType: audit.changeType,
        changeMessage: audit.changeMessage,
        changeTime: now,
      });
      await enqueueOrderRefundRefusedNoticeEvent(tx, {
        orderId: order.id,
        orderNo: order.orderId,
        refundId,
        userId: order.uid,
        payPrice: order.payPrice,
      }, now, this.env);
      await scope?.recordLockedDecision?.(tx, 'refused');
    });
  }

  /** 用户取消退款申请 (对应 PHP cancelApplyRefund) */
  async cancelApply(uid: number, refundId: number): Promise<void> {
    const c = this.container;
    const refund = await c.storeOrderRefundDao.get(refundId);
    if (!refund) throw new NotFoundException("退款记录不存在");
    if (refund.uid !== uid) throw new ValidateException("无权操作");
    await this.runInTx(c.db, async (tx) => {
      await this.lockRefund(tx, refundId);
      const [current] = await tx.select().from(storeOrderRefund).where(eq(storeOrderRefund.id, refundId)).limit(1).for('update');
      if (!current || current.uid !== uid || current.isCancel || current.isDel || ![0, 1, 2, 4, 5].includes(current.refundType)) {
        throw new ValidateException('退款申请已处理或不属于当前用户，不能取消');
      }
      // Match execution/refusal order: refund -> order -> cart rows. The outer
      // read is not authority for ownership, order association or claim release.
      await lockOrderSettlement(tx, current.storeOrderId);
      const [order] = await tx.select().from(storeOrder).where(eq(storeOrder.id, current.storeOrderId)).limit(1).for('update');
      if (!order || order.uid !== uid) throw new NotFoundException('原订单不存在或归属已变化');
      const payment = await this.getPaymentRow(tx, refundId);
      if (
        payment &&
        !["CREATED", "FAILED", "CLOSED"].includes(payment.providerStatus)
      ) {
        throw new ValidateException("渠道退款已发起或结果待确认，不能取消售后");
      }
      const updated = await tx
        .update(storeOrderRefund)
        .set({ isCancel: 1 })
        .where(
          and(
            eq(storeOrderRefund.id, refundId),
            eq(storeOrderRefund.uid, uid),
            eq(storeOrderRefund.isCancel, 0),
            eq(storeOrderRefund.refundType, current.refundType),
            eq(storeOrderRefund.storeOrderId, current.storeOrderId),
            eq(storeOrderRefund.isDel, 0),
          ),
        )
        .returning({ id: storeOrderRefund.id });
      if (!updated[0]) throw new ValidateException("退款申请已处理，不能取消");
      await releaseRefundQuantities(tx, current);
      await tx.insert((await import("@/models/schema")).storeOrderStatus).values({
        oid: current.storeOrderId,
        changeType: "cancel_apply_refund",
        changeMessage: "用户取消退款申请",
        changeTime: Math.floor(Date.now() / 1000),
      });
    });
  }

  async cancelApplyByIdentifier(uid: number, identifier: string): Promise<void> {
    const refund = await this.resolveUserRefund(uid, identifier);
    await this.cancelApply(uid, refund.id);
  }

  /** 用户提交退货物流；只允许已同意退货的本人售后单从 4 -> 5。 */
  async submitReturnExpress(uid: number, input: {
    id: number;
    refundExpress: string;
    refundPhone?: string;
    refundExpressName?: string;
    refundGoodsImg?: string;
    refundGoodsExplain?: string;
  }): Promise<void> {
    if (!Number.isSafeInteger(input.id) || input.id <= 0) throw new ValidateException("参数错误");
    const express = input.refundExpress.trim();
    if (!express || express.length > 100) throw new ValidateException("请填写有效的退货快递单号");
    const phone = (input.refundPhone ?? "").trim();
    const expressName = (input.refundExpressName ?? "").trim();
    const goodsImg = (input.refundGoodsImg ?? "").trim();
    const goodsExplain = (input.refundGoodsExplain ?? "").trim();
    if (phone.length > 32 || expressName.length > 255 || goodsExplain.length > 255 || goodsImg.length > 8_192) {
      throw new ValidateException("退货物流信息过长");
    }
    await this.runInTx(this.container.db, async (tx) => {
      await this.lockRefund(tx, input.id);
      const rows = await tx
        .select()
        .from(storeOrderRefund)
        .where(and(eq(storeOrderRefund.id, input.id), eq(storeOrderRefund.uid, uid)))
        .limit(1)
        .for("update");
      const refund = rows[0];
      if (!refund || refund.isCancel || refund.isDel) throw new NotFoundException("退款记录不存在");
      if (refund.applyType !== 2 || refund.refundType !== 4) {
        throw new ValidateException("当前售后状态不能提交退货物流");
      }
      const updated = await tx
        .update(storeOrderRefund)
        .set({
          refundType: 5,
          refundExpress: express,
          refundPhone: phone,
          refundExpressName: expressName,
          refundGoodsImg: goodsImg,
          refundGoodsExplain: goodsExplain,
        })
        .where(and(
          eq(storeOrderRefund.id, input.id),
          eq(storeOrderRefund.uid, uid),
          eq(storeOrderRefund.refundType, 4),
          eq(storeOrderRefund.isCancel, 0),
          eq(storeOrderRefund.isDel, 0),
        ))
        .returning({ id: storeOrderRefund.id });
      if (!updated[0]) throw new ValidateException("售后状态已变化，请刷新后重试");
      await tx.insert(storeOrderStatus).values({
        oid: refund.storeOrderId,
        changeType: "refund_express",
        changeMessage: `用户已退货，快递单号：${express}`.slice(0, 256),
        changeTime: Math.floor(Date.now() / 1000),
      });
    });
  }

  /** 被拒售后再次申请；复制原权威商品/原因快照，不接受客户端改价。 */
  async reapply(uid: number, refundId: number): Promise<{ refundId: number }> {
    const previous = await this.resolveUserRefund(uid, String(refundId));
    if (previous.isCancel || previous.isDel || previous.refundType !== 3) {
      throw new ValidateException("当前售后状态不能再次申请");
    }
    const order = await this.container.storeOrderDao.get(previous.storeOrderId);
    if (!order || order.uid !== uid) throw new NotFoundException("订单不存在");
    const selections = parseRefundCartSelections(previous.cartInfo);
    const exact = selections.length && selections.every((item) => item.cartNum !== undefined)
      ? selections.map((item) => ({ cartId: item.cartId, cartNum: item.cartNum! }))
      : undefined;
    return this.applyRefund({
      uid,
      orderId: order.orderId,
      refundReason: previous.refundReason,
      refundExplain: previous.refundExplain,
      refundImg: previous.refundImg ?? "",
      applyType: previous.applyType,
      ...(exact ? { cartSelections: exact } : { cartIds: selections.map((item) => item.cartId) }),
    });
  }

  /** 用户删除已退款/已拒绝售后记录，同时按 PHP 合同隐藏对应订单。 */
  async deleteTerminal(uid: number, identifier: string): Promise<void> {
    const candidate = await this.resolveUserRefund(uid, identifier);
    await this.runInTx(this.container.db, async (tx) => {
      await this.lockRefund(tx, candidate.id);
      const rows = await tx
        .select()
        .from(storeOrderRefund)
        .where(and(eq(storeOrderRefund.id, candidate.id), eq(storeOrderRefund.uid, uid)))
        .limit(1)
        .for("update");
      const refund = rows[0];
      if (!refund || refund.isDel) throw new NotFoundException("退款记录不存在");
      if (![3, 6].includes(refund.refundType)) throw new ValidateException("当前状态不能删除退款单");
      await tx
        .update(storeOrderRefund)
        .set({ isDel: 1 })
        .where(and(eq(storeOrderRefund.id, refund.id), eq(storeOrderRefund.isDel, 0)));
      const orders = await tx
        .select()
        .from(storeOrder)
        .where(and(eq(storeOrder.id, refund.storeOrderId), eq(storeOrder.uid, uid)))
        .limit(1)
        .for("update");
      const order = orders[0];
      if (!order) throw new NotFoundException("订单不存在");
      await tx.update(storeOrder).set({ isDel: 1 }).where(eq(storeOrder.id, order.id));
      if (order.pid > 0) {
        const remaining = await tx
          .select({ id: storeOrder.id })
          .from(storeOrder)
          .where(and(eq(storeOrder.pid, order.pid), eq(storeOrder.isDel, 0)))
          .limit(1);
        if (!remaining.length) {
          await tx
            .update(storeOrder)
            .set({ isDel: 1 })
            .where(and(eq(storeOrder.id, order.pid), eq(storeOrder.uid, uid)));
        }
      }
      await tx.insert(storeOrderStatus).values({
        oid: order.id,
        changeType: "remove_refund_order",
        changeMessage: "用户删除终态售后记录",
        changeTime: Math.floor(Date.now() / 1000),
      });
    });
  }

  /**
   * 库存回退 (对应 PHP regressionStock)
   * 增加 SKU + 主商品库存, 减少销量
   */
  /** 退款列表 (用户侧) */
  async listByUser(uid: number) {
    return this.container.storeOrderRefundDao.selectList({
      where: { uid, isDel: 0 },
    });
  }

  /** 退款详情 */
  async detail(uid: number, refundId: number | string) {
    const refund = await this.resolveUserRefund(uid, String(refundId));
    const returnContact = await resolveRefundReturnContact(this.container, refund);
    return {
      ...refund,
      cartInfo: refund.cartInfo ? JSON.parse(refund.cartInfo) : null,
      returnContact,
      _status: {
        refund_name: returnContact.name,
        refund_phone: returnContact.phone,
        refund_address: returnContact.address,
      },
    };
  }

  /** 事务包装器 */
  private async runInTx<T>(_db: DbClient, fn: (tx: DbClient) => Promise<T>): Promise<T> {
    // Keep the validated per-client search_path used by production-isolation
    // audits. Calling db.transaction directly would bypass withTx's SET LOCAL
    // and could silently fall through to public through Hyperdrive.
    return withTx(this.container, fn);
  }
}

async function getRefundPaymentRow(tx: DbClient, refundId: number) {
  const rows = await tx
    .select()
    .from(storeOrderRefundPayment)
    .where(eq(storeOrderRefundPayment.refundId, refundId))
    .limit(1);
  return rows[0] ?? null;
}

export async function lockRefundExecution(tx: DbClient, refundId: number): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(${REFUND_LOCK_NAMESPACE}, ${refundId})`);
}

interface BargainRefundInventory { activityId: number; missingMain: boolean }

async function lockBargainRefundInventory(
  tx: DbClient, order: Pick<typeof storeOrder.$inferSelect, "id" | "uid" | "activityId">,
): Promise<BargainRefundInventory> {
  const cartInfos = await tx.select({ cartInfo: storeOrderCartInfo.cartInfo }).from(storeOrderCartInfo)
    .where(eq(storeOrderCartInfo.oid, order.id)).orderBy(storeOrderCartInfo.id);
  const identity = readBargainOrderParticipation(cartInfos, order.uid, order.activityId);
  if (identity) {
    return { activityId: identity.activityId, missingMain: !(await lockBargainInventory(tx, identity.activityId)) };
  }
  // Preserve pre-snapshot refund identity rules: direct activity first, then
  // the owner-scoped legacy participation alias only if the direct row is gone.
  if (await lockBargainInventory(tx, order.activityId)) {
    return { activityId: order.activityId, missingMain: false };
  }
  const participants = await tx.select({ bargainId: storeBargainUser.bargainId }).from(storeBargainUser)
    .where(and(eq(storeBargainUser.uid, order.uid), eq(storeBargainUser.id, order.activityId))).limit(2);
  if (participants.length !== 1) throw new ValidateException("退款砍价活动无法唯一定位");
  const activityId = participants[0].bargainId;
  return { activityId, missingMain: !(await lockBargainInventory(tx, activityId)) };
}

async function restoreRefundStock(
  tx: DbClient,
  order: Pick<typeof storeOrder.$inferSelect, "id" | "uid" | "type" | "activityId" | "supplierId">,
  refundNum: number,
  cartInfoSnapshot: string | null,
  bargainInventory: BargainRefundInventory | null,
): Promise<void> {
  const cartInfos = await tx
    .select()
    .from(storeOrderCartInfo)
    .where(eq(storeOrderCartInfo.oid, order.id)).orderBy(asc(storeOrderCartInfo.id));
  const requestedSelections = parseRefundCartSelections(cartInfoSnapshot);
  const selected = requestedSelections.length
    ? requestedSelections.map((selection) => {
        const matches = cartInfos.filter((item) =>
          selection.rowOnly?item.id===selection.cartId:item.id === selection.cartId || Number(item.cartId) === selection.cartId);
        if (matches.length !== 1) throw new ValidateException("退款商品快照无法唯一定位");
        return { row: matches[0], requestedNum: selection.cartNum };
      })
    : cartInfos.map((row) => ({ row, requestedNum: undefined }));
  let effectiveActivityId = order.activityId;
  let missingLegacyActivityMain = false;
  if (order.type === 1) {
    const rows = order.activityId > 0
      ? await tx.select({ id: storeSeckill.id }).from(storeSeckill)
          .where(eq(storeSeckill.id, order.activityId)).limit(1)
      : [];
    missingLegacyActivityMain = !rows[0];
  } else if (order.type === 2) {
    if (!bargainInventory) throw new ValidateException("退款砍价库存锁缺失");
    effectiveActivityId = bargainInventory.activityId;
    missingLegacyActivityMain = bargainInventory.missingMain;
  } else if (order.type === 3) {
    const rows = order.activityId > 0
      ? await tx.select({ id: storeCombination.id }).from(storeCombination)
          .where(eq(storeCombination.id, order.activityId)).limit(1)
      : [];
    missingLegacyActivityMain = !rows[0];
  }
  const restorationLines: Array<{
    ci: typeof cartInfos[number]; num: number; baseSkuId: number;
    activitySkuId: number; legacyActivitySnapshot: boolean; skipBase: boolean;
  }> = [];
  let remaining = refundNum;
  for (const { row: ci, requestedNum } of selected) {
    const num = requestedNum ?? Math.min(ci.cartNum, remaining);
    if (num <= 0) continue;
    if (!Number.isSafeInteger(num) || num > ci.cartNum || num > remaining) {
      throw new ValidateException("退款商品数量与退款单不一致");
    }
    remaining -= num;

    let baseSkuId = 0;
    let activitySkuId = 0;
    let legacyActivitySnapshot = false;
    try {
      const snapshot = JSON.parse(ci.cartInfo ?? "{}") as {
        sku?: { id?: unknown };
        activitySku?: { id?: unknown };
      };
      baseSkuId = Number(snapshot.sku?.id ?? 0);
      activitySkuId = Number(snapshot.activitySku?.id ?? 0);
      legacyActivitySnapshot = !Object.prototype.hasOwnProperty.call(snapshot, "activitySku")
        && Number.isSafeInteger(baseSkuId) && baseSkuId > 0;
    } catch {
      baseSkuId = 0;
      activitySkuId = 0;
      legacyActivitySnapshot = false;
    }
    const deleted = ci.type === 2 && Number.isSafeInteger(ci.relationId) && ci.relationId > 0
      && (order.supplierId === 0 || order.supplierId === ci.relationId)
      ? await readPermanentlyDeletedBaseInventory(tx, {
        productId: ci.productId, skuUnique: ci.skuUnique, productType: ci.productType,
        supplierId: ci.relationId,
        skuId: Number.isSafeInteger(baseSkuId) && baseSkuId > 0 ? baseSkuId : undefined,
      }) : null;
    if (deleted) baseSkuId = deleted.skuId;
    if (!Number.isSafeInteger(baseSkuId) || baseSkuId <= 0) {
      const baseRows = await tx
        .select({ id: storeProductAttrValue.id })
        .from(storeProductAttrValue)
        .where(
          and(
            eq(storeProductAttrValue.productId, ci.productId),
            eq(storeProductAttrValue.unique, ci.skuUnique),
            eq(storeProductAttrValue.type, 0),
          ),
        )
        .limit(2);
      if (baseRows.length !== 1) throw new ValidateException("退款商品规格无法唯一定位");
      baseSkuId = baseRows[0].id;
    }
    restorationLines.push({ ci, num, baseSkuId, activitySkuId, legacyActivitySnapshot, skipBase: Boolean(deleted) });
  }
  if (remaining > 0) throw new ValidateException("退款商品快照与退款数量不一致");
  if (order.type === 1) await lockOrderCompensationInventory(tx, restorationLines.filter(line => !line.skipBase).map(({ ci, baseSkuId }) => ({
    baseSkuId, productId: ci.productId,
  })), () => new ValidateException("退款商品库存无法回退"));
  for (const { ci, num, baseSkuId, activitySkuId, legacyActivitySnapshot, skipBase } of restorationLines) {
    if (!skipBase) {
      let baseSkuRetired = false;
      if (baseSkuId > 0) {
        const baseSkuRows = await tx
          .update(storeProductAttrValue)
          .set({
            stock: sql`stock + ${num}`,
            sales: sql`GREATEST(sales - ${num}, 0)`,
          })
          .where(and(
            eq(storeProductAttrValue.id, baseSkuId),
            eq(storeProductAttrValue.productId, ci.productId),
            eq(storeProductAttrValue.type, 0),
          ))
          .returning({
            id: storeProductAttrValue.id,
            isRetired: storeProductAttrValue.isRetired,
          });
        if (!baseSkuRows[0]) throw new ValidateException("退款商品规格库存无法回退");
        baseSkuRetired = baseSkuRows[0].isRetired === 1;
      }
      const productRows = await tx
        .update(storeProduct)
        .set(baseSkuRetired ? {
          sales: sql`GREATEST(sales - ${num}, 0)`,
        } : {
          stock: sql`stock + ${num}`,
          sales: sql`GREATEST(sales - ${num}, 0)`,
        })
        .where(eq(storeProduct.id, ci.productId))
        .returning({ id: storeProduct.id });
      if (!productRows[0]) throw new ValidateException("退款商品库存无法回退");
    }
    if ([1, 2, 3, 4].includes(order.type)) {
      const activityId = effectiveActivityId;
      if (!Number.isSafeInteger(activityId) || activityId <= 0) {
        throw new ValidateException("退款活动标识无效");
      }
      if (
        (!Number.isSafeInteger(activitySkuId) || activitySkuId <= 0)
        && !(missingLegacyActivityMain && legacyActivitySnapshot)
      ) {
        throw new ValidateException("退款活动商品规格快照缺失");
      }
      const activitySkuRows = Number.isSafeInteger(activitySkuId) && activitySkuId > 0
        ? await tx
            .update(storeProductAttrValue)
            .set({
              stock: sql`stock + ${num}`,
              quota: sql`quota + ${num}`,
              sales: sql`GREATEST(sales - ${num}, 0)`,
            })
            .where(
              and(
                eq(storeProductAttrValue.id, activitySkuId),
                eq(storeProductAttrValue.productId, activityId),
                eq(storeProductAttrValue.type, order.type),
              ),
            )
            .returning({ id: storeProductAttrValue.id })
        : [];
      const activityRows = order.type === 1
        ? await tx.update(storeSeckill).set({
            stock: sql`stock + ${num}`,
            quota: sql`quota + ${num}`,
            sales: sql`GREATEST(sales - ${num}, 0)`,
          }).where(eq(storeSeckill.id, activityId)).returning({ id: storeSeckill.id })
        : order.type === 2
          ? await tx.update(storeBargain).set({
              stock: sql`stock + ${num}`,
              quota: sql`quota + ${num}`,
              sales: sql`GREATEST(sales - ${num}, 0)`,
            }).where(eq(storeBargain.id, activityId)).returning({ id: storeBargain.id })
          : order.type === 3
            ? await tx.update(storeCombination).set({
                stock: sql`stock + ${num}`,
                quota: sql`quota + ${num}`,
                sales: sql`GREATEST(sales - ${num}, 0)`,
              }).where(eq(storeCombination.id, activityId)).returning({ id: storeCombination.id })
            : await tx.update(storeIntegral).set({
                stock: sql`stock + ${num}`,
                quota: sql`quota + ${num}`,
                sales: sql`GREATEST(sales - ${num}, 0)`,
              }).where(eq(storeIntegral.id, activityId)).returning({ id: storeIntegral.id });
      if (
        (!activitySkuRows[0] && !(missingLegacyActivityMain && legacyActivitySnapshot))
        || (!activityRows[0] && !missingLegacyActivityMain)
      ) {
        throw new ValidateException("活动商品库存无法完整回退");
      }
    }
  }
}

function parseRefundCartSelections(value: string | null): RefundCartSelection[] {
  if (!value) return [];
  // A modern immutable claim already proves the physical row and opaque key.
  // Resolve every version by that row, never by the public legacy alias graph.
  let raw:unknown;try{raw=JSON.parse(value);}catch{if(value.includes('quantityReservation'))throw new ValidateException('退款商品数量预占记录不一致，请人工核对');raw=null;}
  if(raw&&typeof raw==='object'&&!Array.isArray(raw)&&Object.hasOwn(raw,'quantityReservation')){const reservation=(raw as {quantityReservation:unknown}).quantityReservation;if(!reservation||typeof reservation!=='object'||Array.isArray(reservation))throw new ValidateException('退款商品数量预占记录不一致，请人工核对');const r=reservation as {orderId:number;uid:number;items:Array<{cartNum:number}>};if(!Array.isArray(r.items))throw new ValidateException('退款商品数量预占记录不一致，请人工核对');const claim=readRefundQuantityReservation({storeOrderId:r.orderId,uid:r.uid,refundNum:r.items.reduce((sum,x)=>sum+x.cartNum,0),cartInfo:value});if(!claim)throw new ValidateException('退款商品数量预占记录不一致，请人工核对');return claim.items.map(x=>({cartId:x.rowId,cartNum:x.cartNum,rowOnly:true}));}
  try {
    const parsed = JSON.parse(value) as unknown;
    const values = Array.isArray(parsed)
      ? parsed
      : parsed !== null
          && typeof parsed === "object"
          && Array.isArray((parsed as { cartIds?: unknown }).cartIds)
        ? (parsed as { cartIds: unknown[] }).cartIds
        : [];
    const selections = values.map((item) => {
        if (item !== null && typeof item === "object") {
          const record = item as Record<string, unknown>;
          const cartId = Number(record.cartId ?? record.cart_id ?? record.id);
          const rawNum = record.cartNum ?? record.cart_num;
          return {
            cartId,
            ...(rawNum === undefined ? {} : { cartNum: Number(rawNum) }),
          };
        }
        return { cartId: Number(item) };
      })
      .filter((item) =>
        Number.isSafeInteger(item.cartId) && item.cartId > 0 &&
        (item.cartNum === undefined || (Number.isSafeInteger(item.cartNum) && item.cartNum > 0))
      );
    const seen = new Set<number>();
    return selections.filter((item) => {
      if (seen.has(item.cartId)) return false;
      seen.add(item.cartId);
      return true;
    });
  } catch {
    return [];
  }
}

function isDefinitiveProviderError(error: unknown): boolean {
  if (error instanceof ValidateException) return true;
  if (error instanceof WechatApiError) {
    return !/SYSTEM|TIMEOUT|UNKNOWN|HTTP_5\d\d/.test(error.code);
  }
  return false;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
