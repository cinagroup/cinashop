import { legacyProductList } from './ProductCouponDirectoryController';
/**
 * 用户中心 + 营销活动控制器 (M5)
 */
import type { Context, Next } from "hono";
import { jsonOk, jsonFail } from "@/utils/json";
import { readBoundedUtf8Text } from "@/utils/request-body";
import { AuthException, ValidateException } from "@/utils/errors";
import { UserCenterService } from "@/services/user/UserCenterService";
import { UserSignCompatibilityService } from "@/services/user/UserSignCompatibilityService";
import { UserCollectCompatibilityService } from "@/services/user/UserCollectCompatibilityService";
import { observedDefaultSeckillTimeId } from "@/services/activity/SeckillDefaultRequestContext";
import { ActivityService } from "@/services/activity/ActivityService";
import {MembershipCouponService} from '@/services/activity/MembershipCouponService';
import {readMembershipCouponBody} from '@/services/activity/MembershipCouponInput';
import { integralDetailId } from '@/services/activity/IntegralProductDetailData';
import { SeckillSkuCatalogService } from "@/services/activity/SeckillSkuCatalogService";
import { jsonSeckillCurrentDetailSuccess } from '@/services/activity/SeckillDefaultDetailWire';
import { CombinationSkuCatalogService } from "@/services/activity/CombinationSkuCatalogService";
import { BargainSkuCatalogService } from "@/services/activity/BargainSkuCatalogService";
import { BargainHelpViewService } from "@/services/activity/BargainHelpViewService";
import { V2CouponCompatibilityService } from "@/services/activity/V2CouponCompatibilityService";
import { CouponDiscoveryReadService } from "@/services/activity/CouponDiscoveryReadService";
import { authMiddleware, extractToken } from "@/middleware/auth";
import { UserCouponWalletService, couponWalletQuery, couponWalletFilter } from "@/services/activity/UserCouponWalletService";
import { StoreDiscountService } from "@/services/activity/StoreDiscountService";
import type { AppVariables, Env } from "@/env";

type C = Context<{ Bindings: Env; Variables: AppVariables }>;
const MAX_COMPAT_BODY_BYTES = 16 * 1024;

function privateNoStore(c: C): void {
  c.header("Cache-Control", "private, no-store");
}

function formParams(raw: string): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [rawKey, value] of new URLSearchParams(raw)) {
    const nested = /^address\[([a-zA-Z0-9_]+)\]$/.exec(rawKey);
    if (nested) {
      const address = result.address && typeof result.address === "object"
        ? result.address as Record<string, unknown>
        : {};
      address[nested[1]] = value;
      result.address = address;
      continue;
    }
    const isArray = rawKey.endsWith("[]");
    const key = isArray ? rawKey.slice(0, -2) : rawKey;
    if (isArray || key in result) {
      const previous = result[key];
      result[key] = Array.isArray(previous)
        ? [...previous, value]
        : previous === undefined
          ? [value]
          : [previous, value];
    } else {
      result[key] = value;
    }
  }
  return result;
}

async function compatibilityParams(c: C): Promise<Record<string, unknown>> {
  const declaredLength = Number(c.req.header("content-length") ?? "0");
  if (Number.isFinite(declaredLength) && declaredLength > MAX_COMPAT_BODY_BYTES) {
    throw new ValidateException("请求数据不能超过16 KiB");
  }
  const query: Record<string, unknown> = { ...c.req.query() };
  const stream = c.req.raw.body;
  if (!stream) return query;
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_COMPAT_BODY_BYTES) {
      await reader.cancel();
      throw new ValidateException("请求数据不能超过16 KiB");
    }
    chunks.push(value);
  }
  if (total === 0) return query;
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const raw = new TextDecoder().decode(bytes);
  const contentType = (c.req.header("content-type") ?? "application/json")
    .split(";", 1)[0]
    .trim()
    .toLowerCase();
  let body: unknown;
  if (contentType === "application/x-www-form-urlencoded") {
    body = formParams(raw);
  } else if (contentType === "application/json") {
    try {
      body = JSON.parse(raw);
    } catch {
      body = null;
    }
  } else {
    throw new ValidateException("请求数据类型不支持");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new ValidateException("请求数据格式错误");
  }
  return { ...query, ...body as Record<string, unknown> };
}

function stringField(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function collectIdValues(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (typeof value === "number") return [value];
  if (typeof value === "string") return value.split(",").map((item) => item.trim()).filter(Boolean);
  return [];
}

function positivePage(value: string | undefined, fallback: number, max: number): number {
  if (value === undefined || value === "") return fallback;
  if (!/^\d+$/.test(value)) throw new ValidateException("分页参数错误");
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > max) {
    throw new ValidateException("分页参数错误");
  }
  return parsed;
}

function enabledFlag(value: unknown): boolean {
  return value === true || value === 1 || value === "1";
}

function integerField(value: unknown, fallback?: number): number | undefined {
  if (value === undefined || value === null || value === "") return fallback;
  if (typeof value === "number") return value;
  if (typeof value === "string" && /^\d+$/.test(value.trim())) return Number(value.trim());
  return Number.NaN;
}

function binaryFlagField(value: unknown): number | undefined {
  if (value === true) return 1;
  if (value === false) return 0;
  return integerField(value);
}

// ─── 用户中心: 地址 ─────────────────────────────────────────

export async function addressList(c: C) {
  privateNoStore(c);
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const svc = new UserCenterService(c.get("container"));
  return jsonOk(c, await svc.addressList(uid));
}

export async function addressDefault(c: C) {
  privateNoStore(c);
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const svc = new UserCenterService(c.get("container"));
  const address = await svc.addressDefault(uid);
  return jsonOk(c, address, Array.isArray(address) ? "empty" : "ok");
}

export async function addressDetail(c: C) {
  privateNoStore(c);
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  return jsonOk(c, await new UserCenterService(c.get("container")).addressDetail(
    uid,
    c.req.param("id"),
  ));
}

export async function addressDefaultSet(c: C) {
  privateNoStore(c);
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const body = await compatibilityParams(c);
  await new UserCenterService(c.get("container")).addressSetDefault(uid, body.id);
  return jsonOk(c, null);
}

export async function addressEdit(c: C) {
  privateNoStore(c);
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const body = await compatibilityParams(c);
  const nested = body.address && typeof body.address === "object" && !Array.isArray(body.address)
    ? body.address as Record<string, unknown>
    : {};
  const svc = new UserCenterService(c.get("container"));
  try {
    const id = await svc.addressSave(uid, {
      id: body.id,
      // 兼容 snake_case (前端) 与 camelCase (原版契约)
      realName: stringField(body.realName ?? body.real_name),
      phone: stringField(body.phone),
      province: stringField(body.province ?? nested.province),
      city: stringField(body.city ?? nested.city),
      district: stringField(body.district ?? nested.district),
      street: stringField(body.street ?? nested.street),
      cityId: integerField(body.cityId ?? body.city_id ?? nested.city_id, 0),
      detail: stringField(body.detail),
      postCode: integerField(body.postCode ?? body.post_code, 0),
      longitude: stringField(body.longitude),
      latitude: stringField(body.latitude),
      // Missing is_default on an edit means "preserve", not "clear".
      isDefault: binaryFlagField(body.isDefault ?? body.is_default),
    });
    return jsonOk(c, { id }, "保存成功");
  } catch (e) {
    if (e instanceof ValidateException) return jsonFail(c, e.message);
    throw e;
  }
}

export async function addressDel(c: C) {
  privateNoStore(c);
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const body = await compatibilityParams(c);
  const svc = new UserCenterService(c.get("container"));
  await svc.addressDel(uid, body.id);
  return jsonOk(c, null, "删除成功");
}

// ─── 用户中心: 收藏 ─────────────────────────────────────────

export async function collectAdd(c: C) {
  privateNoStore(c);
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const body = await compatibilityParams(c);
  const svc = new UserCenterService(c.get("container"));
  const count = await svc.collectAdd(
    uid,
    collectIdValues(body.id ?? body.ids),
    stringField(body.category) || "product",
  );
  return jsonOk(c, { count }, "收藏成功");
}

export async function collectDel(c: C) {
  privateNoStore(c);
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const body = await compatibilityParams(c);
  if (Object.hasOwn(body, "category") && typeof body.category !== "string") {
    throw new ValidateException("收藏分类错误");
  }
  const svc = new UserCenterService(c.get("container"));
  await svc.collectDel(
    uid,
    collectIdValues(body.id ?? body.ids),
    stringField(body.category) || "product",
  );
  return jsonOk(c, null, "取消收藏");
}

export async function collectList(c: C) {
  privateNoStore(c);
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const category = stringField(c.req.query("category")) || "product";
  const page = positivePage(c.req.query("page"), 1, 1_000_000);
  const limit = positivePage(c.req.query("limit"), 20, 100);
  return jsonOk(c, await new UserCollectCompatibilityService(
    c.get("container"),
    c.env,
  ).list(uid, page, limit, category));
}

export async function collectAll(c: C) {
  privateNoStore(c);
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const body = await compatibilityParams(c);
  await new UserCenterService(c.get("container")).collectAdd(
    uid,
    collectIdValues(body.id),
    stringField(body.category) || "product",
  );
  return jsonOk(c, null, "收藏成功");
}

// ─── 用户中心: 签到 ─────────────────────────────────────────

export async function signDo(c: C) {
  privateNoStore(c);
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const svc = new UserCenterService(c.get("container"));
  try {
    const result = await svc.sign(uid);
    return jsonOk(c, result, "签到成功");
  } catch (e) {
    if (e instanceof ValidateException) return jsonFail(c, e.message);
    throw e;
  }
}

export async function signStatus(c: C) {
  privateNoStore(c);
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const svc = new UserCenterService(c.get("container"));
  return jsonOk(c, await svc.signStatus(uid));
}

export async function signConfig(c: C) {
  privateNoStore(c);
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  return jsonOk(c, await new UserSignCompatibilityService(c.get("container")).config(uid));
}

export async function signList(c: C) {
  privateNoStore(c);
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  return jsonOk(c, await new UserSignCompatibilityService(c.get("container")).list(
    uid,
    c.req.query("page"),
    c.req.query("limit"),
  ));
}

export async function signMonth(c: C) {
  privateNoStore(c);
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  return jsonOk(c, await new UserSignCompatibilityService(c.get("container")).month(
    uid,
    c.req.query("page"),
    c.req.query("limit"),
  ));
}

export async function signUser(c: C) {
  privateNoStore(c);
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const body = await compatibilityParams(c);
  return jsonOk(c, await new UserSignCompatibilityService(c.get("container")).user(uid, {
    sign: enabledFlag(body.sign),
    integral: enabledFlag(body.integral),
    all: enabledFlag(body.all),
  }));
}

export async function signRemind(c: C) {
  privateNoStore(c);
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  await new UserSignCompatibilityService(c.get("container")).setRemind(
    uid,
    c.req.param("status"),
  );
  return jsonOk(c, null, "设置成功");
}

export async function signCalendar(c: C) {
  privateNoStore(c);
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  return jsonOk(c, await new UserSignCompatibilityService(c.get("container")).calendar(
    uid,
    c.req.query("time"),
  ));
}

// ─── 营销活动: 优惠券 ───────────────────────────────────────

export async function couponList(c: C) {
  if (new URL(c.req.url).searchParams.has("product_id")) return legacyProductList(c);
  const svc = new ActivityService(c.get("container"));
  return jsonOk(c, await svc.couponList());
}

/** GET /api/v2/coupons — PHP v2 scoped coupon catalogue. */
export async function couponListV2(c: C) {
  const service = new V2CouponCompatibilityService(c.get("container"));
  try {
    return jsonOk(c, await service.available(c.get("uid") ?? 0, c.req.query()));
  } catch (error) {
    if (error instanceof ValidateException) return jsonFail(c, error.message);
    throw error;
  }
}

function couponDiscoveryHeaders(c: C) {
  privateNoStore(c);
  c.header("Pragma", "no-cache");
  c.header("Referrer-Policy", "no-referrer");
}

/** A truly tokenless daily read may browse the public catalogue. A supplied
 * credential must authenticate, never silently widen to the guest catalogue.
 * Keep legacy raw compact JWT and both header spellings, but reject ambiguous
 * or empty credentials before auth. Error responses are private too. */
export function couponDiscoveryAuthentication(force: boolean) {
  return async (c: C, next: Next) => {
    couponDiscoveryHeaders(c);
    const supplied = [c.req.header("Authori-zation"), c.req.header("Authorization")]
      .filter((value): value is string => value !== undefined);
    const tokens = supplied.map(value => value.replace(/^Bearer\s+/, "").trim());
    if (tokens.some(value => !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value))
      || new Set(tokens).size > 1) throw new AuthException("登录凭证无效");
    const suppliedToken = supplied.length > 0 || extractToken(c) !== null;
    await authMiddleware({ force: force || suppliedToken, readOnly: true })(c, next);
  };
}

function couponDiscovery(c: C) {
  // Only the authenticated request context selects the actor. Legacy popup
  // URLs accepted no actor parameters; query values never override it.
  const uid = c.get("uid") ?? 0;
  const actor = uid ? { uid, authVersion: c.get("socketAuthVersion") ?? "", expiresAt: c.get("socketTokenExp") ?? 0 } : undefined;
  return new CouponDiscoveryReadService(c.get("container"), actor, async () => {
    if (!actor) return;
    await authMiddleware({ force: true, readOnly: true })(c, async () => {});
    if (c.get("uid") !== actor.uid || c.get("socketAuthVersion") !== actor.authVersion || c.get("socketTokenExp") !== actor.expiresAt) {
      throw new ValidateException("登录状态已变化，请重新读取");
    }
  });
}

async function couponDiscoveryResponse(c: C, work: () => Promise<unknown>) {
  couponDiscoveryHeaders(c);
  try {
    return jsonOk(c, await work());
  } catch (error) {
    if (error instanceof ValidateException) return jsonFail(c, error.message);
    throw error;
  }
}

/** GET /api/v2/new_coupon — read-only newcomer coupon popup contract. */
export async function couponNewV2(c: C) {
  return couponDiscoveryResponse(c, () => couponDiscovery(c).newcomer());
}

/** GET /api/v2/get_today_coupon — optional-user daily coupon popup contract. */
export async function couponTodayV2(c: C) {
  return couponDiscoveryResponse(c, () => couponDiscovery(c).daily());
}

export async function couponReceive(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const body: unknown = await readMembershipCouponBody(c.req.raw);
  if (!body || typeof body !== "object" || Array.isArray(body)) return jsonFail(c, "参数错误");
  const input = body as Record<string, unknown>;
  if(Object.hasOwn(input,'member')){privateNoStore(c);if(new URL(c.req.url).search)throw new ValidateException('会员券领取不接受查询参数');return jsonOk(c,await new MembershipCouponService(c.get('container')).claim(uid,input.couponId),'领取成功');}
  const hasId = Object.prototype.hasOwnProperty.call(input, "id");
  const hasCouponId = Object.prototype.hasOwnProperty.call(input, "couponId");
  // PHP UniApp posts couponId; the migrated clients already post id. Validate
  // both independently so an invalid/conflicting alias cannot select a coupon.
  const parseId = (value: unknown): number | undefined => {
    const parsed = typeof value === "number" ? value
      : typeof value === "string" && /^[1-9]\d*$/.test(value) ? Number(value) : Number.NaN;
    return Number.isSafeInteger(parsed) && parsed > 0 && parsed <= 2_147_483_647 ? parsed : undefined;
  };
  const id = hasId ? parseId(input.id) : undefined;
  const couponId = hasCouponId ? parseId(input.couponId) : undefined;
  if ((!hasId && !hasCouponId) || (hasId && id === undefined) || (hasCouponId && couponId === undefined)
    || (hasId && hasCouponId && id !== couponId)) return jsonFail(c, "参数错误");
  const issueId = id ?? couponId!;
  const svc = new ActivityService(c.get("container"));
  try {
    return jsonOk(c, await svc.receiveCoupon(uid, issueId), "领取成功");
  } catch (e) {
    if (e instanceof ValidateException) return jsonFail(c, e.message);
    throw e;
  }
}

// The PHP route has no receive_batch implementation. Accept only one literal
// JSON field with decimal IDs; reject duplicate keys and rounded numeric tokens.
export async function couponReceiveBatch(c: C) {
  privateNoStore(c);
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  if (new URL(c.req.url).search || c.req.header("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json") {
    return jsonFail(c, "批量领券仅接受 JSON 请求体");
  }
  const raw = await readBoundedUtf8Text(c.req.raw, 4096);
  if (!/^\s*\{\s*"couponIds"\s*:\s*\[\s*[1-9]\d{0,9}(?:\s*,\s*[1-9]\d{0,9}){0,9}\s*\]\s*\}\s*$/u.test(raw)
    || /[^\x20-\x7e\t\r\n]/u.test(raw)) return jsonFail(c, "批量领券参数错误");
  const { couponIds } = JSON.parse(raw) as { couponIds: number[] };
  try {
    return jsonOk(c, await new ActivityService(c.get("container")).receiveCouponBatch(uid, couponIds), "领取成功");
  } catch (error) {
    if (error instanceof ValidateException) return jsonFail(c, error.message);
    throw error;
  }
}

export async function myCoupons(c: C) {
  privateNoStore(c);
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const options = couponWalletQuery(c.req.param("types"), c.req.query());
  const service = new UserCouponWalletService(c.get("container"));
  const now = new Date();
  const result = await service.list(uid, options, now);
  if (c.req.query("include_counts") === "1") c.header("X-Coupon-Counts", JSON.stringify(await service.counts(uid, options.filter, now)));
  c.header("X-Coupon-Next-Cursor", result.nextCursor === null ? "" : String(result.nextCursor));
  return jsonOk(c, result.list);
}

export async function myCouponCounts(c: C) {
  privateNoStore(c);
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  return jsonOk(c, await new UserCouponWalletService(c.get("container")).counts(uid, couponWalletFilter(c.req.query())));
}

// ─── 营销活动: 秒杀/拼团/砍价/积分 ─────────────────────────

export async function seckillIndex(c: C) {
  const svc = new ActivityService(c.get("container"), c.env);
  return jsonOk(c, await svc.seckillTimes());
}

/** GET /api/store_discounts/list/:product_id — legacy bundle list. */
export async function discountList(c: C) {
  const service = new StoreDiscountService(c.get("container"));
  const productId = Number(c.req.param("product_id"));
  const page = Number(c.req.query("page") ?? "1");
  const limit = Number(c.req.query("limit") ?? "10");
  return jsonOk(c, await service.listForProduct(productId, page, limit));
}

export async function seckillList(c: C) {
  const svc = new ActivityService(c.get("container"), c.env);
  // 路由 /seckill/list/:time 是路径参数
  const timeId = c.req.param("time") ?? "";
  return jsonOk(c, await svc.seckillList(timeId, c.req.query("page"), c.req.query("limit")));
}

export async function seckillDetail(c: C) {
  privateNoStore(c);
  const view = c.req.query("view");
  if (view !== undefined) {
    if (view !== "skus") throw new ValidateException("秒杀详情视图无效");
    return jsonOk(c, await new SeckillSkuCatalogService(c.get("container"),c.env).read(c.get("uid") ?? 0, c.req.param("id")));
  }
  const svc = new ActivityService(c.get("container"), c.env);
  return jsonSeckillCurrentDetailSuccess(c, await svc.seckillDetail(Number(c.req.param("id")), new Date(), c.get("uid") ?? 0,
    observedDefaultSeckillTimeId(c.req.url)));
}

export async function combinationList(c: C) {
  const svc = new ActivityService(c.get("container"), c.env);
  return jsonOk(c, await svc.combinationList(c.req.query("page"), c.req.query("limit")));
}

export async function combinationDetail(c: C) {
  const view = c.req.query("view"), pinkId = c.req.query("pink_id");
  if (view !== undefined || pinkId !== undefined) {
    privateNoStore(c);
    if (view !== "skus" || c.req.queries("view")?.length !== 1) throw new ValidateException("拼团详情视图无效");
    if (pinkId !== undefined && c.req.queries("pink_id")?.length !== 1) throw new ValidateException("拼团团长ID无效");
    return jsonOk(c, await new CombinationSkuCatalogService(c.get("container"),c.env).read(
      c.get("uid") ?? 0, c.req.param("id"), pinkId,
    ));
  }
  const svc = new ActivityService(c.get("container"));
  return jsonOk(c, await svc.combinationDetail(Number(c.req.param("id"))));
}

export async function bargainList(c: C) {
  privateNoStore(c);
  const svc = new ActivityService(c.get("container"),c.env);
  return jsonOk(c, await svc.bargainList(c.req.query("page"), c.req.query("limit")));
}

export async function bargainDetail(c: C) {
  privateNoStore(c);
  const view = c.req.query("view"), participationId = c.req.query("bargain_user_id");
  if (view === "help") {
    const query = new URL(c.req.url).searchParams;
    for (const key of query.keys()) {
      if (!["view", "bargain_user_id", "bargain_user_uid"].includes(key) || query.getAll(key).length !== 1)
        throw new ValidateException("砍价邀请参数无效");
    }
    return jsonOk(c, await new BargainHelpViewService(c.get("container"),c.env.APP_KEY).read(
      c.get("uid") ?? 0, c.req.param("id"), participationId, c.req.query("bargain_user_uid"),
    ));
  }
  if (view !== undefined || participationId !== undefined) {
    if (view !== "skus" || c.req.queries("view")?.length !== 1) throw new ValidateException("砍价详情视图无效");
    if (participationId !== undefined && c.req.queries("bargain_user_id")?.length !== 1) throw new ValidateException("砍价记录ID无效");
    return jsonOk(c, await new BargainSkuCatalogService(c.get("container"),c.env.APP_KEY).read(
      c.get("uid") ?? 0, c.req.param("id"), participationId,
    ));
  }
  const svc = new ActivityService(c.get("container"));
  return jsonOk(c, await svc.bargainDetail(Number(c.req.param("id"))));
}

export async function integralList(c: C) {
  const svc = new ActivityService(c.get("container"), c.env);
  const page = Number(c.req.query("page") ?? 1);
  const limit = Number(c.req.query("limit") ?? 10);
  return jsonOk(c, await svc.integralList(page, limit, {
    storeName: c.req.query("store_name"),
    priceOrder: c.req.query("priceOrder"),
    salesOrder: c.req.query("salesOrder"),
    range: c.req.query("range"),
  }));
}

export async function integralHome(c: C) {
  privateNoStore(c);
  const svc = new ActivityService(c.get("container"), c.env);
  return jsonOk(c, await svc.integralHome(
    c.get("uid") ?? 0,
    c.req.query("page"),
    c.req.query("limit"),
  ));
}

export async function integralCategories(c: C) {
  const svc = new ActivityService(c.get("container"), c.env);
  return jsonOk(c, await svc.integralCategories());
}

export async function integralDetail(c: C) {
  privateNoStore(c);
  const svc = new ActivityService(c.get("container"), c.env);
  return jsonOk(c, await svc.integralDetail(integralDetailId(c.req.param("id"))));
}

/** POST /api/store_integral/exchange/:id — 积分兑换 */
export async function integralExchange(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const id = Number(c.req.param("id") ?? "0");
  if (!id) return jsonFail(c, "参数错误");
  const body = (await c.req.json().catch(() => ({}))) as {
    num?: number;
    unique?: string;
    key?: string;
    customForm?: unknown;
    custom_form?: unknown;
  };
  const svc = new ActivityService(c.get("container"));
  try {
    const result = await svc.exchange(
      uid,
      id,
      Number(body.num ?? 1),
      body.unique ?? "",
      body.key ?? c.req.header("Idempotency-Key") ?? "",
      body.customForm ?? body.custom_form,
    );
    return jsonOk(c, result, "兑换成功");
  } catch (e) {
    if (e instanceof ValidateException) return jsonFail(c, e.message);
    throw e;
  }
}
