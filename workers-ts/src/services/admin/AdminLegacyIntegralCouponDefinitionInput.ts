import { ValidateException } from "@/utils/errors";
import { parseAdminActivityListQuery } from "./AdminActivityListService";
import { couponTemplateQuery } from "./AdminCouponTemplateInput";
import { couponIssueQuery } from "./AdminCouponIssueInput";

const INTEGRAL_LIST = "/adminapi/marketing/integral_product";
const INTEGRAL_DETAIL = "/adminapi/marketing/integral/";
const TEMPLATE_LIST = "/adminapi/marketing/coupon/list";
const ISSUE_LIST = "/adminapi/marketing/coupon/released";
type Directory = "integral-list" | "template-list" | "issue-list";

export function legacyIntegralCouponDefinitionNamespace(route: string) {
  return route === "marketing/integral_product" || route.startsWith("marketing/integral_product/")
    || route === "marketing/integral" || route.startsWith("marketing/integral/")
    || route === "marketing/coupon" || route.startsWith("marketing/coupon/");
}

export function integralDefinitionId(value: string): number {
  const id = Number(value);
  if (!/^[1-9][0-9]{0,9}$/u.test(value) || !Number.isSafeInteger(id) || id > 2_147_483_647 || String(id) !== value) {
    throw new ValidateException("积分商品定义ID无效");
  }
  return id;
}

function validId(value: string): boolean {
  try { integralDefinitionId(value); return true; }
  catch { return false; }
}

/** Request-only admission. These historical paths never infer numeric menu
 * rules. The existing integral-category namespace is handled independently. */
export function legacyIntegralCouponDefinitionRequestPermission(method: string, path: string): "activity.view" | "coupon_template.view" | "coupon.view" | null {
  if (!["GET", "HEAD"].includes(method.toUpperCase())) return null;
  if (path === INTEGRAL_LIST) return "activity.view";
  if (path === TEMPLATE_LIST) return "coupon_template.view";
  if (path === ISSUE_LIST) return "coupon.view";
  if (path.startsWith(INTEGRAL_DETAIL)) {
    const id = path.slice(INTEGRAL_DETAIL.length);
    // Hono authenticates its registered path; callers may inspect the
    // abstract parameter too. Neither is accepted as an actual record ID.
    if (id === ":id" || id === ":id{[0-9]+}" || validId(id)) return "activity.view";
  }
  return null;
}

/** Three directories retain the current query parsers and DTOs, not old
 * author forms. Reject noncanonical raw pathname and pagination explicitly. */
export function validateLegacyIntegralCouponDirectory(read: Directory, url: URL) {
  const path = read === "integral-list" ? INTEGRAL_LIST : read === "template-list" ? TEMPLATE_LIST : ISSUE_LIST;
  if (url.pathname !== path) throw new ValidateException("定义读取路径无效");
  const parameters = url.searchParams;
  for (const key of ["page", "limit"]) {
    const value = parameters.get(key);
    if (value !== null && !/^[1-9][0-9]{0,4}$/u.test(value)) throw new ValidateException("定义分页参数无效");
    if (value !== null && String(Number(value)) !== value) throw new ValidateException("定义分页参数无效");
  }
  if (read === "integral-list") parseAdminActivityListQuery(parameters);
  else if (read === "template-list") couponTemplateQuery(parameters);
  else couponIssueQuery(parameters);
}

export function validateLegacyIntegralDefinitionDetail(url: URL): number {
  if (!url.pathname.startsWith(INTEGRAL_DETAIL)) throw new ValidateException("定义读取路径无效");
  if (url.searchParams.size) throw new ValidateException("定义读取不接受查询参数");
  return integralDefinitionId(url.pathname.slice(INTEGRAL_DETAIL.length));
}
