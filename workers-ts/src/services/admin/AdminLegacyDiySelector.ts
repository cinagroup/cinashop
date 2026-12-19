import { and, desc, eq, gt, gte, inArray, sql } from 'drizzle-orm';
import { storeCouponIssue as issue, systemDise as page } from '@/models/schema';
import { legacyConfigEnabledWithPresence } from '@/services/activity/ShortVideoService';
import { DISE_TEMPLATE_TRIM_CHARACTERS, normalizeDiseTemplateName } from '@/services/content/ThemeReadService';
import { normalizeConfigScalar, parseConfigInteger } from '@/utils/config';
import type { Container, DbClient } from '@/lib/di';
import { publicProductPictures, renderProductPictures } from '@/services/activity/ProductAssetPolicy';
import { publicCategoryIdentitySql, publicCategoryRelationSelection, validatePublicCategoryFilters } from '@/services/product/PublicCategoryPolicy';
import { ApiErrorCode, AuthException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { parseDiyListAuthorQuery, type DiyListAuthorQuery } from './AdminDiyListAuthorOptionsService';
import { projectFabLinkTarget } from './AdminFabLinkCatalogService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { DISE_AUTHOR_SELECTION_PERMISSION } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

export type Selector = 'categories' | 'products' | 'byCategory';

function authorized<T>(container: Container, actor: AdminAuthorityActor, grant: string, read: (snapshot: Container) => Promise<T>) {
  return adminReadSnapshot(container, async snapshot => {
    const live = await loadAdminAuthorityReadActor(snapshot.db, actor, grant);
    if (live.divisionId !== 0) throw new AuthException('仅限平台管理员', ApiErrorCode.ERR_AUTH);
    const result = await read(snapshot);
    await assertAdminLegacyProductReadDeadline(snapshot.db, actor);
    return result;
  }).catch(adminAuthorityWriteError);
}

function input(kind: Selector, raw: URLSearchParams) {
  const parameters = new URLSearchParams(raw);
  // The list picker delegates category selection to the typed tab picker.
  if (kind === 'categories' && parameters.get('kind') === 'product_category' && parameters.getAll('kind').length === 1)
    parameters.delete('kind');
  const query = parseDiyListAuthorQuery(parameters, true);
  if (kind === 'byCategory' && !query.parent_id) throw new ValidateException('按分类选品需要有效的分类编号');
  return query;
}

// Require an actual exposed, verified platform root. Nothing signed by a
// supplier, a store or an ambiguous owner enters the count, even via a search.
const platformProduct = sql`p.id>0 AND p.pid=0 AND p.type=0 AND p.relation_id=0 AND p.mer_id=0
  AND p.is_del=0 AND p.is_show=1 AND p.is_verify=1 AND p.product_type BETWEEN 0 AND 4`;

// Match the storefront's five recommendation flags. The author sees only
// catalog prices. A VIP promotion flag is distinct from purchase eligibility.
const recommendations = new Map([
  ['1', sql`p.is_best=1`], ['2', sql`p.is_hot=1`], ['3', sql`p.is_new=1`],
  ['4', sql`p.is_benefit=1`], ['5', sql`p.is_vip=1`],
]);

function rowsFor(kind: Selector, query: DiyListAuthorQuery, type?: string) {
  const flag = type === undefined ? undefined : recommendations.get(type);
  if (type !== undefined && (!flag || kind !== 'products')) throw new ValidateException('推荐类型无效');
  if (kind === 'categories') return sql`SELECT c.id,c.cate_name AS name,c.sort,c.pic AS image,c.pid AS parent_id,c.level,
    EXISTS (SELECT 1 FROM store_product_category child WHERE child.pid=c.id AND ${publicCategoryIdentitySql('child')}) AS has_children
    FROM store_product_category c WHERE c.pid=${query.parent_id} AND ${publicCategoryIdentitySql('c')}`;
  const scope = query.parent_id
    ? sql`AND p.id IN (${publicCategoryRelationSelection(query.parent_id, 'cid')})` : sql``;
  return sql`SELECT p.id,p.store_name AS name,p.sort,p.image,p.price::text AS price,p.is_vip_product
    FROM store_product p WHERE ${platformProduct} ${scope} ${flag ? sql`AND ${flag}` : sql``}`;
}

type Row = { id: number; name: string; image: string; price?: string; is_vip_product?: number;
  parent_id?: number; has_children?: boolean; level?: number };

// The author can select by identity without a picture. Reject remote, arbitrary
// local and copied-preview URLs instead of passing them on as stored authority.
async function pictures(db: DbClient, rows: { image: string }[]) {
  return publicProductPictures(db, rows.map(({ image }) => ({
    type: 0, relationId: 0, image: /^\/(?:api\/assets\/[1-9][0-9]{0,9}|static\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.(?:png|jpg|jpeg|webp|gif))$/u.test(image) ? image : '',
  })), 256);
}

function project(row: Row, image_preview: string) {
  const { id, name, parent_id, has_children } = row;
  const category = parent_id !== undefined;
  const parameter = row.level === 2 ? 'tid' : row.level === 1 ? 'sid' : 'cid';
  const url = category ? `/pages/goods/goods_list/index?${parameter}=${id}&title=${encodeURIComponent(name)}`
    : `/pages/goods_details/index?id=${id}`;
  const item = projectFabLinkTarget({ id, name, url, kind: category ? 'product_category' : 'product' });
  if (row.image && !image_preview) item.issues.push('目标图片不可用，链接身份仍以目录记录为准');
  if (row.is_vip_product === 1) item.issues.push('目标可能需要会员资格，链接不授予购买权限');
  const validPrice = typeof row.price === 'string' && /^(?:0|[1-9][0-9]{0,9})\.[0-9]{2}$/u.test(row.price);
  if (!category && !validPrice) item.issues.push('商品价格不可用');
  return { ...item, image_preview, ...(validPrice ? { price: row.price } : {}), ...(category ? { parent_id, has_children } : {}),
    selection: item.selectable ? { kind: category ? 'category' : 'product', id, name: item.name } : null };
}

export async function diyTargets(container: Container, actor: AdminAuthorityActor, appKey: string,
  kind: Selector, parameters: URLSearchParams, recommendationType?: string) {
  const query = input(kind, parameters);
  const { rows, count, references } = await authorized(container, actor, DISE_AUTHOR_SELECTION_PERMISSION, async ({ db }) => {
    if (query.parent_id) await validatePublicCategoryFilters(db, { cid: query.parent_id });
    const source = rowsFor(kind, query, recommendationType);
    // Search only the display fields being returned. A barcode or a private
    // product description must not become an implicit existence check.
    const filter = query.search
      ? sql`WHERE position(lower(${query.search}) IN lower(t.name))>0 OR t.id::text=${query.search}` : sql``;
    const [totals] = await db.execute<{ count: number }>(sql`SELECT count(*)::integer AS count FROM (${source}) t ${filter}`);
    const rows = await db.execute<Row>(sql`SELECT * FROM (${source}) t ${filter}
      ORDER BY t.sort DESC,t.id DESC LIMIT ${query.limit} OFFSET ${query.offset}`);
    return { rows, count: totals.count, references: await pictures(db, rows) };
  });
  const previews = await renderProductPictures(appKey, references);
  return { list: rows.map((row, i) => project(row, previews[i])), count, page: query.page, limit: query.limit, issues: [] };
}

/** List metadata only. The ordinary editor is not authority over specialized
 * templates or arbitrary configuration and embedded media. */
export function diyPages(container: Container, actor: AdminAuthorityActor, parameters: URLSearchParams) {
  if (parameters.size) throw new ValidateException('装修页面目录不接受查询参数');
  return authorized(container, actor, 'dise.view', async ({ db }) => {
    const rows = await db.select({
      id: page.id, name: page.name, title: page.title, type: page.type, status: page.status,
      templateName: page.templateName, isDiy: page.isDiy, version: page.version, addTime: page.addTime, updateTime: page.updateTime,
    }).from(page).where(and(gt(page.id, 0), eq(page.isDel, 0), eq(page.isDiy, 1), inArray(page.type, [1, 2]),
      inArray(page.status, [0, 1]), sql`lower(btrim(${page.templateName},${DISE_TEMPLATE_TRIM_CHARACTERS})) IN ('','default')`))
      .orderBy(desc(page.id)).limit(100);
    return rows.filter(row => ['', 'default'].includes(normalizeDiseTemplateName(row.templateName)));
  });
}

// Do not coerce booleans, arrays or partially parsed IDs into coupon identities.
function couponIds(raw: string) {
  const value = normalizeConfigScalar(raw);
  if (!value) return [];
  let decoded: unknown;
  try { decoded = JSON.parse(value); } catch { decoded = value.split(','); }
  const ids: number[] = [];
  for (const item of Array.isArray(decoded) ? decoded : [decoded]) {
    if (!(typeof item === 'string' || typeof item === 'number') || !/^[1-9]\d{0,9}$/u.test(String(item).trim())
      || Number(item) > 2147483647) return [];
    ids.push(Number(item));
  }
  return [...new Set(ids)];
}

type NewProduct = { id: number; product_id: number; store_name: string; image: string; price: string };

/** The Admin newVip designer previews guest benefits. No UID is accepted or
 * synthesized and the read never evaluates an account or claim. */
export async function diyNewcomers(container: Container, actor: AdminAuthorityActor, appKey: string, parameters: URLSearchParams) {
  const input = new URLSearchParams(parameters);
  if (!input.has('limit')) input.set('limit', '10');
  const { limit, offset } = parseDiyListAuthorQuery(input);
  if (input.has('search') || limit > 10) throw new ValidateException('新人权益预览只支持每页 1 到 10 项');
  const receipt = await authorized(container, actor, DISE_AUTHOR_SELECTION_PERMISSION, async ({ db, systemConfigDao }) => {
    const config = await systemConfigDao.getValuesWithPresence(['newcomer_status', 'register_integral_status',
      'register_give_integral', 'register_coupon_status', 'register_give_coupon', 'register_price_status']);
    const enabled = (key: string) => legacyConfigEnabledWithPresence(config[key], false);
    if (!enabled('newcomer_status')) return null;
    const points = enabled('register_integral_status') ? parseConfigInteger(config.register_give_integral.value, 0) : 0;
    const ids = enabled('register_coupon_status') ? couponIds(config.register_give_coupon.value) : [];
    const coupons = ids.length ? await db.select({
      id: issue.id, coupon_title: issue.couponTitle, type: issue.couponType, coupon_type: issue.type,
      coupon_price: issue.couponPrice, use_min_price: issue.useMinPrice, status: issue.status,
    }).from(issue).where(and(inArray(issue.id, ids), eq(issue.status, 1), eq(issue.isDel, 0), eq(issue.appType, 0),
      eq(issue.receiveType, 2), inArray(issue.type, [1, 2]), inArray(issue.couponType, [0, 1, 2, 3]),
      gte(issue.couponPrice, '0.00'), gte(issue.useMinPrice, '0.00'),
      sql`${issue.couponPrice} <> 'NaN'::numeric AND ${issue.useMinPrice} <> 'NaN'::numeric`))
      .orderBy(desc(issue.id)).limit(limit).offset(offset) : [];
    const rows = enabled('register_price_status') ? await db.execute<NewProduct>(sql`
      SELECT n.id,p.id AS product_id,p.store_name,p.image,n.price::text AS price
      FROM store_newcomer n JOIN store_product p ON p.id=n.product_id AND p.product_type=n.product_type
      WHERE n.id>0 AND n.is_del=0 AND n.type=0 AND n.relation_id=0 AND n.price>=0 AND n.price <> 'NaN'::numeric
        AND ${platformProduct} AND p.is_vip_product=0 AND p.is_presale_product=0
      ORDER BY n.id DESC LIMIT ${limit} OFFSET ${offset}`) : [];
    return { rows, coupons, points: points >= 0 && points <= 2147483647 ? points : 0, references: await pictures(db, rows) };
  });
  if (!receipt) return { newcomer_products: [], newcomer_coupon: [], newcomer_integral: [] };
  const previews = await renderProductPictures(appKey, receipt.references);
  return { newcomer_products: receipt.rows.map((row, index) => ({ ...row, image: previews[index] })),
    newcomer_coupon: receipt.coupons, newcomer_integral: receipt.points };
}
