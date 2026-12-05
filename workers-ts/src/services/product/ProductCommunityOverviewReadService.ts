import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { Env } from "@/env";
import { withTx, type Container, type DbClient } from "@/lib/di";
import { community, communityRelevance, storeProduct, systemAttachment } from "@/models/schema";
import { publicProductPictures, renderProductPictures } from "@/services/activity/ProductAssetPolicy";
import { themeDeadlines } from "@/services/content/ThemeReadService";
import { NotFoundException, ValidateException } from "@/utils/errors";
import { publicOrdinaryProductIdentitySql } from "./OrdinaryProductReadData";
import { walletRecommendationMedia, walletRecommendationPictureInput } from "./WalletRecommendationsReadService";
import { communityOverviewAssetId, communityOverviewTitle, communityOverviewUserAssetAllowed, communityPublicId,
  productCommunityOverviewRequest, renderCommunityOverviewPairs } from "./ProductCommunityOverviewData";

function pictureInput(value: string, maximum: 255 | 256) {
  if ([...value].length > maximum) return "";
  const source = walletRecommendationPictureInput(value);
  return source.startsWith("/api/assets/") && communityOverviewAssetId(source) === null ? "" : source;
}

/** Uses the same current published UGC author/attachment authority as the
 * v1 detail preview, but only the strict public image subset of the new DTO. */
async function userPictures(tx: DbClient, rows: readonly { source: string; uid: number }[]) {
  const refs = rows.map(row => communityPublicId(row.uid) ? row.source : "");
  const ids = [...new Set(refs.map(communityOverviewAssetId).filter((id): id is number => id !== null))];
  const assets = ids.length ? await tx.select({ id: systemAttachment.attId, type: systemAttachment.type,
    relationId: systemAttachment.relationId, module: systemAttachment.moduleType, file: systemAttachment.fileType,
    imageType: systemAttachment.imageType, name: systemAttachment.name, dir: systemAttachment.attDir, mime: systemAttachment.attType })
    .from(systemAttachment).where(inArray(systemAttachment.attId, ids)) : [];
  const byId = new Map(assets.map(asset => [asset.id, asset]));
  return refs.map((source, index) => {
    const id = communityOverviewAssetId(source);
    return id === null || communityOverviewUserAssetAllowed(source, rows[index].uid, byId.get(id)) ? source : "";
  });
}

/** Explicit anonymous product-specific presentation. Existing community
 * scope and stable relation ordering remain authoritative; newly exposed
 * header media/text requires independent public parent/nonVIP admission. */
export class ProductCommunityOverviewReadService {
  constructor(private readonly container: Container, private readonly env: Env) {}

  async read(rawId: unknown, query: URLSearchParams) {
    const paging = productCommunityOverviewRequest(rawId, query), productId = paging.product_id;
    const snapshot = await withTx(this.container, async tx => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      await themeDeadlines(tx);
      const identity = and(eq(storeProduct.id, productId), publicOrdinaryProductIdentitySql());
      const [visible] = await tx.select({ id: storeProduct.id }).from(storeProduct).where(identity).limit(1);
      if (!visible) throw new NotFoundException("商品不存在或已下架");
      // Do not even select header metadata for a VIP/child product that is
      // otherwise admitted by the existing relation identity. No guessed parent.
      const [header] = await tx.select({ id: storeProduct.id, title: storeProduct.storeName, image: storeProduct.image,
        type: storeProduct.type, relationId: storeProduct.relationId }).from(storeProduct)
        .where(and(identity, eq(storeProduct.pid, 0), eq(storeProduct.isVipProduct, 0))).limit(1);
      const headerTitle = header ? communityOverviewTitle(header.title, 256) : "";
      const product = header && headerTitle ? { id: header.id, title: headerTitle } : null;
      // Exact v1 persisted relation/visibility/current owner scope. EXISTS
      // deduplicates repeated relation rows; no fallback to the global feed.
      const relation = sql`EXISTS(SELECT 1 FROM ${communityRelevance} cr WHERE cr.left_id=${community.id} AND cr.right_id=${productId} AND cr.type='community_product')`;
      const eligible = and(eq(community.status, 1), eq(community.isVerify, 1), eq(community.isDel, 0), inArray(community.contentType, [1, 2]), relation,
        sql`((${community.type}=0 AND ${community.relationId}=0) OR (${community.type}=1 AND EXISTS(SELECT 1 FROM system_store cs WHERE cs.id=${community.relationId} AND cs.is_show=1 AND cs.is_del=0 AND cs.is_store=1)) OR (${community.type}=2 AND EXISTS(SELECT 1 FROM "user" cu WHERE cu.uid=${community.relationId} AND cu.status=1 AND cu.is_del=0)))`);
      const [aggregate] = await tx.select({ count: sql<string>`COUNT(*)::text` }).from(community).where(eligible);
      const count = Number(aggregate?.count);
      if (count !== 0 && !communityPublicId(count)) throw new ValidateException("商品晒单数量无效");
      const rows = await tx.select({ id: community.id, title: community.title, image: community.image,
        content_type: community.contentType, ownerType: community.type, ownerId: community.relationId })
        .from(community).where(eligible).orderBy(desc(community.star), desc(community.addTime), desc(community.id))
        .limit(paging.limit).offset((paging.page - 1) * paging.limit);
      const list = rows.map(row => {
        if (!communityPublicId(row.id) || (row.content_type !== 1 && row.content_type !== 2)) throw new ValidateException("商品晒单数据无效");
        return { id: row.id, title: communityOverviewTitle(row.title, 255), content_type: row.content_type };
      });
      const sources = rows.map(row => pictureInput(row.image, 255));
      // One 11-slot catalogue batch, and one <=10 distinct UGC attachment
      // batch. Ownership and every list/header field belong to this snapshot.
      const platform = await publicProductPictures(tx, [
        { image: product && header ? pictureInput(header.image, 256) : "", type: header?.type === 2 ? 2 : 0,
          relationId: header?.type === 2 ? header.relationId : 0 },
        ...rows.map((row, index) => ({ image: row.ownerType === 2 ? "" : sources[index], type: 0, relationId: 0 })),
      ], 256);
      const users = await userPictures(tx, rows.map((row, index) => ({ source: row.ownerType === 2 ? sources[index] : "", uid: row.ownerId })));
      return { count, product, list, references: [platform[0], ...rows.map((row, index) => row.ownerType === 2 ? users[index] : platform[index + 1])] };
    });
    // Sign only checked canonical references after the read-only transaction;
    // expose neither a bare asset capability nor an unmatched image half.
    const pairs = await renderCommunityOverviewPairs(snapshot.references,
      refs => renderProductPictures(this.env.APP_KEY, refs), walletRecommendationMedia);
    return { version: 2 as const, ...paging, product: snapshot.product ? { ...snapshot.product, ...pairs[0] } : null,
      list: snapshot.list.map((row, index) => ({ ...row, ...pairs[index + 1] })), count: snapshot.count };
  }
}
