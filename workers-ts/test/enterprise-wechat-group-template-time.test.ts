import { describe, expect, it } from "vitest";
import { parseWorkGroupTemplateTarget, parseWorkGroupTemplateTime, readWorkGroupTemplateTime } from "../../view/common/workGroupTemplateHistoryTime";

const seconds = (text: string) => Date.parse(text) / 1000;
const sh = (text: string) => seconds(text + "+08:00");
const now = sh("2026-12-03T12:34:56");
const bounds = (start: string, end: string) => ({ start: sh(start), end: sh(end) });

describe("legacy Work group-send update time", () => {
  it.each([
    ["today", "2026-12-03T00:00:00", "2026-12-03T23:59:59"],
    ["yesterday", "2026-12-02T00:00:00", "2026-12-02T23:59:59"],
    ["week", "2026-11-30T00:00:00", "2026-12-06T23:59:59"],
    ["last week", "2026-11-23T00:00:00", "2026-11-29T23:59:59"],
    ["month", "2026-12-01T00:00:00", "2026-12-31T23:59:59"],
    ["last month", "2026-11-01T00:00:00", "2026-11-30T23:59:59"],
    ["year", "2026-01-01T00:00:00", "2026-12-31T23:59:59"],
    ["last year", "2025-01-01T00:00:00", "2025-12-31T23:59:59"],
    // The reviewed PHP quarter uses the last day at midnight, not end-of-day.
    ["quarter", "2026-10-01T00:00:00", "2026-12-31T00:00:00"],
    ["lately7", "2026-11-26T12:34:56", "2026-12-03T12:34:56"],
    ["lately30", "2026-11-03T12:34:56", "2026-12-03T12:34:56"],
  ] as const)("evaluates %s in Shanghai, not UTC or the host timezone", (period, start, end) => {
    expect(parseWorkGroupTemplateTime(period, now)).toEqual(bounds(start, end));
  });
  it("retains the historical IANA offset around Shanghai's forward clock change", () => {
    expect(parseWorkGroupTemplateTime("today", seconds("1991-04-14T12:00:00+09:00"))).toEqual({
      start: seconds("1991-04-14T00:00:00+08:00"), end: seconds("1991-04-14T23:59:59+09:00"),
    });
    expect(parseWorkGroupTemplateTime("lately7", seconds("1991-04-21T02:30:00+09:00"))).toEqual({
      start: seconds("1991-04-14T03:30:00+09:00"), end: seconds("1991-04-21T02:30:00+09:00"),
    });
  });
  it.each([
    ["2026/12/01-2026/12/02", "2026-12-01T00:00:00", "2026-12-03T00:00:00"],
    ["2026/12/01 10:11-2026/12/02 13:14", "2026-12-01T10:11:00", "2026-12-02T13:14:00"],
    ["2026/12/01 10:11:12-2026/12/01 10:11:12", "2026-12-01T10:11:12", "2026-12-02T10:11:12"],
    ["2026/12/01 10:11-2026/12/02 00:00", "2026-12-01T10:11:00", "2026-12-03T00:00:00"],
  ] as const)("keeps the inclusive PHP custom range %s (including 86400-second extension)", (raw, start, end) => {
    expect(parseWorkGroupTemplateTime(raw, now)).toEqual(bounds(start, end));
  });
  it("keeps the string open upper bound exclusive and treats epoch zero as absent", () => {
    expect(parseWorkGroupTemplateTime("2026/12/01 10:11-", now)).toEqual({ start: sh("2026-12-01T10:11:00") });
    expect(parseWorkGroupTemplateTime("-2026/12/01 10:11", now)).toEqual({ end: sh("2026-12-02T10:11:00"), endExclusive: true });
    expect(parseWorkGroupTemplateTime("1970/01/01 08:00-1970/01/02 08:00", now)).toEqual({ end: 172800, endExclusive: true });
    for (const input of [undefined, "", "-", "0", "1970/01/01 08:00-"]) expect(parseWorkGroupTemplateTime(input, now)).toEqual({});
  });
  it("preserves array BETWEEN rather than using the scalar open-bound branch", () => {
    const first = sh("2026-12-01T05:30:00"), midnight = sh("2026-12-02T00:00:00");
    expect(parseWorkGroupTemplateTime([first, midnight], now)).toEqual({ start: first, end: midnight + 86400 });
    expect(parseWorkGroupTemplateTime([String(first), String(first)], now)).toEqual({ start: first, end: first + 86400 });
    expect(parseWorkGroupTemplateTime([undefined, "2026-12-01 05:30"], now)).toEqual({ start: 0, end: first });
    expect(parseWorkGroupTemplateTime(["2026-12-01 05:30", "2026/12/02 00:00"], now)).toEqual({ start: first, end: midnight + 86400 });
    expect(parseWorkGroupTemplateTime([0, 0], now)).toEqual({});
  });
  it.each([
    "future", "2026/02/30-2026/03/01", "2026/12/02-2026/12/01",
    "2026-12-01-2026-12-02", "2026/12/01 25:00-2026/12/02",
    "1991/04/14 02:30-1991/04/14 05:30", "1991/09/15 01:30-1991/09/15 05:30",
    "2038/01/19 11:14:07-2038/01/19 11:14:07", ["2147483648", "2147483649"],
    ["2026/12/01", undefined], ["1", "2", "3"], ["not-a-date", "2"], "\u0000",
  ].map(raw => [raw]))("rejects malformed, overflowed, reversed or ambiguous date input %j", raw => {
    expect(() => parseWorkGroupTemplateTime(raw, now)).toThrow("群发更新时间格式错误");
  });
  it("preserves and bounds the HTTP PHP array syntax before Hono scalar projection", () => {
    const read = (query: string) => readWorkGroupTemplateTime(new URLSearchParams(query));
    expect(read("time=today")).toBe("today");
    expect(read("time%5B%5D=10&time%5B%5D=20")).toEqual(["10", "20"]);
    expect(read("time%5B1%5D=20")).toEqual([undefined, "20"]);
    expect(read("time%5B0%5D=10&time%5B1%5D=20")).toEqual(["10", "20"]);
    expect(read("type=all")).toBeUndefined();
    for (const raw of ["time=today&time=week", "time=today&time%5B%5D=10", "time%5B%5D=1&time%5B0%5D=2",
      "time%5B0%5D=1&time%5B0%5D=2", "time%5B2%5D=2", "time%5B%5D=1&time%5B%5D=2&time%5B%5D=3"]) {
      expect(() => read(raw)).toThrow("群发更新时间格式错误");
    }
  });
  it("defaults only omitted or blank PHP targets to customer send and requires explicit all", () => {
    for (const val of [undefined, "", " ", 0, "0"]) expect(parseWorkGroupTemplateTarget(val)).toBe(0);
    expect(parseWorkGroupTemplateTarget("1")).toBe(1);
    expect(parseWorkGroupTemplateTarget("all")).toBeUndefined();
    for (const val of ["ALL", "bad", "256", "-1", "1.5", "1e0", "0x1", null, []]) expect(() => parseWorkGroupTemplateTarget(val)).toThrow("群发对象格式错误");
  });
});
