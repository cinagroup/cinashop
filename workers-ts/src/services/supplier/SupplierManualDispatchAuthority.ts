import { sql } from 'drizzle-orm';
import { PgTransaction } from 'drizzle-orm/pg-core';
import { withTx, type Container, type DbClient } from '@/lib/di';
import { adminAuthorityWriteError } from '@/services/admin/AdminAuthorityWriteService';
import { ValidateException } from '@/utils/errors';
import { supplierManualDispatchGrants } from './SupplierPermissionService';
import { assertSupplierVideoAuthority, type SupplierVideoActor } from './SupplierVideoAuthority';

export async function withSupplierManualDispatch<T>(container: Container, actor: SupplierVideoActor,
  work: (tx: DbClient) => Promise<T>) {
  if (container.db instanceof PgTransaction) throw new ValidateException('请在独立事务内确认发货');
  return withTx(container, async tx => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL READ COMMITTED`);
    await tx.execute(sql`SET LOCAL statement_timeout='5s'`);
    await tx.execute(sql`SET LOCAL lock_timeout='2s'`);
    await tx.execute(sql`SET LOCAL idle_in_transaction_session_timeout='5s'`);
    await tx.execute(sql`LOCK TABLE ONLY public.system_admin, ONLY public.system_supplier,
      ONLY public.system_role, ONLY public.system_menus IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
    await assertSupplierVideoAuthority(tx, actor, supplierManualDispatchGrants);
    const result = await work(tx);
    await assertSupplierVideoAuthority(tx, actor, supplierManualDispatchGrants);
    return result;
  }).catch(adminAuthorityWriteError);
}
