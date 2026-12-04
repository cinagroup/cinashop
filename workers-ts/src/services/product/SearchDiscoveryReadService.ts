import { and, desc, eq, sql } from "drizzle-orm";
import type { Env } from "@/env";
import { withTx, createContainerFromDb, type Container } from "@/lib/di";
import { storeProduct } from "@/models/schema";
import { publicProductPictures, renderProductPictures } from "@/services/activity/ProductAssetPolicy";
import { themeDeadlines } from "@/services/content/ThemeReadService";
import { ValidateException } from "@/utils/errors";
import { publicOrdinaryProductIdentitySql } from "./OrdinaryProductReadData";
import { PublicCatalogService } from "./PublicCatalogService";
import { RecommendationNavigationService } from "./RecommendationNavigationService";

const MAX_KEYWORD = 255, SUGGESTION_LIMIT = 10, PREVIEW_LIMIT = 8;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/u;

/** Retain the legacy echo and empty/percent behavior. Only a singular canonical
 * keyword may select names; unrelated legacy query parameters stay ignored. */
export function searchSuggestionKeyword(query: URLSearchParams): string {
  const fields = [...query.keys()].filter(key => {
    const lower = key.toLowerCase();
    return lower === "keyword" || lower.startsWith("keyword[");
  });
  if (!fields.length) return "";
  if (fields.length !== 1 || fields[0] !== "keyword") throw new ValidateException("搜索关键词查询参数无效");
  const keyword = query.get("keyword")!;
  if (keyword.length > MAX_KEYWORD || CONTROL_CHARACTERS.test(keyword)) throw new ValidateException("搜索关键词无效");
  return keyword;
}

export function searchDiscoveryRank(type: unknown): "sales" | "star" | "collect" {
  const value = Number(type);
  return value === 2 ? "star" : value === 3 ? "collect" : "sales";
}

function picture(row: Record<string, unknown>) {
  // Same persisted owner projection as the ordinary catalogue cards.
  const type = Number(row.type);
  return { image: row.image, type: type === 1 ? 0 : type, relationId: type === 1 ? 0 : Number(row.relation_id) };
}

/** Advisory search discovery never records a search, reads a provider, grants
 * a coupon, or reaches a cart/checkout write. Preserve existing catalogue rank
 * values while adding a verified target and display-only signed media. */
export class SearchDiscoveryReadService {
  constructor(private readonly container: Container, private readonly env: Env) {}

  async suggestions(query: URLSearchParams) {
    const keyword = searchSuggestionKeyword(query), term = keyword.trim();
    if (!term || term === "%") return { keyword, list: [] };
    const list = await withTx(this.container, async tx => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      await themeDeadlines(tx);
      return tx.select({ id: storeProduct.id, store_name: storeProduct.storeName })
        .from(storeProduct)
        .where(and(
          publicOrdinaryProductIdentitySql(),
          eq(storeProduct.pid, 0), eq(storeProduct.isVipProduct, 0),
          // Legacy MySQL utf8mb4 name search is case-insensitive. Keep a
          // parameterized literal substring; percent/underscore never widen
          // the query as LIKE wildcards. Do not search barcode/metadata.
          sql`strpos(lower(${storeProduct.storeName}), lower(${term}::text)) > 0`,
        ))
        .orderBy(desc(storeProduct.sort), desc(storeProduct.sales), desc(storeProduct.id))
        .limit(SUGGESTION_LIMIT);
    });
    return { keyword, list };
  }

  async preview(uid: number, type: unknown) {
    const snapshot = await withTx(this.container, async tx => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      await themeDeadlines(tx);
      const scoped = createContainerFromDb(tx);
      const rows = await new PublicCatalogService(scoped, this.env)
        .recommend(uid, { rank: searchDiscoveryRank(type), limit: PREVIEW_LIMIT });
      if (rows.length > PREVIEW_LIMIT) throw new ValidateException("推荐商品超过预览容量");
      const resolved = await new RecommendationNavigationService(scoped, { strictOwners: true }).decorate(rows);
      const references = await publicProductPictures(tx, resolved.map(picture));
      return { resolved, references };
    });
    const images = await renderProductPictures(this.env.APP_KEY, snapshot.references);
    // Older consumers retain the original raw image/legacy rank fields; the
    // new mounted search page renders only this admitted preview_image.
    return snapshot.resolved.map((row, index) => ({ ...row, preview_image: images[index] ?? "" }));
  }
}
