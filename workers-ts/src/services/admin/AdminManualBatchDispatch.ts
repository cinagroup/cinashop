import { createHmac } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import { createContainerFromDb, type Container } from '@/lib/di';
import { expressCompany, storeOrderCartInfo as cart, systemLog } from '@/models/schema';
import { SupplierFulfillmentService } from '@/services/supplier/SupplierFulfillmentService';
import { ApiErrorCode, AuthException, ValidateException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx, type AdminAuthorityActor,
  type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { verifyDispatch } from './AdminLegacyDispatch';
import { dispatchInput } from './AdminLegacyDispatchInput';
import { changed, lockDispatchParcel, resolveDispatchChannel, verifyPendingParcel } from './AdminLegacyDispatchScope';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';

interface Item { id: number; code: string; number: string }
const page = '平台订单手动批量发货', type = 'admin_order_dispatch';

export function manualDispatch(container: Container, env: Env, actor: AdminAuthorityActor,
  supplierId: number, items: Item[], confirmation?: { tag: string; key: string }) {
  const prefix = supplierId ? 'supplier_' : '', grant = prefix + 'manual_dispatch.manage';
  function authorize(live: AdminAuthorityLiveActor) {
    if (live.divisionId || (live.level !== 0 && (!live.keys.has(grant) ||
      !live.keys.has(prefix + 'order_dispatch.manage') || !hasAdminPermission(live.keys, 'order.manage'))))
      throw new AuthException('无权手动批量发货', ApiErrorCode.ERR_AUTH);
  }
  const sign = (purpose: string, value: unknown) => createHmac('sha256', env.APP_KEY)
    .update(JSON.stringify([type, purpose, grant, actor.id, actor.authVersion, actor.expiresAt, supplierId, items, value]))
    .digest('hex');

  return withAdminAuthorityWriteTx(container, actor, grant, async (tx, live) => {
    authorize(live);
    const check = async () => {
      authorize(await loadAdminAuthorityLiveActor(tx, actor, grant));
      await assertAdminLegacyProductReadDeadline(tx, actor);
    };
    const path = confirmation ? '/order/dispatch/' + confirmation.key : '';
    const logs = () => tx.select().from(systemLog).where(and(eq(systemLog.type, type), eq(systemLog.path, path)))
      .limit(2).for('share', { noWait: true });
    if (confirmation) await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${type}), hashtext(${path}))`);
    const previous = confirmation ? await logs() : [];
    const replay = previous.length !== 0;
    const cartVersion = async (id: number) => sign('cart', await tx.select({
      id: cart.id, version: sql<string>`xmin::text`, tuple: sql<string>`ctid::text`,
    }).from(cart).where(eq(cart.oid, id)).orderBy(cart.id).limit(201));

    // Preview takes the same locks as submission, with no persistent changes.
    // A replay checks the signed dispatch evidence without requiring an active carrier.
    async function prepare(item: Item) {
      const [carrier] = replay ? [] : await tx.select({ name: expressCompany.name }).from(expressCompany)
        .where(and(eq(expressCompany.code, item.code), eq(expressCompany.isShow, 1), eq(expressCompany.status, 1)))
        .limit(1).for('share', { noWait: true });
      if (!replay && !carrier) throw new ValidateException('未找到启用的快递公司');
      const command = dispatchInput({ delivery_code: item.code, delivery_id: item.number,
        delivery_name: carrier?.name ?? item.code, ...(supplierId ? { supplier_id: supplierId } : {}) },
        confirmation?.key ?? crypto.randomUUID(), !!supplierId, false);
      const { rootId, row } = await lockDispatchParcel(tx, env, item.id, command);
      if (row.productType !== 0 || row.pid < 0) throw changed();
      if (!replay) await verifyPendingParcel(tx, row, rootId, command);
      const input = replay ? { ...command.input, deliveryName: row.deliveryName }
        : await resolveDispatchChannel(tx, row, command);
      return { command, rootId, row, input, carts: await cartVersion(item.id) };
    }
    const parcels: Awaited<ReturnType<typeof prepare>>[] = [];
    for (const item of items) parcels.push(await prepare(item));
    const orders = parcels.map(({ row, input }) => ({ id: row.id, order_id: row.orderId, total_num: row.totalNum,
      delivery_name: input.deliveryName, delivery_code: input.deliveryCode, delivery_id: input.deliveryId }));
    if (!replay) {
      const tag = '"' + sign('preview', parcels.map(({ rootId, row, input, carts }) =>
        [rootId, row, input, carts])) + '"';
      if (!confirmation) {
        await check();
        return { tag, preview: { supplier_id: supplierId, orders, count: items.length,
          confirmation: 'dispatch:' + items.length + ':' + tag.slice(1, -1) } };
      }
      if (confirmation.tag !== tag) throw changed();
      const fulfillment = new SupplierFulfillmentService(createContainerFromDb(tx), env);
      for (const { row, input } of parcels) {
        const result = await fulfillment.deliver(supplierId, row.id, input, { expectedStoreId: 0, expectedRootStoreId: 0 });
        if (result.order_id !== row.id || result.idempotent || result.split || result.remaining_order_id !== null) throw changed();
      }
    }
    if (!confirmation) throw changed();
    const verify = async () => {
      const evidence = [];
      for (const { command, rootId, row, input, carts } of parcels) {
        const current = await lockDispatchParcel(tx, env, row.id, command);
        const expected = { ...row, ...input, status: 1 };
        if (current.rootId !== rootId || JSON.stringify(current.row) !== JSON.stringify(expected)
          || await cartVersion(row.id) !== carts) throw changed();
        const result = { order_id: row.id, remaining_order_id: null, split: false };
        evidence.push(await verifyDispatch(tx, row, rootId, result, row.totalNum, input));
      }
      return 'manual:' + sign('receipt', [confirmation, evidence]);
    };
    const action = await verify();
    if (!replay) {
      await recordLegacyMutation(tx, { type, path, adminId: actor.id, page, method: 'GET', action });
      if (action !== await verify()) throw changed();
    }
    const entries = replay ? previous : await logs();
    if (entries.length !== 1 || entries[0].adminId !== actor.id || entries[0].method !== 'GET' ||
      entries[0].page !== page || entries[0].merchantId || entries[0].storeId || entries[0].action !== action) throw changed();
    await check();
    return { supplier_id: supplierId, request_key: confirmation.key, count: items.length,
      order_ids: items.map(item => item.id), idempotent: replay };
  });
}
