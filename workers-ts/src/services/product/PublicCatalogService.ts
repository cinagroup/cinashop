import {
  and,
  asc,
  desc,
  eq,
  exists,
  gt,
  gte,
  inArray,
  isNull,
  lt,
  lte,
  notExists,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import type { Env } from "@/env";
import { withTx,createContainerFromDb,type Container, type DbClient } from "@/lib/di";
import {
  storeBrand,
  storeCouponIssue,
  storeCouponProduct,
  storeProduct,
  storeProductCategory,
  storeProductLabel,
  storeProductRelation,
  storePromotions,
  storePromotionsAuxiliary,
  systemDise,
  systemGroup,
  systemGroupData,
  wechatUser,
} from "@/models/schema";
import { StoreProductService, type GoodsListParams } from "./StoreProductService";
import { NotFoundException, ServiceUnavailableException, ValidateException } from "@/utils/errors";
import { readProductDetailDesignSnapshot,publicProductDetailDesign } from '@/services/content/ProductDetailDesignReadService';
import { themeDeadlines } from '@/services/content/ThemeReadService';
import { UserCenterPublicReadService } from '@/services/content/UserCenterPublicReadService';
import { publicOrdinaryProductIdentitySql } from './OrdinaryProductReadData';
import { readDetailDescription,renderDetailDescription,readDetailPackages } from './ProductDetailDesignData';
import { publicProductPictures,renderProductPictures } from '@/services/activity/ProductAssetPolicy';
import { resolveProductLabelIcons } from './ProductLabelAssetPolicy';
import { isOperationalGroupName, operationalGroupPublicPictures, renderOperationalGroupPictures } from '@/services/content/OperationalGroupDataAssetPolicy';
import { readPresaleCatalogCoupons } from '@/services/activity/PresaleCatalogCoupons';
import { presaleProductVisibility, readPresaleCatalogAccount, validatePresaleCatalogUid, withPresaleCatalogSnapshot } from '@/services/activity/PresaleCatalogSnapshot';
import { decoratePublicProductActivities } from './PublicProductActivityData';
import { publicProductLabelIds, readPublicProductLabelMap } from './PublicProductLabelData';
import { parseLegacyDiyJson } from '@/services/content/V2PublicCompatibilityService';
import { renderDiyEditorialMedia } from '@/services/content/DiyEditorialMediaPolicy';

import { HomepageReadBudget } from './HomepageReadBudget';
import type { OrdinaryCatalogueScope } from './OrdinaryCatalogueInput';
import { readPcBaseRuntimeInTx, type PcBaseRuntimeSnapshot } from '@/services/pc/PcBaseRuntimeConfig';

/** A failed chunk must quiesce sibling reads before the enclosing transaction
 * rolls back/releases its connection. The shared budget retires their loops. */
async function homepageReads<T extends readonly unknown[] | []>(values: T): Promise<{ -readonly [K in keyof T]: Awaited<T[K]> }> {
  const results = await Promise.allSettled(values);
  const failure = results.find(row => row.status === 'rejected');
  if (failure?.status === 'rejected') throw failure.reason;
  return results.map(row => (row as PromiseFulfilledResult<unknown>).value) as { -readonly [K in keyof T]: Awaited<T[K]> };
}

const MAX_LIMIT = 100;
const GROUP_KEYS = [
  "routine_home_banner",
  "routine_home_menus",
  "routine_home_roll_news",
  "routine_home_activity",
  "index_categy_images",
  "routine_index_page",
  "routine_home_bast_banner",
  "routine_home_new_banner",
  "routine_home_hot_banner",
  "routine_home_benefit_banner",
  "routine_my_menus",
  "routine_my_banner",
] as const;

export function normalizeCatalogPage(page: unknown, limit: unknown, defaultLimit = 10) {
  const parsedPage = Number(page);
  const parsedLimit = Number(limit);
  return {
    page: Number.isFinite(parsedPage) ? Math.max(1, Math.trunc(parsedPage)) : 1,
    limit: Number.isFinite(parsedLimit) && parsedLimit > 0
      ? Math.min(MAX_LIMIT, Math.trunc(parsedLimit))
      : defaultLimit,
  };
}

export function legacyHomeLimit(value: unknown): number {
  const match = String(value ?? "").trim().match(/^[+-]?\d+/);
  if (!match) return 0;
  const parsed = Number(match[0]);
  return Number.isSafeInteger(parsed) && parsed > 0 ? Math.min(parsed, MAX_LIMIT) : 0;
}

export function legacyPresalePayStatus(
  isPresale: unknown,
  startTime: unknown,
  endTime: unknown,
  now = Math.floor(Date.now() / 1_000),
): number {
  if (Number(isPresale) !== 1) return 0;
  const start = int(startTime);
  const end = int(endTime);
  if (start > now) return 1;
  if (start <= now && end >= now) return 2;
  if (end < now) return 3;
  return 0;
}

function plainObject(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function unwrapLegacyField(value: unknown): unknown {
  const record = plainObject(value);
  return record && Object.hasOwn(record, "value") ? record.value : value;
}

export function parseLegacyGroupValue(value: string | null): Record<string, unknown> | null {
  if (!value || value.length > 500_000) return null;
  try {
    const parsed = plainObject(JSON.parse(value));
    if (!parsed) return null;
    const result: Record<string, unknown> = {};
    for (const [key, field] of Object.entries(parsed).slice(0, 128)) {
      if (["__proto__", "constructor", "prototype"].includes(key)) continue;
      result[key] = unwrapLegacyField(field);
    }
    return result;
  } catch {
    return null;
  }
}

function csvIds(value: unknown): number[] {
  return [...new Set(String(value ?? "")
    .split(",")
    .map((item) => Number(item.trim()))
    .filter((item) => Number.isSafeInteger(item) && item > 0))];
}

function int(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.trunc(parsed) : fallback;
}

function productListRow(item: typeof storeProduct.$inferSelect): Record<string, unknown> {
  return {
    id: item.id,
    relation_id: item.relationId,
    type: item.type,
    pid: item.pid,
    product_type: item.productType,
    store_name: item.storeName,
    store_info: item.storeInfo,
    cate_id: item.cateId,
    image: item.image,
    sales: item.sales + item.ficti,
    price: item.price,
    stock: item.stock,
    activity: item.activity,
    ot_price: item.otPrice,
    spec_type: item.specType,
    recommend_image: item.recommendImage,
    unit_name: item.unitName,
    is_vip: item.isVip,
    vip_price: item.vipPrice,
    is_presale_product: item.isPresaleProduct,
    is_vip_product: item.isVipProduct,
    system_form_id: item.systemFormId,
    presale_start_time: item.presaleStartTime,
    presale_end_time: item.presaleEndTime,
    presale_day: item.presaleDay,
    video_open: item.videoOpen,
    video_link: item.videoOpen ? item.videoLink : "",
    freight: item.freight,
    star: item.star,
    store_label_id: item.storeLabelId,
    brand_id: item.brandId,
    cart_button: item.productType > 0 || item.isPresaleProduct > 0 || item.systemFormId > 0 ? 0 : 1,
  };
}

export class PublicCatalogService {
  private readonly products: StoreProductService;

  constructor(
    private readonly container: Container,
    private readonly env: Env,
    private readonly homepageBudget?: HomepageReadBudget,
  ) {
    this.products = new StoreProductService(container, env);
  }

  async groupDataMany(names: readonly string[]): Promise<Record<string, Record<string, unknown>[]>> {
    return this.groupDataManyWithinSnapshot(names, false);
  }

  private async groupDataManyWithinSnapshot(names: readonly string[], inSnapshot: boolean): Promise<Record<string, Record<string, unknown>[]>> {
    const unique = [...new Set(names)].filter(Boolean).slice(0, 100);
    const result = Object.fromEntries(unique.map((name) => [name, []])) as Record<string, Record<string, unknown>[]>;
    if (!unique.length) return result;
    const readSnapshot = async (tx: DbClient) => {
    const rows = await tx
      .select({
        configName: systemGroup.configName,
        id: systemGroupData.id,
        gid: systemGroupData.gid,
        value: systemGroupData.value,
        addTime: systemGroupData.addTime,
        sort: systemGroupData.sort,
        status: systemGroupData.status,
      })
      .from(systemGroupData)
      .innerJoin(systemGroup, eq(systemGroupData.gid, systemGroup.id))
      .where(and(inArray(systemGroup.configName, unique), eq(systemGroupData.status, 1)))
      .orderBy(desc(systemGroupData.sort), asc(systemGroupData.id));
    const parsedRows = rows.flatMap(row => {
      const parsed = parseLegacyGroupValue(row.value);
      return parsed ? [{ ...row, parsed }] : [];
    });
    const operational = parsedRows.filter(row => isOperationalGroupName(row.configName));
    const references = await operationalGroupPublicPictures(tx, operational.map(row => ({ config_name: row.configName, img: row.parsed.img })));
    return { rows: parsedRows, operationalIds: operational.map(row => row.id), references };
    };
    const snapshot = inSnapshot ? await readSnapshot(this.container.db) : await withTx(this.container, async tx => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      return readSnapshot(tx);
    });
    const rendered = await renderOperationalGroupPictures(this.env.APP_KEY, snapshot.references);
    const images = new Map(snapshot.operationalIds.map((id, index) => [id, rendered[index]]));
    for (const row of snapshot.rows) {
      result[row.configName]?.push({
        ...row.parsed,
        ...(isOperationalGroupName(row.configName) ? { img: images.get(row.id) ?? '' } : {}),
        id: row.id,
        gid: row.gid,
        sort: row.sort,
        status: row.status,
        add_time: row.addTime,
      });
    }
    for (const name of unique.filter(isOperationalGroupName)) {
      result[name]?.sort((left, right) => Number(right.sort) - Number(left.sort) || Number(right.id) - Number(left.id));
    }
    return result;
  }

  async navigation(templateName = ""): Promise<Record<string, unknown>> {
    const name = templateName.trim();
    if (name && !/^[A-Za-z0-9_-]{1,100}$/.test(name)) {
      throw new ValidateException("页面模板参数错误");
    }
    const selectValue = async (template: string) => {
      const rows = await this.container.db
        .select({ value: systemDise.value })
        .from(systemDise)
        .where(template
          ? and(eq(systemDise.templateName, template), eq(systemDise.isDel, 0))
          : and(eq(systemDise.status, 1), eq(systemDise.type, 1), eq(systemDise.isDel, 0)))
        .orderBy(desc(systemDise.id))
        .limit(1);
      return rows[0]?.value ?? "";
    };
    const selected = await selectValue(name);
    // PHP's raw string '0' is empty; malformed/non-array nonempty JSON is not
    // a fallback signal. Keep navigation's own row predicates/order unchanged.
    const value = !selected || selected === '0' ? await selectValue("default") : selected;
    const parsed = parseLegacyDiyJson(value);
    const footer = (Array.isArray(parsed) ? parsed.find((item) => {
      const record = plainObject(item);
      return typeof record?.name === 'string' && record.name.toLowerCase() === "pagefoot";
    }) : undefined) as Record<string, unknown> | undefined;
    if (!footer) return {};
    await renderDiyEditorialMedia(this.container.db, this.env.APP_KEY, [footer]);
    return footer;
  }

  private async withHomepageSnapshot<T>(work: (scoped: PublicCatalogService, pc: PcBaseRuntimeSnapshot) => Promise<T>): Promise<T> {
    const budget = this.homepageBudget ?? new HomepageReadBudget();
    budget.check();
    return withTx(this.container, async tx => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      await tx.execute(sql`SET LOCAL statement_timeout='5s'`);
      await tx.execute(sql`SET LOCAL lock_timeout='2s'`);
      const pc = await readPcBaseRuntimeInTx(tx);
      budget.check();
      const result = await work(new PublicCatalogService(createContainerFromDb(tx), this.env, budget), pc);
      budget.assertResponse(result);
      const [deadline] = await tx.execute<{ valid: boolean }>(sql`SELECT clock_timestamp() <= transaction_timestamp() + interval '5 seconds' AS valid`);
      if (deadline?.valid !== true) throw new ServiceUnavailableException('首页完整读取超时，请重新加载');
      budget.check();
      return result;
    });
  }

  private async decorateCompleteHomepage(list: Record<string, unknown>[]) {
    const result: Record<string, unknown>[] = [];
    for (let offset = 0; offset < list.length; offset += MAX_LIMIT) {
      this.homepageBudget?.check();
      const chunk = list.slice(offset, offset + MAX_LIMIT), decorated = await this.decorateProducts(chunk);
      this.homepageBudget?.consume(decorated);
      if (decorated.length !== chunk.length) throw new ServiceUnavailableException('首页完整展示数据不可用');
      result.push(...decorated);
    }
    return result;
  }

  async home(uid: number): Promise<Record<string, unknown>> {
    return this.withHomepageSnapshot((scoped, pc) => scoped.homeFromSnapshot(uid, pc));
  }

  private async homeFromSnapshot(uid: number, pc: PcBaseRuntimeSnapshot): Promise<Record<string, unknown>> {
    const configs = pc.extras, groups = await this.groupDataManyWithinSnapshot(GROUP_KEYS, true);
    const [categories, bastList, firstList, benefit, likeInfo, subscribeRows] = await homepageReads([
      this.container.db.select({
        id: storeProductCategory.id,
        cate_name: storeProductCategory.cateName,
        pid: storeProductCategory.pid,
        pic: storeProductCategory.pic,
      }).from(storeProductCategory).where(and(
        eq(storeProductCategory.isShow, 1),
        gt(storeProductCategory.pid, 0),
      )).orderBy(desc(storeProductCategory.sort), desc(storeProductCategory.id)).limit(100),
      this.products.getHomeRecommendProductsInTx(uid, pc.values.bast_number ?? 0, { isBest: true, productTypes: [0, 1, 2, 3] }, this.homepageBudget),
      this.products.getHomeRecommendProductsInTx(uid, pc.values.first_number ?? 0, { isNew: true, productTypes: [0, 1, 2, 3] }, this.homepageBudget),
      this.products.getRecommendProducts(uid, { isBenefit: true, productTypes: [0, 1, 2, 3], limit: 100 }),
      this.products.getRecommendProducts(uid, { isHot: true, productTypes: [0, 1, 2, 3], limit: 3 }),
      uid
        ? this.container.db.select({ subscribe: wechatUser.subscribe }).from(wechatUser).where(eq(wechatUser.uid, uid)).limit(1)
        : Promise.resolve([]),
    ]);
    const indexPage = groups.routine_index_page[0] ?? {};
    const fastNumber = Math.max(0, int(configs.fast_number));
    const promotionNumber = Math.max(0, int(configs.promotion_number));
    let logoUrl = configs.routine_index_logo ?? "";
    if (logoUrl && !/^https?:\/\//i.test(logoUrl)) logoUrl = `${configs.site_url ?? ""}${logoUrl}`;
    return {
      banner: groups.routine_home_banner,
      menus: groups.routine_home_menus,
      roll: groups.routine_home_roll_news,
      info: {
        fastInfo: indexPage.fast_info ?? "",
        bastInfo: indexPage.bast_info ?? "",
        firstInfo: indexPage.first_info ?? "",
        salesInfo: indexPage.sales_info ?? "",
        fastList: fastNumber ? categories.slice(0, fastNumber) : [],
        bastList: await this.decorateCompleteHomepage(bastList),
        firstList: await this.decorateCompleteHomepage(firstList),
        bastBanner: groups.routine_home_bast_banner,
      },
      activity: groups.routine_home_activity.slice(0, 3),
      lovely: groups.routine_home_new_banner,
      benefit: promotionNumber ? await this.decorateProducts(benefit.slice(0, promotionNumber)) : [],
      likeInfo: await this.decorateProducts(likeInfo),
      logoUrl: logoUrl.replaceAll("\\", "/"),
      site_name: configs.site_name ?? "",
      subscribe: uid ? Boolean(subscribeRows[0]?.subscribe) : true,
      newGoodsBananr: configs.new_goods_bananr ?? "",
      tengxun_map_key: configs.tengxun_map_key ?? "",
      explosive_money: groups.index_categy_images,
    };
  }

  /** PHP v2 homepage: deliberately narrower than the v1 homepage payload. */
  async homeV2(uid: number): Promise<Record<string, unknown>> {
    return this.withHomepageSnapshot((scoped, pc) => scoped.homeV2FromSnapshot(uid, pc));
  }

  private async homeV2FromSnapshot(uid: number, pc: PcBaseRuntimeSnapshot): Promise<Record<string, unknown>> {
    const configs = pc.extras;
    const subscribe = await this.subscribe(uid, { anonymousDefault: true, userType: 'wechat' });
    const fastNumber = legacyHomeLimit(configs.fast_number);
    const bastNumber = pc.values.bast_number ?? 0;
    const firstNumber = pc.values.first_number ?? 0;
    const promotionNumber = legacyHomeLimit(configs.promotion_number);
    const [fastList, bastList, firstList, benefit, likeInfo] = await homepageReads([
      fastNumber
        ? this.container.db.select({
          id: storeProductCategory.id,
          cate_name: storeProductCategory.cateName,
          pid: storeProductCategory.pid,
          pic: storeProductCategory.pic,
        }).from(storeProductCategory).where(and(
          gt(storeProductCategory.pid, 0),
          eq(storeProductCategory.isShow, 1),
        )).orderBy(desc(storeProductCategory.sort), desc(storeProductCategory.id)).limit(fastNumber)
        : Promise.resolve([]),
      bastNumber
        ? this.products.getHomeRecommendProductsInTx(uid, bastNumber, { isBest: true }, this.homepageBudget)
        : Promise.resolve([]),
      firstNumber
        ? this.products.getHomeRecommendProductsInTx(uid, firstNumber, { isNew: true }, this.homepageBudget)
        : Promise.resolve([]),
      promotionNumber
        ? this.products.getRecommendProducts(uid, { isBenefit: true, limit: promotionNumber })
        : Promise.resolve([]),
      this.products.getRecommendProducts(uid, { isHot: true, limit: 3 }),
    ]);
    return {
      info: {
        fastList,
        bastList: await this.decorateCompleteHomepage(bastList),
        firstList: await this.decorateCompleteHomepage(firstList),
      },
      benefit: await this.decorateProducts(benefit),
      likeInfo: await this.decorateProducts(likeInfo),
      subscribe,
      tengxun_map_key: configs.tengxun_map_key ?? "",
      site_name: configs.site_name ?? "",
    };
  }

  /** v1 defaults anonymous users to followed; v2 /subscribe defaults them to false. */
  async subscribe(
    uid: number,
    options: { anonymousDefault: boolean; userType?: string },
  ): Promise<boolean> {
    if (!Number.isSafeInteger(uid) || uid <= 0) return options.anonymousDefault;
    const rows = await this.container.db.select({ subscribe: wechatUser.subscribe })
      .from(wechatUser)
      .where(and(
        eq(wechatUser.uid, uid),
        eq(wechatUser.isDel, 0),
        options.userType ? eq(wechatUser.userType, options.userType) : undefined,
      ))
      .orderBy(desc(wechatUser.id))
      .limit(1);
    return Boolean(rows[0]?.subscribe);
  }

  async menuUser(uid: number): Promise<Record<string, unknown>> { return new UserCenterPublicReadService(this.container,this.env).menu(uid); }

  async menuUserData(uid: number): Promise<Record<string, unknown>> { return new UserCenterPublicReadService(this.container,this.env).data(uid); }

  private async categoryIds(selectId: number): Promise<number[]> {
    if (!selectId) return [];
    const rows = await this.container.db.select({ id: storeProductCategory.id })
      .from(storeProductCategory)
      .where(or(
        eq(storeProductCategory.id, selectId),
        sql`${storeProductCategory.path} = ${String(selectId)} OR ${storeProductCategory.path} LIKE ${`${selectId},%`} OR ${storeProductCategory.path} LIKE ${`%,${selectId},%`} OR ${storeProductCategory.path} LIKE ${`%,${selectId}`}`,
      ));
    return rows.map((row) => row.id);
  }

  private productWhere(params: GoodsListParams & { productId?: string }) {
    const where: Record<string, unknown> = { status: 1, isVipProduct: 0 };
    if (params.store_name || params.keyword) where.store_name = params.store_name || params.keyword;
    if (params.news) where.isNew = 1;
    if (params.ids || params.productId) where.ids = csvIds(params.ids || params.productId);
    if (params.brand_id) where.brandId = csvIds(params.brand_id);
    if (params.cate_id) where.cateId = csvIds(params.cate_id);
    if (params.cid) where.cid = params.cid;
    if (params.sid) where.cid = params.sid;
    if (params.tid) where.cateId = [params.tid];
    return where;
  }

  async brand(params: GoodsListParams & { productId?: string }): Promise<Array<{ id: number; brand_name: string }>> {
    const where = this.productWhere(params);
    where.type = [0, 2];
    if (params.selectId) where.cateId = await this.categoryIds(params.selectId);
    const productIds = await this.container.storeProductDao.getIdsByWhere(where);
    if (!productIds.length) return [];
    const brandRows = await this.container.db.selectDistinct({ id: storeProduct.brandId })
      .from(storeProduct).where(and(inArray(storeProduct.id, productIds), gt(storeProduct.brandId, 0)));
    const brandIds = brandRows.map((row) => row.id);
    if (!brandIds.length) return [];
    return this.container.db.select({ id: storeBrand.id, brand_name: storeBrand.brandName })
      .from(storeBrand).where(and(inArray(storeBrand.id, brandIds), eq(storeBrand.isShow, 1), eq(storeBrand.isDel, 0)))
      .orderBy(desc(storeBrand.sort), asc(storeBrand.id));
  }

  async searchFilter(params: GoodsListParams & { productId?: string }, scope?: OrdinaryCatalogueScope, uid = 0): Promise<Record<string, unknown>> {
    if (scope) return withTx(this.container, async tx => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      await themeDeadlines(tx);
      const scoped = new PublicCatalogService(createContainerFromDb(tx), this.env);
      const ids = await scoped.products.getOrdinaryFacetIds(params, uid, scope);
      return scoped.searchFilterProjection(ids);
    });
    const where = this.productWhere(params);
    if (params.selectId) where.cateId = await this.categoryIds(params.selectId);
    return this.searchFilterProjection(await this.container.storeProductDao.getIdsByWhere(where));
  }

  private async searchFilterProjection(ids: number[]): Promise<Record<string, unknown>> {
    if (!ids.length) return { promotions: [], brand: [], store_label: [] };
    const products = await this.container.db.select({
      id: storeProduct.id, brandId: storeProduct.brandId, storeLabelId: storeProduct.storeLabelId,
    }).from(storeProduct).where(inArray(storeProduct.id, ids));
    const brandIds = [...new Set(products.map((item) => item.brandId).filter(Boolean))];
    const labelIds = [...new Set(products.flatMap((item) => csvIds(item.storeLabelId)))];
    const now = Math.floor(Date.now() / 1_000);
    const [brands, labels, promotions] = await Promise.all([
      brandIds.length ? this.container.db.select({ id: storeBrand.id, brand_name: storeBrand.brandName })
        .from(storeBrand).where(and(inArray(storeBrand.id, brandIds), eq(storeBrand.isShow, 1), eq(storeBrand.isDel, 0))) : [],
      labelIds.length ? this.container.db.select({
        id: storeProductLabel.id, label_name: storeProductLabel.labelName,
        style_type: storeProductLabel.styleType, color: storeProductLabel.color,
        bg_color: storeProductLabel.bgColor, border_color: storeProductLabel.borderColor,
        icon: storeProductLabel.icon,
        type: storeProductLabel.type, relationId: storeProductLabel.relationId,
      }).from(storeProductLabel).where(and(inArray(storeProductLabel.id, labelIds), eq(storeProductLabel.status, 1), eq(storeProductLabel.isShow, 1))) : [],
      this.container.db.selectDistinct({
        id: storePromotions.id, promotions_type: storePromotions.promotionsType,
        name: storePromotions.name, title: storePromotions.title, image: storePromotions.image,
        desc: storePromotions.description,
      }).from(storePromotions).innerJoin(
        storePromotionsAuxiliary,
        eq(storePromotionsAuxiliary.promotionsId, storePromotions.id),
      ).where(and(
        inArray(storePromotionsAuxiliary.productId, ids), eq(storePromotions.status, 1),
        eq(storePromotions.isDel, 0), lte(storePromotions.startTime, now), gte(storePromotions.stopTime, now),
      )),
    ]);
    const icons = await resolveProductLabelIcons(this.container.db, this.env.APP_KEY, labels);
    const publicLabels = labels.map(({ type: _type, relationId: _owner, ...label }, index) => ({ ...label, icon: icons[index] }));
    return { promotions, brand: brands, store_label: publicLabels };
  }

  async rankCategory() {
    return this.container.db.select({
      id: storeProductCategory.id, pid: storeProductCategory.pid,
      cate_name: storeProductCategory.cateName, pic: storeProductCategory.pic,
      big_pic: storeProductCategory.bigPic,
    }).from(storeProductCategory).where(and(
      eq(storeProductCategory.isShow, 1), eq(storeProductCategory.level, 0), eq(storeProductCategory.type, 0),
    )).orderBy(desc(storeProductCategory.sort), desc(storeProductCategory.id));
  }

  async recommend(uid: number, options: {
    ids?: number[]; selectId?: number; flag?: "hot" | "benefit" | "best" | "new" | "good" | "vip";
    rank?: "sales" | "star" | "collect"; page?: number; limit?: number;
  } = {}) {
    const cateIds = options.selectId ? await this.categoryIds(options.selectId) : undefined;
    const flags = {
      isHot: options.flag === "hot", isBenefit: options.flag === "benefit",
      isBest: options.flag === "best", isNew: options.flag === "new",
      isGood: options.flag === "good", isVip: options.flag === "vip",
    };
    const list = await this.products.getRecommendProducts(uid, {
      ids: options.ids, cateIds, rankOrder: options.rank, page: options.page,
      limit: options.limit, ...flags,
    });
    return this.decorateProducts(list);
  }

  async detailRecommend(uid: number, productId: number, limit = 12) {
    // The normal detail assembles its public recommendations in the same RR
    // snapshot as visibility, ownership, membership and design authority.
    const detail=await this.products.getProductDetail(productId,uid);
    return Array.isArray(detail.recommend)?detail.recommend.slice(0,Math.max(0,Math.min(24,limit))):[];
  }

  async detailContent(productId: number): Promise<{ description: string }> {
    const result=await withTx(this.container,async tx=>{await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);await themeDeadlines(tx);
      const [product]=await tx.select({type:storeProduct.type,relationId:storeProduct.relationId}).from(storeProduct).where(and(eq(storeProduct.id,productId),publicOrdinaryProductIdentitySql())).limit(1);
      if(!product)throw new NotFoundException('商品不存在或已下架');return readDetailDescription(tx,productId,0,product);});
    return {description:await renderDetailDescription(this.env?.APP_KEY,result)};
  }

  async productActivity(productId: number, promotionType = 0): Promise<Record<string, unknown>> {
    const result=await withTx(this.container,async tx=>{await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);await themeDeadlines(tx);
      return new PublicCatalogService(createContainerFromDb(tx),this.env).productActivityInSnapshot(productId,promotionType);});
    const promotions=result.promotions as Array<{image:string}>,background=result.activity_background as {image?:string},packages=result.discounts_products as Array<{image:string;products:Array<{image:string}>}>;
    const refs=[...promotions.map(row=>row.image),background.image??'',...packages.flatMap(row=>[row.image,...row.products.map(product=>product.image)])],images=await renderProductPictures(this.env?.APP_KEY,refs);let cursor=0;
    for(const row of promotions)row.image=images[cursor++];if(background.image!==undefined)background.image=images[cursor];cursor++;
    for(const row of packages){row.image=images[cursor++];for(const product of row.products)product.image=images[cursor++];}return result;
  }
  private async productActivityInSnapshot(productId: number,promotionType:number):Promise<Record<string,unknown>>{
    const empty = {
      activity: [], coupons: [], discounts_products: [], promotions: [],
      activity_background: [], computed: { deduction: [] },
    };
    const [product] = await this.container.db.select({id:storeProduct.id,pid:storeProduct.pid,isPresaleProduct:storeProduct.isPresaleProduct}).from(storeProduct)
      .where(and(eq(storeProduct.id,productId),publicOrdinaryProductIdentitySql())).limit(1);
    if (!product || product.isPresaleProduct) return empty;
    const nowDate = new Date();
    const now = Math.floor(nowDate.getTime() / 1_000);
    const design=publicProductDetailDesign(await readProductDetailDesignSnapshot(this.container.db)).value;
    const showService = design.showService;
    const showMarketing = Array.isArray(showService)
      && showService.some((value) => value === 0);
    const promotionTypes = promotionType > 0
      ? [promotionType]
      : showMarketing ? [1, 2, 3, 4, 6] : [6];
    const promotionProductId = product.pid > 0 ? product.pid : productId;
    const auxiliary = storePromotionsAuxiliary;
    const scopeAuxiliary = and(
      eq(auxiliary.promotionsId, storePromotions.id),
      eq(auxiliary.type, 1),
      // Decorative activities are saved against one explicit scope. Keep the
      // older price-promotion interpretation for types 1–4 unchanged.
      or(notInArray(storePromotions.promotionsType, [5, 6]),
        eq(auxiliary.productPartakeType, storePromotions.productPartakeType)),
    );
    const matchesProduct = exists(this.container.db.select({ id: auxiliary.id }).from(auxiliary).where(and(
      scopeAuxiliary, eq(auxiliary.productId, promotionProductId),
    )));
    const notExcluded = notExists(this.container.db.select({ id: auxiliary.id }).from(auxiliary).where(and(
      scopeAuxiliary, eq(auxiliary.productId, promotionProductId), eq(auxiliary.isAll, 1),
    )));
    const matchesBrand = exists(this.container.db.select({ id: auxiliary.id }).from(auxiliary)
      .innerJoin(storeProductRelation, and(
        eq(storeProductRelation.productId, promotionProductId),
        eq(storeProductRelation.type, 2),
        eq(storeProductRelation.relationId, auxiliary.brandId),
      )).where(and(scopeAuxiliary, gt(auxiliary.brandId, 0))));
    const matchesLabel = exists(this.container.db.select({ id: auxiliary.id }).from(auxiliary)
      .innerJoin(storeProductRelation, and(
        eq(storeProductRelation.productId, promotionProductId),
        eq(storeProductRelation.type, 3),
        eq(storeProductRelation.relationId, auxiliary.storeLabelId),
      )).where(and(scopeAuxiliary, gt(auxiliary.storeLabelId, 0))));
    const promotionScope = or(
      eq(storePromotions.productPartakeType, 1),
      and(eq(storePromotions.productPartakeType, 2), matchesProduct),
      and(eq(storePromotions.productPartakeType, 3), notExcluded),
      and(eq(storePromotions.productPartakeType, 4), matchesBrand),
      and(eq(storePromotions.productPartakeType, 5), matchesLabel),
    );
    const [coupons, promotions] = await Promise.all([
      this.container.db.selectDistinct({
        id: storeCouponIssue.id, type: storeCouponIssue.type, coupon_type: storeCouponIssue.couponType,
        coupon_title: storeCouponIssue.couponTitle, coupon_price: storeCouponIssue.couponPrice,
        use_min_price: storeCouponIssue.useMinPrice, start_time: storeCouponIssue.startTime,
        end_time: storeCouponIssue.endTime, rule: storeCouponIssue.rule,
      }).from(storeCouponIssue).leftJoin(storeCouponProduct, eq(storeCouponProduct.couponId, storeCouponIssue.id))
        .where(and(
          eq(storeCouponIssue.status, 1), eq(storeCouponIssue.isDel, 0),
          or(eq(storeCouponIssue.couponType, 0), eq(storeCouponProduct.productId, productId)),
          or(isNull(storeCouponIssue.startTime), lte(storeCouponIssue.startTime, nowDate)),
          or(isNull(storeCouponIssue.endTime), gte(storeCouponIssue.endTime, nowDate)),
        )).orderBy(desc(storeCouponIssue.couponPrice)).limit(3),
      this.container.db.selectDistinctOn([storePromotions.promotionsType], {
        id: storePromotions.id, type: storePromotions.type, title: storePromotions.title,
        name: storePromotions.name, promotions_type: storePromotions.promotionsType,
        threshold_type: storePromotions.thresholdType, threshold: storePromotions.threshold,
        discount_type: storePromotions.discountType, discount: storePromotions.discount,
        desc: storePromotions.description, image: storePromotions.image,
        start_time: storePromotions.startTime, stop_time: storePromotions.stopTime,
        sort: storePromotions.sort,
      }).from(storePromotions)
        .where(and(
          eq(storePromotions.pid, 0), eq(storePromotions.type, 1), eq(storePromotions.storeId, 0),
          eq(storePromotions.status, 1), eq(storePromotions.isDel, 0),
          inArray(storePromotions.promotionsType, promotionTypes),
          lte(storePromotions.startTime, now), gte(storePromotions.stopTime, now), promotionScope,
        )).orderBy(storePromotions.promotionsType, desc(storePromotions.updateTime), desc(storePromotions.id)),
    ]);
    const background = promotions.find((item) => item.promotions_type === 6);
    const pictures=await publicProductPictures(this.container.db,promotions.map(row=>({image:row.image,type:0,relationId:0})));
    for(let index=0;index<promotions.length;index++)promotions[index].image=pictures[index];
    return {
      ...empty,
      coupons,
      discounts_products: design.showMatch?await readDetailPackages(this.container.db,productId,design.matchNum,false):[],
      promotions: promotions.filter((item) => item.promotions_type !== 6),
      activity_background: background ? { id: background.id, name: background.name, image: background.image } : [],
    };
  }

  async presale(uid: number, timeType: number, pageValue: unknown, limitValue: unknown) {
    validatePresaleCatalogUid(uid);
    if (![0, 1, 2, 3].includes(timeType)) throw new ValidateException('预售时段参数错误');
    const { page, limit } = normalizeCatalogPage(pageValue, limitValue);
    if (!Number.isSafeInteger(page) || !Number.isSafeInteger(limit) || limit < 1 || (page - 1) * limit > 2_147_483_647) {
      throw new ValidateException('预售页码超出范围');
    }
    const clock = Date.now(), now = Math.floor(clock / 1_000);
    const result = await withPresaleCatalogSnapshot(this.container, async snapshot => {
      const account = await readPresaleCatalogAccount(snapshot.db, uid);
      const timeCondition = timeType === 1
        ? gt(storeProduct.presaleStartTime, now)
        : timeType === 2
          ? and(lte(storeProduct.presaleStartTime, now), gte(storeProduct.presaleEndTime, now))
          : timeType === 3
            ? lt(storeProduct.presaleEndTime, now)
            : undefined;
      const condition = and(
        eq(storeProduct.isPresaleProduct, 1), eq(storeProduct.isDel, 0),
        eq(storeProduct.isShow, 1), eq(storeProduct.isVerify, 1), timeCondition, presaleProductVisibility(account, clock),
      );
      const [rows, countRows] = await Promise.all([
        snapshot.db.select().from(storeProduct).where(condition)
          .orderBy(desc(storeProduct.addTime), desc(storeProduct.id)).limit(limit).offset((page - 1) * limit),
        snapshot.db.select({ count: sql<number>`COUNT(*)::int` }).from(storeProduct).where(condition),
      ]);
      // Match the existing presale SKU image scope. Resolve these main images
      // alongside visible products, then sign them after the snapshot ends.
      const pictures = await publicProductPictures(snapshot.db, rows.map(item => ({ image: item.image,
        ...(item.type === 1 && Number.isSafeInteger(item.relationId) && item.relationId > 0 && item.relationId <= 2147483647
          ? { type: 0, relationId: 0 } : { type: item.type, relationId: item.relationId }) })), 256);
      const coupons = await readPresaleCatalogCoupons(snapshot.db, rows.map(row => row.id), uid, now);
      const list = rows.map(row => ({ ...productListRow(row), coupon: coupons.get(row.id) ?? [] }));
      return { list: await new PublicCatalogService(snapshot, this.env).decorateProducts(list, now), count: Number(countRows[0]?.count ?? 0), pictures };
    });
    const images = await renderProductPictures(this.env.APP_KEY, result.pictures);
    return { list: result.list.map((item, index): Record<string, unknown> => ({ ...item, image: images[index] ?? '' })), count: result.count };
  }

  async decorateProducts(list: Record<string, unknown>[], presaleNow?: number): Promise<Record<string, unknown>[]> {
    if (!list.length) return list;
    const brandIds = [...new Set(list.map((item) => int(item.brand_id)).filter(Boolean))];
    const labelIds = [...new Set(list.flatMap((item) => publicProductLabelIds(item.store_label_id)))];
    const [brands, labelMap] = await Promise.all([
      brandIds.length ? this.container.db.select({ id: storeBrand.id, name: storeBrand.brandName })
        .from(storeBrand).where(and(inArray(storeBrand.id, brandIds), eq(storeBrand.isDel, 0), eq(storeBrand.isShow, 1))) : [],
      readPublicProductLabelMap(this.container.db, this.env.APP_KEY, labelIds),
    ]);
    const brandMap = new Map(brands.map((item) => [item.id, item.name]));
    return decoratePublicProductActivities(this.container.db, list.map((item) => ({
      ...item,
      brand_name: brandMap.get(int(item.brand_id)) ?? "",
      store_label: publicProductLabelIds(item.store_label_id).flatMap((id) => labelMap.get(id) ?? []),
      presale_pay_status: legacyPresalePayStatus(
        item.is_presale_product,
        item.presale_start_time,
        item.presale_end_time,
        presaleNow,
      ),
    })));
  }
}
