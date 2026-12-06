import { ValidateException } from "@/utils/errors";
import { parseAdminActivityListQuery } from "./AdminActivityListService";
import { activityListQuery } from "./AdminSeckillActivityInput";

const COMBINATION = "/adminapi/marketing/combination";
const BARGAIN = "/adminapi/marketing/bargain";
type DefinitionRead = "combination-list" | "combination-detail" | "bargain-list" | "bargain-detail";

/** Only the definition root and one record segment are newly recognized.
 * Existing bargain statistics descendants and bargain_list routes retain
 * their independent permission and numeric-menu behavior untouched. */
export function legacyCombinationBargainReadNamespace(route: string) {
  return /^marketing\/(?:combination|bargain)(?:\/[^/]+)?$/u.test(route);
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

/** Old routes accept only already-issued modern definition permissions;
 * a legacy numeric menu containing their URL is not a new role grant. */
export function legacyCombinationBargainReadRequestPermission(method: string, path: string):
  "combination.view" | "activity.view" | null {
  if (!["GET", "HEAD"].includes(method.toUpperCase())) return null;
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
