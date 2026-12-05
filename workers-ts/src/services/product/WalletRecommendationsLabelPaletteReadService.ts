import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import type { Env } from "@/env";
import { withTx, type Container, type DbClient } from "@/lib/di";
import { storeBrand, storeProduct, storeProductLabel, storeProductRelation, storePromotions, storePromotionsAuxiliary } from "@/models/schema";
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
import { collectWalletLabelIconPictures, renderWalletLabelIconPairs } from "./WalletPublicLabelIconData";
import { resolveWalletPublicLabelPalettes, walletLabelPaletteDto, type WalletLabelPaletteLookup } from "./WalletPublicLabelPaletteData";

import { collectWalletActivityFrames, renderWalletActivityFramePairs, walletActivityFrameDto, walletFrameScope,
  WALLET_FRAME_ACTIVE_LIMIT, WALLET_FRAME_SCOPE_LIMIT, type WalletFrameTarget, type WalletFrameWinnerRow } from "./WalletPublicActivityFrameData";

const MAX_ID = 2_147_483_647;
/** Bounded lookup of only each page row's own requested relation keys.
 * Grouped bool_and treats duplicate active links as one and conflicting
 * active/inactive records as unavailable; no arbitrary duplicate choice. */
function walletLabelPaletteLookup(tx: DbClient): WalletLabelPaletteLookup {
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
        status: storeProductLabel.status, isShow: storeProductLabel.isShow, icon: storeProductLabel.icon,
        color: storeProductLabel.color, bgColor: storeProductLabel.bgColor, borderColor: storeProductLabel.borderColor }).from(storeProductLabel).where(and(
          inArray(storeProductLabel.id, [...ids]), eq(storeProductLabel.status, 1), eq(storeProductLabel.isShow, 1),
          inArray(storeProductLabel.styleType, [1, 2]), or(platform, own),
        )).limit(ids.length);
    },
  };
}

/** Select the actual legacy type5 winner first. A stricter current scope
 * proof gates THAT identity only, never changes winner precedence. All
 * group checks remain in SQL on the selected page and frame IDs; the
 * Worker receives at most ten rows, not entire auxiliary catalogues. */
async function walletActivityFrameWinners(tx: DbClient, rows: readonly WalletFrameTarget[], now: number) {
  if (!rows.length) return [];
  if (rows.length > 10) throw new ValidateException("推荐商品边框数量无效");
  const ids = (values: readonly number[]) => sql`ARRAY[${sql.join(values.map(id => sql`${id}::integer`), sql`, `)}]::integer[]`;
  const targets = sql.join(rows.map(row => {
    const scope = walletFrameScope(row);
    return sql`(${row.id}::integer,${row.type}::integer,${row.relationId}::integer,
      ${ids(scope.brandIds)},${scope.completeBrandPath}::boolean,${ids(scope.labelIds)})`;
  }), sql`, `);
  return tx.execute<WalletFrameWinnerRow>(sql`
    WITH targets(product_id, owner_type, owner_id, brand_ids, complete_brand_path, label_ids) AS (VALUES ${targets}),
    active_frames AS (
      SELECT f.id,f.name,f.image,f.start_time,f.stop_time,f.update_time,f.product_partake_type AS scope
      FROM ${storePromotions} f
      WHERE f.pid=0 AND f.type=1 AND f.store_id=0 AND f.promotions_type=5
        AND f.status=1 AND f.is_del=0 AND f.start_time<=${now} AND f.stop_time>=${now}
      ORDER BY f.update_time DESC,f.id DESC LIMIT ${WALLET_FRAME_ACTIVE_LIMIT + 1}
    ),
    legacy_winners AS (
      SELECT DISTINCT ON (t.product_id) t.*,f.id AS frame_id,f.name,f.image,f.start_time,f.stop_time,f.update_time,f.scope
      FROM targets t JOIN active_frames f ON TRUE
      WHERE (SELECT COUNT(*) FROM active_frames)<=${WALLET_FRAME_ACTIVE_LIMIT} AND (
        f.scope=1
        OR (f.scope=2 AND EXISTS (
          SELECT 1 FROM ${storePromotionsAuxiliary} a
          WHERE a.promotions_id=f.id AND a.type=1 AND a.product_partake_type=f.scope AND a.product_id=t.product_id
        ))
        OR (f.scope=3 AND NOT EXISTS (
          SELECT 1 FROM ${storePromotionsAuxiliary} a
          WHERE a.promotions_id=f.id AND a.type=1 AND a.product_partake_type=f.scope AND a.product_id=t.product_id AND a.is_all=1
        ))
        OR (f.scope=4 AND EXISTS (
          SELECT 1 FROM ${storePromotionsAuxiliary} a JOIN ${storeProductRelation} r
            ON r.product_id=t.product_id AND r.type=2 AND r.relation_id=a.brand_id
          WHERE a.promotions_id=f.id AND a.type=1 AND a.product_partake_type=f.scope AND a.brand_id>0
        ))
        OR (f.scope=5 AND EXISTS (
          SELECT 1 FROM ${storePromotionsAuxiliary} a JOIN ${storeProductRelation} r
            ON r.product_id=t.product_id AND r.type=3 AND r.relation_id=a.store_label_id
          WHERE a.promotions_id=f.id AND a.type=1 AND a.product_partake_type=f.scope AND a.store_label_id>0
        ))
      )
      ORDER BY t.product_id,f.update_time DESC,f.id DESC
    ),
    winner_ids AS (SELECT DISTINCT frame_id,scope FROM legacy_winners),
    current_scope_rows AS (
      SELECT w.frame_id,w.scope,
        CASE WHEN w.scope IN (2,3) THEN a.product_id WHEN w.scope=4 THEN a.brand_id
          WHEN w.scope=5 THEN a.store_label_id ELSE 0 END AS scope_key,
        (a.is_all=1 AND a.coupon_id=0 AND a.limit_num=0 AND a.surplus_num=0 AND COALESCE(a."unique",'')=''
          AND ((w.scope IN (2,3) AND a.product_id>0 AND a.brand_id=0 AND a.store_label_id=0)
            OR (w.scope=4 AND a.brand_id>0 AND a.product_id=0 AND a.store_label_id=0)
            OR (w.scope=5 AND a.store_label_id>0 AND a.product_id=0 AND a.brand_id=0))) AS valid
      FROM winner_ids w JOIN ${storePromotionsAuxiliary} a
        ON a.promotions_id=w.frame_id AND a.type=1 AND a.product_partake_type=w.scope
    ),
    scope_groups AS (
      SELECT frame_id,scope,scope_key,bool_and(valid) AS valid FROM current_scope_rows
      GROUP BY frame_id,scope,scope_key
    ),
    scope_summary AS (
      SELECT frame_id,COUNT(*) AS key_count,bool_and(valid) AS valid FROM scope_groups GROUP BY frame_id
    )
    SELECT w.product_id,w.frame_id,w.name,w.image,w.start_time,w.stop_time,w.update_time,w.scope,
      CASE WHEN w.scope=1 THEN s.frame_id IS NULL
        WHEN w.scope IN (2,3,4,5) THEN COALESCE(s.key_count BETWEEN 1 AND ${WALLET_FRAME_SCOPE_LIMIT} AND s.valid,false) AND (
          (w.scope=2 AND EXISTS (
            SELECT 1 FROM scope_groups g WHERE g.frame_id=w.frame_id AND g.scope_key=w.product_id AND g.valid
          ))
          OR (w.scope=3 AND NOT EXISTS (
            SELECT 1 FROM scope_groups g WHERE g.frame_id=w.frame_id AND g.scope_key=w.product_id AND g.valid
          ))
          OR (w.scope=4 AND (
            NOT w.complete_brand_path OR NOT EXISTS (
              SELECT 1 FROM unnest(w.brand_ids) WITH ORDINALITY path(id,ordinality)
              LEFT JOIN ${storeBrand} b ON b.id=path.id
              WHERE b.id IS NULL OR b.store_id<>0 OR b.is_show<>1 OR b.is_del<>0
                OR b.pid<>CASE WHEN path.ordinality=1 THEN 0 ELSE w.brand_ids[(path.ordinality-1)::integer] END
            )
          ) AND EXISTS (
            SELECT 1 FROM scope_groups g JOIN ${storeProductRelation} r
              ON r.product_id=w.product_id AND r.type=2 AND r.relation_id=g.scope_key
            JOIN ${storeBrand} b ON b.id=g.scope_key AND b.store_id=0 AND b.is_show=1 AND b.is_del=0
            WHERE g.frame_id=w.frame_id AND g.valid AND g.scope_key=ANY(w.brand_ids)
            GROUP BY r.product_id,r.relation_id HAVING bool_and(r.status=1)
          ))
          OR (w.scope=5 AND EXISTS (
            SELECT 1 FROM scope_groups g JOIN ${storeProductRelation} r
              ON r.product_id=w.product_id AND r.type=3 AND r.relation_id=g.scope_key
            JOIN ${storeProductLabel} l ON l.id=g.scope_key AND l.status=1 AND l.is_show=1
              AND ((l.type=0 AND l.relation_id=0) OR (w.owner_type=2 AND w.owner_id>0 AND l.type=2 AND l.relation_id=w.owner_id))
            WHERE g.frame_id=w.frame_id AND g.valid AND g.scope_key=ANY(w.label_ids)
            GROUP BY r.product_id,r.relation_id HAVING bool_and(r.status=1)
          ))
        )
        ELSE false END AS scope_valid
    FROM legacy_winners w LEFT JOIN scope_summary s ON s.frame_id=w.frame_id ORDER BY w.product_id
  `);
}

/** Explicit version 5: add only validated opaque style1 text colors to
 * the same independently admitted counted public base, labels and frame.
 * No raw persisted CSS or prior version DTO/runtime changes. */
export class WalletRecommendationsLabelPaletteReadService {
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
        brandId: storeProduct.brandId, storeLabelId: sql<string | null>`left(${storeProduct.storeLabelId}, ${WALLET_BADGE_LABEL_CSV_MAX + 1})`,
        brandCom: storeProduct.brandCom })
        .from(storeProduct).where(eligible).orderBy(desc(storeProduct.sort), desc(storeProduct.id))
        .limit(paging.limit).offset((paging.page - 1) * paging.limit);
      const resolved = await new RecommendationNavigationService({ db: tx }, { strictOwners: true }).decorate(rows);
      const badges = await resolveWalletPublicLabelPalettes(rows, walletLabelPaletteLookup(tx));
      const iconPictures = collectWalletLabelIconPictures(badges, walletRecommendationPictureInput);
      const now = Math.floor(Date.now() / 1000);
      const frameWinners = await walletActivityFrameWinners(tx, rows, now);
      const activityFrames = collectWalletActivityFrames(rows.map(row => row.id), frameWinners, now, walletRecommendationPictureInput);
      const productPictures = rows.map(row => ({
        image: walletRecommendationPictureInput(row.image),
        type: row.type === 1 ? 0 : row.type,
        relationId: row.type === 1 ? 0 : row.relationId,
      }));
      const pictures = [
        ...productPictures, ...iconPictures.map(({ image, type, relationId }) => ({ image, type, relationId })),
        ...activityFrames.pictures.map(({ image, type, relationId }) => ({ image, type, relationId })),
      ];
      if (pictures.length > 1020) throw new ValidateException("推荐商品图片超过容量");
      const combined = await publicProductPictures(tx, pictures, 256);
      if (combined.length !== pictures.length) throw new ValidateException("推荐商品图片身份无效");
      const references = combined.slice(0, productPictures.length);
      const iconReferences = iconPictures.map((row, index) => ({ labelId: row.labelId, source: combined[productPictures.length + index] }));
      const frameReferences = activityFrames.pictures.map((row, index) => ({
        frameId: row.frameId, source: combined[productPictures.length + iconPictures.length + index],
      }));
      const list = rows.map((row, index) => ({
        id: row.id, title: walletRecommendationTitle(row.title), price: walletRecommendationPrice(row.price),
        recommendation_target: resolved[index].recommendation_target as RecommendationTarget,
        ...badges[index],
      }));
      return { count, list, references, iconReferences, frameReferences, frames: activityFrames.frames };
    });
    const previews = await renderProductPictures(this.env.APP_KEY, snapshot.references);
    const iconPairs = await renderWalletLabelIconPairs(snapshot.iconReferences,
      refs => renderProductPictures(this.env.APP_KEY, refs), walletRecommendationMedia);
    const framePairs = await renderWalletActivityFramePairs(snapshot.frameReferences,
      refs => renderProductPictures(this.env.APP_KEY, refs), walletRecommendationMedia);
    return { version: 5 as const, ...paging, count: snapshot.count, list: snapshot.list.map(({ labels, ...row }, index) => ({
      ...row, labels: labels.map(label => walletLabelPaletteDto(label, iconPairs)),
      ...walletRecommendationMedia(snapshot.references[index], previews[index] ?? ""),
      activity_frame: walletActivityFrameDto(snapshot.frames.get(row.id), framePairs),
    })) };
  }
}
