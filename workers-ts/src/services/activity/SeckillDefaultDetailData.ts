import { and, asc, desc, eq, inArray, or } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { storeActivity, storeSeckill } from '@/models/schema';
import { storeBrand, storeProductLabel, storeProductEnsure } from '@/models/schema/product_relations';
import { storeProduct } from '@/models/schema/product';
import { NotFoundException, ValidateException } from '@/utils/errors';
import { publicOrdinaryProductIdentitySql } from '@/services/product/OrdinaryProductReadData';
import { readDetailDescription, renderDetailDescription } from '@/services/product/ProductDetailDesignData';
import { readProductDetailDesignSnapshot, publicProductDetailDesign } from '@/services/content/ProductDetailDesignReadService';
import { parseCanonicalAttachmentId } from '@/services/system/AttachmentService';
import { integralDetailSpecs } from './IntegralProductDetailData';
import { publicProductPictures, renderProductPictures } from './ProductAssetPolicy';
import { readSeckillDefaultAttributeSources, projectSeckillDefaultAttributeSources } from './SeckillDefaultAttributes';
import { readSeckillDefaultBoughtQuantity } from './SeckillDefaultBoughtQuantity';
import { readSeckillDefaultCollection } from './SeckillDefaultCollection';
import { readSeckillDefaultDisplaySchedule } from './SeckillDefaultDisplaySchedule';
import { readSeckillDefaultDeliveryType, type SeckillDeliveryConfigObservation } from './SeckillDefaultDeliveryType';
import { readSeckillDefaultRecommendedReplies, renderSeckillDefaultRecommendedReplies, type SeckillRecommendedReplyConfig } from './SeckillDefaultRecommendedReplies';
import { readSeckillDefaultVipPriceEnabled, projectSeckillDefaultVipPrice, type SeckillDefaultVipConfigObservation, type SeckillDefaultVipRightObservation } from './SeckillDefaultVipPrice';
import { renderSeckillDefaultSmallImages, type SeckillDefaultThumbnailConfigObservation, type SeckillDefaultThumbnailEntry } from './SeckillDefaultVipThumbnail';
import { projectSeckillDefaultConfig, type SeckillDefaultConfigFrame } from './SeckillDefaultConfigProjection';

type Activity = typeof storeSeckill.$inferSelect;
type Parent = Pick<typeof storeActivity.$inferSelect, 'id' | 'startDay' | 'endDay' | 'timeId'>;
const LIMIT = 500;
const positiveId = (id: number) => Number.isSafeInteger(id) && id > 0 && id <= 2_147_483_647;
const activityDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit',
  day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
function legacyAddTime(value: number): string {
  if (!Number.isSafeInteger(value) || value < -2_147_483_648 || value > 2_147_483_647) {
    throw new ValidateException('秒杀活动时间无效');
  }
  if (value === 0) return '';
  const parts = Object.fromEntries(activityDate.formatToParts(new Date(value * 1000)).map(({type,value}) => [type,value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
}

/** Model getters are comma lists, not arbitrary JSON or normalized Sets. For
 * catalog reads, refuse non-canonical references rather than doing PHP's weak
 * integer casts on unverified persisted owner/identity data. */
function references(raw: string | null) {
  if (!raw || raw === '0') return { display: [] as string[], ids: [] as number[] };
  if (raw.length > 6000) throw new ValidateException('秒杀详情引用超过完整读取容量');
  const display = raw.split(',');
  if (display.length > LIMIT || display.some(value => !/^[1-9]\d{0,9}$/.test(value) || !positiveId(Number(value)))) {
    throw new ValidateException('秒杀详情目录引用无效');
  }
  return { display, ids: [...new Set(display.map(Number))] };
}

/** PHP timeId getter filters PHP-empty string members without reindexing.
 * Preserve the JSON array/object distinction for the supported ID domain. */
function timeIds(raw: string | null): number[] | Record<string, number> {
  if (!raw || raw === '0') return [];
  if (raw.length > 1024) throw new ValidateException('秒杀展示时段超过完整读取容量');
  const entries: [string, number][] = [];
  const parts = raw.split(',');
  if (parts.length > 64) throw new ValidateException('秒杀展示时段超过完整读取容量');
  parts.forEach((value, index) => {
    if (value === '' || value === '0') return;
    if (!/^[1-9]\d{0,9}$/.test(value) || !positiveId(Number(value))) throw new ValidateException('秒杀展示时段无效');
    entries.push([String(index), Number(value)]);
  });
  return entries.every(([index], i) => index === String(i)) ? entries.map(([, id]) => id) : Object.fromEntries(entries);
}

function displayStock(quota: number, quotaShow: number) {
  if (![quota, quotaShow].every(Number.isSafeInteger)) throw new ValidateException('秒杀展示库存无效');
  if (quota <= 0) return { stock: 0, percent: 100 };
  if (quotaShow <= 0) throw new ValidateException('秒杀展示库存分母无效');
  // Same expression and single decimal for ordinary valid values. Exact PHP
  // floating tie/wire behavior remains an acceptance item, not a purchase gate.
  return { stock: quota, percent: Number(((quotaShow - quota) / quotaShow * 100).toFixed(1)) };
}

/** PHP associative array values are JSON lists only when the insertion-order
 * keys are exactly 0..N-1; empty is []. This preserves that shape. Object key
 * enumeration/order and all PHP integer coercions still need wire acceptance. */
function skuContainer<T>(entries: readonly (readonly [string, T])[]): T[] | Record<string, T> {
  return entries.every(([key], index) => key === String(index))
    ? entries.map(([, value]) => value) : Object.fromEntries(entries);
}

/** Data candidate, never an authorization decision or complete legacy wire.
 * Caller supplies the activity/parent from the SAME established read-only RR
 * snapshot and trusted rechecked UID. No transaction is started or ended here.
 * Delivery/reviewer/VIP config source admission, raw request filter, complete PHP thumbnail,
 * QR/visit writes and six top-level config fields are not yet in production.
 * Do not use this partial object as the complete default response. */
export async function readSeckillDefaultDetailData(tx: DbClient, input: {
  activity: Activity; parent: Parent | null; uid: number; now: Date; requestTimeId?: number;
  deliveryConfig?: SeckillDeliveryConfigObservation;
  replyConfig?: SeckillRecommendedReplyConfig;
  vip?: { config?: SeckillDefaultVipConfigObservation; right?: SeckillDefaultVipRightObservation };
  /** Seven-key raw/presence frame from the independently admitted batch
   * config source. Not a substitute for any independent single read. */
  configFrame?: SeckillDefaultConfigFrame;
}) {
  const { activity, parent, uid, now, requestTimeId = 0 } = input;
  if (!positiveId(activity.id) || !positiveId(activity.productId) || !Number.isSafeInteger(uid) || uid < 0 || uid > 2_147_483_647 ||
      (parent !== null && parent.id !== activity.activityId) || (parent !== null && !positiveId(parent.id))) {
    throw new ValidateException('秒杀详情读取参数无效');
  }
  if (activity.isShow !== 1 || activity.isDel !== 0 || activity.status !== 1) throw new NotFoundException('秒杀商品不存在');
  const configProjection = input.configFrame === undefined ? undefined : projectSeckillDefaultConfig(input.configFrame);
  const [base] = await tx.select({ id: storeProduct.id, type: storeProduct.type, relationId: storeProduct.relationId,
    brandId: storeProduct.brandId, sales: storeProduct.sales, ficti: storeProduct.ficti, isVip: storeProduct.isVip })
    .from(storeProduct).where(and(eq(storeProduct.id, activity.productId), publicOrdinaryProductIdentitySql(),
      eq(storeProduct.isVipProduct, 0), eq(storeProduct.isPresaleProduct, 0))).limit(1);
  if (!base || base.id !== activity.productId || base.type !== activity.type || base.relationId !== activity.relationId) {
    throw new NotFoundException('活动原商品不存在或归属异常');
  }
  const labels = references(activity.storeLabelId), ensures = references(activity.ensureId);
  const parentTimeIds = parent ? timeIds(parent.timeId) : [];
  const deliveryType = input.deliveryConfig === undefined ? undefined : await readSeckillDefaultDeliveryType(tx, {
    type: activity.type, relationId: activity.relationId, rawDeliveryType: activity.deliveryType, config: input.deliveryConfig,
  });
  const catalogOwner = base.type === 2 ? { type: 2, relationId: base.relationId } : { type: 0, relationId: 0 };
  const [brandRows, labelRows, userCollect, buy_num, attributeSources, designSnapshot, displaySchedule, vipEnabled] = await Promise.all([
    positiveId(base.brandId) ? tx.select({ name: storeBrand.brandName }).from(storeBrand)
      .where(and(eq(storeBrand.id, base.brandId), eq(storeBrand.isShow, 1), eq(storeBrand.isDel, 0))).limit(1) : [],
    labels.ids.length ? tx.select({ id: storeProductLabel.id, label_name: storeProductLabel.labelName, style_type: storeProductLabel.styleType,
      color: storeProductLabel.color, bg_color: storeProductLabel.bgColor, border_color: storeProductLabel.borderColor, icon: storeProductLabel.icon,
      ownerType: storeProductLabel.type, ownerId: storeProductLabel.relationId }).from(storeProductLabel)
      .where(and(inArray(storeProductLabel.id, labels.ids), eq(storeProductLabel.status, 1), eq(storeProductLabel.isShow, 1),
        or(and(eq(storeProductLabel.type, 0), eq(storeProductLabel.relationId, 0)), base.type === 2
          ? and(eq(storeProductLabel.type, 2), eq(storeProductLabel.relationId, base.relationId)) : undefined)))
      .orderBy(desc(storeProductLabel.sort), asc(storeProductLabel.id)).limit(LIMIT + 1) : [],
    // PHP performs this actual lookup even for uid=0; activity ID is NOT the relation ID.
    readSeckillDefaultCollection(tx, { uid, baseProductId: base.id }),
    readSeckillDefaultBoughtQuantity(tx, { activityId: activity.id, uid }),
    readSeckillDefaultAttributeSources(tx, { activityId: activity.id, baseProductId: base.id, maxRows: LIMIT }),
    readProductDetailDesignSnapshot(tx),
    readSeckillDefaultDisplaySchedule(tx, { status: activity.status, requestTimeId, parentTimeIds: Object.values(parentTimeIds), now }),
    base.isVip === 0 || input.vip !== undefined
      ? readSeckillDefaultVipPriceEnabled(tx, { baseIsVip: base.isVip, ...input.vip }) : undefined,
  ]);
  // Use the existing admitted DIY reader, but not the general personalized
  // review list or generic ensure lookup. PHP's recommendation/cache is
  // product-bound and independent of the current visitor. No duplicate query.
  const product_detail_design = publicProductDetailDesign(designSnapshot);
  let gallery: unknown;
  try { gallery = activity.images ? JSON.parse(activity.images) : []; }
  catch { throw new ValidateException('活动图片JSON损坏'); }
  if (!Array.isArray(gallery) || gallery.length > 20 || gallery.some(value => typeof value !== 'string')) {
    throw new ValidateException('活动图片超过完整读取容量');
  }
  const [description, designPictures, recommended] = await Promise.all([
    readDetailDescription(tx, activity.id, 1, base),
    publicProductPictures(tx, [activity.image, ...gallery as string[]].map(image => ({ ...catalogOwner, image }))),
    readSeckillDefaultRecommendedReplies(tx, { baseProductId: base.id, enabled: product_detail_design.value.showReply === 1,
      replyNum: product_detail_design.value.replyNum, now, config: input.replyConfig }),
  ]);
  const design = { product_detail_design, description, image: designPictures[0], images: designPictures.slice(1), recommended };
  if (labelRows.length > LIMIT) throw new ValidateException('秒杀标签超过完整读取容量');
  const ensureRows = ensures.ids.length && design.product_detail_design.value.showService.includes(2)
    ? await tx.select({ id: storeProductEnsure.id, name: storeProductEnsure.name, image: storeProductEnsure.image, desc: storeProductEnsure.desc,
        ownerType: storeProductEnsure.type, ownerId: storeProductEnsure.relationId }).from(storeProductEnsure)
      .where(and(inArray(storeProductEnsure.id, ensures.ids), eq(storeProductEnsure.status, 1),
        or(and(eq(storeProductEnsure.type, 0), eq(storeProductEnsure.relationId, 0)), base.type === 2
          ? and(eq(storeProductEnsure.type, 2), eq(storeProductEnsure.relationId, base.relationId)) : undefined))).limit(LIMIT + 1) : [];
  if (ensureRows.length > LIMIT) throw new ValidateException('秒杀保障超过完整读取容量');
  const { dimensions, valueEntries } = projectSeckillDefaultAttributeSources(attributeSources);
  const media = await publicProductPictures(tx, [...labelRows.map(row => ({ type: row.ownerType, relationId: row.ownerId, image: row.icon })),
    ...ensureRows.map(row => ({ type: row.ownerType, relationId: row.ownerId, image: row.image })),
    ...valueEntries.map(({ source }) => ({ ...catalogOwner, image: source.image }))]);
  let cursor = 0;
  const store_label = labelRows.map(({ id, label_name, style_type, color, bg_color, border_color }) =>
    ({ id, label_name, style_type, color, bg_color, border_color, icon: media[cursor++] }));
  const ensure = ensureRows.map(({ id, name, desc }) => ({ id, name, desc, image: media[cursor++] }));
  const productAttr = dimensions.map(({ source, attrValues, attrValue }) => ({ id: source.id, product_id: source.productId,
    attr_name: source.attrName, attr_values: attrValues, type: source.type, attr_value: attrValue }));
  // No accounting, settlement, barcodes, redemption/codes, retirement audit
  // data or opaque raw DB row crosses even this candidate display boundary.
  const productValueEntries = valueEntries.map(({ suk, source, productStock, productPrice }) => [suk, {
    id: source.id, product_id: source.productId, product_type: source.productType, suk, unique: source.unique,
    stock: source.stock, sum_stock: source.sumStock, sales: source.sales, price: source.price, ot_price: source.otPrice,
    integral: source.integral, weight: source.weight, volume: source.volume, image: media[cursor++],
    type: source.type, quota: source.quota, quota_show: source.quotaShow, product_stock: productStock, product_price: productPrice,
    // Missing conditional observation remains visibly incomplete; when
    // admitted, actual source right and persisted decimal determine display.
    ...(vipEnabled === undefined ? {} : { vip_price: projectSeckillDefaultVipPrice(vipEnabled, source.vipPrice) }),
  }] as const);
  const storeInfo = {
    id: activity.id, activity_id: activity.activityId, type: activity.type, relation_id: activity.relationId,
    product_id: activity.productId, product_type: activity.productType, store_name: activity.storeName,
    title: activity.storeName, info: activity.info, price: activity.price, ot_price: activity.otPrice, sales: activity.sales,
    unit_name: activity.unitName, quota: activity.quota, quota_show: activity.quotaShow, num: activity.num, once_num: activity.onceNum,
    give_integral: activity.giveIntegral, postage: activity.postage, is_postage: activity.isPostage,
    weight: activity.weight, volume: activity.volume, freight: activity.freight, is_support_refund: activity.isSupportRefund,
    is_hot: activity.isHot, temp_id: activity.tempId, is_show: activity.isShow, is_del: activity.isDel,
    sort: activity.sort, add_time: legacyAddTime(activity.addTime),
    ...displayStock(activity.quota, activity.quotaShow),
    activity: parent ? { id: parent.id, start_day: parent.startDay, end_day: parent.endDay, time_id: parentTimeIds } : [],
    time_id: timeIds(activity.timeId), brand_name: brandRows[0]?.name ?? '', total: base.sales + base.ficti,
    ...displaySchedule,
    ...(deliveryType === undefined ? {} : { delivery_type: deliveryType }),
    store_label_id: labels.display, store_label, ensure_id: ensures.display, ensure,
    // Explicit activity IDs above; no base/other relation fallback. The existing
    // sanitized design representation is reused but does not prove raw PHP wire.
    specs: design.product_detail_design.value.showService.includes(3) ? [] : integralDetailSpecs(activity.specs, []),
    userCollect, userLike: 0, uid,
    image: design.image, image_base: design.image, images: design.images, description: design.description,
  };
  return { buy_num, storeInfo, productAttr, productValueEntries, design, configProjection,
    skuSourceQuestions: valueEntries.map(({ source }) => source.image.includes('?')) };
}

type ThumbnailBranch = {
  config: SeckillDefaultThumbnailConfigObservation;
  /** PHP cover first passes set_file_url; its pre-thumb literal question
   * flag needs a separate actual source observation, not the signed URI. */
  coverSourceHasQuestion?: boolean;
  /** Only references for which the actual legacy-provider unchanged
   * outcome was admitted. No raw request list or arbitrary provider result. */
  legacyUnchangedReferences?: readonly string[];
};
function thumbnailEntry(reference: string, sourceHasQuestion: boolean | undefined, branch: ThumbnailBranch): SeckillDefaultThumbnailEntry {
  return { reference, sourceHasQuestion, provider: parseCanonicalAttachmentId(reference) !== null ? 'target-r2'
    : branch.legacyUnchangedReferences?.includes(reference) ? 'legacy-unchanged' : undefined };
}

/** Render only admitted references after the read transaction has completed.
 * Exact buy_num stays signed-int64 text internally; only a dedicated numeric
 * wire encoder may publish it. No QR, visit or synthetic config values. */
export async function renderSeckillDefaultDetailData(appKey: string | undefined, candidate: Awaited<ReturnType<typeof readSeckillDefaultDetailData>>,
  thumbnail?: ThumbnailBranch) {
  const { storeInfo, productAttr, productValueEntries } = candidate;
  const [description, designMedia, recommended] = await Promise.all([
    renderDetailDescription(appKey, candidate.design.description),
    renderProductPictures(appKey, [candidate.design.image, ...candidate.design.images]),
    renderSeckillDefaultRecommendedReplies(appKey, candidate.design.recommended),
  ]);
  const design = { product_detail_design: candidate.design.product_detail_design, description, image: designMedia[0], images: designMedia.slice(1) };
  const media = await renderProductPictures(appKey, [...storeInfo.store_label.map(row => row.icon), ...storeInfo.ensure.map(row => row.image),
    ...productValueEntries.map(([, row]) => row.image)]);
  // Labels and ensures precede SKU images in the media batch.
  const labels = storeInfo.store_label.map((row, i) => ({ ...row, icon: media[i] }));
  const ensures = storeInfo.ensure.map((row, i) => ({ ...row, image: media[labels.length + i] }));
  let thumb: string[] | undefined;
  if (thumbnail !== undefined) {
    const replySlots = candidate.design.recommended.reply.flatMap((row, i) => row.pics.map((ref, j) =>
      thumbnailEntry(ref, candidate.design.recommended.pictureSourceQuestions[i][j], thumbnail)));
    thumb = await renderSeckillDefaultSmallImages(appKey, [
      thumbnailEntry(candidate.design.image, thumbnail.coverSourceHasQuestion, thumbnail),
      ...productValueEntries.map(([, row], i) => thumbnailEntry(row.image, candidate.skuSourceQuestions[i], thumbnail)),
      ...replySlots,
    ], thumbnail.config);
    let i = 1 + productValueEntries.length;
    for (const row of recommended.reply) row.pics = row.pics.map(() => thumb![i++]);
  }
  const productValue = skuContainer(productValueEntries.map(([key, row], i) => [key, { ...row,
    image: media[labels.length + ensures.length + i], ...(thumb === undefined ? {} : { small_image: thumb[i+1] }) }] as const));
  return { buy_num: candidate.buy_num, storeInfo: { ...storeInfo, store_label: labels, ensure: ensures,
    image: design.image, image_base: design.image, images: design.images, description: design.description,
    ...(thumb === undefined ? {} : { small_image: thumb[0] }) },
    ...recommended, productAttr, productValue, ...(candidate.configProjection?.topFields ?? {}), design };
}
