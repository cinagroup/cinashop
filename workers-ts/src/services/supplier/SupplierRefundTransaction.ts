import { sql } from 'drizzle-orm';
import { PgTransaction } from 'drizzle-orm/pg-core';
import { withTx, type Container, type DbClient } from '@/lib/di';
import { ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { assertSupplierVideoAuthority, type SupplierVideoActor } from './SupplierVideoAuthority';

export async function withSupplierRefundTx<T>(container: Container, actor: SupplierVideoActor, grants: readonly string[],
  write: boolean, work: (tx: DbClient) => Promise<T>, conflict: () => Error) {
  if (container.db instanceof PgTransaction) throw new ValidateException('请在独立事务核对售后');
  try {
    return await withTx(container, async tx => {
      await tx.execute(sql.raw(write ? 'SET TRANSACTION ISOLATION LEVEL READ COMMITTED'
        : 'SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY'));
      await tx.execute(sql`SELECT set_config('lock_timeout',LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='lock_timeout'),0),2000)::text||'ms',true),
        set_config('statement_timeout',LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='statement_timeout'),0),5000)::text||'ms',true)`);
      if (write) await tx.execute(sql`LOCK TABLE ONLY public.system_admin, ONLY public.system_supplier,
        ONLY public.system_role, ONLY public.system_menus IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
      await assertSupplierVideoAuthority(tx, actor, grants);
      const result = await work(tx);
      await assertSupplierVideoAuthority(tx, actor, grants);
      return result;
    });
  } catch (error) {
    let cause = error;
    for (let i = 0; i < 8 && cause && typeof cause === 'object'; i++) {
      const code = 'code' in cause ? String(cause.code) : '';
      if (['55P03', '40P01', '40001'].includes(code)) throw conflict();
      if (['42501', '42P01', '42703', '57014'].includes(code))
        throw new ServiceUnavailableException('供应商售后暂不可用');
      cause = 'cause' in cause ? cause.cause : undefined;
    }
    throw error;
  }
}
