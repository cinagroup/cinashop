import { ValidateException } from "@/utils/errors";

const prefix = "/adminapi/user/member/";
export type MembershipDefinitionRead = "ship" | "ship_select" | "agreement" | "right";
export interface MembershipDefinitionPage {
  limit: number;
  offset: number;
  includeDeleted: boolean;
}
const reads = new Set<string>(["ship", "ship_select", "agreement", "right"]);

/** The old membership namespace has no general user-management admission:
 * only the four exact definition reads are mounted. Numeric API-menu rules
 * keep the original broad user-group inference independently. */
export function legacyPaidMembershipDefinitionNamespace(route: string): boolean {
  return /^user\/member(?:_batch|_card|_ship|_right|_agreement|_scan)?(?:\/|$)/u.test(route);
}

export function legacyPaidMembershipDefinitionRequestPermission(method: string, path: string): "paid_membership.view" | null {
  return ["GET", "HEAD"].includes(method.toUpperCase()) && path.startsWith(prefix)
    && reads.has(path.slice(prefix.length)) ? "paid_membership.view" : null;
}

function positiveInteger(value: string, maximum: number) {
  const result = Number(value);
  if (!/^[1-9][0-9]{0,4}$/u.test(value) || String(result) !== value || result > maximum) {
    throw new ValidateException("会员套餐分页参数错误");
  }
  return result;
}

export function validateMembershipDefinitionPath(read: MembershipDefinitionRead, url: URL): void {
  if (url.pathname !== prefix + read) throw new ValidateException("会员定义读取路径无效");
  if (read !== "ship" && url.search) throw new ValidateException("会员定义读取不接受查询参数");
}

/** The existing default list uses page=1/limit=50, and only the exact 1
 * includes all deletion states. Reject the other noncanonical values and
 * aliases here rather than silently treating them as the default. */
export function parseMembershipDefinitionPage(url: URL): MembershipDefinitionPage {
  validateMembershipDefinitionPath("ship", url);
  if (url.search.length > 256) throw new ValidateException("会员套餐查询参数错误");
  const query = url.searchParams;
  for (const key of query.keys()) {
    if (!["page", "limit", "include_deleted"].includes(key) || query.getAll(key).length !== 1) {
      throw new ValidateException("会员套餐查询参数错误");
    }
  }
  const page = positiveInteger(query.get("page") ?? "1", 10_001);
  const limit = positiveInteger(query.get("limit") ?? "50", 100);
  const offset = (page - 1) * limit;
  const deleted = query.get("include_deleted") ?? "0";
  if (offset > 10_000 || !["0", "1"].includes(deleted)) throw new ValidateException("会员套餐查询参数错误");
  return { limit, offset, includeDeleted: deleted === "1" };
}
