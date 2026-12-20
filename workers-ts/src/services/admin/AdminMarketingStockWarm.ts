import { sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { ApiException, HttpApiException, ServiceUnavailableException } from '@/utils/errors';
import { adminReadSnapshot } from './AdminReadSnapshot';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';

const grant = 'marketing_stock_warm.manage';
const maximum = 50_000;
const unavailable = () => new ServiceUnavailableException('营销库存预热未能确认，请核对操作记录');
function authorize(live: AdminAuthorityLiveActor) {
  if (live.divisionId !== 0 || (live.level !== 0 &&
      ![grant,'product.manage','system.manage'].every(key => live.keys.has(key))))
    throw new HttpApiException('无权预热营销商品库存',403,403);
}

// The catalogues and checkout read PostgreSQL directly. Warm their actual
// inventory pages, including sold-out and upcoming items. No reservation,
// price, stock counter or separate cache can become an authority here.
async function warm(tx: DbClient) {
  const [lock] = await tx.execute(sql`SELECT pg_try_advisory_xact_lock(1752726601,2150) AS acquired`);
  if (lock?.acquired !== true) throw new HttpApiException('营销库存正在预热',409,409);
  // ANALYZE executes this fixed SELECT. Only root counters leave this method.
  // UNION ALL keeps the activity namespaces distinct. A base product and
  // its type-0 SKUs are visited once even when shared by several promotions.
  const result = await tx.execute(sql`
    EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, SUMMARY OFF, FORMAT JSON)
    WITH candidates AS (
      SELECT 1 AS kind,id,product_id,stock,quota FROM public.store_seckill
        WHERE type=0 AND relation_id=0 AND is_del=0 AND status=1 AND is_show=1
      UNION ALL SELECT 2,id,product_id,stock,quota FROM public.store_bargain
        WHERE type=0 AND relation_id=0 AND is_del=0 AND status=1
      UNION ALL SELECT 3,id,product_id,stock,quota FROM public.store_combination
        WHERE type=0 AND relation_id=0 AND is_del=0 AND status=1 AND is_show=1
      UNION ALL SELECT 4,id,product_id,stock,quota FROM public.store_integral
        WHERE type=0 AND relation_id=0 AND is_del=0 AND status=1 AND is_show=1
      UNION ALL SELECT 5,e.id,e.product_id,NULL::integer,d.limit_num
        FROM public.store_discounts_products e JOIN public.store_discounts d ON d.id=e.discount_id
        WHERE d.id>0 AND d.is_del=0 AND d.status=1
      UNION ALL SELECT 7,id,product_id,NULL::integer,NULL::integer FROM public.store_newcomer
        WHERE type=0 AND relation_id=0 AND is_del=0
    ), promotions AS MATERIALIZED (
      SELECT c.*, p.stock AS base_stock FROM candidates c
      JOIN public.store_product p ON p.id=c.product_id
      WHERE c.id>0 AND p.id>0 AND p.type=0 AND p.relation_id=0 AND p.is_show=1 AND p.is_verify=1 AND p.is_del=0
      LIMIT ${maximum+1}
    ), bases AS MATERIALIZED (
      SELECT product_id,base_stock FROM promotions
      UNION
      (SELECT id,stock FROM public.store_product WHERE id>0 AND type=0 AND relation_id=0
        AND is_presale_product=1 AND is_show=1 AND is_verify=1 AND is_del=0
        LIMIT ${maximum+1})
    ), inventory AS MATERIALIZED (
      SELECT kind,id,stock,quota FROM promotions
      UNION ALL SELECT 0,product_id,base_stock,NULL::integer FROM bases
    )
    SELECT kind,id,stock,quota FROM inventory
    UNION ALL
    SELECT s.type,s.id,s.stock,s.quota FROM inventory i JOIN public.store_product_attr_value s
      ON s.type=i.kind AND s.product_id=i.id WHERE s.is_retired=0
    LIMIT ${maximum+1}`);
  if (result.length !== 1) throw unavailable();
  return warmCounters(result[0]?.['QUERY PLAN']);
}

export function warmCounters(report: unknown) {
  if (!Array.isArray(report) || report.length !== 1) throw unavailable();
  const plan = report[0]?.Plan;
  const count = (key: string): number => {
    const n: unknown = plan?.[key];
    if (typeof n !== 'number' || !Number.isSafeInteger(n) || n<0) throw unavailable();
    return n;
  };
  const rows = count('Actual Rows'), hits = count('Shared Hit Blocks'), reads = count('Shared Read Blocks');
  if (rows > maximum) throw new HttpApiException('营销库存超过单次预热上限，未确认全量预热',409,409);
  if (count('Actual Loops') !== 1 || (rows && !hits && !reads)) throw unavailable();
  return { rows, shared_hits:hits, shared_reads:reads };
}

export async function warmMarketingStock(container: Container, actor: AdminAuthorityActor) {
  try {
    const report = await adminReadSnapshot(container,async ({db})=>{
      authorize(await loadAdminAuthorityReadActor(db,actor,grant));
      const result = await warm(db);
      await assertAdminLegacyProductReadDeadline(db,actor);
      return result;
    });
    // Keep the longer stock read outside the authority write barrier.
    return await withAdminAuthorityWriteTx(container,actor,grant,async (tx,live)=>{
      authorize(live);
      await recordLegacyMutation(tx,{adminId:actor.id,path:'system/hot_product_stock',method:'POST',
        type:'marketing_stock_warm',page:'预热营销商品库存',action:JSON.stringify(report)});
      authorize(await loadAdminAuthorityLiveActor(tx,actor,grant));
      await assertAdminLegacyProductReadDeadline(tx,actor);
      return report;
    });
  } catch (error) {
    if (error instanceof ApiException) throw error;
    throw unavailable();
  }
}
