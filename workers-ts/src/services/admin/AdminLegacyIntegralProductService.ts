import { and, eq, sql } from 'drizzle-orm';
import { createContainerFromDb, type Container, type DbClient } from '@/lib/di';
import { storeIntegral, storeProduct, systemForm, systemLog } from '@/models/schema';
import { integralPurchaseLimit } from '@/services/activity/IntegralPurchaseAdmission';
import { lockShippingTemplateBindings } from '@/services/product/ShippingTemplateLifecycleService';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx, type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { integralBatchOwner, type IntegralBatchReceipt } from './AdminIntegralBatchData';
import { AdminIntegralBatchService } from './AdminIntegralBatchService';
import { hasAdminPermission } from './AdminPermissionService';
import { activityFlag, activityHash, activityInteger, activityText } from './AdminSeckillActivityInput';

type Row = typeof storeIntegral.$inferSelect;
type Action = { kind: 'delete' } | { kind: 'visibility'; status: number } | { kind: 'update'; body: Record<string, unknown> };
const conflict = () => new HttpApiException('积分商品或来源已变化，请刷新后重试', 409, 409);
const invalid = () => new ValidateException('积分商品参数无效');
const capability = 'activity.manage';
const base = '/adminapi/marketing/integral';

function requireClone(live: AdminAuthorityLiveActor) {
  if (live.level !== 0 && !hasAdminPermission(live.keys, 'integral_batch.manage'))
    throw new AuthException('缺少积分商品批量添加权限', ApiErrorCode.ERR_AUTH);
}

// Reject a suppressed or rewritten receipt before releasing the outer transaction.
// Replay only checks the immutable journal. Later orders may have changed stock.
async function verifyReceipt(tx: DbClient, adminId: number, result: IntegralBatchReceipt) {
  if (result.count !== 1 || result.products.length !== 1) throw Error('积分商品回执数量错误');
  const path = '/activity/integral-batch/request/' + result.request_id;
  const item = result.products[0], digest = await activityHash({ is_show: result.is_show, products: result.products });
  const entries = [
    [path, 'create;count=1;show=' + result.is_show + ';payload=' + result.payload_hash + ';result=' + digest],
    [path + '/items/' + item.product_id, 'create;source=' + item.product_id + ';id=' + item.integral_id + ';payload=' + result.payload_hash],
  ];
  for (const [key, value] of entries) {
    const rows = await tx.select({ action: systemLog.action, method: systemLog.method }).from(systemLog)
      .where(and(eq(systemLog.adminId, adminId), eq(systemLog.type, 'integral_batch'), eq(systemLog.path, key))).limit(2);
    if (rows.length !== 1 || rows[0].method !== 'POST' || rows[0].action !== value) throw Error('积分商品回执核对失败');
  }
}

export function createIntegralProduct(container: Container, actor: AdminAuthorityActor, body: Record<string, unknown>) {
  return withAdminAuthorityWriteTx(container, actor, capability, async (tx, live) => {
    requireClone(live);
    if (!Array.isArray(body.products) || body.products.length !== 1) throw invalid();
    // The established author runs in a savepoint on our locked Admin session,
    // sharing the original request UUID, graph validation and SKU identity locks.
    const result = await new AdminIntegralBatchService(createContainerFromDb(tx)).create(body, { id: live.id });
    await tx.execute(sql`SET CONSTRAINTS ALL IMMEDIATE`);
    await verifyReceipt(tx, live.id, result);
    requireClone(await loadAdminAuthorityLiveActor(tx, actor, capability));
    return result;
  });
}

function changes(action: Action): Partial<Row> {
  if (action.kind === 'delete') return { isDel: 1 };
  if (action.kind === 'visibility') return { isShow: activityFlag(action.status), status: action.status };
  const input = action.body;
  if (!Object.keys(input).length || Object.keys(input).some(key => !['storeName', 'sort', 'num', 'onceNum', 'status'].includes(key))) throw invalid();
  const patch: Partial<Row> = {};
  if ('storeName' in input) {
    if (typeof input.storeName !== 'string' || /[\uD800-\uDFFF]/u.test(input.storeName)) throw invalid();
    patch.storeName = activityText(input.storeName, '积分商品名称', 256);
  }
  if ('sort' in input) patch.sort = activityInteger(input.sort, '排序');
  for (const key of ['num', 'onceNum'] as const) {
    if (!(key in input)) continue;
    const limit = input[key];
    if (!integralPurchaseLimit(limit)) throw invalid();
    patch[key] = limit;
  }
  if ('status' in input) patch.status = patch.isShow = activityFlag(input.status);
  return patch;
}

async function validateSource(tx: DbClient, row: Row) {
  const [source] = await tx.select().from(storeProduct).where(eq(storeProduct.id, row.productId)).for('share', { noWait: true });
  if (!source || source.id <= 0 || source.type !== row.type || source.relationId !== row.relationId ||
    source.productType !== row.productType || (await integralBatchOwner(tx, source, true)).issues.length) throw conflict();
  await lockShippingTemplateBindings(tx, [{ tempId: row.tempId, freight: row.freight, ownerType: row.type, relationId: row.relationId }]);
  if (row.status === 1 && row.isShow === 1) {
    if (!integralPurchaseLimit(row.num) || !integralPurchaseLimit(row.onceNum) || row.systemFormId < 0) throw conflict();
    if (row.systemFormId) {
      const [form] = await tx.select({ id: systemForm.id }).from(systemForm).where(and(eq(systemForm.id, row.systemFormId),
        eq(systemForm.isDel, 0), eq(systemForm.status, 1))).for('share', { noWait: true });
      if (!form) throw conflict();
    }
  }
}

export async function mutateIntegralProduct(container: Container, actor: AdminAuthorityActor, id: number, revision: string, action: Action) {
  if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647 || !/^[a-f0-9]{64}$/u.test(revision)) throw invalid();
  const patch = changes(action);
  return withAdminAuthorityWriteTx(container, actor, capability, async (tx, live) => {
    const [row] = await tx.select().from(storeIntegral).where(eq(storeIntegral.id, id)).for('no key update', { noWait: true });
    const remove = action.kind === 'delete';
    if (!row || (row.isDel !== 0 && !(remove && row.isDel === 1))) throw new NotFoundException('积分商品不存在');
    // A repeated delete may replay the exact last active representation only.
    if (await activityHash({ ...row, isDel: 0 }) !== revision) throw conflict();
    const expected = { ...row, ...patch };
    if (action.kind === 'update' || patch.status === 1) await validateSource(tx, expected);
    if ((Object.keys(patch) as (keyof Row)[]).some(key => patch[key] !== row[key])) {
      const [saved] = await tx.update(storeIntegral).set(patch).where(and(eq(storeIntegral.id, id), eq(storeIntegral.isDel, 0)))
        .returning({ id: storeIntegral.id });
      if (saved?.id !== id) throw conflict();
      const visibility = action.kind === 'visibility';
      const record = { adminId: live.id, type: 'integral_product', page: '积分商品', addTime: Math.floor(Date.now() / 1000),
        path: base + (visibility ? '/set_show/:id/:is_show' : '/:id'), method: remove ? 'DELETE' : visibility ? 'PUT' : 'POST',
        action: JSON.stringify({ id, operation: action.kind, status: expected.status, is_show: expected.isShow }) };
      const [log] = await tx.insert(systemLog).values(record).returning({ id: systemLog.id });
      if (!log) throw Error('积分商品审计写入失败');
      await tx.execute(sql`SET CONSTRAINTS ALL IMMEDIATE`);
      const [audit] = await tx.select().from(systemLog).where(eq(systemLog.id, log.id));
      if (!audit || (Object.keys(record) as (keyof typeof record)[]).some(key => audit[key] !== record[key]))
        throw Error('积分商品审计核对失败');
      const [actual] = await tx.select().from(storeIntegral).where(eq(storeIntegral.id, id));
      if (!actual || (Object.keys(expected) as (keyof Row)[]).some(key => actual[key] !== expected[key]))
        throw Error('积分商品写入核对失败');
    }
    await loadAdminAuthorityLiveActor(tx, actor, capability);
    return action.kind === 'update' ? { id } : null;
  });
}
