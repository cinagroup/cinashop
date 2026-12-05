import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { createContainerFromDb, withTx, type Container, type DbClient } from "@/lib/di";
import { user, userMoney } from "@/models/schema";
import { themeDeadlines } from "@/services/content/ThemeReadService";
import { actorInDatabase, type BuyerReviewActor } from "@/services/order/BuyerReviewSession";
import { normalizeConfigScalar } from "@/utils/config";
import { ValidateException } from "@/utils/errors";
import { formatLegacyShanghaiUnix } from "./V2UserCompatibilityService";

export type WalletHistoryType = 0 | 1 | 2;
export interface WalletHistoryQuery { type: WalletHistoryType; page: number; limit: 15 }
const MAX_ID = 2_147_483_647, MAX_PAGE = 1000, HISTORY_LIMIT = 15 as const;
const CREDIT_TYPES = ["system_add", "recharge", "extract", "lottery_add", "newcomer_add", "level_add"];
const MAGNITUDE = /^(0|[1-9]\d{0,9})\.\d{2}$/u;
const BALANCE = /^-?(0|[1-9]\d{0,9})\.\d{2}$/u;
const TOTAL = /^-?(0|[1-9]\d{0,11})\.\d{2}$/u;
const HISTORY_KEYS = new Set(["type", "page", "limit"]);

export function assertWalletOverviewQuery(query: URLSearchParams): void {
  if ([...query.keys()].length !== 0) throw new ValidateException("余额总览查询参数无效");
}

/** Exact singular canonical fields; the signed actor is not a query input. */
export function parseWalletHistoryQuery(query: URLSearchParams): WalletHistoryQuery {
  const keys = [...query.keys()];
  if (keys.length !== HISTORY_KEYS.size || new Set(keys).size !== HISTORY_KEYS.size || keys.some(key => !HISTORY_KEYS.has(key))) {
    throw new ValidateException("钱包记录查询参数无效");
  }
  const type = query.get("type"), rawPage = query.get("page"), limit = query.get("limit");
  if ((type !== "0" && type !== "1" && type !== "2") || rawPage === null || rawPage.length > 4
    || !/^[1-9]\d*$/u.test(rawPage) || rawPage.trim() !== rawPage || limit !== String(HISTORY_LIMIT)) {
    throw new ValidateException("钱包记录查询参数无效");
  }
  const page = Number(rawPage);
  if (page > MAX_PAGE) throw new ValidateException("钱包记录查询参数无效");
  return { type: type === "0" ? 0 : type === "1" ? 1 : 2, page, limit: HISTORY_LIMIT };
}

function exactDecimal(value: unknown, pattern: RegExp): string {
  if (typeof value !== "string" || value !== value.trim() || !pattern.test(value) || value === "-0.00") {
    throw new ValidateException("钱包金额数据无效");
  }
  return value;
}
export const walletBalance = (value: unknown) => exactDecimal(value, BALANCE);
export const walletTotal = (value: unknown) => exactDecimal(value, TOTAL);
export const walletMagnitude = (value: unknown) => exactDecimal(value, MAGNITUDE);

type ConfigEntry = { exists: boolean; value: string } | undefined;
function walletFlag(setting: ConfigEntry): boolean {
  if (!setting?.exists) return false;
  const value = normalizeConfigScalar(setting.value);
  return value === "1" || value === "true";
}

/** Local navigation eligibility only. The actual recharge page continues
 * checking its own payment capabilities; this read makes no provider call. */
export function walletCapabilities(balance: ConfigEntry, recharge: ConfigEntry) {
  const balance_enabled = walletFlag(balance);
  return { balance_enabled, recharge_enabled: balance_enabled && walletFlag(recharge) };
}

export type WalletHistorySource = { id: number; pm: number; title: string; number: string; status: number; addTime: number };
export function walletHistoryRecord(row: WalletHistorySource, type: WalletHistoryType) {
  if (!Number.isSafeInteger(row.id) || row.id <= 0 || row.id > MAX_ID
    || (row.pm !== 0 && row.pm !== 1) || (type === 1 && row.pm !== 0) || (type === 2 && row.pm !== 1)
    || typeof row.title !== "string" || !Number.isSafeInteger(row.status) || row.status < -32768 || row.status > 32767
    || !Number.isSafeInteger(row.addTime) || row.addTime < 0 || row.addTime > MAX_ID) {
    throw new ValidateException("钱包记录数据无效");
  }
  return {
    id: row.id, pm: row.pm, title: [...row.title.replace(/[\u0000-\u001f\u007f]/gu, "").trim()].slice(0, 64).join("").trimEnd(),
    number: walletMagnitude(row.number), month: formatLegacyShanghaiUnix(row.addTime, "month"),
    day: formatLegacyShanghaiUnix(row.addTime, "day"), add_time: formatLegacyShanghaiUnix(row.addTime, "minute"),
    posted: row.status === 1,
  };
}

/** Private owner-bound reads separate from existing legacy/PC balance
 * compatibility, D281 external purchases and every wallet producer. */
export class BuyerWalletReadService {
  constructor(private readonly container: Container, private readonly actor: BuyerReviewActor,
    private readonly authorize: () => Promise<void>) {}

  private async snapshot<T>(read: (tx: DbClient) => Promise<T>): Promise<T> {
    await this.authorize();
    const result = await withTx(this.container, async tx => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      await themeDeadlines(tx);
      await actorInDatabase(tx, this.actor);
      return read(tx);
    });
    // A concurrent logout, account invalidation or token expiry cannot publish
    // the previously authorized financial result.
    await this.authorize();
    await actorInDatabase(this.container.db, this.actor);
    return result;
  }

  async overview(query: URLSearchParams) {
    assertWalletOverviewQuery(query);
    const result = await this.snapshot(async tx => {
      const [account] = await tx.select({ balance: user.nowMoney }).from(user).where(eq(user.uid, this.actor.uid)).limit(1);
      const [sums] = await tx.select({
        credited: sql<string>`COALESCE(SUM(${userMoney.number}) FILTER (WHERE
          ${userMoney.pm}=1 AND ${userMoney.status}=1 AND ${inArray(userMoney.type, CREDIT_TYPES)}),0)::numeric(14,2)::text`,
        debited: sql<string>`COALESCE(SUM(${userMoney.number}) FILTER (WHERE
          ${userMoney.pm}=0 AND ${userMoney.status}=1),0)::numeric(14,2)::text`,
      }).from(userMoney).where(eq(userMoney.uid, this.actor.uid));
      // Match the authoritative platform config DAO's deterministic precedence,
      // not a stale cache or store-level override. No provider readiness call.
      const settings = await createContainerFromDb(tx).systemConfigDao.getValuesWithPresence(["balance_func_status", "recharge_switch"]);
      return {
        now_money: walletBalance(account?.balance), credited_total: walletTotal(sums?.credited), debited_total: walletTotal(sums?.debited),
        ...walletCapabilities(settings.balance_func_status, settings.recharge_switch),
      };
    });
    return { version: 1 as const, owner_uid: this.actor.uid, ...result };
  }

  async history(query: URLSearchParams) {
    const input = parseWalletHistoryQuery(query), offset = (input.page - 1) * input.limit;
    const result = await this.snapshot(async tx => {
      const where = and(eq(userMoney.uid, this.actor.uid),
        input.type === 1 ? eq(userMoney.pm, 0) : input.type === 2 ? eq(userMoney.pm, 1) : undefined);
      const rows = await tx.select({
        id: userMoney.id, pm: userMoney.pm, title: userMoney.title, number: userMoney.number,
        status: userMoney.status, addTime: userMoney.addTime,
      }).from(userMoney).where(where).orderBy(desc(userMoney.id)).limit(input.limit).offset(offset);
      const [countRow] = await tx.select({ count: sql<number>`COUNT(*)::int` }).from(userMoney).where(where);
      const count = countRow?.count;
      if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0 || count > MAX_ID
        || rows.length !== Math.min(input.limit, Math.max(0, count - offset))) throw new ValidateException("钱包记录不完整");
      return { count, list: rows.map(row => walletHistoryRecord(row, input.type)) };
    });
    return { version: 1 as const, owner_uid: this.actor.uid, ...input, ...result };
  }
}
