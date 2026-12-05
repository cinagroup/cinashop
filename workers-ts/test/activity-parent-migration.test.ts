import { readFileSync } from "node:fs";
import { getTableColumns } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { readSeckillFlatDefaultDisplay } from "../src/services/activity/SeckillDefaultDisplaySchedule";
import { MIGRATION_TABLES } from "../scripts/data-migration/manifest";
import { storeActivity, storeActivityRelation } from "../src/models/schema";

describe("parent activity migration", () => {
  it("preserves nullable legacy schedule and limit fields", () => {
    const activity = getTableColumns(storeActivity);
    const relation = getTableColumns(storeActivityRelation);

    expect(Object.keys(activity)).toEqual([
      "id",
      "type",
      "name",
      "image",
      "startDay",
      "endDay",
      "startTime",
      "endTime",
      "timeId",
      "onceNum",
      "num",
      "discount",
      "status",
      "isRecommend",
      "linkId",
      "applicableType",
      "applicableStoreId",
      "isDel",
      "addTime",
    ]);
    for (const column of [
      activity.image,
      activity.timeId,
      activity.onceNum,
      activity.num,
      activity.status,
      activity.isRecommend,
      activity.linkId,
      activity.applicableStoreId,
    ]) {
      expect(column.notNull).toBe(false);
    }
    expect(Object.keys(relation)).toEqual(["id", "activityId", "productId"]);
    expect(relation.activityId.notNull).toBe(true);
    expect(relation.productId.notNull).toBe(true);
  });

  it("orders parent activities before seckill goods in the activity phase", () => {
    const names = MIGRATION_TABLES.map((entry) => entry.table);
    for (const table of ["store_activity", "store_activity_relation"]) {
      expect(MIGRATION_TABLES.find((entry) => entry.table === table)).toMatchObject({
        key: ["id"],
        phase: "activity",
      });
    }
    expect(names.indexOf("store_activity")).toBeLessThan(names.indexOf("store_seckill"));
  });

  it("passes the selected parent and member into the detail projections", () => {
    const source = readFileSync("src/services/activity/ActivityService.ts", "utf8");
    const snapshot = source.split("private async seckillDetailSnapshot(")[1]?.split("async combinationList(")[0];
    expect(snapshot).toBeDefined();
    expect(snapshot).toMatch(/\.from\(storeActivity\)\s*\.where\(eq\(storeActivity.id,\s*item.activityId\)\)/);
    expect(snapshot).toContain("readSeckillScheduleSlots(this.container.db, item, activity)");
    expect(snapshot).toMatch(/readSeckillFlatDefaultDisplay\(this.container.db,\s*item.activityId,\s*activity,\s*item.status,\s*displayTimeId,\s*now\)/);
    expect(snapshot).toMatch(/readActivityDetailDesign\(this.container.db,\s*item,\s*1,\s*uid,\s*'seckill-default'\)/);
    expect(snapshot).toMatch(/item:\s*\{\s*\.\.\.safeActivityRow\(item\),\s*\.\.\.display,\s*\.\.\.displayStock,/);
    expect(snapshot).toMatch(/schedule:\s*seckillScheduleView\(schedule,\s*now\)\s*\},\s*design,/);
  });

  it("keeps the selected parent in the public detail, including its legacy dates and slot IDs", async () => {
    const parent = { id: 7, name: "下午秒杀", startDay: 100, endDay: 200, timeId: "3,0,8" };
    const db = { select: vi.fn(() => { throw Error("Inactive activity must not read slots"); }) };
    const now = new Date("2026-12-03T08:00:00Z");
    expect(await readSeckillFlatDefaultDisplay(db, 7, parent, 0, 0, now)).toEqual({
      activity: { ...parent, start_day: 100, end_day: 200, time_id: { 0: 3, 2: 8 } },
      status: 0, last_time: 0,
    });
    expect(await readSeckillFlatDefaultDisplay(db, 0, null, 0, 0, now)).toEqual({
      activity: null, status: 0, last_time: 0,
    });
    expect(db.select).not.toHaveBeenCalled();
  });
});
