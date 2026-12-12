import { ValidateException } from "@/utils/errors";

const PREFIX = "/adminapi/cms/";
type CmsRead = "list" | "detail" | "category";

export function legacyCmsReadNamespace(normalizedRoute: string) {
  return normalizedRoute === "cms" || normalizedRoute.startsWith("cms/");
}

function canonicalInteger(value: string, min: number, max: number) {
  if (!/^(?:0|[1-9][0-9]{0,9})$/u.test(value)) return false;
  const number = Number(value);
  return String(number) === value && Number.isSafeInteger(number) && number >= min && number <= max;
}

/** An exact mounted request path, never a new permission grant from a
 * legacy numeric menu API rule. */
export function legacyCmsReadRequestPermission(method: string, routePath: string): "article.view" | "article.manage" | null {
  if (!routePath.startsWith(PREFIX)) return null;
  const verb = method.toUpperCase();
  const suffix = routePath.slice(PREFIX.length);
  const parts = suffix.split("/");
  const root = parts[0] === "cms" || parts[0] === "category";
  const id = (part: string) => part === ":id" || canonicalInteger(part, 1, 2_147_483_647);
  if (["GET", "HEAD"].includes(verb)) {
    if (suffix === "category_list") return "article.view";
    if (root && ((parts.length === 2 && parts[1] === "create")
      || (parts.length === 3 && id(parts[1]) && parts[2] === "edit"))) return "article.manage";
  }
  if (root && parts.length === 1)
    return ["GET", "HEAD"].includes(verb) ? "article.view" : verb === "POST" ? "article.manage" : null;
  if (root && parts.length === 2 && id(parts[1]))
    return ["GET", "HEAD"].includes(verb) ? "article.view" : ["PUT", "DELETE"].includes(verb) ? "article.manage" : null;
  if (verb !== "PUT") return null;
  if (parts.length === 3 && parts[0] === "cms" && ["relation", "unrelation"].includes(parts[1]) && id(parts[2]))
    return "article.manage";
  if (suffix === "category/set_status/:id/:status") return "article.manage";
  return parts.length === 4 && parts[0] === "category" && parts[1] === "set_status"
    && canonicalInteger(parts[2], 1, 2_147_483_647) && ["0", "1"].includes(parts[3]) ? "article.manage" : null;
}

/** Preserve the current admitted article and category DTOs with an alias-only
 * strict path, singular query, and the current service's bounded read scope. */
export function validateLegacyCmsReadRequest(read: CmsRead, url: URL) {
  const suffix = url.pathname.startsWith(PREFIX) ? url.pathname.slice(PREFIX.length) : "";
  if (read === "detail") {
    const parts = suffix.split("/");
    if (parts.length !== 2 || parts[0] !== "cms" || !canonicalInteger(parts[1], 1, 2_147_483_647))
      throw new ValidateException("文章ID错误");
  } else if (suffix !== (read === "list" ? "cms" : "category")) {
    throw new ValidateException("文章读取路径无效");
  }

  const query = url.searchParams;
  const allowed = read === "list" ? ["page", "limit", "cid", "status", "title"]
    : read === "category" ? ["page", "limit", "status", "title"] : [];
  for (const key of query.keys()) {
    if (!allowed.includes(key) || query.getAll(key).length !== 1) throw new ValidateException("文章查询参数无效");
    const value = query.get(key)!;
    if ((key === "page" && !canonicalInteger(value, 1, 10_000))
      || (key === "limit" && !canonicalInteger(value, 1, read === "category" ? 500 : 100))
      || (key === "cid" && value !== "" && !canonicalInteger(value, 1, 2_147_483_647))
      || (key === "status" && !["", "0", "1"].includes(value))
      || (key === "title" && (value.length > (read === "category" ? 50 : 80) || /[\p{Cc}\uD800-\uDFFF]/u.test(value))))
      throw new ValidateException("文章查询参数无效");
  }
}
