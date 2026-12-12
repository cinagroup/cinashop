import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { createContainerFromDb } from '../src/lib/di';
import { storeCouponIssue, storeCouponIssueUser, storeCouponUser } from '../src/models/schema';
import { ActivityService } from '../src/services/activity/ActivityService';
import { couponTemplateSnapshot, couponTemplateTables, seedCouponTemplates } from './helpers/couponTemplateFixture';
import { financeMemoryPostgres } from './helpers/financePostgres';

describe('Ordinary coupon use windows in PGlite', () => {
  const uid = 4110, dayMs = 86_400_000;
  const tomorrow = new Date(Date.now() + dayMs), later = new Date(tomorrow.getTime() + dayMs);
  const negative = { id: 46002, day: -1, useStartTime: tomorrow, useEndTime: later };
  const reversed = { id: 46003, day: 0, useStartTime: later, useEndTime: tomorrow };
  const future = { id: 46004, day: 0, useStartTime: tomorrow, useEndTime: later };
  const equal = { id: 46005, day: 0, useStartTime: tomorrow, useEndTime: tomorrow };
  const relative = { id: 46001, day: 7 } as const;
  let fixture: Awaited<ReturnType<typeof financeMemoryPostgres>>;
  let service: ActivityService;

  beforeAll(async () => {
    fixture = await financeMemoryPostgres(couponTemplateTables, { namespace: 'public' });
    expect(fixture.isMemory).toBe(true);
    service = new ActivityService(createContainerFromDb(fixture.db));
  }, 30000);
  afterAll(async () => { await fixture?.close(); }, 30000);
  beforeEach(async () => {
    await fixture.reset();
    await seedCouponTemplates(fixture.db);
    // A positive day count takes precedence over stale imported fixed dates.
    await fixture.db.update(storeCouponIssue).set({ useStartTime: later, useEndTime: tomorrow })
      .where(eq(storeCouponIssue.id, relative.id));
    await fixture.db.insert(storeCouponIssue).values([negative, reversed, future, equal].map(window => ({
      ...window, couponTitle: '合成固定期券', title: '合成固定期券', couponPrice: '3.00', couponType: 0,
      category: 1, receiveType: 1, totalCount: 3, remainCount: 3,
    })));
  });

  it.each([negative, reversed])('rejects invalid day/window on issue $id without persisting a grant', async ({ id }) => {
    const { db } = fixture;
    const before = await couponTemplateSnapshot(db);
    await expect(service.receiveCoupon(uid, id)).rejects.toMatchObject({
      name: 'ValidateException', message: expect.stringMatching(/有效期|使用期/),
    });
    expect(await db.select({ total: storeCouponIssue.totalCount, remaining: storeCouponIssue.remainCount })
      .from(storeCouponIssue).where(eq(storeCouponIssue.id, id))).toEqual([{ total: 3, remaining: 3 }]);
    expect(await db.select().from(storeCouponUser)).toEqual([]);
    expect(await db.select().from(storeCouponIssueUser)).toEqual([]);
    expect(await couponTemplateSnapshot(db)).toEqual(before);
  });

  it.each([future, equal, relative])('grants the configured window exactly once for issue $id', async issue => {
    const { db } = fixture;
    const before = Date.now();
    const { couponUserId } = await service.receiveCoupon(uid, issue.id);
    const after = Date.now();
    const owners = await db.select().from(storeCouponUser);
    expect(owners).toMatchObject([{ id: couponUserId, uid, issueCouponId: issue.id, receiveSource: 'get' }]);
    expect(await db.select().from(storeCouponIssueUser)).toMatchObject([{ uid, issueCouponId: issue.id }]);
    expect(await db.select({ remaining: storeCouponIssue.remainCount }).from(storeCouponIssue)
      .where(eq(storeCouponIssue.id, issue.id))).toEqual([{ remaining: 2 }]);
    if ('useStartTime' in issue) {
      expect(owners[0]).toMatchObject({ startTime: issue.useStartTime, endTime: issue.useEndTime });
    } else {
      const start = owners[0].startTime!.getTime();
      expect(start).toBeGreaterThanOrEqual(before);
      expect(start).toBeLessThanOrEqual(after);
      expect(owners[0].endTime).toEqual(new Date(start + issue.day * dayMs));
    }
  });

  it('lists future, equal and relative windows without exposing invalid issues or writing records', async () => {
    const before = await couponTemplateSnapshot(fixture.db);
    const rows = await createContainerFromDb(fixture.db).storeCouponIssueDao.getIssueList();
    expect(rows.map(row => row.id).sort((a, b) => a - b)).toEqual([relative.id, future.id, equal.id]);
    expect(await couponTemplateSnapshot(fixture.db)).toEqual(before);
  });
});
