import { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import type { Container } from "@/lib/di";
import { luckLottery, luckLotteryRecord, luckPrize, user, userBill, userMoney } from "@/models/schema";
import { LotteryService } from "@/services/activity/LotteryService";
import { legacyMoneyProjection } from "@/services/user/V2UserCompatibilityService";

const uid = 27;
const lotteryId = 81;
const prizeId = 59;
const recordId = 143;
const dialect = new PgDialect();
const prize = {
  id: prizeId, lotteryId, type: 3, total: -1, chance: 1, status: 1, isDel: 0,
  num: "2.34", name: "余额", image: "", prompt: "",
};
const lottery = {
  id: lotteryId, type: 1, status: 1, isDel: 0, factor: 2, factorNum: 3,
  attendsUser: 1, startTime: 1, endTime: 2_147_483_647,
};

type MoneyRow = typeof userMoney.$inferSelect;
type Failure = "lottery_use" | "lottery_add" | "receipt";
function scenario(options: { historical?: boolean; failure?: Failure; balance?: string; points?: boolean } = {}) {
  let state = {
    balance: options.balance ?? "8.01",
    history: [] as MoneyRow[],
    integral: 10,
    pointHistory: [] as (typeof userBill.$inferInsert)[],
    recordExists: !!options.historical,
    received: 0,
  };
  const db = {
    async transaction<T>(action: (tx: unknown) => Promise<T>) {
      const staged = structuredClone(state);
      function read(table: unknown, where: SQL, counts: boolean) {
        const params = dialect.sqlToQuery(where).params;
        if (table === user) return params[0] === uid ? [{ uid, nowMoney: staged.balance, integral: staged.integral }] : [];
        if (table === luckLottery) return [{ ...lottery, factor: options.points ? 1 : 2, lotteryNum: 1, totalLotteryNum: 1 }];
        if (table === luckPrize) return [options.points ? { ...prize, type: 2, num: "7.00" } : prize];
        if (table === luckLotteryRecord) {
          if (counts) return [{ total: 0, today: 0 }];
          expect(params).toEqual([recordId, expect.any(Number)]);
          return staged.recordExists && params[1] === uid ? [{
            id: recordId, uid, prizeId, isReceive: staged.received,
            prizeInfo: JSON.stringify({ ...prize, num: "4.56" }),
          }] : [];
        }
        throw new Error("Unexpected read");
      }
      const tx = {
        select: (columns?: {today?: unknown}) => ({
          from: (table: unknown) => ({ where: (where: SQL) => {
            const rows = read(table, where, !!columns?.today);
            const lockable = Object.assign(Promise.resolve(rows), { for: () => rows });
            return Object.assign(Promise.resolve(rows), { limit: () => lockable, orderBy: () => lockable });
          } }),
        }),
        insert: (table: unknown) => ({ values: (entry: MoneyRow) => ({
          returning: () => {
            if (table === luckLotteryRecord) {
              staged.recordExists = true;
              return [{ id: recordId }];
            }
            if (table === userBill) {
              staged.pointHistory.push(entry);
              return [{ id: staged.pointHistory.length }];
            }
            expect(table).toBe(userMoney);
            if (entry.type === options.failure) return [];
            const id = staged.history.length + 1;
            staged.history.push({ ...entry, id });
            return [{ id }];
          },
        }) }),
        update: (table: unknown) => ({ set: (patch: { nowMoney?: string | SQL; integral?: number | SQL; isReceive?: number }) => ({
          where: (where: SQL) => ({ returning: () => {
            if (table === luckLotteryRecord) {
              expect(dialect.sqlToQuery(where).params).toEqual([recordId, uid, 0]);
              if (options.failure === "receipt" || staged.received) return [];
              staged.received = patch.isReceive!;
              return [{ id: recordId }];
            }
            expect(table).toBe(user);
            expect(dialect.sqlToQuery(where).params).toEqual([uid]);
            if (patch.integral !== undefined) {
              staged.integral = typeof patch.integral === "number" ? patch.integral
                : staged.integral + Number(dialect.sqlToQuery(patch.integral).params[0]);
              return [{ balance: staged.integral }];
            }
            if (patch.nowMoney instanceof SQL) {
              const [credit] = dialect.sqlToQuery(patch.nowMoney).params;
              staged.balance = (Number(staged.balance) + Number(credit)).toFixed(2);
            } else {
              staged.balance = patch.nowMoney!;
            }
            return [{ balance: staged.balance }];
          } }),
        }) }),
      };
      const result = await action(tx);
      state = staged;
      return result;
    },
  };
  return { service: new LotteryService({ db } as unknown as Container), state: () => state };
}

describe("member lottery ledger history", () => {
  it("journals the points fee and award under the report types with their distinct Worker event keys", async () => {
    const { service, state } = scenario({ points: true });
    await expect(service.draw(uid, { id: lotteryId })).resolves.toMatchObject({ lottery_record_id: recordId, is_receive: 1 });
    expect(state().integral).toBe(14);
    expect(state().pointHistory).toMatchObject([
      { uid, linkId: String(lotteryId), category: "integral", pm: 0, type: "lottery_use", eventKey: "lottery_use_integral", number: "3", balance: "7" },
      { uid, linkId: String(prizeId), category: "integral", pm: 1, type: "lottery_add", eventKey: "lottery_give_integral", number: "7", balance: "14" },
    ]);
    expect(state().history).toHaveLength(0);
  });

  it("writes the activity debit and prize credit with each resulting balance in the member ledger", async () => {
    const { service, state } = scenario();
    await expect(service.draw(uid, { id: lotteryId })).resolves.toMatchObject({ lottery_record_id: recordId, is_receive: 1 });
    expect(state().received).toBe(1);
    expect(state().balance).toBe("7.35");
    expect(state().history.map(row => legacyMoneyProjection(row))).toMatchObject([
      { uid, link_id: String(lotteryId), pm: 0, type: "lottery_use", number: "3.00", balance: "5.01", type_name: "抽奖使用" },
      { uid, link_id: String(prizeId), pm: 1, type: "lottery_add", number: "2.34", balance: "7.35", type_name: "抽奖中奖充值" },
    ]);
  });

  it("credits a pending historical prize snapshot once and only for its owner", async () => {
    const { service, state } = scenario({ historical: true });
    await expect(service.receive(uid + 1, { id: recordId })).rejects.toThrow("中奖记录不存在");
    await service.receive(uid, { id: recordId });
    await expect(service.receive(uid, { id: recordId })).rejects.toThrow("已经领取成功");
    expect(state().history).toHaveLength(1);
    expect(state().history[0]).toMatchObject({
      uid, type: "lottery_add", linkId: String(prizeId), pm: 1, number: "4.56", balance: "12.57",
    });
  });

  it.each(["lottery_use", "lottery_add", "receipt"] as const)(
    "rolls back a draw when the %s row was not written", async failure => {
      const { service, state } = scenario({ failure });
      const before = structuredClone(state());
      await expect(service.draw(uid, { id: lotteryId })).rejects.toThrow(/余额流水保存失败|记录未领取/);
      expect(state()).toEqual(before);
    },
  );

  it("rejects an unaffordable draw before creating history or a prize record", async () => {
    const { service, state } = scenario({ balance: "2.99" });
    const before = structuredClone(state());
    await expect(service.draw(uid, { id: lotteryId })).rejects.toThrow("余额不足");
    expect(state()).toEqual(before);
  });
});
