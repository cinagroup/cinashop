import type { Context, MiddlewareHandler } from "hono";
import type { AppVariables, Env } from "@/env";
import { PromoterApplicationService, type PromoterApplicationAdminActor } from "@/services/agent/PromoterApplicationService";
import { ApiErrorCode, AuthException, ValidateException } from "@/utils/errors";
import { legacyWriteBody } from "@/middleware/private-exact-admin-write";
import { jsonOk } from "@/utils/json";
import { readBoundedJsonObject } from "@/utils/request-body";

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

function service(c: C) {
  return new PromoterApplicationService(c.get("container"), c.env);
}

async function body(c: C): Promise<Record<string, unknown>> {
  const value: unknown = await c.req.json().catch(() => null);
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ValidateException("请求数据格式错误");
  }
  return value as Record<string, unknown>;
}

export async function applyInfo(c: C) {
  return jsonOk(c, await service(c).applyInfo(c.get("uid")));
}

export async function applyPromoter(c: C) {
  return jsonOk(
    c,
    await service(c).submit(c.get("uid"), c.req.param("id"), await body(c)),
    "申请成功",
  );
}

export async function adminList(c: C) {
  c.header("Cache-Control", "private, no-store");
  return jsonOk(c, await service(c).list(new URL(c.req.url).searchParams));
}

function actor(c: C): PromoterApplicationAdminActor {
  const admin = c.get("adminInfo");
  if (!admin) throw new ValidateException("管理员身份不存在");
  return { id: admin.id, method: c.req.method as PromoterApplicationAdminActor['method'] };
}

/** This one historic GET changes account privileges. A navigable URL, a
 * prefetch or an ambient credential must never express a review decision. */
export const privateLegacyReview: MiddlewareHandler<{ Bindings: Env; Variables: AppVariables }> = async (c, next) => {
  c.header("Cache-Control", "private, no-store");
  c.header("Pragma", "no-cache");
  const request = c.req.raw, url = new URL(request.url), headers = request.headers;
  const id = c.req.param("id"), uid = c.req.param("uid"), status = c.req.param("status");
  const integer = (value: string | undefined) => !!value && /^[1-9][0-9]{0,9}$/u.test(value) && Number(value) <= 2_147_483_647;
  if (request.method !== "GET" || !integer(id) || !integer(uid) || !["1", "2"].includes(status ?? "")
    || url.pathname !== `/adminapi/agent/promoter/apply/examine/${id}/${uid}/${status}`
    || request.body !== null || headers.has("transfer-encoding") || (headers.get("content-length") ?? "0") !== "0")
    throw new ValidateException("申请审核路径或方式无效");
  const bearer = [headers.get("Authorization"), headers.get("Authori-zation")].filter(value => value !== null);
  if (bearer.length !== 1 || !/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u.test(bearer[0] ?? "")
    || headers.has("sec-websocket-protocol")) throw new AuthException("请使用管理员令牌", ApiErrorCode.ERR_LOGIN);
  if (headers.get("X-Confirm-Promoter-Review") !== `${id}:${uid}:${status}`
    || ["purpose", "sec-purpose", "x-purpose", "x-moz"].some(key => headers.has(key))
    || (headers.get("sec-fetch-site") ?? "same-origin") !== "same-origin"
    || (headers.get("sec-fetch-dest") ?? "empty") !== "empty"
    || !["same-origin", "cors"].includes(headers.get("sec-fetch-mode") ?? "same-origin")
    || (headers.get("origin") ?? url.origin) !== url.origin)
    throw new ValidateException("请在同源后台明确确认审核目标");
  const referrer = headers.get("referer");
  if (referrer !== null) {
    let origin: string;
    try { origin = new URL(referrer).origin; }
    catch { throw new ValidateException("审核请求来源无效"); }
    if (origin !== url.origin) throw new ValidateException("审核请求来源无效");
  }
  if (url.search.length > 12_288) throw new ValidateException("审核查询参数过长");
  try { decodeURIComponent(url.search); }
  catch { throw new ValidateException("审核参数编码错误"); }
  await next();
};

export async function adminExamine(c: C) {
  c.header("Cache-Control", "private, no-store");
  const query = new URL(c.req.url).searchParams;
  let reason: unknown;
  let revision: unknown;
  if (c.req.method === "POST") {
    if (query.size) throw new ValidateException("审核不接受查询参数");
    const input = await readBoundedJsonObject(c.req.raw, 8 * 1024);
    if (Object.keys(input).some(key => key !== "refusal_reason" && key !== "revision")) throw new ValidateException("不支持的审核字段");
    reason = input.refusal_reason;
    revision = input.revision;
  } else {
    // PHP's GET review did not supply a reason. Preserve that empty legacy
    // rejection while requiring an explicit reason on the modern POST path.
    if ([...query.keys()].some(key => key !== "refusal_reason") || query.getAll("refusal_reason").length > 1) {
      throw new ValidateException("不支持或重复的审核参数");
    }
    reason = query.get("refusal_reason") ?? undefined;
  }
  await service(c).examine(
    c.req.param("id"),
    c.req.param("uid"),
    c.req.param("status"),
    reason,
    actor(c),
    revision,
  );
  return jsonOk(c, null, c.req.param("status") === "1" ? "审核通过" : "拒绝成功");
}

export async function adminDelete(c: C) {
  c.header("Cache-Control", "private, no-store");
  if (new URL(c.req.url).searchParams.size) throw new ValidateException("删除不接受查询参数");
  return deleteApplication(c, readBoundedJsonObject);
}

export async function legacyDelete(c: C) {
  const request = c.req.raw;
  if (request.body === null && (request.headers.has("transfer-encoding")
    || (request.headers.get("content-length") ?? "0") !== "0"))
    throw new ValidateException("申请删除正文不完整");
  return deleteApplication(c, legacyWriteBody);
}

async function deleteApplication(c: C, read: typeof legacyWriteBody) {
  // The PHP DELETE had no body. Only that legacy form lacks a revision guard.
  const hasBody = c.req.raw.body !== null;
  const input = hasBody ? await read(c.req.raw, 1024) : {};
  if (Object.keys(input).some(key => key !== "revision")) throw new ValidateException("不支持的删除字段");
  if (hasBody && (typeof input.revision !== "string" || !/^[a-f0-9]{64}$/.test(input.revision))) {
    throw new ValidateException("申请版本无效，请刷新后重新确认");
  }
  await service(c).delete(c.req.param("id"), actor(c), hasBody ? input.revision : null);
  return jsonOk(c, null, "删除成功");
}
