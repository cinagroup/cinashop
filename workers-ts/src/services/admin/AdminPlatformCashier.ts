import { and, count, desc, eq, gte, ilike, lte, type SQL } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { otherOrder, user } from '@/models/schema';
import { ApiErrorCode, AuthException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { loadAdminAuthorityReadActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { adminReadSnapshot } from './AdminReadSnapshot';
import { ADMIN_OFFLINE_READ_VERSION, adminOfflineId, projectAdminOfflineOrder, type AdminOfflineReadActor } from './AdminOfflineOrderReadService';

async function authorize(tx: DbClient, actor: AdminOfflineReadActor, grant: string) {
  const current = await loadAdminAuthorityReadActor(tx, actor, grant);
  if (current.divisionId !== 0 || (current.level !== 0 && (current.legacyRuleIds.length ||
    ![grant, 'order.view', 'supplier_order_statistics.view'].every(k => current.keys.has(k)))))
    throw new AuthException('无权查看平台收银', ApiErrorCode.ERR_AUTH);
}

export function assertPlatformCashierAccess(container: Container, actor: AdminOfflineReadActor) {
  return adminReadSnapshot(container, async ({db}) => {
    await authorize(db, actor, 'platform_cashier_code.view');
    await assertAdminLegacyProductReadDeadline(db, actor);
  });
}

const invalid = () => new ValidateException('请核对平台收银查询范围');
function day(input: string) {
  if (!/^\d{4}[-/]\d{2}[-/]\d{2}$/u.test(input) || (input[4] !== input[7])) throw invalid();
  const date = input.replaceAll('/', '-');
  const seconds = Date.parse(date+'T00:00:00Z') / 1000;
  if (!Number.isSafeInteger(seconds) || seconds < 28800 || seconds > 2147483647 ||
    new Date(seconds * 1000).toISOString().slice(0,10) !== date) throw invalid();
  return seconds - 28800;
}

function query(url: URL) {
  const params = url.searchParams;
  if (url.search.length > 1200 || new Set(params.keys()).size !== params.size ||
    [...params.keys()].some(k => !['order_id','name','add_time','page','limit'].includes(k))) throw invalid();
  const page = adminOfflineId(params.get('page') ?? '1'), limit = adminOfflineId(params.get('limit') ?? '20');
  const id = params.get('order_id'), name = params.get('name'), date = params.get('add_time');
  if (limit > 20 || page > 10000 || (id && (id.length > 32 || /[\s\p{Cc}\p{Cf}]/u.test(id))) ||
    (name && (!name.trim() || name.length > 64 || /[\p{Cc}\p{Cf}]/u.test(name)))) throw invalid();
  // Only independent platform cashier rows, never shop/staff receipts or
  // store_order purchases. The recorded paid bit selects rows, not evidence.
  const where: SQL[] = [eq(otherOrder.type,3), eq(otherOrder.paid,1), eq(otherOrder.storeId,0), eq(otherOrder.staffId,0)];
  if (id) where.push(eq(otherOrder.orderId,id));
  if (name) where.push(ilike(user.nickname, '%' + name.trim().replace(/[\\%_]/gu, '\\$&') + '%'));
  if (date) {
    const values = date.split(/\s+-\s+|\s*~\s*|,/u);
    if (values.length > 2) throw invalid();
    const from = day(values[0]), end = day(values.at(-1)!);
    if (from > end) throw invalid();
    where.push(gte(otherOrder.addTime, from), lte(otherOrder.addTime, Math.min(2147483647,end+86399)));
  }
  return { page, limit, filter: and(...where) };
}

export function listPlatformCashierRecords(container: Container, actor: AdminOfflineReadActor, url: URL) {
  const { page, limit, filter } = query(url);
  return adminReadSnapshot(container, async ({db}) => {
    await authorize(db, actor, 'platform_cashier_records.view');
    const deadline = Date.now() + 8000;
    const join = eq(user.uid, otherOrder.uid);
    const [total] = await db.select({value: count()}).from(otherOrder).leftJoin(user,join).where(filter);
    const records = await db.select({order:otherOrder, account:user}).from(otherOrder).leftJoin(user,join)
      .where(filter).orderBy(desc(otherOrder.id)).limit(limit).offset((page-1)*limit);
    const list = [];
    for (const {order,account} of records) {
      if (Date.now() > deadline) throw new ServiceUnavailableException('平台收银核验超时');
      const entry = await projectAdminOfflineOrder(db,order,account);
      list.push({ ...entry, phone: '' });
    }
    await assertAdminLegacyProductReadDeadline(db,actor);
    if (Date.now() > deadline) throw new ServiceUnavailableException('平台收银核验超时');
    return { scope:'platform', version:ADMIN_OFFLINE_READ_VERSION, page, limit, list, count:total.value };
  });
}
