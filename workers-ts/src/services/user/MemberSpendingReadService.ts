import { and, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { withTx, type Container } from "@/lib/di";
import { capitalFlow } from "@/models/schema";
import { themeDeadlines } from "@/services/content/ThemeReadService";
import { actorInDatabase, type BuyerReviewActor } from "@/services/order/BuyerReviewSession";
import { ValidateException } from "@/utils/errors";
import { formatLegacyShanghaiUnix } from "./V2UserCompatibilityService";

export interface MemberSpendingQuery { page: number; limit: number; start: number; stop: number }
const MAX_INT32 = 2_147_483_647, MAX_PAGE = 1000, MAX_LIMIT = 20;
const MONEY = /^(0|[1-9]\d{0,9})\.\d{2}$/u;
const DAY_SECONDS = 86_400, SHANGHAI_MIDNIGHT_UTC = 57_600;
const KEYS = new Set(["page", "limit", "start", "stop"]);

function integer(raw: string | null, min: number, max: number): number {
  if (raw === null || raw.length > 10 || !/^(0|[1-9]\d*)$/u.test(raw) || raw.trim() !== raw) {
    throw new ValidateException("消费记录查询参数无效");
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new ValidateException("消费记录查询参数无效");
  return value;
}

/** Canonical four singular keys; dates are an inclusive Shanghai day range or
 * the explicit unfiltered pair 0/0. No supplied account or legacy alias. */
export function parseMemberSpendingQuery(query: URLSearchParams): MemberSpendingQuery {
  const keys = [...query.keys()];
  if (keys.length !== KEYS.size || new Set(keys).size !== KEYS.size || keys.some(key => !KEYS.has(key))) {
    throw new ValidateException("消费记录查询参数无效");
  }
  const page = integer(query.get("page"), 1, MAX_PAGE), limit = integer(query.get("limit"), 1, MAX_LIMIT);
  const start = integer(query.get("start"), 0, MAX_INT32), stop = integer(query.get("stop"), 0, MAX_INT32);
  if (start !== 0 || stop !== 0) {
    if (start <= 0 || stop <= start || start % DAY_SECONDS !== SHANGHAI_MIDNIGHT_UTC
      || stop % DAY_SECONDS !== SHANGHAI_MIDNIGHT_UTC - 1) throw new ValidateException("消费记录日期范围无效");
  }
  return { page, limit, start, stop };
}

export type SpendingRecordSource = { id: number; tradingType: number; price: string; addTime: number };

/** Project only the fields the real consumer uses. Capital flows 1 and 7 are
 * recorded external purchases, not a derived lifetime net spend or a wallet
 * debit. Do not reinterpret contradictory historical amounts as a debit. */
export function memberSpendingRecord(row: SpendingRecordSource) {
  if (!Number.isSafeInteger(row.id) || row.id <= 0 || row.id > MAX_INT32
    || (row.tradingType !== 1 && row.tradingType !== 7)
    || typeof row.price !== "string" || row.price.trim() !== row.price || !MONEY.test(row.price)
    || !Number.isSafeInteger(row.addTime) || row.addTime < 0 || row.addTime > MAX_INT32) {
    throw new ValidateException("消费记录数据无效");
  }
  const title = row.tradingType === 1 ? "商城购物" as const : "购买会员" as const;
  return {
    id: row.id, type: row.tradingType, price: row.price,
    day: formatLegacyShanghaiUnix(row.addTime, "day"),
    add_time: formatLegacyShanghaiUnix(row.addTime, "minute"),
    title, type_name: title,
  };
}

/** New isolated read view. Keep the legacy type-9 endpoint and every producer
 * unchanged. List/count are scoped to the signed user and one RR snapshot. */
export class MemberSpendingReadService {
  constructor(private readonly container: Container, private readonly actor: BuyerReviewActor,
    private readonly authorize: () => Promise<void>) {}

  async read(query: URLSearchParams) {
    const input = parseMemberSpendingQuery(query), offset = (input.page - 1) * input.limit;
    await this.authorize();
    const snapshot = await withTx(this.container, async tx => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      await themeDeadlines(tx);
      await actorInDatabase(tx, this.actor);
      const where = and(eq(capitalFlow.uid, this.actor.uid), inArray(capitalFlow.tradingType, [1, 7]),
        input.start ? gte(capitalFlow.addTime, input.start) : undefined,
        input.stop ? lte(capitalFlow.addTime, input.stop) : undefined);
      const rows = await tx.select({
        id: capitalFlow.id, tradingType: capitalFlow.tradingType, price: capitalFlow.price, addTime: capitalFlow.addTime,
      }).from(capitalFlow).where(where).orderBy(desc(capitalFlow.id)).limit(input.limit).offset(offset);
      const [countRow] = await tx.select({ count: sql<number>`COUNT(*)::int` }).from(capitalFlow).where(where);
      const count = countRow?.count;
      if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0 || count > MAX_INT32
        || rows.length !== Math.min(input.limit, Math.max(0, count - offset))) throw new ValidateException("消费记录不完整");
      return { count, list: rows.map(memberSpendingRecord) };
    });
    // Recheck the exact original token, current account version and expiration
    // outside the snapshot before publishing any private financial data.
    await this.authorize();
    await actorInDatabase(this.container.db, this.actor);
    return { version: 1 as const, owner_uid: this.actor.uid, ...input, ...snapshot };
  }
}
