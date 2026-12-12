import { and, asc, desc, eq, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { articleCategory, articleContent, storeProduct, systemArticle } from '@/models/schema';
import { normalizeAdminArticleCategoryInput, normalizeAdminArticleInput } from '@/services/content/AdminArticleService';
import { adminReadSnapshot } from './AdminReadSnapshot';
import { HttpApiException, NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';

type Resource = 'category' | 'cms' | 'category_list';
const flatCategory = and(eq(articleCategory.isDel, 0), eq(articleCategory.pid, 0));
const stale = () => new HttpApiException('原记录与当前编辑规则不一致，请先核对数据', 409, 409);
const required = (message: string) => [{ required: true, message }];
function input(field: string, title: string, value: string, maxlength: number, mandatory = false, rows = 0) {
  return { type: 'input', field, title, value, props: { maxlength, ...(rows ? { type: 'textarea', rows } : {}) },
    ...(mandatory ? { validate: required('请输入' + title) } : {}) };
}
function flag(field: string, title: string, value: number) {
  return { type: 'switch', field, title, value, props: { activeValue: 1, inactiveValue: 0 } };
}
function number(field: string, title: string, value: number) {
  return { type: 'inputNumber', field, title, value, props: { min: 0, max: 2_147_483_647, precision: 0 } };
}

// The editor includes disabled categories, marking them explicitly, and
// selects the first enabled row on creation. A partial dropdown can lose the
// saved category on edit, so reject overflow instead of quietly truncating.
async function categories(tx: DbClient) {
  const rows = await tx.select({ id: articleCategory.id, title: articleCategory.title, status: articleCategory.status })
    .from(articleCategory).where(flatCategory).orderBy(desc(articleCategory.sort), asc(articleCategory.id)).limit(501);
  if (rows.length > 500) throw new ServiceUnavailableException('文章分类超过编辑器上限');
  return rows.map(row => {
    if (row.id <= 0 || !row.title.trim() || ![0, 1].includes(row.status)) throw stale();
    return { ...row, value: row.id, label: row.title + (row.status ? '' : '（停用）') };
  });
}

async function categoryRules(tx: DbClient, id?: number) {
  let value = { title: '', intr: '', image: '', status: 1, sort: 0 };
  if (id !== undefined) {
    const [row] = await tx.select({ title: articleCategory.title, intr: articleCategory.intr, image: articleCategory.image,
      status: articleCategory.status, sort: articleCategory.sort }).from(articleCategory)
      .where(and(flatCategory, eq(articleCategory.id, id))).limit(1);
    if (!row) throw new NotFoundException('文章分类不存在');
    try { value = normalizeAdminArticleCategoryInput(row); }
    catch (error) { if (error instanceof ValidateException) throw stale(); throw error; }
  }
  return [input('title', '分类名称', value.title, 20, true), input('intr', '分类简介', value.intr, 255, true, 3),
    input('image', '分类图片', value.image, 255, true), number('sort', '排序', value.sort), flag('status', '状态', value.status)];
}

async function articleValues(tx: DbClient, id: number) {
  // Use the same body precedence as articleSnapshot, without loading raw
  // mirrored text, private audit columns or signed attachment previews.
  const a = systemArticle;
  const body = sql<string>`coalesce(nullif(${a.content}, ''), ${articleContent.content}, '')`;
  const [row] = await tx.select({
    cid: a.cid, title: a.title, author: a.author, synopsis: a.synopsis, status: a.status,
    content: sql<string>`left(${body}, 200001)`, image_input: a.imageInput, sort: a.sort, url: a.url,
    share_title: a.shareTitle, share_synopsis: a.shareSynopsis, product_id: a.productId, is_hot: a.isHot, is_banner: a.isBanner,
  }).from(a).leftJoin(articleContent, eq(articleContent.nid, a.id))
    .where(and(eq(a.id, id), eq(a.merId, 0), eq(a.isDel, 0))).limit(1);
  if (!row) throw new NotFoundException('文章不存在');
  if ([...row.content].length > 200_000 || row.image_input.split(',').some(part => !part.trim())) throw stale();
  if (row.product_id) {
    const [product] = await tx.select({ id: storeProduct.id }).from(storeProduct).where(and(
      eq(storeProduct.id, row.product_id), eq(storeProduct.isDel, 0), eq(storeProduct.type, 0), eq(storeProduct.relationId, 0),
    )).limit(1);
    if (!product) throw stale();
  }
  try { return normalizeAdminArticleInput(row); }
  catch (error) { if (error instanceof ValidateException) throw stale(); throw error; }
}

async function articleRules(tx: DbClient, id?: number) {
  const saved = id === undefined ? undefined : await articleValues(tx, id);
  const options = await categories(tx);
  if (!options.length) throw new HttpApiException('请先添加文章分类', 409, 409);
  if (saved && !options.some(row => row.id === saved.cid)) throw stale();
  const cid = saved?.cid ?? options.find(row => row.status === 1)?.id ?? 0;
  return [
    input('title', '标题', saved?.title ?? '', 255, true), input('author', '作者', saved?.author ?? '', 255),
    { type: 'select', field: 'cid', title: '文章分类', value: cid, options,
      validate: [{ required: true, type: 'number', min: 1, message: '请选择文章分类' }] },
    number('product_id', '关联商品 ID（0 取消关联）', saved?.productId ?? 0),
    input('synopsis', '文章摘要', saved?.synopsis ?? '', 500, false, 2),
    input('image_input', '封面图片', saved?.imageInput ?? '', 255, true),
    input('content', 'HTML 正文', saved?.content ?? '', 200_000, true, 10),
    input('share_title', '分享标题', saved?.shareTitle ?? '', 255),
    input('share_synopsis', '分享摘要', saved?.shareSynopsis ?? '', 255),
    input('url', '跳转链接', saved?.url ?? '', 255), number('sort', '排序', saved?.sort ?? 0),
    flag('status', '发布', saved?.status ?? 1), flag('is_hot', '热门', saved?.isHot ?? 0),
    flag('is_banner', '轮播', saved?.isBanner ?? 0),
  ];
}

export function cmsEditor(container: Container, actor: AdminAuthorityActor, resource: Resource, id?: number) {
  const permission = resource === 'category_list' ? 'article.view' : 'article.manage';
  return adminReadSnapshot(container, async ({ db: tx }) => {
    await loadAdminAuthorityReadActor(tx, actor, permission);
    const result = resource === 'category_list' ? await categories(tx) : {
      title: (id === undefined ? '新增' : '编辑') + (resource === 'cms' ? '文章' : '分类'),
      action: 'cms/' + resource + (id === undefined ? '' : '/' + id),
      method: id === undefined ? 'POST' : 'PUT',
      rules: resource === 'cms' ? await articleRules(tx, id) : await categoryRules(tx, id),
    };
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return result;
  }).catch(adminAuthorityWriteError);
}
