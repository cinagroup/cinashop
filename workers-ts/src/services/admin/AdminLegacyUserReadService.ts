import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
import { adminUserSourceCounts, parseAdminUserListQuery } from './AdminUserListService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { withTx, type Container, type DbClient } from '@/lib/di';
import { legacyCategory, storeProduct, storeProductLog, user, userLabel, userLabelRelation } from '@/models/schema';
import { productVisitTimeKey } from '@/services/product/ProductExperienceService';
import { NotFoundException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, assertAdminAuthoritySession, loadAdminAuthorityReadActor,
  type AdminAuthorityActor } from './AdminAuthorityWriteService';

const invalid = () => new ValidateException('用户查询参数无效');
function userId(raw: string | undefined, allowZero = false) {
  if (allowZero && raw === '0') return 0;
  if (!raw || !/^[1-9]\d{0,9}$/u.test(raw) || Number(raw) > 2_147_483_647) throw invalid();
  return Number(raw);
}
function pagination(params: URLSearchParams) {
  if ([...params.keys()].some(key => !['page', 'limit'].includes(key) || params.getAll(key).length !== 1))
    throw invalid();
  const page = userId(params.get('page') ?? '1'), limit = userId(params.get('limit') ?? '20');
  if (page > 10_000 || limit > 100) throw invalid();
  return { page, limit };
}
export const existingDirectoryUser = () => and(eq(user.isDel, 0), isNull(user.deleteTime));
async function requireUser(tx: DbClient, uid: number) {
  const [found] = await tx.select({ uid: user.uid }).from(user).where(and(eq(user.uid, uid), existingDirectoryUser())).limit(1);
  if (!found) throw new NotFoundException('用户不存在');
}

export const visibleDirectoryLabels = () => and(eq(legacyCategory.ownerId, 0), eq(legacyCategory.type, 0),
  eq(legacyCategory.relationId, 0), eq(legacyCategory.group, 0), eq(legacyCategory.isShow, 1),
  eq(userLabel.type, 0), eq(userLabel.relationId, 0), eq(userLabel.status, 1));
const assignments = (uid: number) => and(eq(userLabelRelation.uid, uid), eq(userLabelRelation.type, 0),
  eq(userLabelRelation.relationId, 0), eq(userLabelRelation.labelId, userLabel.id));

async function selectedLabels(tx: DbClient, uid: number) {
  const labels = await tx.select({ id: userLabel.id, label_name: userLabel.name, color: userLabel.color,
    relation_id: sql<number>`max(${userLabelRelation.id})::int` })
    .from(userLabelRelation).innerJoin(userLabel, assignments(uid))
    .innerJoin(legacyCategory, eq(legacyCategory.id, userLabel.labelCate)).where(visibleDirectoryLabels())
    .groupBy(userLabel.id, userLabel.name, userLabel.color).orderBy(asc(sql`min(${userLabelRelation.id})`)).limit(1001);
  if (labels.length > 1000) throw new ValidateException('用户标签过多，请核对');
  return labels;
}

const identity = { uid: user.uid, nickname: user.nickname, avatar: user.avatar, status: user.status,
  level: user.level, group_id: user.groupId, spread_uid: user.spreadUid, spread_count: user.spreadCount,
  add_time: user.addTime };

export class AdminLegacyUserReadService {
  constructor(private readonly container: Container, private readonly actor: AdminAuthorityActor) {}

  private snapshot<T>(read: (db: DbClient) => Promise<T>) {
    assertAdminAuthoritySession(this.actor);
    return withTx(this.container, async tx => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      await tx.execute(sql`SELECT set_config('statement_timeout',
        LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='statement_timeout'),0),5000)::text || 'ms',true)`);
      await loadAdminAuthorityReadActor(tx, this.actor, 'user.view');
      const result = await read(tx);
      await loadAdminAuthorityReadActor(tx, this.actor, 'user.view');
      return result;
    }).catch(adminAuthorityWriteError);
  }

  sourceHeader(params: URLSearchParams) {
    const unique = new Map<string, string>();
    for (const [key, value] of params) {
      if (unique.has(key)) throw invalid();
      unique.set(key, value);
    }
    const query = parseAdminUserListQuery(Object.fromEntries(unique));
    return this.snapshot(async tx => {
      const result = await adminUserSourceCounts(tx, query);
      await assertAdminLegacyProductReadDeadline(tx, this.actor);
      return result;
    });
  }

  detail(raw: string | undefined, params: URLSearchParams) {
    const uid = userId(raw);
    if ([...params.keys()].length) throw invalid();
    return this.snapshot(async tx => {
      // Only the contact and account fields used by the existing Admin user
      // detail. No password, documents, login addresses or arbitrary JSON.
      const [row] = await tx.select({ ...identity, phone: user.phone, account: user.account,
        now_money: user.nowMoney, integral: user.integral, brokerage_price: user.brokeragePrice })
        .from(user).where(and(eq(user.uid, uid), existingDirectoryUser())).limit(1);
      if (!row) throw new NotFoundException('用户不存在');
      return { ...row, label_id: await selectedLabels(tx, uid) };
    });
  }

  one(raw: string | undefined, params: URLSearchParams) {
    const uid = userId(raw);
    if ([...params.keys()].length) throw invalid();
    return this.snapshot(async tx => {
      const [row] = await tx.select({ ...identity, pay_count: user.payCount, is_promoter: user.isPromoter,
        is_money_level: user.isMoneyLevel }).from(user).where(and(eq(user.uid, uid), existingDirectoryUser())).limit(1);
      if (!row) throw new NotFoundException('用户不存在');
      return row;
    });
  }

  visits(raw: string | undefined, params: URLSearchParams) {
    const uid = userId(raw);
    const { page, limit } = pagination(params);
    return this.snapshot(async tx => {
      await requireUser(tx, uid);
      // Match user/visit_list's product footprint, never raw URL/IP analytics.
      // Apply the product join to the count as well so removed products cannot
      // inflate the total or leave gaps at the end of the list.
      const where = and(eq(storeProductLog.uid, uid), eq(storeProductLog.type, 'visit'),
        isNull(storeProductLog.deleteTime), eq(storeProduct.isDel, 0));
      const onProduct = eq(storeProduct.id, storeProductLog.productId);
      const [total] = await tx.select({ count: sql<number>`count(distinct ${storeProductLog.productId})::int` })
        .from(storeProductLog).innerJoin(storeProduct, onProduct).where(where);
      const latest = sql<number>`max(${storeProductLog.addTime})::int`;
      const rows = await tx.select({ id: sql<number>`max(${storeProductLog.id})::int`,
        product_id: storeProductLog.productId, add_time: latest, store_name: storeProduct.storeName,
        image: storeProduct.image, product_price: storeProduct.price, stock: storeProduct.stock, is_show: storeProduct.isShow })
        .from(storeProductLog).innerJoin(storeProduct, onProduct).where(where)
        .groupBy(storeProductLog.productId, storeProduct.storeName, storeProduct.image, storeProduct.price,
          storeProduct.stock, storeProduct.isShow)
        .orderBy(desc(latest), desc(storeProductLog.productId)).limit(limit).offset((page - 1) * limit);
      const now = Math.floor(Date.now() / 1000);
      const list = rows.map(row => ({ ...row, time_key: productVisitTimeKey(row.add_time, now) }));
      return { list, count: total.count, time: [...new Set(list.map(row => row.time_key))], page, limit };
    });
  }

  labels(raw: string | undefined, params: URLSearchParams) {
    const uid = userId(raw, true);
    if ([...params.keys()].length) throw invalid();
    return this.snapshot(async tx => {
      if (uid) await requireUser(tx, uid);
      const selected = uid ? sql<boolean>`EXISTS (SELECT 1 FROM ${userLabelRelation} WHERE ${assignments(uid)})` : sql<boolean>`false`;
      const rows = await tx.select({ category: legacyCategory.id, name: legacyCategory.name,
        sort: legacyCategory.sort, id: userLabel.id, label_name: userLabel.name, color: userLabel.color, disabled: selected })
        .from(userLabel).innerJoin(legacyCategory, eq(legacyCategory.id, userLabel.labelCate)).where(visibleDirectoryLabels())
        .orderBy(desc(legacyCategory.sort), asc(legacyCategory.id), desc(userLabel.sort), asc(userLabel.id)).limit(5001);
      if (rows.length > 5000) throw new ValidateException('用户标签目录过大，请核对');
      type Category = { id: number; name: string; sort: number; label: Array<{
        id: number; label_cate: number; label_name: string; name: string; color: string; disabled: boolean;
      }> };
      const grouped = new Map<number, Category>();
      for (const row of rows) {
        const category: Category = grouped.get(row.category) ?? { id: row.category, name: row.name, sort: row.sort, label: [] };
        category.label.push({ id: row.id, label_cate: row.category, label_name: row.label_name, name: row.label_name,
          color: row.color, disabled: row.disabled });
        grouped.set(row.category, category);
      }
      return [...grouped.values()];
    });
  }
}
