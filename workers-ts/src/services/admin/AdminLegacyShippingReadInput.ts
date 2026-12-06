import { ValidateException } from "@/utils/errors";

const PREFIX = "/adminapi/setting/shipping_templates/";
type ShippingRead = "list" | "detail" | "cities";

export function legacyShippingReadNamespace(normalizedRoute: string) {
  return normalizedRoute === "setting/shipping_templates" || normalizedRoute.startsWith("setting/shipping_templates/");
}

function canonicalInteger(value: string, min: number, max: number) {
  if (!/^-?(?:0|[1-9][0-9]{0,9})$/u.test(value)) return false;
  const number = Number(value);
  return String(number) === value && Number.isSafeInteger(number) && number >= min && number <= max;
}

/** Exact mounted request admission. Existing numeric API-menu rows do not
 * become new shipping capability grants merely because these paths exist. */
export function legacyShippingReadRequestPermission(method: string, routePath: string): "shipping.view" | null {
  if (!["GET", "HEAD"].includes(method.toUpperCase()) || !routePath.startsWith(PREFIX)) return null;
  const suffix = routePath.slice(PREFIX.length);
  if (suffix === "list" || suffix === "city_list") return "shipping.view";
  const parts = suffix.split("/");
  return parts.length === 2 && parts[1] === "edit"
    && (parts[0] === ":id" || canonicalInteger(parts[0], 1, 2_147_483_647)) ? "shipping.view" : null;
}

/** The alias-only transport admits the current bounded cursor list and
 * the current grouped definition/geography reads, without guessing a legacy
 * page-number protocol or modifying the existing read service. */
export function validateLegacyShippingReadRequest(read: ShippingRead, url: URL) {
  const suffix = url.pathname.startsWith(PREFIX) ? url.pathname.slice(PREFIX.length) : "";
  if (read === "detail") {
    const parts = suffix.split("/");
    if (parts.length !== 2 || parts[1] !== "edit" || !canonicalInteger(parts[0], 1, 2_147_483_647))
      throw new ValidateException("运费模板ID错误");
  } else if (suffix !== (read === "list" ? "list" : "city_list")) {
    throw new ValidateException("运费模板读取路径无效");
  }
  const query = url.searchParams;
  if (read !== "list" && query.size) throw new ValidateException("运费模板读取不接受查询参数");
  for (const key of query.keys()) {
    if (!["limit", "cursor", "name"].includes(key) || query.getAll(key).length !== 1)
      throw new ValidateException("运费列表查询参数无效");
    const value = query.get(key)!;
    if (key === "limit" && !canonicalInteger(value, 1, 50))
      throw new ValidateException("运费列表分页参数无效");
    if (key === "name" && (value.length > 255 || /[\p{Cc}\uD800-\uDFFF]/u.test(value)))
      throw new ValidateException("模板搜索名称无效");
    if (key === "cursor") {
      const parts = value.split(":");
      if (parts.length !== 2 || !canonicalInteger(parts[0], -2_147_483_648, 2_147_483_647)
        || !canonicalInteger(parts[1], 1, 2_147_483_647))
        throw new ValidateException("运费列表游标无效");
    }
  }
}
