import { and, eq, inArray, sql } from 'drizzle-orm';
import { createContainerFromDb, withTx, type Container, type DbClient } from '@/lib/di';
import { storeCouponIssueUser, storeCouponUser, storeProduct } from '@/models/schema';
import { actorInDatabase, type BuyerReviewActor } from '@/services/order/BuyerReviewSession';
import { publicOrdinaryProductIdentitySql } from '@/services/product/OrdinaryProductReadData';
import { readProductCouponRules, renderProductCouponRules } from '@/services/product/ProductCouponRulePolicy';
import { couponClaimUseWindow, membershipCouponIssueAdmission, ordinaryCouponClaimLimitAdmission, ordinaryCouponIssueAdmission } from './CouponClaimAdmission';
import { readMembershipCouponEligibility } from './MembershipCouponService';
import { publicProductPictures, renderProductPictures } from './ProductAssetPolicy';
import { V2CouponCompatibilityService, type LegacyCouponQuery } from './V2CouponCompatibilityService';
import { ValidateException } from '@/utils/errors';

const invalid = () => new ValidateException('领券中心资料无效，请重新读取');
const sorts = ['default','latest-asc','latest-desc','value-asc','value-desc'] as const;
export type CouponCenterSort = typeof sorts[number];
export type CouponCenterFilter = 'all' | '-1' | '0' | '1' | '2' | '3';
export function couponCenterId(raw: string | undefined) {
  if (!raw || !/^[1-9]\d{0,9}$/u.test(raw) || Number(raw) > 2147483647) throw invalid();
  return Number(raw);
}
export function couponCenterQuery(url: string) {
  const params = new URL(url).searchParams;
  if ([...params.keys()].some(key => !['type','sort','page','limit'].includes(key) || params.getAll(key).length !== 1)) throw invalid();
  const filter = params.get('type') ?? 'all', sort = params.get('sort') ?? 'default';
  if (!['all','-1','0','1','2','3'].includes(filter) || !sorts.includes(sort as CouponCenterSort)) throw invalid();
  const positive = (name: string, fallback: number, maximum: number) => {
    const raw = params.get(name); if (raw === null) return fallback;
    if (!/^[1-9]\d{0,9}$/u.test(raw) || Number(raw) > maximum) throw invalid();
    return Number(raw);
  };
  const page = positive('page', 1, 1000), limit = positive('limit', 20, 20);
  if ((page - 1) * limit >= 10000) throw invalid();
  const query: LegacyCouponQuery = { page, limit, type: filter === 'all' ? undefined : Number(filter) as LegacyCouponQuery['type'],
    productId: 0, brandId: 0, defaultOrder: sort === 'default' ? '1' : '', timeOrder: sort.startsWith('latest-') ? sort.slice(7) : '',
    priceOrder: sort.startsWith('value-') ? sort.slice(6) : '' };
  return { query, filter: filter as CouponCenterFilter, sort: sort as CouponCenterSort };
}
const money = (value: string) => {
  if (!/^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/u.test(value)) throw invalid();
  const [whole, part = ''] = value.split('.'); return whole + '.' + part.padEnd(2, '0');
};
const title = (value: string) => value.replace(/<[^>]*>/gu, '').replace(/[\u0000-\u001f\u007f]/gu, '').slice(0,255);
const epoch = (value: Date | null) => value === null ? null : Math.floor(value.getTime() / 1000);
type Receipt = { receivedCount: number; latestCouponUserId: number | null; ownedCount: number; historicalCount: number };
const emptyReceipt = (): Receipt => ({ receivedCount: 0, latestCouponUserId: null, ownedCount: 0, historicalCount: 0 });

/** Current-member history only. Surviving issuance logs prove grants even
 * when an owned row or the issue itself is no longer visible. */
async function receipts(db: DbClient, uid: number, ids: number[]) {
  if (!uid || !ids.length) return new Map<number, Receipt>();
  const [owned, evidence] = await Promise.all([
    db.select({ id: storeCouponUser.issueCouponId, n: sql<number>`count(*)::int`, latest: sql<number>`max(${storeCouponUser.id})::int` })
      .from(storeCouponUser).where(and(eq(storeCouponUser.uid,uid),inArray(storeCouponUser.issueCouponId,ids))).groupBy(storeCouponUser.issueCouponId),
    db.select({ id: storeCouponIssueUser.issueCouponId, n: sql<number>`count(*)::int` })
      .from(storeCouponIssueUser).where(and(eq(storeCouponIssueUser.uid,uid),inArray(storeCouponIssueUser.issueCouponId,ids))).groupBy(storeCouponIssueUser.issueCouponId),
  ]);
  return new Map(ids.map(id => {
    const row = owned.find(value => value.id === id), log = evidence.find(value => value.id === id);
    const ownedCount = Number(row?.n ?? 0), historicalCount = Number(log?.n ?? 0);
    return [id, { receivedCount: Math.max(ownedCount,historicalCount), latestCouponUserId: row?.latest ?? null, ownedCount, historicalCount }];
  }));
}

export class CouponCenterReadService {
  constructor(private readonly container: Container, private readonly actor?: BuyerReviewActor,
    private readonly authorize: () => Promise<void> = async () => {}) {}
  private get uid() { return this.actor?.uid ?? 0; }
  private async snapshot<T>(work: (db: DbClient) => Promise<T>) {
    await this.authorize();
    const result = await withTx(this.container, async db => {
      await db.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      await db.execute(sql`SET LOCAL statement_timeout='5s'`);
      await db.execute(sql`SET LOCAL lock_timeout='250ms'`);
      await db.execute(sql`SET LOCAL idle_in_transaction_session_timeout='5s'`);
      if (this.actor) await actorInDatabase(db,this.actor);
      return work(db);
    });
    await this.checkActor();
    return result;
  }
  private async checkActor() {
    await this.authorize();
    if (this.actor) await actorInDatabase(this.container.db,this.actor);
  }

  async list(input: ReturnType<typeof couponCenterQuery>, appKey?: string) {
    const result = await this.snapshot(async db => {
      const now = new Date(), { issues, total, productsByIssue } = await new V2CouponCompatibilityService(createContainerFromDb(db)).centerPage(input.query,now);
      const ids = issues.map(issue => issue.id), sampleIds = [...new Set([...productsByIssue.values()].flat().map(row => row.id))];
      const [history, rules, member, products] = await Promise.all([
        receipts(db,this.uid,ids), readProductCouponRules(db,issues.map(row => row.rule)),
        this.uid && issues.some(row => row.category === 2) ? readMembershipCouponEligibility(db,this.uid,Math.floor(now.getTime()/1000)) : null,
        sampleIds.length ? db.select({ id:storeProduct.id, image:storeProduct.image, type:storeProduct.type, relationId:storeProduct.relationId, name:storeProduct.storeName })
          .from(storeProduct).where(and(inArray(storeProduct.id,sampleIds),publicOrdinaryProductIdentitySql(),eq(storeProduct.isVipProduct,0))) : [],
      ]);
      // Store-owned product covers use the platform attachment scope, as on
      // the registered ordinary catalogue; supplier scope uses the actual owner.
      const pictures = await publicProductPictures(db,products.map(row => ({ image:row.image,
        ...(row.type === 1 ? {type:0,relationId:0} : {type:row.type,relationId:row.relationId}) })),256);
      const samples = new Map(products.map((row,index) => [row.id,{ id:row.id,title:title(row.name),image:pictures[index] ?? '' }]));
      const items = issues.map((row,index) => {
        if (![0,1,2,3].includes(row.couponType) || ![1,2].includes(row.type) || row.day < 0 || row.day > 36500 || row.receiveLimit < 0) throw invalid();
        const benefitValue = money(row.couponPrice), minimum = money(row.useMinPrice);
        if (row.type === 2 && (Number(benefitValue) <= 0 || Number(benefitValue) > 100)) throw invalid();
        const startTime = row.day ? null : epoch(row.useStartTime), endTime = row.day ? null : epoch(row.useEndTime);
        if (!row.day && (endTime === null || startTime !== null && startTime > endTime)) throw invalid();
        const received = history.get(row.id) ?? emptyReceipt(), isMember = row.category === 2;
        const claimReason = received.receivedCount ? '已领取' : !this.uid ? '登录后领取' : isMember
          ? membershipCouponIssueAdmission(row,now) || member?.reason || ''
          : ordinaryCouponIssueAdmission(row,now.getTime()) || ordinaryCouponClaimLimitAdmission(row.receiveLimit,received.ownedCount,received.historicalCount) || couponClaimUseWindow(row,now.getTime()).reason;
        const sample = productsByIssue.get(row.id)?.[0];
        return { id:row.id,title:title(row.couponTitle || row.title),scopeType:row.couponType,benefitType:row.type,benefitValue,minimum,
          validity:{kind:row.day?'relative' as const:'fixed' as const,days:row.day,startTime,endTime},
          receivedCount:received.receivedCount,receiveLimit:row.receiveLimit || 1,claimable:!claimReason,claimReason,isMember,
          sample:sample ? samples.get(sample.id) ?? null : null,rule:rules[index] ?? '' };
      });
      return {version:1,uid:this.uid,filter:input.filter,sort:input.sort,page:input.query.page,limit:input.query.limit,total,items};
    });
    const [rules, pictures] = await Promise.all([
      renderProductCouponRules(appKey,result.items.map(row => row.rule)),
      renderProductPictures(appKey,result.items.map(row => row.sample?.image ?? '')),
    ]);
    if (rules.some(rule => rule.length > 64000)) throw invalid();
    result.items.forEach((row,index) => { row.rule = rules[index] ?? ''; if (row.sample) row.sample = {...row.sample,image:pictures[index] ?? ''}; });
    if (new TextEncoder().encode(JSON.stringify(result)).byteLength > 2 * 1024 * 1024) throw invalid();
    await this.checkActor();
    return result;
  }

  async receipt(couponId: number) {
    if (!this.actor) throw invalid();
    return this.snapshot(async db => {
      const row = (await receipts(db,this.uid,[couponId])).get(couponId) ?? emptyReceipt();
      return {version:1,uid:this.uid,couponId,receivedCount:row.receivedCount,latestCouponUserId:row.latestCouponUserId};
    });
  }
}
