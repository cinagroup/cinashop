import { ValidateException } from "@/utils/errors";

const PREFIX = "/adminapi/system/form/";
type DefinitionRead = "index" | "info" | "all";

export function legacyFormDefinitionNamespace(normalizedRoute: string) {
  return normalizedRoute === "system/form" || normalizedRoute.startsWith("system/form/");
}

function canonicalInteger(value: string, min: number, max: number) {
  if (!/^(?:0|[1-9][0-9]{0,9})$/u.test(value)) return false;
  const number = Number(value);
  return String(number) === value && Number.isSafeInteger(number) && number >= min && number <= max;
}

/** Request authorization only. The actual router supplies its absolute
 * mounted path (including :id); neither relative menu rules nor malformed
 * normalized spellings become permission grants. */
export function legacyFormDefinitionRequestPermission(method: string, routePath: string): "config.view" | "config.manage" | null {
  if (!routePath.startsWith(PREFIX)) return null;
  const suffix = routePath.slice(PREFIX.length);
  const verb = method.toUpperCase();
  const [operation, id, ...extra] = suffix.split("/");
  if (operation === "set_show") {
    const template = suffix === "set_show/:id/:is_show";
    const target = extra.length === 1 && canonicalInteger(id, 1, 2_147_483_647)
      && (extra[0] === "0" || extra[0] === "1");
    return verb === "GET" && (template || target) ? "config.manage" : null;
  }
  if (extra.length) return null;
  if (verb === "POST" && (operation === "save" || operation === "update_name") || verb === "DELETE" && operation === "del")
    return id === ":id" || canonicalInteger(id, operation === "save" ? 0 : 1, 2_147_483_647) ? "config.manage" : null;
  if (!["GET", "HEAD"].includes(verb)) return null;
  if (operation === "data" && (id === ":id" || canonicalInteger(id, 1, 2_147_483_647))) return "config.manage";
  if (suffix === "index" || suffix === "all_system_form") return "config.view";
  const parts = suffix.split("/");
  return parts.length === 2 && parts[0] === "info"
    && (parts[1] === ":id" || canonicalInteger(parts[1], 1, 2_147_483_647)) ? "config.view" : null;
}

/** The historic definition reads keep the admitted current form DTOs, but
 * accept only exact singular bounded read parameters on these new paths. */
export function validateLegacyFormDefinitionRequest(read: DefinitionRead, url: URL) {
  const suffix = url.pathname.startsWith(PREFIX) ? url.pathname.slice(PREFIX.length) : "";
  if (read === "info") {
    const parts = suffix.split("/");
    if (parts.length !== 2 || parts[0] !== "info" || !canonicalInteger(parts[1], 1, 2_147_483_647))
      throw new ValidateException("系统表单ID错误");
  } else if (suffix !== (read === "index" ? "index" : "all_system_form")) {
    throw new ValidateException("系统表单读取路径无效");
  }
  const query = url.searchParams;
  const allowed = read === "index" ? ["page", "limit", "name", "status"] : read === "info" ? ["type"] : [];
  for (const key of query.keys()) {
    if (!allowed.includes(key) || query.getAll(key).length !== 1) throw new ValidateException("系统表单查询参数无效");
    const value = query.get(key)!;
    if ((key === "page" && !canonicalInteger(value, 1, 10_000))
      || (key === "limit" && !canonicalInteger(value, 1, 100))
      || (key === "status" && value !== "" && !canonicalInteger(value, 0, 255))
      || (key === "type" && value !== "0" && value !== "1")
      || (key === "name" && ([...value].length > 255 || /[\p{Cc}\uD800-\uDFFF]/u.test(value)))) {
      throw new ValidateException("系统表单查询参数无效");
    }
  }
}
