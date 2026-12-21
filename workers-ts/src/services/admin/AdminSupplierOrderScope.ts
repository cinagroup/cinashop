import { and, eq, sql } from 'drizzle-orm';
import { systemSupplier } from '@/models/schema';
import type { DbClient } from '@/lib/di';
import { NotFoundException, ValidateException } from '@/utils/errors';

export function supplierSelector(query: URLSearchParams) {
  const id = query.get('supplier_id');
  if (!id || query.getAll('supplier_id').length !== 1 || !/^[1-9]\d{0,9}$/u.test(id) || Number(id) > 2147483647)
    throw new ValidateException('请选择供应商');
  return { type: 'supplier' as const, supplierId: Number(id) };
}
export async function requireActiveSupplier(tx: DbClient, id: number) {
  const [row] = await tx.select({ id: systemSupplier.id, version: sql<string>`xmin::text` }).from(systemSupplier)
    .where(and(eq(systemSupplier.id, id), eq(systemSupplier.isDel, 0), eq(systemSupplier.isShow, 1),
      sql`btrim(${systemSupplier.supplierName})<>''`));
  if (!row) throw new NotFoundException('供应商不可用');
  return row;
}
