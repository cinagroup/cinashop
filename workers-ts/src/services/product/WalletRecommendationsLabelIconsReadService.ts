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

import { BRAND_RELATION, LABEL_RELATION, WALLET_BADGE_LABEL_CSV_MAX } from "./WalletPublicBadgeData";
import { collectWalletLabelIconPictures, renderWalletLabelIconPairs, resolveWalletPublicLabelIcons, walletLabelIconDto,
  type WalletLabelIconLookup } from "./WalletPublicLabelIconData";

const MAX_ID = 2_147_483_647;
/** Bounded lookup of only each page row's own requested relation keys.
 * Grouped bool_and treats duplicate active links as one and conflicting
 * active/inactive records as unavailable; no arbitrary duplicate choice. */
function walletLabelIconLookup(tx: DbClient): WalletLabelIconLookup {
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
        status: storeProductLabel.status, isShow: storeProductLabel.isShow, icon: storeProductLabel.icon }).from(storeProductLabel).where(and(
          inArray(storeProductLabel.id, [...ids]), eq(storeProductLabel.status, 1), eq(storeProductLabel.isShow, 1),
          inArray(storeProductLabel.styleType, [1, 2]), or(platform, own),
        )).limit(ids.length);
    },
  };
}

/** Explicit version 3: same counted guest page and independently admitted
 * brand/text badges, plus actual persisted style2 media. The label owner
 * authorizes icons in the same snapshot; sign only after it exits.
 * Original version 1 and 2 services/DTOs stay byte-identical. */
export class WalletRecommendationsLabelIconsReadService {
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
      const badges = await resolveWalletPublicLabelIcons(rows, walletLabelIconLookup(tx));
      const iconPictures = collectWalletLabelIconPictures(badges, walletRecommendationPictureInput);
      const productPictures = rows.map(row => ({
        image: walletRecommendationPictureInput(row.image),
        type: row.type === 1 ? 0 : row.type,
        relationId: row.type === 1 ? 0 : row.relationId,
      }));
      const pictures = [
        ...productPictures, ...iconPictures.map(({ image, type, relationId }) => ({ image, type, relationId })),
      ];
      if (pictures.length > 1010) throw new ValidateException("推荐商品图片超过容量");
      const combined = await publicProductPictures(tx, pictures, 256);
      if (combined.length !== productPictures.length + iconPictures.length) throw new ValidateException("推荐商品图片身份无效");
      const references = combined.slice(0, productPictures.length);
      const iconReferences = iconPictures.map((row, index) => ({ labelId: row.labelId, source: combined[productPictures.length + index] }));
      const list = rows.map((row, index) => ({
        id: row.id, title: walletRecommendationTitle(row.title), price: walletRecommendationPrice(row.price),
        recommendation_target: resolved[index].recommendation_target as RecommendationTarget,
        ...badges[index],
      }));
      return { count, list, references, iconReferences };
    });
    const previews = await renderProductPictures(this.env.APP_KEY, snapshot.references);
    const iconPairs = await renderWalletLabelIconPairs(snapshot.iconReferences,
      refs => renderProductPictures(this.env.APP_KEY, refs), walletRecommendationMedia);
    return { version: 3 as const, ...paging, count: snapshot.count, list: snapshot.list.map(({ labels, ...row }, index) => ({
      ...row, labels: labels.map(label => walletLabelIconDto(label, iconPairs)),
      ...walletRecommendationMedia(snapshot.references[index], previews[index] ?? ""),
    })) };
  }
}
