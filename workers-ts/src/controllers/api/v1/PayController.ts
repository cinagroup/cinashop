/**
 * 支付 + 售后控制器 (M4)
 *
 * 对应 PHP app/controller/api/v1/Pay.php + order/StoreOrder.php(pay) + order/StoreOrderRefund.php
 */
import type { Context } from "hono";
import { jsonOk, jsonFail } from "@/utils/json";
import { ValidateException } from "@/utils/errors";
import { StoreOrderPayService } from "@/services/order/StoreOrderPayService";
import { StoreOrderRefundService } from "@/services/order/StoreOrderRefundService";
import { CustomerRefundReadService } from "@/services/order/CustomerRefundReadService";
import { CheckoutCashierService } from "@/services/payment/CheckoutCashierService";
import { RechargePaymentService } from "@/services/payment/RechargePaymentService";
import { PaymentCallbackEventService } from "@/services/payment/PaymentCallbackEventService";
import { getPaymentReadiness } from "@/services/payment/PaymentReadinessService";
import { clientIp } from "@/controllers/api/v1/UserBehaviorController";
import type { AppVariables, Env } from "@/env";
import {
  parseAlipayNotificationForm,
  verifyAlipayNotification,
} from "@/utils/alipay";
import {
  LegacyOrderCompatibilityService,
  parseLegacyRefundSelections,
} from "@/services/order/LegacyOrderCompatibilityService";
import { emitOperationalEvent, operationalErrorCode } from "@/utils/observability";
import { readBoundedJsonObject, readBoundedUtf8Text } from "@/utils/request-body";
import { ownedReturnImages, parseReturnPayload, returnImageReferences } from '@/services/order/RefundReturnPayload';
import { normalizeRefundApplicationEvidence } from '@/services/order/RefundApplicationEvidence';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;
const MAX_PAYMENT_CALLBACK_BODY_BYTES = 32 * 1024;

/**
 * POST /api/order/pay
 * 用户发起支付 (对应 PHP StoreOrder::pay)
 * body: { uni: orderId, paytype: 'yue'|'weixin'|'alipay'|'offline' }
 *
 * Every positive-value rail is dispatched after effective readiness checks.
 */
export async function orderPay(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  try {
    const body = await readBoundedJsonObject(c.req.raw, 8 * 1024);
    if (typeof body.uni !== "string" || !body.uni.trim()
      || (body.paytype !== undefined && typeof body.paytype !== "string")
      || (body.from !== undefined && typeof body.from !== "string")) return jsonFail(c, "参数错误");
    const paytype = body.paytype ?? "weixin";
    if (body.uni.startsWith("cz")) return jsonFail(c, "充值订单请使用充值支付接口");

    const svc = new StoreOrderPayService(c.get("container"), c.env);
    const result = await svc.pay(
      uid,
      body.uni,
      paytype,
      body.from ?? c.req.header("Form-type") ?? "h5",
      clientIp(c),
    );
    if (result.pay_type === "alipay" && result.paid === false) {
      result.pay_key = await new LegacyOrderCompatibilityService(c.get("container"), c.env)
        .createAlipayKey(uid, body.uni, result.payUrl);
    }
    return jsonOk(c, result, result.paid === true ? "支付成功" : "支付下单成功");
  } catch (e) {
    if (e instanceof ValidateException) return jsonFail(c, e.message);
    throw e;
  }
}

/**
 * POST /api/pay/notify/alipay
 * 支付宝异步回调：RSA2 验签，并校验 app_id、seller_id、订单号和金额。
 */
export async function alipayNotify(c: C) {
  const publicKey = c.env.ALIPAY_PUBLIC_KEY;
  const appId = c.env.ALIPAY_APP_ID;
  const sellerId = c.env.ALIPAY_SELLER_ID;
  if (!publicKey || !appId || !sellerId) {
    emitOperationalEvent("error", {
      event: "payment_callback_failed",
      component: "payment",
      operation: "alipay_callback",
      outcome: "failure",
      errorCode: "provider_configuration_missing",
    });
    return c.text("failure", 500);
  }
  try {
    const contentType = c.req.header("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
    if (contentType !== "application/x-www-form-urlencoded") {
      emitOperationalEvent("warn", {
        event: "payment_callback_rejected",
        component: "payment",
        operation: "alipay_callback",
        outcome: "rejected",
        errorCode: "content_type_invalid",
      });
      return c.text("failure", 400);
    }
    const rawBody = await readBoundedUtf8Text(c.req.raw, MAX_PAYMENT_CALLBACK_BODY_BYTES);
    const params = parseAlipayNotificationForm(rawBody);

    if (!(await verifyAlipayNotification(params, publicKey))) {
      emitOperationalEvent("warn", {
        event: "payment_callback_rejected",
        component: "payment",
        operation: "alipay_callback",
        outcome: "rejected",
        errorCode: "signature_verification_failed",
      });
      return c.text("failure", 400);
    }
    if (params.app_id !== appId) {
      emitOperationalEvent("warn", {
        event: "payment_callback_rejected",
        component: "payment",
        operation: "alipay_callback",
        outcome: "rejected",
        errorCode: "application_mismatch",
      });
      return c.text("failure", 400);
    }
    if (params.seller_id !== sellerId) {
      emitOperationalEvent("warn", {
        event: "payment_callback_rejected",
        component: "payment",
        operation: "alipay_callback",
        outcome: "rejected",
        errorCode: "seller_mismatch",
      });
      return c.text("failure", 400);
    }

    const tradeStatus = params.trade_status ?? "";
    if (tradeStatus !== "TRADE_SUCCESS" && tradeStatus !== "TRADE_FINISHED") {
      return c.text("success", 200);
    }

    const outTradeNo = params.out_trade_no ?? "";
    const tradeNo = params.trade_no ?? "";
    if (
      !/^[A-Za-z0-9_-]{2,64}$/.test(outTradeNo)
      || !/^[A-Za-z0-9_-]{1,100}$/.test(tradeNo)
    ) {
      emitOperationalEvent("warn", {
        event: "payment_callback_rejected",
        component: "payment",
        operation: "alipay_callback",
        outcome: "rejected",
        errorCode: "provider_identity_invalid",
      });
      return c.text("failure", 400);
    }
    const providerEventId = params.notify_id ?? "";
    if (!/^[A-Za-z0-9._:-]{1,128}$/.test(providerEventId)) {
      emitOperationalEvent("warn", {
        event: "payment_callback_rejected",
        component: "payment",
        operation: "alipay_callback",
        outcome: "rejected",
        errorCode: "provider_event_id_invalid",
      });
      return c.text("failure", 400);
    }

    const notifiedCents = moneyToCents(params.total_amount);
    if (notifiedCents === null || notifiedCents <= 0) {
      emitOperationalEvent("warn", {
        event: "payment_callback_rejected",
        component: "payment",
        operation: "alipay_callback",
        outcome: "rejected",
        errorCode: "amount_invalid",
      });
      return c.text("failure", 400);
    }

    const providerEventTime = alipayProviderTime(params.gmt_payment ?? params.notify_time);
    if (providerEventTime <= 0) {
      emitOperationalEvent("warn", {
        event: "payment_callback_rejected",
        component: "payment",
        operation: "alipay_callback",
        outcome: "rejected",
        errorCode: "provider_event_time_invalid",
      });
      return c.text("failure", 400);
    }

    const callbackService = new PaymentCallbackEventService(c.get("container"), c.env);
    const received = await callbackService.receive({
      provider: "alipay",
      profile: "alipay",
      providerEventId,
      orderNo: outTradeNo,
      transactionId: tradeNo,
      tradeState: tradeStatus,
      amountCents: notifiedCents,
      currency: "CNY",
      providerEventTime,
    }, { appId: params.app_id, merchantId: params.seller_id });
    if (!received.terminalConflict) {
      c.executionCtx.waitUntil(callbackService.dispatchById(received.outboxId).catch((error) => {
        emitOperationalEvent("error", {
          event: "payment_callback_failed",
          component: "queue",
          operation: "alipay_callback_dispatch",
          outcome: "failure",
          errorCode: operationalErrorCode(error, "callback_dispatch_failed"),
        });
      }));
    }
    emitOperationalEvent("info", {
      event: "payment_callback_persisted",
      component: "payment",
      operation: "alipay_callback",
      outcome: "success",
      result: received.duplicate ? "duplicate-persisted" : "persisted",
    });
    return c.text("success", 200);
  } catch (e) {
    emitOperationalEvent("error", {
      event: "payment_callback_failed",
      component: "payment",
      operation: "alipay_callback",
      outcome: "failure",
      errorCode: operationalErrorCode(e),
    });
    return c.text("failure", 500);
  }
}

/** GET /api/ali_pay — five-minute opaque-key compatibility redirect payload. */
export async function aliPay(c: C) {
  const key = c.req.query("key") ?? "";
  if (!key) return jsonFail(c, "该订单无法支付");
  try {
    const compatibility = new LegacyOrderCompatibilityService(c.get("container"), c.env);
    const payment = await compatibility.consumeAlipayKey(key);
    return jsonOk(c, { pay_content: payment.payUrl });
  } catch (error) {
    if (error instanceof ValidateException) return jsonFail(c, error.message);
    throw error;
  }
}

/** GET /api/order/cashier/:orderId/:type? */
export async function orderCashier(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const orderId = c.req.param("orderId");
  if (!orderId) return jsonFail(c, "参数错误");
  try {
    const result = await new CheckoutCashierService(c.get("container"), c.env)
      .get(uid, orderId, c.req.param("type") || "order");
    return jsonOk(c, result);
  } catch (error) {
    if (error instanceof ValidateException) return jsonFail(c, error.message);
    throw error;
  }
}

/** GET /api/payment/readiness — public method state without credential values. */
export async function paymentReadiness(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  return jsonOk(c, await getPaymentReadiness(c.get("container"), c.env));
}

/** POST /api/recharge/pay — provider-backed recharge payment only. */
export async function rechargePay(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const body = (await c.req.json().catch(() => ({}))) as {
    uni?: string;
    paytype?: string;
    from?: string;
  };
  if (!body.uni) return jsonFail(c, "参数错误");
  if ((body.paytype ?? "weixin") !== "weixin") {
    return jsonFail(c, "充值暂仅支持微信支付");
  }
  try {
    const result = await new RechargePaymentService(c.get("container"), c.env)
      .startWechatPayment(
        uid,
        body.uni,
        body.from ?? c.req.header("Form-type") ?? "h5",
        clientIp(c),
      );
    return jsonOk(c, result, "支付下单成功");
  } catch (error) {
    if (error instanceof ValidateException) return jsonFail(c, error.message);
    throw error;
  }
}

function moneyToCents(value: unknown): number | null {
  if (typeof value !== "string" || !/^\d+(?:\.\d{1,2})?$/.test(value)) {
    return null;
  }
  const amount = Number(value);
  if (!Number.isSafeInteger(Math.round(amount * 100))) {
    return null;
  }
  return Math.round(amount * 100);
}

function alipayProviderTime(value: unknown): number {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)) {
    return 0;
  }
  const milliseconds = Date.parse(`${value.replace(" ", "T")}+08:00`);
  return Number.isFinite(milliseconds) ? Math.floor(milliseconds / 1000) : 0;
}

// ─── 售后退款 ────────────────────────────────────────────────

/** POST /api/order/refund/apply/:id  申请退款 */
export async function refundApply(c: C) {
  c.header('Cache-Control', 'private, no-store');
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const orderId = c.req.param("id");
  if (!orderId) return jsonFail(c, "参数错误");
  let input: unknown;
  try {
    const raw = await readBoundedUtf8Text(c.req.raw, 32 * 1024);
    try { input = JSON.parse(raw); } catch { throw new ValidateException('退款申请格式无效'); }
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ValidateException('退款申请格式无效');
  } catch (error) {
    if (error instanceof ValidateException) return jsonFail(c, error.message);
    throw error;
  }
  const body = input as {
    refundReason?: string;
    refundExplain?: string;
    refundImg?: string;
    applyType?: number;
    cartIds?: number[];
    text?: string;
    refund_reason_wap_explain?: string;
    refund_reason_wap_img?: string | string[];
    refund_type?: number;
    cart_ids?: unknown[];
  };

  let authoritativeOrderId = orderId;
  const internalId = Number(orderId);
  if (Number.isSafeInteger(internalId) && internalId > 0) {
    const order = await c.get("container").storeOrderDao.get(internalId);
    if (order) {
      if (order.uid !== uid) return jsonFail(c, "订单不存在");
      authoritativeOrderId = order.orderId;
    }
  }
  let legacySelections: Array<{ cartId: number; cartNum: number }> | undefined;
  try {
    const parsed = parseLegacyRefundSelections(body.cart_ids);
    legacySelections = parsed.length
      ? parsed.map((item) => ({ cartId: item.cartId, cartNum: item.cartNum ?? 0 }))
      : undefined;
    if (legacySelections?.some((item) => item.cartNum <= 0)) {
      return jsonFail(c, "请重新选择退款商品，或件数");
    }
  } catch (error) {
    if (error instanceof ValidateException) return jsonFail(c, error.message);
    throw error;
  }
  const svc = new StoreOrderRefundService(c.get("container"), c.env);
  try {
    const refundImg = await normalizeRefundApplicationEvidence(c.get("container"), uid, input as Record<string, unknown>);
    const result = await svc.applyRefund({
      uid,
      orderId: authoritativeOrderId,
      refundReason: body.refundReason ?? body.text ?? "",
      refundExplain: body.refundExplain ?? body.refund_reason_wap_explain ?? "",
      ...(refundImg === undefined ? {} : { refundImg }),
      applyType: body.applyType ?? body.refund_type ?? 1,
      ...(legacySelections ? { cartSelections: legacySelections } : { cartIds: body.cartIds }),
    });
    return jsonOk(c, result, "申请成功");
  } catch (e) {
    if (e instanceof ValidateException) return jsonFail(c, e.message);
    throw e;
  }
}

/** POST /api/order/refund/cancel/:uni  取消退款申请 */
export async function refundCancel(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const identifier = c.req.param("uni") ?? "";
  if (!identifier) return jsonFail(c, "参数错误");
  const svc = new StoreOrderRefundService(c.get("container"), c.env);
  try {
    await svc.cancelApplyByIdentifier(uid, identifier);
    return jsonOk(c, null, "取消成功");
  } catch (e) {
    if (e instanceof ValidateException) return jsonFail(c, e.message);
    throw e;
  }
}

/** GET /api/order/refund/list  退款列表 */
export async function refundList(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  c.header('Cache-Control', 'private, no-store');
  if (c.req.query('view') === 'customer') {
    try { return jsonOk(c, await new CustomerRefundReadService(c.get('container')).list(uid, new URL(c.req.url).searchParams)); }
    catch (error) { if (error instanceof ValidateException) return jsonFail(c, error.message); throw error; }
  }
  const svc = new StoreOrderRefundService(c.get("container"), c.env);
  const list = await svc.listByUser(uid);
  return jsonOk(c, list);
}

/** GET /api/order/refund/detail/:uni  退款详情 */
export async function refundDetail(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const refundId = c.req.param("uni") ?? "";
  if (!refundId) return jsonFail(c, "参数错误");
  c.header('Cache-Control', 'private, no-store');
  if (c.req.query('view') === 'customer') {
    try { return jsonOk(c, await new CustomerRefundReadService(c.get('container'), c.env.APP_KEY).detail(uid, refundId, new URL(c.req.url).searchParams)); }
    catch (error) { if (error instanceof ValidateException) return jsonFail(c, error.message); throw error; }
  }
  const svc = new StoreOrderRefundService(c.get("container"), c.env);
  const detail = await svc.detail(uid, refundId);
  return jsonOk(c, detail);
}

/** POST /api/order/refund/verify — legacy apply-by-order-number alias. */
export async function refundVerify(c: C) {
  c.header('Cache-Control', 'private, no-store');
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const orderId = String(body.uni ?? "").trim();
  const reason = String(body.text ?? body.refundReason ?? "").trim();
  if (!orderId || !reason) return jsonFail(c, "参数错误");
  try {
    const selections = parseLegacyRefundSelections(body.cart_ids ?? body.cartIds);
    const exact = selections.length
      ? selections.map((item) => {
          if (!item.cartNum) throw new ValidateException("请重新选择退款商品，或件数");
          return { cartId: item.cartId, cartNum: item.cartNum };
        })
      : undefined;
    const rawImages = body.refund_reason_wap_img ?? body.refundImg ?? "";
    const refundImg = Array.isArray(rawImages) ? JSON.stringify(rawImages) : String(rawImages);
    const result = await new StoreOrderRefundService(c.get("container"), c.env).applyRefund({
      uid,
      orderId,
      refundReason: reason,
      refundExplain: String(body.refund_reason_wap_explain ?? body.refundExplain ?? ""),
      refundImg,
      applyType: Number(body.refund_type ?? body.applyType ?? 1),
      ...(exact ? { cartSelections: exact } : {}),
    });
    return jsonOk(c, result, "提交申请成功");
  } catch (error) {
    if (error instanceof ValidateException) return jsonFail(c, error.message);
    throw error;
  }
}

/** POST /api/order/refund/express — authenticated return tracking transition. */
export async function refundExpress(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  c.header('Cache-Control', 'private, no-store');
  try {
    const raw = await readBoundedUtf8Text(c.req.raw, 32 * 1024);
    let value: unknown;
    try { value = JSON.parse(raw); } catch { throw new ValidateException('退货物流格式无效'); }
    const body = parseReturnPayload(value);
    await ownedReturnImages(c.get('container'), uid, returnImageReferences(body.refundGoodsImg));
    await new StoreOrderRefundService(c.get("container"), c.env).submitReturnExpress(uid, body);
    return jsonOk(c, null, "提交成功");
  } catch (error) {
    if (error instanceof ValidateException) return jsonFail(c, error.message);
    throw error;
  }
}

/** POST /api/order/refund/again/:id */
export async function refundAgain(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const id = Number(c.req.param("id"));
  if (!Number.isSafeInteger(id) || id <= 0) return jsonFail(c, "参数错误");
  try {
    return jsonOk(
      c,
      await new StoreOrderRefundService(c.get("container"), c.env).reapply(uid, id),
      "申请成功",
    );
  } catch (error) {
    if (error instanceof ValidateException) return jsonFail(c, error.message);
    throw error;
  }
}

/** GET /api/order/refund/del/:uni */
export async function refundDelete(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const identifier = c.req.param("uni") ?? "";
  if (!identifier) return jsonFail(c, "参数错误");
  try {
    await new StoreOrderRefundService(c.get("container"), c.env).deleteTerminal(uid, identifier);
    return jsonOk(c, null, "删除成功");
  } catch (error) {
    if (error instanceof ValidateException) return jsonFail(c, error.message);
    throw error;
  }
}
