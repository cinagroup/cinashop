import { ValidateException } from "@/utils/errors";

const INTEGRAL = "/adminapi/marketing/integral/category";
const DISCOUNT = "/adminapi/marketing/discounts/";
type DefinitionRead = "integral-list" | "integral-detail" | "discount-list" | "discount-detail";

export function legacyIntegralDiscountReadNamespace(normalizedRoute: string) {
  return normalizedRoute === "marketing/integral/category" || normalizedRoute.startsWith("marketing/integral/category/")
    || normalizedRoute === "marketing/discounts" || normalizedRoute.startsWith("marketing/discounts/");
}

function canonicalInteger(value: string, min: number, max: number) {
  if (!/^[1-9][0-9]{0,9}$/u.test(value)) return false;
  const number = Number(value);
  return String(number) === value && Number.isSafeInteger(number) && number >= min && number <= max;
}

function admittedId(value: string, routePermission: boolean) {
  return (routePermission && value === ":id") || canonicalInteger(value, 1, 2_147_483_647);
}

/** Mounted request authority only; neither old numeric menu metadata nor
 * generic marketing paths acquire a new business permission. */
export function legacyIntegralDiscountReadRequestPermission(method: string, path: string): "integral_category.view" | "integral_category.manage" | "activity.view" | "activity.manage" | null {
  const verb = method.toUpperCase();
  if (path === DISCOUNT + "save" && verb === "POST") return "activity.manage";
  if (verb === "DELETE" && path.startsWith(DISCOUNT + "del/")
    && admittedId(path.slice((DISCOUNT + "del/").length), true)) return "activity.manage";
  if (path === INTEGRAL && verb === "POST") return "integral_category.manage";
  if (path.startsWith(INTEGRAL + "/") && ["POST", "DELETE"].includes(verb)
    && admittedId(path.slice(INTEGRAL.length + 1), true)) return "integral_category.manage";
  if (verb === "PUT" && path.startsWith(INTEGRAL + "/set_show/")) {
    const parts = path.slice(INTEGRAL.length + "/set_show/".length).split("/");
    if (parts.length === 2 && (parts[0] === ":id" && parts[1] === ":is_show"
      || admittedId(parts[0], false) && ["0", "1"].includes(parts[1]))) return "integral_category.manage";
  }
  if (!["GET", "HEAD"].includes(method.toUpperCase())) return null;
  if (path === INTEGRAL) return "integral_category.view";
  if (path.startsWith(INTEGRAL + "/") && admittedId(path.slice(INTEGRAL.length + 1), true)) return "integral_category.view";
  if (path === DISCOUNT + "list") return "activity.view";
  if (path.startsWith(DISCOUNT + "info/") && admittedId(path.slice((DISCOUNT + "info/").length), true)) return "activity.view";
  return null;
}

/** Current definition DTOs on exact historical read paths. Integral detail
 * is the current single group-5 definition row, not a legacy form adapter.
 * Discount list/detail reuse their current multi-read scope unchanged. */
export function validateLegacyIntegralDiscountRead(read: DefinitionRead, url: URL) {
  const path = url.pathname, query = url.searchParams;
  if (read === "integral-detail" || read === "discount-detail") {
    const prefix = read === "integral-detail" ? INTEGRAL + "/" : DISCOUNT + "info/";
    if (!path.startsWith(prefix) || !admittedId(path.slice(prefix.length), false))
      throw new ValidateException("定义记录ID无效");
    if (query.size) throw new ValidateException("定义读取不接受查询参数");
    return;
  }
  const integral = read === "integral-list";
  if (path !== (integral ? INTEGRAL : DISCOUNT + "list")) throw new ValidateException("定义读取路径无效");
  const allowed = integral ? ["page", "limit", "name", "is_show"] : ["page", "limit", "title", "type", "status"];
  for (const key of query.keys()) {
    if (!allowed.includes(key) || query.getAll(key).length !== 1) throw new ValidateException("定义查询参数无效");
    const value = query.get(key)!;
    if ((key === "page" && !canonicalInteger(value, 1, integral ? 2_147_483_647 : 10_000))
      || (key === "limit" && !canonicalInteger(value, 1, 100))
      || (key === "name" && (value.length > 200 || [...value.trim()].length > 100 || /[\p{Cc}\uD800-\uDFFF]/u.test(value)))
      || (key === "title" && (value.length > 100 || /[\p{Cc}\uD800-\uDFFF]/u.test(value)))
      || (key === "is_show" && !["", "all", "0", "1"].includes(value))
      || ((key === "type" || key === "status") && !["", "0", "1"].includes(value)))
      throw new ValidateException("定义查询参数无效");
  }
  const offset = (Number(query.get("page") ?? "1") - 1) * Number(query.get("limit") ?? (integral ? "15" : "20"));
  if (offset > (integral ? 10_000 : 100_000)) throw new ValidateException("定义分页偏移超出范围");
}
