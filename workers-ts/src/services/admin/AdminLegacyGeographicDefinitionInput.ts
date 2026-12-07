import { ValidateException } from "@/utils/errors";

const PREFIX = "/adminapi/setting/city/list/";
const MAX_ID = 2_147_483_647;

export function legacyGeographicDefinitionNamespace(route: string): boolean {
  return route === "setting/city" || route.startsWith("setting/city/");
}

export function canonicalGeographicParentId(value: string): number | null {
  if (!/^(?:0|[1-9][0-9]{0,9})$/u.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id <= MAX_ID && String(id) === value ? id : null;
}

/** Request-only admission. Bare Common/city, old author forms, cache
 * maintenance and all methods other than this exact read remain unmounted. */
export function legacyGeographicDefinitionRequestPermission(method: string, path: string): "config.view" | null {
  if (!["GET", "HEAD"].includes(method.toUpperCase()) || !path.startsWith(PREFIX)) return null;
  const id = path.slice(PREFIX.length);
  return id === ":parent_id" || canonicalGeographicParentId(id) !== null ? "config.view" : null;
}

export function parseLegacyGeographicDefinitionParent(url: URL): number {
  // A bare '?', as well as nonempty or malformed query, is not part of the
  // historical child-directory route admitted here.
  if (!url.pathname.startsWith(PREFIX) || url.href.includes("?") || url.hash) {
    throw new ValidateException("地区读取路径或查询参数无效");
  }
  const id = canonicalGeographicParentId(url.pathname.slice(PREFIX.length));
  if (id === null) throw new ValidateException("地区父级ID无效");
  return id;
}
