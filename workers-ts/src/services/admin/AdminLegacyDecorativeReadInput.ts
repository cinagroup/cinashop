import { ValidateException } from "@/utils/errors";

export type DecorativeReadFamily = "activity_frame" | "activity_background";
type DefinitionRead = "list" | "detail";

function canonicalInteger(value: string, min: number, max: number) {
  if (!/^[1-9][0-9]{0,9}$/u.test(value)) return false;
  const number = Number(value);
  return String(number) === value && Number.isSafeInteger(number) && number >= min && number <= max;
}

function validShanghai(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/u.exec(value);
  if (!match || match[0] !== value) return null;
  const [, year, month, day, hour, minute, second] = match.map(Number);
  const epoch = Date.UTC(year, month - 1, day, hour - 8, minute, second) / 1_000;
  if (!Number.isInteger(epoch) || epoch < 1 || epoch > 2_147_483_647) return null;
  const local = new Date((epoch + 8 * 3600) * 1_000);
  return local.getUTCFullYear() === year && local.getUTCMonth() + 1 === month && local.getUTCDate() === day
    && local.getUTCHours() === hour && local.getUTCMinutes() === minute && local.getUTCSeconds() === second ? epoch : null;
}

function validWindow(value: string) {
  if (value === "") return true;
  const parts = value.split(" - ");
  if (parts.length !== 2) return false;
  const start = validShanghai(parts[0]), stop = validShanghai(parts[1]);
  return start !== null && stop !== null && start <= stop;
}

/** Strict transport admission on only the four historical read aliases.
 * The current service still validates its own list query and owns all
 * selection, role-specific DTO and read-only snapshot semantics. */
export function validateLegacyDecorativeRead(family: DecorativeReadFamily, read: DefinitionRead, url: URL) {
  const prefix = "/adminapi/marketing/" + family + "/";
  const path = url.pathname;
  if (read === "detail") {
    const idPrefix = prefix + "info/";
    if (!path.startsWith(idPrefix) || !canonicalInteger(path.slice(idPrefix.length), 1, 2_147_483_647))
      throw new ValidateException("活动ID无效");
    if (url.searchParams.size) throw new ValidateException("此操作不接受查询参数");
    return;
  }
  if (path !== prefix + "list") throw new ValidateException("活动读取路径无效");
  const query = url.searchParams;
  for (const key of query.keys()) {
    if (!["page", "limit", "name", "status", "time", "create_time"].includes(key) || query.getAll(key).length !== 1)
      throw new ValidateException("活动查询参数无效");
    const value = query.get(key)!;
    if ((key === "page" && !canonicalInteger(value, 1, 100_000))
      || (key === "limit" && !canonicalInteger(value, 1, 50))
      || (key === "name" && (value.length > 200 || /[\p{Cc}\uD800-\uDFFF]/u.test(value)))
      || (key === "status" && !["", "-1", "0", "1"].includes(value))
      || ((key === "time" || key === "create_time") && !validWindow(value)))
      throw new ValidateException("活动查询参数无效");
  }
  if ((Number(query.get("page") ?? "1") - 1) * Number(query.get("limit") ?? "15") > 100_000)
    throw new ValidateException("分页偏移超出范围");
}
