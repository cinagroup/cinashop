import { and, eq, sql } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { storeProductReply } from '@/models/schema/reply';
import { ValidateException } from '@/utils/errors';

export function publicSeckillReplyConditions(baseProductId: number) {
  return and(eq(storeProductReply.productId, baseProductId), eq(storeProductReply.isDel, 0), eq(storeProductReply.status, 1));
}

const invalid = (): never => { throw new ValidateException('秒杀推荐评价来源无效或超过完整读取容量'); };
function exactCount(value: unknown) {
  if (typeof value !== 'string' || !/^(?:0|[1-9][0-9]{0,18})$/u.test(value)) return invalid();
  const number = Number(value);
  if (!Number.isSafeInteger(number) || String(number) !== value) return invalid();
  return number;
}

/** Real PHP getProductReplyData wire types, over the target's published rows.
 * Keep this separate from the numeric stats contract used by SKU selection
 * and ordinary product detail. Caller owns the authorized read snapshot. */
export async function readSeckillDefaultReplyStats(tx: DbClient, baseProductId: number, enabled: boolean) {
  if (!Number.isInteger(baseProductId) || baseProductId <= 0 || baseProductId > 2_147_483_647 || typeof enabled !== 'boolean') return invalid();
  if (!enabled) return { replyCount: 0, replyChance: 0 };
  const counts = await tx.select({ total: sql<string>`COUNT(*)::text`,
    good: sql<string>`COUNT(*) FILTER (WHERE ${storeProductReply.productScore}=5 AND ${storeProductReply.serviceScore}=5 AND ${storeProductReply.deliveryScore}=5)::text` })
    .from(storeProductReply).where(publicSeckillReplyConditions(baseProductId));
  if (counts.length !== 1) return invalid();
  const replyCount = exactCount(counts[0].total), good = exactCount(counts[0].good);
  if (good > replyCount) return invalid();
  // PHP bcdiv(scale=2), then bcmul(scale=0), returns a decimal string
  // whenever the good count is positive, even when it rounds down to zero.
  // Multiplication as an integer avoids binary floating-point loss (29/100).
  const replyChance = replyCount === 0 ? 100 : good === 0 ? 0 : String(BigInt(good) * 100n / BigInt(replyCount));
  return { replyCount, replyChance };
}
