import { and, eq, inArray, sql } from 'drizzle-orm';
import { PgTransaction } from 'drizzle-orm/pg-core';
import { withTx, type Container, type DbClient } from '@/lib/di';
import { systemAdmin, systemLog, systemRole, systemSupplier } from '@/models/schema';
import { saveConfirmedReceipt, type ReceiptTarget } from '@/services/printing/ConfirmedReceiptJob';
import { ApiErrorCode, AuthException, HttpApiException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { resolveSupplierRoleAssignment } from './SupplierPermissionService';
import { assertSupplierVideoAuthority, type SupplierVideoActor } from './SupplierVideoAuthority';

const grants = ['supplier.order.view', 'supplier.print.manage'];
const conflict = () => new HttpApiException('供应商权限或打印任务已变化，请核对任务记录', 409, 409);

async function authorize(tx: DbClient, actor: SupplierVideoActor) {
  await assertSupplierVideoAuthority(tx, actor, grants);
  const [account] = await tx.select({ primary: systemSupplier.adminId, roles: systemAdmin.roles })
    .from(systemAdmin).innerJoin(systemSupplier, eq(systemAdmin.relationId, systemSupplier.id))
    .where(and(eq(systemAdmin.id, actor.id), eq(systemSupplier.id, actor.supplierId)));
  if (!account) throw conflict();
  if (account.primary === actor.id) return;
  // Historical menu mappings alone cannot authorize a confirmed GET action.
  const roles = await resolveSupplierRoleAssignment(tx, account.roles, actor.supplierId);
  if (!roles.roleIds.length || roles.missingRoleIds.length) throw new AuthException('请核对供应商角色', ApiErrorCode.ERR_AUTH);
  const rows = await tx.select({ rules: systemRole.rules }).from(systemRole)
    .where(and(inArray(systemRole.id, roles.roleIds), eq(systemRole.relationId, actor.supplierId),
      eq(systemRole.type, 4), eq(systemRole.status, 1)));
  const direct = new Set(rows.flatMap(row => row.rules.split(',').map(rule => rule.trim())));
  if (!direct.has('supplier.print.manage') || !(direct.has('supplier.order.view') || direct.has('supplier.order.manage')))
    throw new AuthException('需要供应商订单查看和打印管理权限', ApiErrorCode.ERR_AUTH);
}

export async function enqueueSupplierReceipt(container: Container, actor: SupplierVideoActor,
  target: ReceiptTarget, assignmentConfigured: boolean) {
  if (container.db instanceof PgTransaction) throw new ValidateException('请在独立事务确认打印');
  try {
    return await withTx(container, async tx => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL READ COMMITTED`);
      await tx.execute(sql`SELECT set_config('lock_timeout',LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='lock_timeout'),0),2000)::text||'ms',true),
        set_config('statement_timeout',LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='statement_timeout'),0),5000)::text||'ms',true)`);
      await tx.execute(sql`LOCK TABLE ONLY public.system_admin, ONLY public.system_supplier, ONLY public.system_role IN SHARE MODE NOWAIT`);
      await authorize(tx, actor);
      const result = await saveConfirmedReceipt(tx, { actorId: actor.id, actorType: 'supplier', supplierId: actor.supplierId },
        target, assignmentConfigured, async action => {
          const event = { adminId: actor.id, merchantId: actor.supplierId, storeId: 0, method: 'GET',
            path: '/supplierapi/order/print/:id', type: 'supplier_order_print', page: '供应商订单打印',
            action, addTime: Math.floor(Date.now() / 1000) };
          const [saved] = await tx.insert(systemLog).values(event).returning({ id: systemLog.id });
          if (!saved || saved.id < 1) throw conflict();
          await tx.execute(sql`SET CONSTRAINTS ALL IMMEDIATE`);
          const [row] = await tx.select().from(systemLog).where(eq(systemLog.id, saved.id));
          if (!row || (Object.keys(event) as (keyof typeof event)[]).some(k => event[k] !== row[k])) throw conflict();
        });
      await authorize(tx, actor);
      return result;
    });
  } catch (error) {
    let cause = error;
    for (let depth = 0; depth < 8 && cause && typeof cause === 'object'; depth++) {
      const code = 'code' in cause ? String(cause.code) : '';
      if (['55P03', '40P01', '40001', '23505'].includes(code)) throw conflict();
      if (['42501', '42P01', '42703', '57014'].includes(code))
        throw new ServiceUnavailableException('供应商打印暂不可用');
      cause = 'cause' in cause ? cause.cause : undefined;
    }
    throw error;
  }
}
