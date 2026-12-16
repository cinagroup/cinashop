import { and, desc, eq, inArray, notInArray, sql } from 'drizzle-orm';
import { withTx, type Container } from '@/lib/di';
import { storeProduct as product, storeProductAttrValue as sku } from '@/models/schema';
import { ApiErrorCode, AuthException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, assertAdminAuthoritySession, loadAdminAuthorityReadActor,
  type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';
import { shanghaiTimestamp } from './AdminLegacyBoundedExport';
import { productCatalogSelection } from './AdminProductCatalogReadService';

const PAGE_SIZE = 100, MAX_ROWS = 10000;
const columns = { id: '商品ID', store_name: '商品名称', plate_name: '商品来源', product_type: '商品类型',
  price: '商品售价', sales: '销量', stock: '库存', sort: '排序', state: '状态' };
const types = ['普通商品', '卡密商品', '优惠券商品', '虚拟商品', '次卡商品'];
const invalid = () => new ValidateException('请核对导出范围和商品筛选条件');
function positive(raw: string) {
  if (!/^[1-9][0-9]{0,9}$/u.test(raw) || Number(raw) > 2147483647) throw invalid();
  return Number(raw);
}
function selection(input: URLSearchParams) {
  if (input.size > 320 || input.toString().length > 16384) throw invalid();
  const query = new URLSearchParams(input);
  for (const key of query.keys()) {
    if (query.getAll(key).length > 1 && !/^(cate_id|brand_id|store_label_id)\[\]$/u.test(key)) throw invalid();
  }
  const raw = query.get('ids'), flag = query.get('all') ?? '0';
  if (raw === null || !['0', '1'].includes(flag)) throw invalid();
  const all = flag === '1', parts = raw === '' ? [] : raw.split(',');
  if (parts.length > 100 || (!all && !parts.length)) throw invalid();
  const ids = parts.map(positive);
  if (new Set(ids).size !== ids.length) throw invalid();
  const page = positive(query.get('page') ?? '1'), offset = (page - 1) * PAGE_SIZE;
  if (offset > MAX_ROWS) throw invalid();
  for (const key of ['ids', 'page', 'all']) query.delete(key);
  if (!all) {
    if (query.size) throw invalid();
    return { all, ids, offset, predicates: [] };
  }
  // The toolbar omits store_id (its only value is empty), and Axios omits
  // empty arrays. Restrict owner in SQL independently of these filters.
  const keyword = query.get('store_name'), supplier = query.get('supplier_id');
  if (!['', '0'].includes(query.get('store_id') ?? '') || (supplier !== '' && supplier !== '0')
    || query.get('excel') !== '0' || !/^(?:-[12]|[0-5])$/u.test(query.get('type') ?? '')
    || keyword === null || (keyword !== '' && (!keyword.trim() || keyword.trim() === '0' || /[%_\\]/u.test(keyword)))) throw invalid();
  const values = new Map<string, Set<number>>();
  for (const [key, rawValue] of query) {
    if (['store_name', 'type', 'excel', 'store_id', 'supplier_id'].includes(key)) continue;
    const match = /^(cate_id|brand_id|store_label_id)(?:\[\d*\])?$/u.exec(key);
    if (!match) throw invalid();
    const name = match[1], entries = values.get(name) ?? new Set<number>();
    if (key !== name || rawValue !== '') {
      const id = positive(rawValue);
      if (entries.has(id) || entries.size >= 100) throw invalid();
      entries.add(id);
    }
    values.set(name, entries);
  }
  if (!values.has('cate_id')) throw invalid();
  // Reuse the list predicate, never the historical category-only count
  // branch. It also enforces continuous array indices and a single encoding.
  return { all, ids, offset, predicates: productCatalogSelection(query) };
}

function textCell(name: string) {
  return /^(?:[\p{White_Space}\p{Cc}\p{Cf}]*[=+@-]|[\t\r\n])/u.test(name) ? "'" + name : name;
}

export class AdminLegacyProductExportService {
  constructor(private readonly container: Container, private readonly actor: AdminAuthorityActor) {}

  // A template is independent of any product, SKU, inventory or export ticket.
  cardTemplate(query: URLSearchParams) {
    if (query.size) throw new ValidateException('卡密空白模板不接受参数');
    assertAdminAuthoritySession(this.actor);
    return adminReadSnapshot(this.container, async ({ db }) => {
      const live = await loadAdminAuthorityReadActor(db, this.actor, 'product_card_template.view');
      if (live.divisionId !== 0 || (live.level !== 0 && !hasAdminPermission(live.keys, 'product.manage')))
        throw new AuthException('无权下载平台卡密模板', ApiErrorCode.ERR_AUTH);
      await assertAdminLegacyProductReadDeadline(db, this.actor);
      const stamp = shanghaiTimestamp(Math.floor(Date.now() / 1000)).replace(/\D/g, '');
      return { filename: `商品卡密模版_${stamp}`, header: ['卡号', '卡密'], filekey: ['card_no', 'card_pwd'], export: [] };
    }).catch(adminAuthorityWriteError);
  }

  manifest(query: URLSearchParams) {
    const { all, ids, offset, predicates } = selection(query);
    const scope = and(eq(product.type, 0), eq(product.pid, 0), eq(product.relationId, 0),
      eq(product.merId, 0), eq(product.isDel, 0), ...predicates);
    assertAdminAuthoritySession(this.actor);
    return withTx(this.container, async tx => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      await tx.execute(sql`SELECT
        set_config('statement_timeout',LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='statement_timeout'),0),5000)::text||'ms',true),
        set_config('lock_timeout',LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='lock_timeout'),0),2000)::text||'ms',true),
        set_config('idle_in_transaction_session_timeout',LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='idle_in_transaction_session_timeout'),0),5000)::text||'ms',true)`);
      const actor = await loadAdminAuthorityReadActor(tx, this.actor, 'product.export');
      if (actor.level !== 0 && !hasAdminPermission(actor.keys, 'product.view'))
        throw new AuthException('无权查看商品目录', ApiErrorCode.ERR_AUTH);
      let where = scope;
      if (ids.length) {
        const selected = await tx.select({ id: product.id }).from(product).where(and(scope, inArray(product.id, ids)));
        if (selected.length !== ids.length) throw invalid();
        where = and(scope, all ? notInArray(product.id, ids) : inArray(product.id, ids));
      }
      const [size] = await tx.execute(sql`SELECT count(*)::int AS total FROM
        (SELECT 1 FROM ${product} WHERE ${where} LIMIT ${MAX_ROWS + 1}) bounded`);
      const count = Number(size?.total);
      if (!Number.isSafeInteger(count) || count < 0) throw invalid();
      if (count > MAX_ROWS) throw new ValidateException('平台商品导出最多10000项，请缩小筛选范围');
      // The catalogue shows ordinary SKU totals, with no value if no ordinary
      // SKU exists. Keep the outer id qualified in this correlated expression.
      const rows = await tx.select({ id: product.id, name: product.storeName, kind: product.productType, price: product.price,
        sales: product.sales, sort: product.sort, show: product.isShow,
        stock: sql<string | null>`(SELECT sum(${sku.stock})::text FROM ${sku}
          WHERE ${sku.productId}="store_product"."id" AND ${sku.type}=0)` })
        .from(product).where(where).orderBy(desc(product.sort), desc(product.id)).limit(PAGE_SIZE).offset(offset);
      if (rows.length !== Math.max(0, Math.min(count - offset, PAGE_SIZE))) throw invalid();
      const data = rows.map(row => {
        if (row.id <= 0 || !types[row.kind] || !/^[0-9]+\.[0-9]{2}$/u.test(row.price) || ![0, 1].includes(row.show)
          || row.sales < 0 || (row.stock !== null && !/^[0-9]+$/u.test(row.stock))) throw invalid();
        return { id: String(row.id), store_name: textCell(row.name), plate_name: '平台', product_type: types[row.kind],
          price: row.price, sales: String(row.sales), stock: row.stock ?? '', sort: String(row.sort), state: row.show ? '上架' : '下架' };
      });
      await assertAdminLegacyProductReadDeadline(tx, this.actor);
      return { header: Object.values(columns), filekey: Object.keys(columns), filename: '平台商品', export: data };
    }).catch(adminAuthorityWriteError);
  }
}
