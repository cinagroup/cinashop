import { buyerOrderListQuery, buyerOrderPage } from '@/services/order/BuyerOrderListQuery';
import { checkoutInvoiceParameters } from '@/services/order/CheckoutInvoice';
/**
 * 购物车 + 订单控制器
 *
 * 对应 PHP app/controller/api/v1/order/StoreCart.php + StoreOrder.php
 */
import type { Context } from "hono";
import { jsonOk, jsonFail, jsonRaw } from "@/utils/json";
import { ApiException, HttpApiException, ValidateException } from "@/utils/errors";
import { StoreCartService } from "@/services/order/StoreCartService";
import { addNewcomerCartWithReplay } from "@/services/order/NewcomerCartAddReplayService";
import { parseBargainSelection } from "@/services/activity/BargainParticipationSelection";
import { StoreOrderCreateService } from "@/services/order/StoreOrderCreateService";
import { projectCartPictures } from '@/services/order/OrderPictureProjection';
import { checkoutAddressId } from '@/services/order/OrderDeliveryAddress';
import { OrderQuoteReconfirmRequired } from '@/services/order/CheckoutConfirmation';
import { OrderFormRejectedException } from "@/services/order/OrderSystemFormService";
import { StoreOrderPayService } from "@/services/order/StoreOrderPayService";
import { requireBuyerInvoiceCapability } from '@/services/user/BuyerInvoiceService';
import { StoreOrderInvoiceService } from "@/services/order/StoreOrderInvoiceService";
import { StoreDeliveryOrderService } from "@/services/order/StoreDeliveryOrderService";
import { ExpressService } from "@/services/order/ExpressService";
import { BuyerOrderTrackingService, assertBuyerTrackingSession } from '@/services/order/BuyerOrderTrackingService';
import { authMiddleware } from '@/middleware/auth';
import { StoreIntegralOrderService } from "@/services/activity/StoreIntegralOrderService";
import { SystemMetadataService } from "@/services/system/SystemMetadataService";
import {
  LegacyOrderCompatibilityService,
  parseLegacyCartIds,
  parseLegacyRefundSelections,
} from "@/services/order/LegacyOrderCompatibilityService";
import type { AppVariables, Env } from "@/env";

type C = Context<{ Bindings: Env; Variables: AppVariables }>;
const MAX_CART_BODY_BYTES = 64 * 1024;

async function readBoundedJsonObject(c: C): Promise<Record<string, unknown>> {
  const declared = Number(c.req.header("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_CART_BODY_BYTES) {
    throw new ValidateException("请求体过大");
  }
  const stream = c.req.raw.body;
  if (!stream) return {};
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const next = await reader.read();
    if (next.done) break;
    total += next.value.byteLength;
    if (total > MAX_CART_BODY_BYTES) {
      await reader.cancel("request body too large");
      throw new ValidateException("请求体过大");
    }
    chunks.push(next.value);
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    const parsed = JSON.parse(new TextDecoder().decode(merged)) as unknown;
    if (!parsed || Array.isArray(parsed) || typeof parsed !== "object") throw new Error("not object");
    return parsed as Record<string, unknown>;
  } catch {
    throw new ValidateException("JSON请求体无效");
  }
}

function clientIp(c: C): string {
  return (
    c.req.header("CF-Connecting-IP") ??
    c.req.header("X-Forwarded-For")?.split(",")[0].trim() ??
    "0.0.0.0"
  );
}

// ─── 购物车 ──────────────────────────────────────────────────

/** POST /api/cart/add */
export async function cartAdd(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  try {
    const body = await readBoundedJsonObject(c) as {
      productId?: number;
      unique?: string;
      uniqueId?: string;
      cartNum?: number;
      type?: number;
      isNew?: number;
      is_new?: number;
      new?: number;
      activityId?: number;
      activity_id?: number;
      secKillId?: number;
      seckillId?: number;
      seckill_id?: number;
      bargainId?: number;
      bargain_id?: number;
      bargainUserId?: number;
      bargain_user_id?: number;
      combinationId?: number;
      storeIntegralId?: number;
      newcomerId?: number;
      discountId?: number;
      discount_id?: number;
      discountInfos?: unknown[];
      discount_infos?: unknown[];
    };
    const svc = new StoreCartService(c.get("container"), c.env);
    const bargainSelection = parseBargainSelection(body);
    const discountId = Number(body.discountId ?? body.discount_id ?? 0);
    const discountInfos = body.discountInfos ?? body.discount_infos;
    if (Number(body.type ?? 0) === 5 || discountId > 0 || Array.isArray(discountInfos)) {
      if (bargainSelection.bargainUserId || bargainSelection.bargainId) throw new ValidateException("套餐购物车不能选择砍价记录");
      if (!Number.isSafeInteger(discountId) || discountId <= 0 || !Array.isArray(discountInfos)) {
        return jsonFail(c, "套餐参数错误");
      }
      const selections = discountInfos.map((item) => {
        const row = item !== null && typeof item === "object"
          ? item as Record<string, unknown>
          : {};
        return {
          entryId: Number(row.id ?? row.entryId ?? row.entry_id ?? 0),
          productId: Number(row.productId ?? row.product_id ?? 0),
          unique: String(row.unique ?? ""),
        };
      });
      const result = await svc.addDiscountPackage({ uid, discountId, selections });
      return jsonOk(c, result, "套餐已加入结算");
    }
    const legacyActivity = body.secKillId ?? body.seckillId ?? body.seckill_id
      ? { type: 1, id: Number(body.secKillId ?? body.seckillId ?? body.seckill_id) }
      : bargainSelection.bargainId
        ? { type: 2, id: bargainSelection.bargainId }
        : body.combinationId
          ? { type: 3, id: Number(body.combinationId) }
          : body.storeIntegralId
            ? { type: 4, id: Number(body.storeIntegralId) }
            : body.newcomerId
              ? { type: 7, id: Number(body.newcomerId) }
              : null;
    const requestedUnique = String(body.unique ?? body.uniqueId ?? "");
    const unique = requestedUnique.trim();
    const activityType = Number(body.type ?? legacyActivity?.type ?? 0);
    const activityId = Number(body.activityId ?? body.activity_id ?? legacyActivity?.id ?? 0);
    if (bargainSelection.bargainId && (activityType !== 2 || activityId !== bargainSelection.bargainId)) {
      throw new ValidateException("砍价购物车与活动不匹配");
    }
    if (!body.productId || (!unique && ![1, 2, 3, 7].includes(activityType))) {
      return jsonFail(c, "参数错误");
    }
    const rawIsNew: unknown = body.isNew ?? body.is_new ?? body.new ?? 0;
    if (rawIsNew !== 0 && rawIsNew !== 1 && rawIsNew !== "0" && rawIsNew !== "1") {
      return jsonFail(c, "购物车类型无效");
    }
    const result = await svc.add({
      uid,
      productId: Number(body.productId),
      unique,
      requestedUnique,
      cartNum: Number(body.cartNum ?? 1),
      type: activityType,
      isNew: Number(rawIsNew),
      activityId,
      bargainUserId: bargainSelection.bargainUserId,
    });
    return jsonOk(c, { ...result, cartId: result.id }, "加入购物车成功");
  } catch (e) {
    if (e instanceof ValidateException) return jsonFail(c, e.message);
    throw e;
  }
}

/** GET /api/cart/add/newcomer-replay-key. Issuing a key creates no cart state. */
export async function cartAddNewcomerReplayKey(c: C) {
  c.header('Cache-Control', 'private, no-store');
  if (!c.get('uid')) return jsonFail(c, '请先登录');
  return jsonOk(c, { requestKey: crypto.randomUUID() });
}

/** POST /api/cart/add/newcomer-replay. The legacy route never interprets keys. */
export async function cartAddNewcomerReplay(c: C) {
  c.header('Cache-Control', 'private, no-store');
  const uid = c.get('uid');
  if (!uid) return jsonFail(c, '请先登录');
  try {
    const body = await readBoundedJsonObject(c);
    if (body.type !== 7 || body.new !== 1 || body.cartNum !== 1 ||
        !Number.isSafeInteger(body.productId) || !Number.isSafeInteger(body.activityId) ||
        typeof body.unique !== 'string' || typeof body.requestKey !== 'string') {
      throw new ValidateException('新人购物车请求参数无效');
    }
    const result = await addNewcomerCartWithReplay(c.get('container'), c.env, {
      uid, productId: body.productId as number, activityId: body.activityId as number,
      unique: body.unique, requestKey: body.requestKey,
    });
    return jsonOk(c, result, result.replayed ? '新人购物车原请求已恢复' : '加入购物车成功');
  } catch (error) {
    if (error instanceof HttpApiException) throw error;
    if (error instanceof ApiException) return jsonRaw(c, error.code, error.message, error.data);
    throw error;
  }
}

/** GET /api/cart/list */
export async function cartList(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const svc = new StoreCartService(c.get("container"));
  const present = async (rows: unknown[]) => jsonOk(c, await projectCartPictures(c.get('container').db, c.env.APP_KEY, rows));
  try {
    const scope = c.req.query("scope");
    const rawIds = c.req.query("ids");
    if (scope === undefined && rawIds === undefined) return await present(await svc.list(uid));
    if (scope === "cart" && rawIds === undefined) return await present(await svc.list(uid, { mode: "cart" }));
    if (scope !== "buy" || !rawIds || rawIds.length > 1600 || !/^[1-9]\d*(?:,[1-9]\d*)*$/.test(rawIds)) {
      return jsonFail(c, "购物车读取范围无效");
    }
    return await present(await svc.list(uid, { mode: "buy", ids: rawIds.split(",").map(Number) }));
  } catch (error) {
    if (error instanceof ValidateException) return jsonFail(c, error.message);
    throw error;
  }
}

/** POST /api/cart/num */
export async function cartNum(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const body = await readBoundedJsonObject(c) as {
    id?: number;
    cartNum?: number;
    number?: number;
    type?: number;
  };
  if (!body.id) return jsonFail(c, "参数错误");
  const svc = new StoreCartService(c.get("container"));
  try {
    const id = Number(body.id);
    const quantity = Number(body.cartNum ?? body.number ?? 1);
    if (!id || !Number.isSafeInteger(quantity) || quantity <= 0) {
      return jsonFail(c, "参数错误!");
    }
    if (Number(body.type ?? 1) === 2) {
      await svc.setNormalNumByProductLegacy(uid, id, quantity);
    } else {
      await svc.setNum(uid, id, quantity);
    }
    return jsonOk(c, null, "修改成功");
  } catch (e) {
    if (e instanceof ApiException) return jsonFail(c, e.message);
    throw e;
  }
}

/** POST /api/v2/reset_cart */
export async function cartResetV2(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  try {
    const body = await readBoundedJsonObject(c);
    await new StoreCartService(c.get("container"), c.env).resetLegacyV2({
      uid,
      id: Number(body.id ?? 0),
      productId: Number(body.product_id ?? body.productId ?? 0),
      unique: String(body.unique ?? ""),
      cartNum: Number(body.num ?? body.cart_num ?? body.cartNum ?? 1),
    });
    return jsonOk(c, null, "修改成功");
  } catch (error) {
    if (error instanceof ApiException) return jsonFail(c, error.message);
    throw error;
  }
}

/** GET /api/v2/cart_list */
export async function cartListV2(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const rows = await new StoreCartService(c.get("container"), c.env).listLegacyV2(uid);
  return jsonOk(c, await projectCartPictures(c.get('container').db, c.env.APP_KEY, rows));
}

/** POST /api/v2/set_cart_num */
export async function cartSetNumV2(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  try {
    const body = await readBoundedJsonObject(c);
    await new StoreCartService(c.get("container"), c.env).setProductQuantityLegacy({
      uid,
      productId: Number(body.product_id ?? body.productId ?? 0),
      cartNum: Number(body.num ?? body.cart_num ?? body.cartNum ?? 0),
      unique: String(body.unique ?? ""),
      mode: Number(body.type ?? -1),
    });
    return jsonOk(c, null, "操作成功");
  } catch (error) {
    if (error instanceof ApiException) return jsonFail(c, error.message);
    throw error;
  }
}

/** POST /api/cart/del */
export async function cartDel(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const body = await readBoundedJsonObject(c);
  const svc = new StoreCartService(c.get("container"));
  if (Object.prototype.hasOwnProperty.call(body, "scope")) {
    if (body.scope !== "cart" || Object.keys(body).some(key => key !== "scope" && key !== "ids")) {
      throw new ValidateException("购物车删除范围无效");
    }
    c.header("Cache-Control", "private, no-store");
    await svc.delOrdinaryCart(uid, body.ids);
  } else {
    // Existing valid unscoped object callers retain their legacy semantics.
    const ids = body.ids as number[] | undefined;
    if (!ids?.length) return jsonFail(c, "参数错误");
    await svc.del(uid, ids);
  }
  return jsonOk(c, null, "删除成功");
}

/** GET /api/cart/count */
export async function cartCount(c: C) {
  c.header('Cache-Control', 'private, no-store');
  const parameters = new URL(c.req.url).searchParams;
  // Keep unrelated legacy query fields (including PHP's unused store_id)
  // ignored. Only these explicit selector domains acquire new semantics.
  for (const key of ['scope', 'numType']) if (parameters.getAll(key).length > 1) return jsonFail(c, '购物车数量参数无效');
  const scope = parameters.get('scope');
  if (scope !== null && scope !== 'cart') return jsonFail(c, '购物车读取范围无效');
  const numType = parameters.get('numType');
  if (numType !== null && numType !== '0' && numType !== '1') return jsonFail(c, '购物车数量类型无效');
  const uid = c.get("uid");
  if (!uid) return jsonOk(c, { count: 0 });
  const svc = new StoreCartService(c.get("container"));
  const count = numType === null ? await svc.count(uid, scope === 'cart') : await svc.footerCount(uid, numType === '0' ? 0 : 1);
  return jsonOk(c, { count });
}

// ─── 订单 ────────────────────────────────────────────────────

/** POST /api/order/create/:key */
export async function orderCreate(c: C) {
  c.header('Cache-Control', 'private, no-store');
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const key = c.req.param("key");
  if (!key) return jsonFail(c, "参数错误");

  const body = await readBoundedJsonObject(c) as {
    invoiceId?: unknown; invoice_id?: unknown; invoiceRevision?: unknown; invoice_revision?: unknown;
    cartIds?: number[];
    cart_ids?: number[];
    quoteToken?: unknown;
    cartId?: string | number | number[];
    addressId?: number;
    address_id?: number;
    realName?: string;
    real_name?: string;
    userPhone?: string;
    phone?: string;
    province?: string;
    cityId?: number;
    city_id?: number;
    userAddress?: string;
    mark?: string;
    shippingType?: number;
    shipping_type?: number;
    storeId?: number;
    store_id?: number;
    useIntegral?: boolean | number;
    use_integral?: boolean | number;
    /** M17: 活动下单参数 */
    type?: number;
    pinkId?: number;
    combinationId?: number;
    seckillId?: number;
    seckill_id?: number;
    bargainUserId?: number;
    bargainId?: number;
    bargain_user_id?: number;
    bargain_id?: number;
    couponId?: number;
    coupon_id?: number;
    payType?: string;
    pay_type?: string;
    from?: string;
    customForm?: unknown;
    custom_form?: unknown;
  };
  let cartIds: number[] = [];
  try {
    const rawCartIds = body.cartIds ?? body.cart_ids ?? body.cartId;
    cartIds = rawCartIds === undefined
      ? await new LegacyOrderCompatibilityService(c.get("container"), c.env)
          .checkoutCartIds(uid, key)
      : parseLegacyCartIds(rawCartIds);
  } catch (error) {
    if (error instanceof ValidateException) {
      // Let the service return an existing idempotent order even after the
      // short-lived confirmation snapshot expired.
      cartIds = [];
    } else {
      throw error;
    }
  }

  const firstCart = cartIds.length ? await c.get("container").storeCartDao.get(cartIds[0]) : null;
  const requestedPayType = String(body.payType ?? body.pay_type ?? "").trim().toLowerCase();
  const paymentChannel = body.from ?? c.req.header("Form-type") ?? "h5";

  const svc = new StoreOrderCreateService(c.get("container"), c.env);
  let creationReturned = false;
  try {
    const result = await svc.createOrder({
      uid,
      key,
      cartIds,
      quoteToken: body.quoteToken,
      ...checkoutInvoiceParameters(body),
      addressId: body.addressId,
      addressAlias: body.address_id,
      // Contacts are client-selected only for pickup. Delivery fields are
      // resolved from the user's address inside the core, after replay checks.
      realName: body.realName ?? body.real_name,
      userPhone: body.userPhone ?? body.phone,
      mark: body.mark,
      shippingType: body.shippingType ?? body.shipping_type,
      storeId: body.storeId ?? body.store_id,
      useIntegral: body.useIntegral ?? body.use_integral,
      payType: body.payType ?? body.pay_type,
      from: paymentChannel,
      userIp: clientIp(c),
      type: body.type ?? firstCart?.type,
      pinkId: body.pinkId,
      combinationId: body.combinationId,
      seckillId: body.seckillId ?? body.seckill_id,
      ...parseBargainSelection(body),
      couponId: body.couponId ?? body.coupon_id,
      customForm: body.customForm ?? body.custom_form,
    }, { uid, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 });
    creationReturned = true;
    if (requestedPayType) {
      const payment = await new StoreOrderPayService(c.get("container"), c.env).pay(
        uid,
        result.orderId,
        requestedPayType,
        paymentChannel,
        clientIp(c),
      );
      if (payment.pay_type === "alipay" && payment.paid === false) {
        payment.pay_key = await new LegacyOrderCompatibilityService(c.get("container"), c.env)
          .createAlipayKey(uid, result.orderId, payment.payUrl);
      }
      return jsonOk(c, { ...result, ...payment }, payment.paid === true ? "支付成功" : "订单创建成功");
    }
    return jsonOk(c, result, "订单创建成功");
  } catch (e) {
    if (e instanceof OrderQuoteReconfirmRequired && !creationReturned) return jsonFail(c, e.message, e.data);
    if (e instanceof OrderFormRejectedException && !creationReturned) {
      return jsonFail(c, e.message, { errorCode: "ORDER_FORM_REJECTED", orderKey: key });
    }
    if (e instanceof ValidateException) return jsonFail(c, e.message);
    throw e;
  }
}

/** GET /api/order/list */
export async function orderList(c: C) {
  c.header("Cache-Control", "private, no-store");
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const query = buyerOrderListQuery(new URL(c.req.url).searchParams);
  const svc = new StoreOrderCreateService(c.get("container"), c.env);
  const list = await svc.list(uid, query);
  return jsonOk(c, list);
}

/** GET /api/order/detail/:uni */
export async function orderDetail(c: C) {
  c.header("Cache-Control", "private, no-store");
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const orderId = c.req.param("uni");
  if (!orderId) return jsonFail(c, "参数错误");
  const svc = new StoreOrderCreateService(c.get("container"), c.env);
  const detail = await svc.detail(uid, orderId);
  return jsonOk(c, detail);
}

/** POST /api/order/check_shipping — legacy checkout delivery selector. */
export async function orderCheckShipping(c: C) {
  c.header('Cache-Control', 'private, no-store');
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const body = await readBoundedJsonObject(c);
  try {
    const cartIds = parseLegacyCartIds(body.cartIds ?? body.cart_ids ?? body.cartId);
    return jsonOk(
      c,
      await new LegacyOrderCompatibilityService(c.get("container"), c.env)
        .checkShipping(uid, cartIds, body.view === 'bargain'),
    );
  } catch (error) {
    if (error instanceof ValidateException) return jsonFail(c, error.message);
    throw error;
  }
}

/** POST /api/order/confirm — legacy checkout preview backed by a short-lived KV key. */
export async function orderConfirm(c: C) {
  c.header('Cache-Control', 'private, no-store');
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const body = await readBoundedJsonObject(c);
  try {
    const cartIds = parseLegacyCartIds(body.cartIds ?? body.cart_ids ?? body.cartId);
    const result = await new LegacyOrderCompatibilityService(c.get("container"), c.env)
      .checkoutPreview(uid, cartIds, {
        ...checkoutInvoiceParameters(body),
        addressId: checkoutAddressId(body.addressId, body.address_id),
        couponId: Number(body.couponId ?? body.coupon_id ?? 0),
        useIntegral: Number(body.useIntegral ?? body.use_integral ?? 0) > 0,
        shippingType: Number(body.shippingType ?? body.shipping_type ?? 1),
        storeId: Number(body.storeId ?? body.store_id ?? 0),
        type: body.type === undefined ? undefined : Number(body.type),
        seckillId: Number(body.seckillId ?? body.seckill_id ?? 0) || undefined,
        ...parseBargainSelection(body),
        pinkId: Number(body.pinkId ?? body.pink_id ?? 0) || undefined,
        combinationId: Number(body.combinationId ?? body.combination_id ?? 0) || undefined,
      });
    return jsonOk(c, result);
  } catch (error) {
    if (error instanceof ValidateException) return jsonFail(c, error.message);
    throw error;
  }
}

/** POST /api/order/computed/:key — display quote; createOrder remains authoritative. */
export async function orderComputed(c: C) {
  c.header('Cache-Control', 'private, no-store');
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const key = c.req.param("key") ?? "";
  const body = await readBoundedJsonObject(c);
  try {
    const service = new LegacyOrderCompatibilityService(c.get("container"), c.env);
    const cartIds = await service.checkoutCartIds(uid, key);
    const preview = await service.checkoutPreview(
      uid,
      cartIds,
      {
        ...checkoutInvoiceParameters(body),
        addressId: checkoutAddressId(body.addressId, body.address_id),
        existingKey: key,
        couponId: Number(body.couponId ?? body.coupon_id ?? 0),
        useIntegral: Number(body.useIntegral ?? body.use_integral ?? 0) > 0,
        shippingType: Number(body.shippingType ?? body.shipping_type ?? 1),
        storeId: Number(body.storeId ?? body.store_id ?? 0),
        payType: String(body.payType ?? body.pay_type ?? "yue"),
        type: body.type === undefined ? undefined : Number(body.type),
        seckillId: Number(body.seckillId ?? body.seckill_id ?? 0) || undefined,
        ...parseBargainSelection(body),
        pinkId: Number(body.pinkId ?? body.pink_id ?? 0) || undefined,
        combinationId: Number(body.combinationId ?? body.combination_id ?? 0) || undefined,
      },
    );
    // Preserve every legacy flat amount while returning the detail snapshot
    // from the same calculation, so clients do not display stale cart prices.
    return jsonOk(c, {
      ...preview.priceGroup,
      cartInfo: preview.cartInfo,
      addressInfo: preview.addressInfo,
      orderKey: preview.orderKey,
      quoteToken: preview.quoteToken,
      ...(preview.invoiceSelection ? { invoiceSelection: preview.invoiceSelection } : {}),
    });
  } catch (error) {
    if (error instanceof ValidateException) return jsonFail(c, error.message);
    throw error;
  }
}

/** GET /api/order/data — PHP-compatible order/refund counters. */
export async function orderData(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  return jsonOk(
    c,
    await new LegacyOrderCompatibilityService(c.get("container"), c.env).orderData(uid),
  );
}

/** POST /api/order/prize/:orderId — paid-order rewards summary. */
export async function orderPrize(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  try {
    return jsonOk(
      c,
      await new LegacyOrderCompatibilityService(c.get("container"), c.env)
        .orderPrize(uid, c.req.param("orderId") ?? ""),
    );
  } catch (error) {
    if (error instanceof ValidateException) return jsonFail(c, error.message);
    throw error;
  }
}

/** GET /api/order/write/records/:id — user-owned writeoff trail. */
export async function orderWriteoffRecords(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const id = Number(c.req.param("id"));
  if (!Number.isSafeInteger(id) || id <= 0) return jsonFail(c, "参数错误");
  try {
    return jsonOk(
      c,
      await new LegacyOrderCompatibilityService(c.get("container"), c.env)
        .writeoffRecords(
          uid,
          id,
          Number(c.req.query("page") ?? 1),
          Number(c.req.query("limit") ?? 10),
        ),
    );
  } catch (error) {
    if (error instanceof ValidateException) return jsonFail(c, error.message);
    throw error;
  }
}

/** GET /api/order/refund/reason */
export async function orderRefundReason(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  return jsonOk(
    c,
    await new LegacyOrderCompatibilityService(c.get("container"), c.env).refundReasons(),
  );
}

/** GET /api/order/refund/cart_info/:id */
export async function orderRefundCartInfo(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const id = Number(c.req.param("id"));
  if (!Number.isSafeInteger(id) || id <= 0) return jsonFail(c, "缺少发货ID");
  try {
    const rawSelections = c.req.query("cart_ids");
    const selections = rawSelections ? parseLegacyRefundSelections(JSON.parse(rawSelections)) : [];
    return jsonOk(
      c,
      await new LegacyOrderCompatibilityService(c.get("container"), c.env)
        .refundCartInfo(uid, id, selections),
    );
  } catch (error) {
    if (error instanceof SyntaxError) return jsonFail(c, "退款商品参数错误");
    if (error instanceof ValidateException) return jsonFail(c, error.message);
    throw error;
  }
}

/** POST /api/order/refund/cart_info */
export async function orderRefundCartInfoList(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const body = await readBoundedJsonObject(c);
  const id = Number(body.id ?? 0);
  if (!Number.isSafeInteger(id) || id <= 0) return jsonFail(c, "缺少发货ID");
  try {
    return jsonOk(
      c,
      await new LegacyOrderCompatibilityService(c.get("container"), c.env)
        .refundCartInfoSummary(uid, id, parseLegacyRefundSelections(body.cart_ids ?? body.cartIds)),
    );
  } catch (error) {
    if (error instanceof ValidateException) return jsonFail(c, error.message);
    throw error;
  }
}

/** POST /api/order/product — legacy evaluation product snapshot. */
export async function orderProduct(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const body = await readBoundedJsonObject(c);
  const unique = String(body.unique ?? "").trim();
  if (!unique) return jsonFail(c, "评价商品不存在");
  try {
    return jsonOk(
      c,
      await new LegacyOrderCompatibilityService(c.get("container"), c.env)
        .orderProduct(uid, unique),
    );
  } catch (error) {
    if (error instanceof ValidateException) return jsonFail(c, error.message);
    throw error;
  }
}

/** GET /api/order/pay_cashier — latest unpaid in-store cashier order. */
export async function orderPayCashier(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  try {
    return jsonOk(
      c,
      await new LegacyOrderCompatibilityService(c.get("container"), c.env)
        .payCashierOrder(uid, Number(c.req.query("store_id") ?? 0)),
    );
  } catch (error) {
    if (error instanceof ValidateException) return jsonFail(c, error.message);
    throw error;
  }
}

/** POST /api/order/first_order_quote — 服务端只读首单报价，建单时仍会事务内复核。 */
export async function orderFirstOrderQuote(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const body = (await c.req.json().catch(() => ({}))) as { cartIds?: number[] };
  if (!Array.isArray(body.cartIds) || !body.cartIds.length) {
    return jsonFail(c, "请选择要购买的商品");
  }
  try {
    const quote = await new StoreCartService(c.get("container"), c.env)
      .quoteFirstOrder(uid, body.cartIds.map(Number), c.env);
    return jsonOk(c, quote);
  } catch (error) {
    if (error instanceof ValidateException) return jsonFail(c, error.message);
    throw error;
  }
}

/** GET /api/order/system_form/:id — 结算页读取启用中的系统表单模板。 */
export async function orderSystemForm(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const id = Number(c.req.param("id"));
  if (!Number.isSafeInteger(id) || id <= 0) return jsonFail(c, "系统表单ID错误");
  return jsonOk(c, await new SystemMetadataService(c.get("container")).formInfo(id, false, true));
}

/** GET /api/store_integral/order/list — PHP unified integral-order compatibility. */
export async function integralOrderList(c: C) {
  c.header("Cache-Control", "private, no-store");
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const { page, limit } = buyerOrderPage(new URL(c.req.url).searchParams);
  const service = new StoreIntegralOrderService(c.get("container"), c.env);
  return jsonOk(c, await service.userList(uid, page, limit));
}

/** GET /api/store_integral/order/detail/:uni */
export async function integralOrderDetail(c: C) {
  c.header("Cache-Control", "private, no-store");
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const orderId = c.req.param("uni");
  if (!orderId) return jsonFail(c, "参数错误");
  const service = new StoreIntegralOrderService(c.get("container"), c.env);
  return jsonOk(c, await service.userDetail(uid, orderId));
}

/** POST /api/store_integral/order/del */
export async function integralOrderDel(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const body = (await c.req.json().catch(() => ({}))) as { order_id?: string; orderId?: string };
  const orderId = String(body.order_id ?? body.orderId ?? "").trim();
  if (!orderId) return jsonFail(c, "参数错误");
  const service = new StoreIntegralOrderService(c.get("container"), c.env);
  try {
    await service.userDelete(uid, orderId);
    return jsonOk(c, null, "删除成功");
  } catch (error) {
    if (error instanceof ValidateException) return jsonFail(c, error.message);
    throw error;
  }
}

/** GET /api/delivery_order/detail/:id — same-city delivery snapshot and status trail. */
export async function deliveryOrderDetail(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const service = new StoreDeliveryOrderService(c.get("container"));
  return jsonOk(c, await service.detail(uid, Number(c.req.param("id"))));
}

/** GET /api/order/invoice_list — 已支付且未退款的开票记录 */
export async function orderInvoiceList(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const svc = new StoreOrderInvoiceService(c.get("container"));
  return jsonOk(
    c,
    await svc.list(
      uid,
      Number(c.req.query("page") ?? 1),
      Number(c.req.query("limit") ?? 10),
    ),
  );
}

/** GET /api/order/invoice_detail/:uni — 带开票快照的订单详情 */
export async function orderInvoiceDetail(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const orderId = c.req.param("uni");
  if (!orderId) return jsonFail(c, "参数错误");
  const svc = new StoreOrderCreateService(c.get("container"), c.env);
  return jsonOk(c, await svc.detail(uid, orderId));
}

/** POST /api/order/make_up_invoice — 为既有订单补开发票 */
export async function orderMakeUpInvoice(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const body = (await c.req.json().catch(() => ({}))) as {
    order_id?: string | number;
    invoice_id?: number;
  };
  const svc = new StoreOrderInvoiceService(c.get("container"));
  try {
    return jsonOk(
      c,
      await svc.makeUp(uid, body.order_id ?? "", Number(body.invoice_id ?? 0), {
        check: (db, _order, title) => requireBuyerInvoiceCapability(db, title.type),
      }),
      "申请成功",
    );
  } catch (error) {
    if (error instanceof ValidateException) return jsonFail(c, error.message);
    throw error;
  }
}

// ═══ 订单操作 (补全) ═══════════════════════════════════════

/** POST /api/order/take — 确认收货 */
export async function orderTake(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const body = (await c.req.json().catch(() => ({}))) as { order_id?: string; uni?: string };
  const svc = new StoreOrderCreateService(c.get("container"), c.env);
  try {
    await svc.take(uid, body.order_id ?? body.uni ?? "");
    return jsonOk(c, null, "已确认收货");
  } catch (e) {
    if (e instanceof ValidateException) return jsonFail(c, e.message);
    throw e;
  }
}

/** POST /api/order/cancel — 取消订单 */
export async function orderCancel(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const body = (await c.req.json().catch(() => ({}))) as { order_id?: string; id?: string };
  const svc = new StoreOrderCreateService(c.get("container"), c.env);
  try {
    await svc.cancel(uid, body.order_id ?? body.id ?? "");
    return jsonOk(c, null, "已取消");
  } catch (e) {
    if (e instanceof ValidateException) return jsonFail(c, e.message);
    throw e;
  }
}

/** POST /api/order/del — 删除订单 */
export async function orderDel(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const body = (await c.req.json().catch(() => ({}))) as { order_id?: string; uni?: string };
  const svc = new StoreOrderCreateService(c.get("container"), c.env);
  try {
    await svc.del(uid, body.order_id ?? body.uni ?? "");
    return jsonOk(c, null, "已删除");
  } catch (error) {
    if (error instanceof ValidateException) return jsonFail(c, error.message);
    throw error;
  }
}

/** POST /api/order/again — 再次购买 */
export async function orderAgain(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const svc = new StoreOrderCreateService(c.get("container"), c.env);
  try {
    const body = await readBoundedJsonObject(c);
    if (body.order_id !== undefined && body.uni !== undefined && body.order_id !== body.uni) {
      throw new ValidateException('订单标识不一致');
    }
    const result = await svc.again(uid, body.order_id ?? body.uni ?? "");
    return jsonOk(c, result, "已准备再次购买商品");
  } catch (e) {
    if (e instanceof ValidateException) return jsonFail(c, e.message);
    throw e;
  }
}

/** GET /api/order/express/:orderId[/:type] — 订单/退款物流查询 */
export async function orderExpress(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const orderId = c.req.param("orderId") ?? "";
  const type = c.req.param("type") ?? "";
  const svc = new ExpressService(c.get("container"), c.env);
  try {
    const params = new URL(c.req.url).searchParams;
    const view = params.get('view');
    if (view !== null && (view !== 'buyer' || params.getAll('view').length !== 1 || [...params.keys()].some(key => key !== 'view')))
      throw new ValidateException('物流查询版本无效');
    const actor = { uid, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
    const authorize = async () => {
      await authMiddleware({ force: true })(c, async () => {});
      if (c.get('uid') !== actor.uid || c.get('socketAuthVersion') !== actor.authVersion || c.get('socketTokenExp') !== actor.expiresAt)
        throw new ValidateException('登录状态已变化，请重新查询物流');
      await assertBuyerTrackingSession(c.get('container'), actor);
    };
    const result = await new BuyerOrderTrackingService(c.get('container'), c.env, svc)
      .query(uid, orderId, type, { buyerView: view === 'buyer', authorize });
    return jsonOk(c, result);
  } catch (e) {
    if (e instanceof ValidateException) return jsonFail(c, e.message);
    throw e;
  }
}
