import { ValidateException } from "@/utils/errors";

const SECKILL = "/adminapi/marketing/seckill";
const WECHAT = "/adminapi/app/wechat";
type DefinitionRead = "slot-list" | "slot-detail" | "activity-list" | "activity-detail"
  | "reserved-reply" | "reply-list" | "reply-detail";

/** The reply/keyword namespace is deliberately separate from the already
 * mounted app/wechat/menu and all provider, customer and news routes. */
export function legacySeckillWechatReadNamespace(route: string) {
  return route === "marketing/seckill" || route.startsWith("marketing/seckill/")
    || route === "app/wechat/reply" || route.startsWith("app/wechat/reply/")
    || route === "app/wechat/keyword" || route.startsWith("app/wechat/keyword/");
}

function canonicalInteger(value: string, max = 2_147_483_647) {
  if (!/^[1-9][0-9]{0,9}$/u.test(value)) return false;
  const number = Number(value);
  return Number.isSafeInteger(number) && String(number) === value && number <= max;
}

function admittedId(value: string, permission = false) {
  return permission && value === ":id" || canonicalInteger(value);
}

function seckillWritePermission(method: string, path: string) {
  for (const [prefix, permission] of [[SECKILL + "/time/", "seckill_time.manage"], [SECKILL + "/", "seckill_activity.manage"]] as const) {
    if (!path.startsWith(prefix)) continue;
    const suffix = path.slice(prefix.length);
    if (method === "POST" && (suffix === "0" || admittedId(suffix, true))) return permission;
    if (method === "DELETE" && admittedId(suffix, true)) return permission;
    if (method === "PUT") {
      if (suffix === "set_status/:id/:status") return permission;
      const match = /^set_status\/([1-9][0-9]{0,9})\/[01]$/u.exec(suffix);
      if (match && canonicalInteger(match[1])) return permission;
    }
  }
  return null;
}

/** Exact mounted request authority. Existing numeric legacy API-menu rows
 * retain their former opaque behavior rather than acquiring a new grant. */
export function legacySeckillWechatReadRequestPermission(method: string, path: string):
  "seckill_time.view" | "seckill_time.manage" | "seckill_activity.view" | "seckill_activity.manage"
  | "activity.view" | "seckill_statistics.view" | "wechat_content.view" | null {
  if (!["GET", "HEAD"].includes(method.toUpperCase())) return seckillWritePermission(method.toUpperCase(), path);
  if (path === SECKILL + "/time") return "seckill_time.view";
  const slot = SECKILL + "/time/create/";
  if (path.startsWith(slot) && admittedId(path.slice(slot.length), true)) return "seckill_time.view";
  // time_list supplies the parent form's slot options. product lists child
  // activities, not source products for that form or the parent directory.
  if (path === SECKILL || path === SECKILL + "/time_list") return "seckill_activity.view";
  if (path === SECKILL + "/product") return "activity.view";
  for (const section of ["head", "people", "order"]) {
    const prefix = SECKILL + "/statistics/" + section + "/";
    if (path.startsWith(prefix) && admittedId(path.slice(prefix.length), true)) return "seckill_statistics.view";
  }
  if (path.startsWith(SECKILL + "/") && admittedId(path.slice(SECKILL.length + 1), true)) return "seckill_activity.view";
  if (path === WECHAT + "/reply" || path === WECHAT + "/keyword") return "wechat_content.view";
  const keyword = WECHAT + "/keyword/";
  if (path.startsWith(keyword) && admittedId(path.slice(keyword.length), true)) return "wechat_content.view";
  return null;
}

function validText(value: string, rawLimit: number, trimmedCodePoints: number) {
  return value.length <= rawLimit && [...value.trim()].length <= trimmedCodePoints
    && !/[\p{Cc}\uD800-\uDFFF]/u.test(value);
}

/** Read the existing current DTOs only. The slot create/:id URL is the
 * current positive-ID definition row, never a legacy form or id=0 create.
 * The reply catalogue remains existing multi-read stored configuration;
 * its historical child-key/data capacity is not newly bounded by aliases. */
export function validateLegacySeckillWechatRead(read: DefinitionRead, url: URL) {
  const query = url.searchParams, path = url.pathname;
  const detailPrefix = read === "slot-detail" ? SECKILL + "/time/create/"
    : read === "activity-detail" ? SECKILL + "/" : read === "reply-detail" ? WECHAT + "/keyword/" : null;
  if (detailPrefix !== null) {
    if (!path.startsWith(detailPrefix) || !admittedId(path.slice(detailPrefix.length)))
      throw new ValidateException("定义记录ID无效");
    if (query.size) throw new ValidateException("定义读取不接受查询参数");
    return;
  }
  if (read === "reserved-reply") {
    if (path !== WECHAT + "/reply" || query.size !== 1 || query.getAll("key").length !== 1
      || !["subscribe", "default"].includes(query.get("key")!))
      throw new ValidateException("只支持单一 subscribe 或 default 回复标识");
    return;
  }
  const slot = read === "slot-list", activity = read === "activity-list";
  if (path !== (slot ? SECKILL + "/time" : activity ? SECKILL : WECHAT + "/keyword"))
    throw new ValidateException("定义读取路径无效");
  const allowed = slot ? ["page", "limit", "title", "status"] : activity ? ["page", "limit", "keyword", "phase", "status"]
    : ["page", "limit", "key", "type"];
  for (const key of query.keys()) {
    if (!allowed.includes(key) || query.getAll(key).length !== 1) throw new ValidateException("定义查询参数无效");
    const value = query.get(key)!;
    if ((key === "page" && !canonicalInteger(value, slot || activity ? 2_147_483_647 : 10_000))
      || (key === "limit" && !canonicalInteger(value, 100))
      || ((key === "title" || key === "keyword") && !validText(value, 200, 100))
      || (key === "key" && !validText(value, 64, 64))
      || (key === "status" && !["", "all", "0", "1"].includes(value))
      || (key === "phase" && !["", "all", "future", "active", "ended", "invalid"].includes(value))
      || (key === "type" && !["", "text", "image", "news", "voice"].includes(value)))
      throw new ValidateException("定义查询参数无效");
  }
  const offset = (Number(query.get("page") ?? "1") - 1) * Number(query.get("limit") ?? (activity ? "15" : "20"));
  if (offset > 10_000) throw new ValidateException("定义分页偏移超出范围");
}
