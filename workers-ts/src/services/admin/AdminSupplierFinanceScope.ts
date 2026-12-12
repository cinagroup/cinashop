import { and, eq, gte, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { storeOrder, storeOrderCartInfo, storeOrderInvoice } from '@/models/schema';
import { supplierReadSnapshot } from '@/services/supplier/SupplierReadSupport';
import { ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, assertAdminAuthoritySession, loadAdminAuthorityReadActor,
  type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { legacyOrderParentMatches } from './AdminLegacyOrderReadSupport';

export type AdminSupplierFinanceScope = { actor: AdminAuthorityActor; supplierId: number | null };

/** supplier_id only narrows the platform's visible supplier orders. It is not an identity. */
export function supplierFinanceQuery(actor: AdminAuthorityActor, query: URLSearchParams, detail = false) {
  const params = new URLSearchParams(query);
  const selectors = params.getAll('supplier_id');
  params.delete('supplier_id');
  const id = selectors[0];
  if (selectors.length > 1 || (detail && params.size) ||
    (id && (!/^(?:0|[1-9]\d{0,9})$/.test(id) || Number(id) > 2147483647))) {
    throw new ValidateException('供应商财务查询参数无效');
  }
  return { params, scope: { actor, supplierId: id && id !== '0' ? Number(id) : null } };
}

export function supplierFinanceSnapshot<T>(container: Container, scope: AdminSupplierFinanceScope,
  permission: 'invoice.view' | 'refund.view', read: (db: DbClient) => Promise<T>) {
  assertAdminAuthoritySession(scope.actor);
  return supplierReadSnapshot(container, async db => {
    await loadAdminAuthorityReadActor(db, scope.actor, permission);
    const result = await read(db);
    await loadAdminAuthorityReadActor(db, scope.actor, permission);
    return result;
  }).catch(adminAuthorityWriteError);
}

/** Keep the same predicate for counts, rows and detail. A mixed payment root can
 * establish lineage, never stand in for a physical child. As with readSupplierCarts,
 * accept 0/0 legacy attribution only when all rows on the order use it. */
export function visibleSupplierFinanceOrder({ supplierId }: AdminSupplierFinanceScope) {
  return and(gte(storeOrder.supplierId, 1), supplierId === null ? undefined : eq(storeOrder.supplierId, supplierId),
    gte(storeOrder.uid, 0), gte(storeOrder.storeId, 0), eq(storeOrder.isDel, 0), eq(storeOrder.isSystemDel, 0),
    eq(storeOrder.paid, 1), gte(storeOrder.pid, 0), legacyOrderParentMatches,
    sql`(${storeOrder.pid} = 0 OR EXISTS (SELECT 1 FROM ${storeOrder} root
      WHERE root.id=${storeOrder.pid} AND root.paid=1 AND root.pay_type=${storeOrder.payType}))`,
    sql`EXISTS (SELECT 1 FROM ${storeOrderCartInfo} line WHERE line.oid=${storeOrder.id}
      GROUP BY line.oid HAVING count(*) BETWEEN 1 AND 200 AND sum(line.cart_num)=${storeOrder.totalNum}
        AND bool_and((line.uid=${storeOrder.uid} AND line.cart_num>0 AND line.is_gift IN (0,1)
          AND octet_length(line.cart_info) BETWEEN 1 AND 65536) IS TRUE)
        AND sum(octet_length(line.cart_info))<=524288
        AND (bool_and((line.type=0 AND line.relation_id=0) IS TRUE)
          OR bool_and((line.type IN (0,2) AND line.relation_id=${storeOrder.supplierId}) IS TRUE)))`);
}

export function visibleSupplierInvoice(scope: AdminSupplierFinanceScope) {
  return and(visibleSupplierFinanceOrder(scope), eq(storeOrderInvoice.uid, storeOrder.uid),
    eq(storeOrderInvoice.category, 'order'), eq(storeOrderInvoice.isPay, 1), eq(storeOrderInvoice.isDel, 0),
    sql`NOT EXISTS (SELECT 1 FROM ${storeOrderInvoice} other WHERE other.is_del=0
      AND other.id<>${storeOrderInvoice.id} AND (other.order_id=${storeOrder.id}
        OR (${storeOrder.pid}>0 AND other.order_id=${storeOrder.pid})))`);
}
