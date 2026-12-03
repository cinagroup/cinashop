/**
 * 活动参与控制器 (拼团/砍价)
 */
import type { Context } from "hono";
import { jsonOk, jsonFail } from "@/utils/json";
import { ValidateException } from "@/utils/errors";
import { ActivityJoinService } from "@/services/activity/ActivityJoinService";
import { LegacyPinkStatusService } from "@/services/activity/LegacyPinkStatusService";
import { PinkCancellationStatusService } from "@/services/activity/PinkCancellationStatusService";
import type { AppVariables, Env } from "@/env";

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

function privateNoStore(c: C): void {
  c.header("Cache-Control", "private, no-store");
}

interface BargainHelpBody {
  bargain_user_id?: number;
  bargainId?: number;
  bargainUserUid?: number;
}

async function resolveBargainUserId(
  svc: ActivityJoinService,
  body: BargainHelpBody,
): Promise<number> {
  if (Number.isSafeInteger(body.bargain_user_id) && (body.bargain_user_id ?? 0) > 0) {
    return body.bargain_user_id!;
  }
  return svc.resolveBargainUserId(Number(body.bargainId ?? 0), Number(body.bargainUserUid ?? 0));
}

// ═══ 拼团 ═════════════════════════════════════════════════

/** GET /api/combination/pink/:id — 团成员/团长记录的只读状态，不是活动ID。 */
export async function pinkInfo(c: C) {
  privateNoStore(c);
  const svc = new LegacyPinkStatusService(c.get("container"));
  try {
    return jsonOk(c, await svc.read(c.get("uid"), c.req.param("id")));
  } catch (e) {
    if (e instanceof ValidateException) return jsonFail(c, e.message);
    throw e;
  }
}

/** GET /api/pink — 拼团成功人数与头像；实际参团只能经订单创建。 */
export async function pinkStats(c: C) {
  const type = Number(c.req.query("type") ?? "1");
  const svc = new ActivityJoinService(c.get("container"), c.env);
  return jsonOk(c, await svc.pinkStats(Number.isSafeInteger(type) ? type : 1));
}

/** POST /api/combination/remove — 取消开团 */
export async function removePink(c: C) {
  privateNoStore(c);
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const body: unknown = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body) || !("id" in body) || !("cid" in body)) {
    return jsonFail(c, "拼团参数错误");
  }
  const { id, cid } = body;
  if (typeof id !== "number" || typeof cid !== "number" ||
      [id, cid].some((value) => !Number.isSafeInteger(value) || value <= 0 || value > 2_147_483_647)) {
    return jsonFail(c, "拼团参数错误");
  }
  const svc = new ActivityJoinService(c.get("container"), c.env);
  const result = await svc.removePink(uid, id, cid);
  return jsonOk(c, result, result.completed ? "拼团已取消并退款" : "退款处理中");
}

/** GET /api/combination/remove/:id?cid=... — 本人原团长取消申请的只读结果。 */
export async function pinkCancellationStatus(c: C) {
  privateNoStore(c);
  if (c.req.queries("cid")?.length !== 1) throw new ValidateException("拼团取消查询参数无效");
  return jsonOk(c, await new PinkCancellationStatusService(c.get("container")).read(
    c.get("uid"), c.req.param("id"), c.req.query("cid"),
  ));
}

// ═══ 砍价 ═════════════════════════════════════════════════

/** GET /api/combination/banner_list — 旧 UniApp 拼团轮播图。 */
export async function combinationBanner(c: C) {
  const svc = new ActivityJoinService(c.get("container"), c.env);
  return jsonOk(c, await svc.combinationBanner());
}

/** GET /api/combination/detail_code/:id — 拼团 H5 分享二维码。 */
export async function combinationDetailCode(c: C) {
  privateNoStore(c);
  const svc = new ActivityJoinService(c.get("container"), c.env);
  return jsonOk(c, await svc.activityDetailCode(
    3,
    Number(c.req.param("id") ?? "0"),
    Number(c.get("uid") ?? 0),
    {},
  ));
}

/** GET /api/combination/code/:id — 拼团小程序码。 */
export async function combinationCode(c: C) {
  privateNoStore(c);
  const svc = new ActivityJoinService(c.get("container"), c.env);
  return jsonOk(c, await svc.activityRoutineCode(3, Number(c.req.param("id") ?? "0"), c.get("uid")));
}

/** GET /api/combination/poster_info/:id — 当前用户拼团海报数据。 */
export async function combinationPosterInfo(c: C) {
  privateNoStore(c);
  const svc = new ActivityJoinService(c.get("container"), c.env);
  return jsonOk(c, await svc.combinationPoster(c.get("uid"), Number(c.req.param("id") ?? "0")));
}

/** GET /api/seckill/detail_code/:id — 秒杀 H5 分享二维码。 */
export async function seckillDetailCode(c: C) {
  privateNoStore(c);
  const requestUrl = new URL(c.req.url);
  const query = { time: "", status: "" };
  // Think Request::param uses the last scalar GET value. An array or a
  // normalized alias is outside this endpoint's supported display strings.
  for (const [name, value] of requestUrl.searchParams) {
    if (name === "time" || name === "status") query[name] = value;
    else if (/^ *(?:time|status)(?:\[|\0|$)/u.test(name)) throw new ValidateException("秒杀二维码展示参数无效");
  }
  const svc = new ActivityJoinService(c.get("container"), c.env);
  return jsonOk(c, await svc.activityDetailCode(
    1,
    Number(c.req.param("id") ?? "0"),
    Number(c.get("uid") ?? 0),
    query,
    requestUrl.protocol === "https:",
  ));
}

/** GET /api/seckill/code/:id — 秒杀小程序码。 */
export async function seckillCode(c: C) {
  privateNoStore(c);
  const svc = new ActivityJoinService(c.get("container"), c.env);
  return jsonOk(c, await svc.activityRoutineCode(1, Number(c.req.param("id") ?? "0"), c.get("uid")));
}

/** GET /api/bargain/config — 旧端砍价页配置。 */
export async function bargainConfig(c: C) {
  const svc = new ActivityJoinService(c.get("container"), c.env);
  return jsonOk(c, await svc.bargainConfig());
}

/** POST /api/bargain/start — 发起砍价 */
export async function startBargain(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const body = (await c.req.json().catch(() => ({}))) as {
    bargain_id?: number;
    bargainId?: number;
  };
  const bargainId = Number(body.bargain_id ?? body.bargainId ?? 0);
  if (!bargainId) return jsonFail(c, "参数错误");
  const svc = new ActivityJoinService(c.get("container"));
  try {
    return jsonOk(c, await svc.startBargain(uid, bargainId), "砍价已开启");
  } catch (e) {
    if (e instanceof ValidateException) return jsonFail(c, e.message);
    throw e;
  }
}

/** POST /api/bargain/start/user — 砍价发起人基本信息。 */
export async function bargainStartUser(c: C) {
  privateNoStore(c);
  const body = (await c.req.json().catch(() => ({}))) as {
    bargainId?: number;
    bargain_id?: number;
    bargainUserUid?: number;
    bargain_user_uid?: number;
  };
  const svc = new ActivityJoinService(c.get("container"), c.env);
  return jsonOk(c, await svc.bargainStartUser(
    Number(body.bargainId ?? body.bargain_id ?? 0),
    Number(body.bargainUserUid ?? body.bargain_user_uid ?? 0),
  ));
}

/** POST /api/bargain/share — 原子累加分享次数并返回活动统计。 */
export async function bargainShare(c: C) {
  privateNoStore(c);
  const body = (await c.req.json().catch(() => ({}))) as {
    bargainId?: number;
    bargain_id?: number;
  };
  const svc = new ActivityJoinService(c.get("container"), c.env);
  return jsonOk(c, await svc.bargainShare(Number(body.bargainId ?? body.bargain_id ?? 0)));
}

/** GET /api/bargain/poster_info/:bargainId — 当前用户砍价海报数据。 */
export async function bargainPosterInfo(c: C) {
  privateNoStore(c);
  const svc = new ActivityJoinService(c.get("container"), c.env);
  return jsonOk(c, await svc.bargainPoster(
    c.get("uid"),
    Number(c.req.param("bargainId") ?? "0"),
  ));
}

/** POST /api/bargain/help — 帮砍 */
export async function helpBargain(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const body = (await c.req.json().catch(() => ({}))) as BargainHelpBody;
  const svc = new ActivityJoinService(c.get("container"));
  try {
    const bargainUserId = await resolveBargainUserId(svc, body);
    return jsonOk(c, await svc.helpBargain(uid, bargainUserId), "帮砍成功");
  } catch (e) {
    if (e instanceof ValidateException) return jsonFail(c, e.message);
    throw e;
  }
}

/** POST /api/bargain/help/price — 当前用户本次砍掉金额 */
export async function bargainHelpPrice(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const body = (await c.req.json().catch(() => ({}))) as BargainHelpBody;
  const svc = new ActivityJoinService(c.get("container"));
  try {
    return jsonOk(c, await svc.bargainHelpPrice(uid, await resolveBargainUserId(svc, body)));
  } catch (e) {
    if (e instanceof ValidateException) return jsonFail(c, e.message);
    throw e;
  }
}

/** POST /api/bargain/help/count — 帮砍进度和当前用户资格 */
export async function bargainHelpCount(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const body = (await c.req.json().catch(() => ({}))) as BargainHelpBody;
  const svc = new ActivityJoinService(c.get("container"));
  try {
    return jsonOk(c, await svc.bargainHelpCount(uid, await resolveBargainUserId(svc, body)));
  } catch (e) {
    if (e instanceof ValidateException) return jsonFail(c, e.message);
    throw e;
  }
}

/** POST /api/bargain/help/list — 帮砍明细 */
export async function bargainHelpList(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const body = (await c.req.json().catch(() => ({}))) as BargainHelpBody & {
    page?: number;
    limit?: number;
  };
  const svc = new ActivityJoinService(c.get("container"));
  try {
    const bargainUserId = await resolveBargainUserId(svc, body);
    return jsonOk(c, await svc.bargainHelpList(
      bargainUserId,
      Number(body.page ?? 1),
      Number(body.limit ?? 20),
    ));
  } catch (e) {
    if (e instanceof ValidateException) return jsonFail(c, e.message);
    throw e;
  }
}

/** GET /api/bargain/user/list — 我的砍价 */
export async function myBargains(c: C) {
  privateNoStore(c);
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const svc = new ActivityJoinService(c.get("container"));
  return jsonOk(c, await svc.myBargains(
    uid,
    Number(c.req.query("page") ?? "1"),
    Number(c.req.query("limit") ?? "20"),
  ));
}

/** POST /api/bargain/user/cancel — 取消砍价 */
export async function cancelBargain(c: C) {
  const uid = c.get("uid");
  if (!uid) return jsonFail(c, "请先登录");
  const body = (await c.req.json().catch(() => ({}))) as {
    id?: number;
    bargainId?: number;
    bargain_id?: number;
  };
  const svc = new ActivityJoinService(c.get("container"));
  await svc.cancelBargain(uid, {
    id: Number(body.id ?? 0),
    bargainId: Number(body.bargainId ?? body.bargain_id ?? 0),
  });
  return jsonOk(c, null, "已取消");
}
