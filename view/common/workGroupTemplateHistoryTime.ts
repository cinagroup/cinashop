/** Bounded legacy Work history filter. Shanghai wall dates are never parsed in
 * the browser's local timezone. Unknown PHP strtotime phrases do not silently
 * widen a query. This module is pure: no data access or provider authority. */
const DAY = 86_400, MIN_EPOCH = -2_147_483_648, MAX_EPOCH = 2_147_483_647;
const clock = new Intl.DateTimeFormat("en-CA-u-ca-gregory-nu-latn", {
  timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});
export const WORK_GROUP_TEMPLATE_ALL = "all" as const;
export const WORK_GROUP_TEMPLATE_PERIODS = [
  ["today", "今天"], ["yesterday", "昨天"], ["week", "本周"], ["last week", "上周"],
  ["month", "本月"], ["last month", "上月"], ["year", "本年"], ["last year", "上年"],
  ["quarter", "本季度"], ["lately7", "最近7天"], ["lately30", "最近30天"],
] as const;
type Period = typeof WORK_GROUP_TEMPLATE_PERIODS[number][0];
export type WorkGroupTemplateTimeInput = string | readonly [string?, string?] | undefined;
export type WorkGroupTemplateTimeRange = Readonly<{ start?: number; end?: number; endExclusive?: boolean }>;
type Wall = { year: number; month: number; day: number; hour: number; minute: number; second: number };
const bad = (): never => { throw new Error("群发更新时间格式错误"); };

function wallAt(value: number): Wall {
  const parts = Object.fromEntries(clock.formatToParts(new Date(value * 1000)).map(part => [part.type, part.value]));
  return { year: Number(parts.year), month: Number(parts.month), day: Number(parts.day),
    hour: Number(parts.hour), minute: Number(parts.minute), second: Number(parts.second) };
}
function nominal(wall: Wall): number {
  return Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second) / 1000;
}
function normalized(year: number, month: number, day: number, hour = 0, minute = 0, second = 0): Wall {
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(),
    hour: date.getUTCHours(), minute: date.getUTCMinutes(), second: date.getUTCSeconds() };
}
function checkedEpoch(value: number): number {
  if (!Number.isSafeInteger(value) || value < MIN_EPOCH || value > MAX_EPOCH) bad();
  return value;
}
function wallEpoch(wall: Wall, relativeGap = false): number {
  const raw = nominal(wall), offsets = new Set<number>(), candidates = new Set<number>();
  for (const days of [-2, -1, 0, 1, 2]) {
    const sample = raw + days * DAY;
    offsets.add(nominal(wallAt(sample)) - sample);
  }
  for (const offset of offsets) {
    const candidate = raw - offset;
    if (nominal(wallAt(candidate)) === raw) candidates.add(candidate);
  }
  if (candidates.size === 1) return checkedEpoch([...candidates][0]!);
  if (relativeGap && candidates.size === 0) {
    const gapCandidates = new Set<number>();
    // A relative calendar day can land inside a historical forward clock gap.
    // PHP timelib shifts forward by the gap; require reciprocal observations
    // of the exact offsets instead of guessing a non-converging wall time.
    for (const before of offsets) for (const after of offsets) {
      const gap = after - before, forward = raw - before, backward = raw - after;
      if (gap > 0 && gap <= DAY && nominal(wallAt(forward)) === raw + gap
        && nominal(wallAt(backward)) === raw - gap
        && nominal(wallAt(forward)) - forward === after
        && nominal(wallAt(backward)) - backward === before) gapCandidates.add(forward);
    }
    if (gapCandidates.size === 1) return checkedEpoch([...gapCandidates][0]!);
  }
  // The actual custom picker sends ordinary local dates; repeated historical
  // wall clocks have no explicit offset, so reject rather than choose one.
  return bad();
}
function midnight(value: number): boolean {
  const local = wallAt(value);
  return local.hour === 0 && local.minute === 0 && local.second === 0;
}
function dateEndpoint(raw: string, array: boolean): number {
  const value = raw.trim();
  if (!value) return 0;
  if (array && /^[+-]?\d{1,10}$/.test(value)) return checkedEpoch(Number(value));
  const match = /^(\d{4})([/-])(\d{2})\2(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(value);
  if (!match || !array && match[2] !== "/") return bad();
  const year = Number(match[1]), month = Number(match[3]), day = Number(match[4]);
  const hour = Number(match[5] ?? 0), minute = Number(match[6] ?? 0), second = Number(match[7] ?? 0);
  if (year < 1901 || year > 2038) return bad();
  const expected = { year, month, day, hour, minute, second }, actual = normalized(year, month, day, hour, minute, second);
  if ((Object.keys(expected) as (keyof Wall)[]).some(key => actual[key] !== expected[key])) return bad();
  return wallEpoch(expected);
}
function inclusiveRange(start: number, end: number): WorkGroupTemplateTimeRange {
  if (start > end) return bad();
  return { start, end: checkedEpoch(end) };
}
function calendarRange(period: Period, now: number): WorkGroupTemplateTimeRange {
  checkedEpoch(now);
  const local = wallAt(now), y = local.year, m = local.month, d = local.day;
  const boundary = (year: number, month: number, day: number) => wallEpoch(normalized(year, month, day));
  const monday = d - ((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7);
  const through = (start: number, next: number) => inclusiveRange(start, next - 1);
  switch (period) {
    case "today": return through(boundary(y, m, d), boundary(y, m, d + 1));
    case "yesterday": return through(boundary(y, m, d - 1), boundary(y, m, d));
    case "week": return through(boundary(y, m, monday), boundary(y, m, monday + 7));
    case "last week": return through(boundary(y, m, monday - 7), boundary(y, m, monday));
    case "month": return through(boundary(y, m, 1), boundary(y, m + 1, 1));
    case "last month": return through(boundary(y, m - 1, 1), boundary(y, m, 1));
    case "year": return through(boundary(y, 1, 1), boundary(y + 1, 1, 1));
    case "last year": return through(boundary(y - 1, 1, 1), boundary(y, 1, 1));
    case "quarter": {
      const first = Math.floor((m - 1) / 3) * 3 + 1;
      // ModelTrait getMonth() supplies the last day at midnight, inclusive.
      return inclusiveRange(boundary(y, first, 1), boundary(y, first + 3, 0));
    }
    case "lately7":
    case "lately30": {
      const days = period === "lately7" ? 7 : 30;
      const start = wallEpoch(normalized(y, m, d - days, local.hour, local.minute, local.second), true);
      return inclusiveRange(start, now);
    }
  }
}

export function parseWorkGroupTemplateTarget(raw: unknown): number | undefined {
  if (raw === WORK_GROUP_TEMPLATE_ALL) return undefined;
  if (raw === undefined || raw === "") return 0;
  if (typeof raw !== "number" && typeof raw !== "string") throw new Error("群发对象格式错误");
  if (typeof raw === "string" && !raw.trim()) return 0;
  if (typeof raw === "string" && !/^\d{1,3}$/.test(raw.trim())) throw new Error("群发对象格式错误");
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 0 || value > 255) throw new Error("群发对象格式错误");
  return value;
}

/** Preserve the PHP string versus array branches. Explicit HTTP arrays use
 * PHP-compatible bracket notation. Duplicate/mixed inputs are rejected before
 * the scalar Hono query object can discard an endpoint. */
export function readWorkGroupTemplateTime(params: URLSearchParams): WorkGroupTemplateTimeInput {
  const scalar = params.getAll("time"), array = params.getAll("time[]"),
    first = params.getAll("time[0]"), last = params.getAll("time[1]");
  for (const key of params.keys()) {
    if (key.startsWith("time[") && !["time[]", "time[0]", "time[1]"].includes(key)) return bad();
  }
  if (scalar.length > 1 || array.length > 2 || first.length > 1 || last.length > 1
    || scalar.length && (array.length || first.length || last.length)
    || array.length && (first.length || last.length)) return bad();
  if (scalar.length) return scalar[0];
  if (array.length) return [array[0], array[1]];
  if (first.length || last.length) return [first[0], last[0]];
  return undefined;
}

export function parseWorkGroupTemplateTime(raw: unknown, now = Math.floor(Date.now() / 1000)): WorkGroupTemplateTimeRange {
  if (raw === undefined || raw === "" || raw === "0") return {};
  if (Array.isArray(raw)) {
    if (raw.length > 2) return bad();
    const endpoint = (part: unknown) => part === undefined || part === "" ? 0
      : typeof part === "number" ? checkedEpoch(part)
      : typeof part === "string" && part.length <= 64 && !/[\u0000-\u001f\u007f]/u.test(part)
        ? dateEndpoint(part, true) : bad();
    const start = endpoint(raw[0]), last = endpoint(raw[1]);
    if (start === 0 && last === 0) return {};
    if (start > last) return bad();
    return inclusiveRange(start, (start === last || midnight(last)) ? last + DAY : last);
  }
  if (typeof raw !== "string" || raw.length > 100 || /[\u0000-\u001f\u007f]/u.test(raw)) return bad();
  if (WORK_GROUP_TEMPLATE_PERIODS.some(([period]) => period === raw)) return calendarRange(raw as Period, now);
  // The legacy string path splits on a literal hyphen; the actual PHP picker
  // therefore emits slash dates. ISO dates are supported in the array branch.
  const parts = raw.split("-");
  if (parts.length !== 2) return bad();
  const start = dateEndpoint(parts[0]!, false), last = dateEndpoint(parts[1]!, false);
  if (start && last) {
    if (start > last) return bad();
    return inclusiveRange(start, start === last || midnight(last) ? last + DAY : last);
  }
  if (last) return { end: checkedEpoch(last + DAY), endExclusive: true };
  if (start) return { start };
  return {};
}
