import { getTableColumns } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pg-proxy";
import { Hono } from "hono";
import { expect, it } from "vitest";
import type { AppVariables, Env } from "@/env";
import type { Container } from "@/lib/di";
import { luckLotteryRecord, luckPrize } from "@/models/schema";
import { v2Routes } from "@/routes/v2";
import { ApiException } from "@/utils/errors";
import { createToken, md5 } from "@/utils/jwt";

function fixture() {
  const queries: unknown[][] = [];
  const secret = "member-records-fixture";
  const joined = { id: 51, lotteryId: 12, name: "当前奖品", type: 6 };
  const record = { id: 19, uid: 11, oid: 30, lotteryId: 12, prizeId: 51, type: 6,
    prizeInfo: '{"name":"历史奖品","id":51}', isReceive: 1, receiveTime: 1, receiveInfo: '{"name":"收货人"}',
    isDeliver: 0, deliverTime: 0, deliverInfo: null, addTime: 100 };
  function values(table: typeof luckPrize | typeof luckLotteryRecord, row: Record<string, unknown>) {
    return Object.keys(getTableColumns(table)).map(key => row[key] ?? null);
  }
  const db = drizzle(async (query, params) => {
    expect(query).toContain('where ("luck_lottery_record"."uid" = $1 and "luck_lottery_record"."type" <> $2)');
    expect(query).toContain('order by "luck_lottery_record"."add_time" desc, "luck_lottery_record"."id" desc');
    queries.push(params);
    const rows = [record, { ...record, id: 18, prizeInfo: "", receiveInfo: "{}", deliverTime: 646790400 },
      { ...record, id: 17, prizeInfo: "invalid", receiveInfo: "invalid" }];
    return { rows: params[0] === 11 ? rows.map(row => [...values(luckLotteryRecord, row), ...values(luckPrize, joined)]) : [] };
  });
  const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
  app.use("*", async (c, next) => {
    c.set("container", { db, userDao: { findForAuth: async (uid: number) => ({ uid, pwd: "fixture", status: 1 }) } } as unknown as Container);
    await next();
  });
  app.onError((error, c) => c.json({ status: error instanceof ApiException ? error.code : 500 }));
  app.route("/api/v2", v2Routes);
  return { queries, async request(uid?: number) {
    const token = uid ? (await createToken(uid, "api", md5("fixture"), secret)).token : "";
    return app.request("/api/v2/lottery/record?page=2&limit=3&uid=11", { headers: { Authorization: token } }, { APP_KEY: secret } as Env);
  } };
}

it("returns PHP record fields and exact Shanghai clocks through the registered authenticated route", async () => {
  const f = fixture();
  const response = await f.request(11);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toMatchObject({ status: 200, data: [
    { id: 19, uid: 11, oid: 30, lottery_id: 12, prize_id: 51, add_time: 100,
      prize: { name: "历史奖品" }, prize_info: { name: "历史奖品" }, is_receive: 1, receive_time: "1970-01-01 08:00:01",
      receive_info: { name: "收货人" }, is_deliver: 0, deliver_time: "", deliver_info: [],
      isReceive: 1, receiveTime: 1, isDeliver: 0, deliverTime: 0, addTime: 100 },
    { id: 18, prize_info: "", prize: { name: "当前奖品", lottery_id: 12 }, receive_info: [], deliver_time: "1990-07-01 09:00:00" },
    { id: 17, prize_info: null, prize: null, receive_info: null },
  ] });
  expect(f.queries).toEqual([[11, 1, 3, 3]]);
});

it("binds the query to the signed owner and refuses anonymous record access", async () => {
  const f = fixture();
  expect(await (await f.request()).json()).toMatchObject({ status: 410000 });
  expect(f.queries).toHaveLength(0);
  expect(await (await f.request(22)).json()).toMatchObject({ status: 200, data: [] });
  expect(f.queries).toEqual([[22, 1, 3, 3]]);
});
