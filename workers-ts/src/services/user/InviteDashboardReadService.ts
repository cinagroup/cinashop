import { and, desc, eq, gt, isNull, ne, notInArray, sql } from "drizzle-orm";
import { withTx, type Container } from "@/lib/di";
import { agreement, user as userTable, userBrokerage } from "@/models/schema";
import { themeDeadlines } from "@/services/content/ThemeReadService";
import { sanitizePublishedArticleHtml } from "@/services/content/ArticleContentPolicy";
import { actorInDatabase, type BuyerReviewActor } from "@/services/order/BuyerReviewSession";
import { ValidateException } from "@/utils/errors";
import { resolvePublicUserAvatars } from "./UserAvatarPolicy";
import { renderPublicUserAvatars } from "./UserProfilePublicAvatar";
import { formatLegacyShanghaiUnix } from "./V2UserCompatibilityService";

export interface InviteDashboardQuery { tab: 0 | 1; page: number; limit: number }
const MAX_PAGE = 1000, MAX_LIMIT = 20, MAX_RULE_LENGTH = 200_000, MAX_ID = 2_147_483_647;
const MONEY = /^(0|[1-9]\d{0,11})\.\d{2}$/u;

function positive(value: string, max: number): number {
  if (!/^[1-9]\d*$/u.test(value) || value !== value.trim()) throw new ValidateException("邀请记录分页参数无效");
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed > max) throw new ValidateException("邀请记录分页参数无效");
  return parsed;
}

/** The explicit dashboard accepts exactly one canonical tab/page/limit. The
 * signed actor is never selected by a query field or legacy alias. */
export function parseInviteDashboardQuery(query: URLSearchParams): InviteDashboardQuery {
  const keys = [...query.keys()];
  if (keys.length !== 3 || new Set(keys).size !== 3 || keys.some(key => !["tab", "page", "limit"].includes(key))) {
    throw new ValidateException("邀请记录查询参数无效");
  }
  const tab = query.get("tab");
  if (tab !== "0" && tab !== "1") throw new ValidateException("邀请记录类型无效");
  return { tab: tab === "1" ? 1 : 0, page: positive(query.get("page")!, MAX_PAGE), limit: positive(query.get("limit")!, MAX_LIMIT) };
}

/** Rules are a bounded display-only textual document in this view. Sanitize
 * historical markup before removing image sources and active link targets;
 * this read does not publish another person's media or fetch any provider. */
export function inviteDashboardRule(value: string | null | undefined): string {
  const raw = value ?? "";
  if (raw.length > MAX_RULE_LENGTH) throw new ValidateException("邀请规则超过完整读取容量");
  // The legacy sanitizer intentionally unwraps unknown tags as text. Hide
  // the code/embedded contents too in this specifically readable rule view.
  // The shared allowlist below still strips malformed or other active markup.
  const readable = raw.replace(/<\s*(script|style|iframe|object|template|noscript)\b[^>]*>[\s\S]*?(?:<\s*\/\s*\1\s*>|$)/giu, "");
  const safe = sanitizePublishedArticleHtml(readable)
    .replace(/<img\b[^>]*>/giu, "")
    .replace(/<a\b[^>]*>/giu, "<a>");
  if (safe.length > MAX_RULE_LENGTH) throw new ValidateException("邀请规则超过完整读取容量");
  return safe;
}

export function inviteDashboardIncome(value: unknown): string {
  if (typeof value !== "string" || value !== value.trim() || !MONEY.test(value)) {
    throw new ValidateException("邀请收益数据无效");
  }
  return value;
}

function nickname(value: string): string {
  return [...value.replace(/[\u0000-\u001f\u007f]/gu, "").trim()].slice(0, 60).join("").trimEnd();
}

/** A new privacy-bound view; the old v2 endpoints and their historical
 * global-carousel compatibility remain untouched. No balance, grant, order
 * or external provider write can occur in this repeatable read. */
export class InviteDashboardReadService {
  constructor(private readonly container: Container, private readonly appKey: string | undefined,
    private readonly actor: BuyerReviewActor, private readonly authorize: () => Promise<void>) {}

  async read(query: URLSearchParams) {
    const input = parseInviteDashboardQuery(query), offset = (input.page - 1) * input.limit;
    await this.authorize();
    const snapshot = await withTx(this.container, async tx => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      await themeDeadlines(tx);
      await actorInDatabase(tx, this.actor);
      const where = and(eq(userTable.spreadUid, this.actor.uid), ne(userTable.uid, this.actor.uid),
        eq(userTable.status, 1), eq(userTable.isDel, 0), isNull(userTable.deleteTime),
        input.tab === 1 ? gt(userTable.payCount, 0) : undefined);
      const rows = await tx.select({
        uid: userTable.uid, nickname: userTable.nickname, avatar: userTable.avatar, spreadTime: userTable.spreadTime,
      }).from(userTable).where(where).orderBy(desc(userTable.uid)).limit(input.limit).offset(offset);
      const [countRow] = await tx.select({ count: sql<number>`COUNT(*)::int` }).from(userTable).where(where);
      const count = countRow?.count;
      if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0 || count > MAX_ID
        || rows.length !== Math.min(input.limit, Math.max(0, count - offset))) throw new ValidateException("邀请记录不完整");
      // Match the legacy positive-credit categories and exclude corrupt
      // negative amounts: this is historical credited income, NOT withdrawable.
      const [income] = await tx.select({
        total: sql<string>`COALESCE(SUM(${userBrokerage.number}), 0)::numeric(14,2)::text`,
      }).from(userBrokerage).where(and(eq(userBrokerage.uid, this.actor.uid), eq(userBrokerage.pm, 1),
        gt(userBrokerage.number, "0.00"), notInArray(userBrokerage.type, ["extract_fail", "refund"])));
      const price = inviteDashboardIncome(income?.total);
      const [rule] = await tx.select({
        content: sql<string | null>`left(${agreement.content}, ${MAX_RULE_LENGTH + 1})`,
      }).from(agreement).where(eq(agreement.type, 2)).orderBy(desc(agreement.sort), desc(agreement.id)).limit(1);
      const agreementText = inviteDashboardRule(rule?.content);
      const references = await resolvePublicUserAvatars(tx, rows.map(row => ({ uid: row.uid, image: row.avatar })));
      return { rows, count, price, agreementText, references };
    });
    const avatars = await renderPublicUserAvatars(this.appKey, snapshot.references);
    // A logout, token/version change or expiry during the read must not
    // release the previous account's private referral result.
    await this.authorize();
    await actorInDatabase(this.container.db, this.actor);
    return {
      version: 1 as const, owner_uid: this.actor.uid, ...input, price: snapshot.price, agreement: snapshot.agreementText,
      list: snapshot.rows.map((row, index) => ({
        uid: row.uid, nickname: nickname(row.nickname), avatar: avatars[index] ?? "",
        spread_time: formatLegacyShanghaiUnix(row.spreadTime, "agent"),
      })),
      count: snapshot.count,
    };
  }
}
