import { ValidateException } from "@/utils/errors";
import { parseAdminActivityListQuery } from "./AdminActivityListService";
import { activityListQuery } from "./AdminSeckillActivityInput";

const COMBINATION = "/adminapi/marketing/combination";
const BARGAIN = "/adminapi/marketing/bargain";
type DefinitionRead = "combination-list" | "combination-detail" | "bargain-list" | "bargain-detail";

/** Include the combination record and statistics subtrees in the request
 * and opaque-menu checks. Bargain statistics keep their independent rules. */
export function legacyCombinationBargainReadNamespace(route: string) {
  return /^marketing\/(?:combination|bargain)(?:\/[^/]+)?$/u.test(route)
    || /^marketing\/combination\/(?:statistics|combine|order_pink)\//u.test(route);
}

export function canonicalDefinitionId(value: unknown): value is number | string {
  if (typeof value !== "number" && typeof value !== "string") return false;
  const parsed = Number(value);
  return /^[1-9][0-9]{0,9}$/u.test(String(value)) && Number.isSafeInteger(parsed)
    && String(parsed) === String(value) && parsed <= 2_147_483_647;
}

function detailPath(path: string, prefix: string, permission = false) {
  if (!path.startsWith(prefix + "/")) return false;
  const suffix = path.slice(prefix.length + 1);
  return (permission && suffix === ":id") || canonicalDefinitionId(suffix);
}

/** Old routes accept only already-issued modern read permissions;
 * a legacy numeric menu containing their URL is not a new role grant. */
export function legacyCombinationBargainReadRequestPermission(method: string, path: string):
  "combination.view" | "activity.view" | "combination_group.view" | "combination_statistics.view" | null {
  if (!["GET", "HEAD"].includes(method.toUpperCase())) return null;
  if (path === COMBINATION + "/statistics" || path === COMBINATION + "/combine/list"
    || detailPath(path, COMBINATION + "/order_pink", true)) return "combination_group.view";
  if (detailPath(path, COMBINATION + "/statistics/head", true)
    || detailPath(path, COMBINATION + "/statistics/list", true)
    || detailPath(path, COMBINATION + "/statistics/order", true)) return "combination_statistics.view";
  if (path === COMBINATION || detailPath(path, COMBINATION, true)) return "combination.view";
  if (path === BARGAIN || detailPath(path, BARGAIN, true)) return "activity.view";
  return null;
}

/** Reuse the admitted modern query validators exactly; no old form payload,
 * caller-selected owner or customer/participant query controls are admitted. */
export function validateLegacyCombinationBargainRead(read: DefinitionRead, url: URL) {
  const prefix = read.startsWith("combination") ? COMBINATION : BARGAIN;
  if (read.endsWith("-detail")) {
    if (!detailPath(url.pathname, prefix) || url.searchParams.size)
      throw new ValidateException("定义读取路径、记录ID或查询参数无效");
    return;
  }
  if (url.pathname !== prefix) throw new ValidateException("定义读取路径无效");
  if (read === "combination-list") activityListQuery(url.searchParams);
  else parseAdminActivityListQuery(url.searchParams);
}
