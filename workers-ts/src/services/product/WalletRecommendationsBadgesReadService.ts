import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import type { Env } from "@/env";
import { withTx, type Container, type DbClient } from "@/lib/di";
import { storeBrand, storeProduct, storeProductLabel, storeProductRelation } from "@/models/schema";
import { publicProductPictures, renderProductPictures } from "@/services/activity/ProductAssetPolicy";
import { themeDeadlines } from "@/services/content/ThemeReadService";
import { ValidateException } from "@/utils/errors";
import { publicOrdinaryProductIdentitySql } from "./OrdinaryProductReadData";
import { RecommendationNavigationService, type RecommendationTarget } from "./RecommendationNavigationService";
import {
  walletRecommendationMedia, walletRecommendationPictureInput, walletRecommendationPrice,
  walletRecommendationTitle, walletRecommendationsPage,
} from "./WalletRecommendationsReadService";

import { BRAND_RELATION, LABEL_RELATION, WALLET_BADGE_LABEL_CSV_MAX, resolveWalletPublicBadges, type WalletBadgeLookup } from "./WalletPublicBadgeData";

const MAX_ID = 2_147_483_647;
/** Bounded lookup of only each page row's own requested relation keys.
 * Grouped bool_and treats duplicate active links as one and conflicting
 * active/inactive records as unavailable; no arbitrary duplicate choice. */
function walletBadgeLookup(tx: DbClient): WalletBadgeLookup {
  return {
    async relations(rows) {
      const scopes = rows.map(row => and(eq(storeProductRelation.productId, row.id), or(
        row.brandId === null ? undefined : and(eq(storeProductRelation.type, BRAND_RELATION), eq(storeProductRelation.relationId, row.brandId)),
        row.labelIds.length ? and(eq(storeProductRelation.type, LABEL_RELATION), inArray(storeProductRelation.relationId, row.labelIds)) : undefined,
      )));
      const cap = rows.reduce((sum, row) => sum + Number(row.brandId !== null) + row.labelIds.length, 0);
      if (!cap) return [];
      return tx.select({ productId: storeProductRelation.productId, type: storeProductRelation.type,
        relationId: storeProductRelation.relationId, active: sql<boolean>`bool_and(${storeProductRelation.status}=1)` })
        .from(storeProductRelation).where(or(...scopes))
        .groupBy(storeProductRelation.productId, storeProductRelation.type, storeProductRelation.relationId).limit(cap);
    },
    async brands(ids) {
      return tx.select({ id: storeBrand.id, name: storeBrand.brandName, storeId: storeBrand.storeId,
        isShow: storeBrand.isShow, isDel: storeBrand.isDel }).from(storeBrand).where(and(
          inArray(storeBrand.id, [...ids]), eq(storeBrand.storeId, 0), eq(storeBrand.isShow, 1), eq(storeBrand.isDel, 0),
        )).limit(ids.length);
    },
    async labels(ids, suppliers) {
      const platform = and(eq(storeProductLabel.type, 0), eq(storeProductLabel.relationId, 0));
      const own = suppliers.length ? and(eq(storeProductLabel.type, 2), inArray(storeProductLabel.relationId, [...suppliers])) : undefined;
      return tx.select({ id: storeProductLabel.id, name: storeProductLabel.labelName, type: storeProductLabel.type,
        relationId: storeProductLabel.relationId, styleType: storeProductLabel.styleType,
        status: storeProductLabel.status, isShow: storeProductLabel.isShow }).from(storeProductLabel).where(and(
          inArray(storeProductLabel.id, [...ids]), eq(storeProductLabel.status, 1), eq(storeProductLabel.isShow, 1),
          eq(storeProductLabel.styleType, 1), or(platform, own),
        )).limit(ids.length);
    },
  };
}

/** Explicit version 2: same D284 guest admission, count/order/price, safe
 * public picture and authoritative target; only descriptive text is added.
 * Keep the original version 1 service/route consumer byte-identical. */
export class WalletRecommendationsBadgesReadService {
  constructor(private readonly container: Container, private readonly env: Env) {}

  async read(query: URLSearchParams) {
    const paging = walletRecommendationsPage(query);
    const snapshot = await withTx(this.container, async tx => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      await themeDeadlines(tx);
      const eligible = and(publicOrdinaryProductIdentitySql(), eq(storeProduct.pid, 0),
        eq(storeProduct.isVipProduct, 0), eq(storeProduct.isHot, 1));
      const [aggregate] = await tx.select({ count: sql<string>`count(*)::text` }).from(storeProduct).where(eligible);
      const count = Number(aggregate?.count);
      if (!Number.isSafeInteger(count) || count < 0 || count > MAX_ID) throw new ValidateException("推荐商品数量无效");
      const rows = await tx.select({ id: storeProduct.id, title: storeProduct.storeName, price: storeProduct.price,
        image: storeProduct.image, type: storeProduct.type, relationId: storeProduct.relationId,
        activity: storeProduct.activity, is_presale_product: storeProduct.isPresaleProduct,
        brandId: storeProduct.brandId, storeLabelId: sql<string | null>`left(${storeProduct.storeLabelId}, ${WALLET_BADGE_LABEL_CSV_MAX + 1})` })
        .from(storeProduct).where(eligible).orderBy(desc(storeProduct.sort), desc(storeProduct.id))
        .limit(paging.limit).offset((paging.page - 1) * paging.limit);
      const resolved = await new RecommendationNavigationService({ db: tx }, { strictOwners: true }).decorate(rows);
      const references = await publicProductPictures(tx, rows.map(row => ({
        image: walletRecommendationPictureInput(row.image),
        type: row.type === 1 ? 0 : row.type,
        relationId: row.type === 1 ? 0 : row.relationId,
      })), 256);
      const badges = await resolveWalletPublicBadges(rows, walletBadgeLookup(tx));
      const list = rows.map((row, index) => ({
        id: row.id, title: walletRecommendationTitle(row.title), price: walletRecommendationPrice(row.price),
        recommendation_target: resolved[index].recommendation_target as RecommendationTarget,
        ...badges[index],
      }));
      return { count, list, references };
    });
    const previews = await renderProductPictures(this.env.APP_KEY, snapshot.references);
    return { version: 2 as const, ...paging, count: snapshot.count, list: snapshot.list.map((row, index) => ({
      ...row, ...walletRecommendationMedia(snapshot.references[index], previews[index] ?? ""),
    })) };
  }
}
