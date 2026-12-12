import { expect, it, vi } from "vitest";
import { ApiErrorCode } from "../src/utils/errors";
import { getTableColumns } from "drizzle-orm";
import { storeBargain } from "../src/models/schema";
import { AdminPermissionService } from "../src/services/admin/AdminPermissionService";
import { AdminCombinationService } from "../src/services/admin/AdminCombinationService";
import { AdminBargainRecordsService } from "../src/services/admin/AdminBargainRecordsService";
import { openAdminDefinitionReadFixture } from "./admin-definition-read-hosted-fixture";

type CombinationRow = { id: number; title: string; status: number; phase: string; count_people: number; count_people_all: number;
  count_people_pink: number; group_count: number; completed_group_count: number; revision: string };
type CombinationDetail = CombinationRow & { skus: { id: number; base_unique: string; unique: string; quota_total: number; remaining: number; cost: string; price: string }[];
  templates: { id: number }[] };
type BargainRow = Omit<typeof storeBargain.$inferSelect, "startTime" | "stopTime"> & { startTime: string | null; stopTime: string | null };
type Page<T> = { list: T[]; count: number; page: number; limit: number };

it("runs exact old combination definition list and bounded graph on PG16 with current independent authority and zero participation fixtures", async () => {
  const f = await openAdminDefinitionReadFixture(), { db, base, prefix } = f;
  const old = "/adminapi/marketing/combination", modern = "/adminapi/activity/combinations";
  const combinationIds: number[] = [], sourceIds: number[] = [], skuIds: number[] = [], attrIds: number[] = [], resultIds: number[] = [];
  const templateIds: number[] = [], descriptionIds: number[] = [];
  const spies = [vi.spyOn(AdminCombinationService.prototype, "mutate"), vi.spyOn(AdminCombinationService.prototype, "options"),
    vi.spyOn(AdminCombinationService.prototype, "candidates"), vi.spyOn(AdminCombinationService.prototype, "source"),
    vi.spyOn(AdminBargainRecordsService.prototype, "head"), vi.spyOn(AdminBargainRecordsService.prototype, "records"),
    vi.spyOn(AdminBargainRecordsService.prototype, "orders"), vi.spyOn(globalThis, "fetch").mockRejectedValue(Error("No external definition I/O"))];
  const start = "2024-06-15 00:00:00", end = "2024-06-16 00:00:00";
  try {
    const oldList = await f.menu(1, old), oldDetail = await f.menu(2, "marketing/combination/<id>"),
      oldWrite = await f.menu(3, "marketing/combination/<id>", "POST"), canonical = await f.menu(4, "activity/combinations");
    const viewer = await f.identity(1, "combination.view", "viewer"), manager = await f.identity(2, "combination.manage", "manager"),
      opaque = await f.identity(3, [oldList, oldDetail, oldWrite].join(","), "oldmenu"), prior = await f.identity(4, String(canonical), "newmenu"),
      activityOnly = await f.identity(5, "activity.manage", "activity"), statsOnly = await f.identity(6, "combination_group.view,combination_statistics.view,combination_export.view", "stats"),
      disabled = await f.identity(7, "combination.view", "disabled", 0);
    const source = base + 60, template = base + 61, baseSku = base + 62, actSku = base + 63, attrId = base + 64, resultId = base + 65;
    await db`INSERT INTO public.store_product(id,store_name,type,pid,relation_id,product_type,is_verify,is_show,is_del,stock,price,cost,ot_price,image)
      VALUES (${source},${prefix + "-source"},0,0,0,0,1,1,0,20,'18.00','5.25','20.00','/static/source.png')`; sourceIds.push(source);
    await db`INSERT INTO public.shipping_templates(id,owner_type,relation_id,name,status,is_del,sort)
      VALUES (${template},0,0,${prefix + "-template"},1,0,7)`; templateIds.push(template);
    const insertCombination = async (offset: number, suffix: string, sort: number, status: number, isDel: number, quota: number) => {
      const id = base + 70 + offset;
      await db`INSERT INTO public.store_combination(id,product_id,type,product_type,relation_id,store_name,image,images,info,unit_name,start_time,stop_time,
        status,is_show,is_del,sort,people,num,once_num,effective_time,virtual,price,quota,quota_show,stock,temp_id,delivery_type,freight,postage,custom_form)
        VALUES (${id},${source},0,0,0,${prefix + "-" + suffix},'/static/combination.png','["/static/combination-extra.png"]','synthetic definition','件',
        ${start}::timestamp,${end}::timestamp,${status},${status},${isDel},${sort},2,4,2,6,100,'12.00',${quota},${quota},${quota},${template},'1',2,'3.00','[]')`;
      combinationIds.push(id); return id;
    };
    const active = await insertCombination(1, "active%_", 5, 1, 0, 6), hidden = await insertCombination(2, "hidden", 7, 0, 0, 0),
      deleted = await insertCombination(3, "deleted", 9, 1, 1, 0);
    const seed = prefix.replace(/-/g, "").slice(4, 11), baseUnique = "b" + seed, activityUnique = "c" + seed;
    await db`INSERT INTO public.store_product_attr_value(id,product_id,type,"unique",suk,stock,sales,price,cost,ot_price,image,quota,quota_show)
      VALUES (${baseSku},${source},0,${baseUnique},'single',20,0,'18.00','5.25','20.00','/static/source-sku.png',0,0),
      (${actSku},${active},3,${activityUnique},'single',6,0,'12.00','5.25','20.00','/static/combination-sku.png',6,6)`; skuIds.push(baseSku, actSku);
    await db`INSERT INTO public.store_product_attr(id,product_id,attr_name,attr_values,type)
      VALUES (${attrId},${active},'Style','single',3)`; attrIds.push(attrId);
    await db`INSERT INTO public.store_product_attr_result(id,product_id,result,change_time,type)
      VALUES (${resultId},${active},'{}',1700000000,3)`; resultIds.push(resultId);
    await db`INSERT INTO public.store_product_description(product_id,type,description)
      VALUES (${active},3,'<p>Synthetic definition</p>')`; descriptionIds.push(active);
    const snapshot = async () => ({ auth: await f.snapshot(),
      combination: await db`SELECT row_to_json(t) AS row FROM public.store_combination t WHERE id=ANY(${db.array(combinationIds)}::int[]) ORDER BY id`,
      source: await db`SELECT row_to_json(t) AS row FROM public.store_product t WHERE id=ANY(${db.array(sourceIds)}::int[]) ORDER BY id`,
      skus: await db`SELECT row_to_json(t) AS row FROM public.store_product_attr_value t WHERE id=ANY(${db.array(skuIds)}::int[]) ORDER BY id`,
      attrs: await db`SELECT row_to_json(t) AS row FROM public.store_product_attr t WHERE id=ANY(${db.array(attrIds)}::int[]) ORDER BY id`,
      results: await db`SELECT row_to_json(t) AS row FROM public.store_product_attr_result t WHERE id=ANY(${db.array(resultIds)}::int[]) ORDER BY id`,
      descriptions: await db`SELECT row_to_json(t) AS row FROM public.store_product_description t WHERE product_id=ANY(${db.array(descriptionIds)}::int[]) AND type=3 ORDER BY product_id`,
      templates: await db`SELECT row_to_json(t) AS row FROM public.shipping_templates t WHERE id=ANY(${db.array(templateIds)}::int[]) ORDER BY id`,
    });
    const before = await snapshot(), authority = new AdminPermissionService(f.container);
    expect(await authority.resolveRulePermissionKeys([oldList, oldDetail, oldWrite].map(String))).toEqual([]);
    expect([...await authority.resolveAdminPermissionKeys({ level: 1, roles: String(opaque.roleId) })]).toEqual([]);
    expect(await authority.resolveRulePermissionKeys(String(canonical))).toEqual(["combination.view"]);
    const q = "?page=1&limit=15&keyword=" + encodeURIComponent(prefix);
    for (const token of [viewer.token, manager.token, prior.token]) {
      const page = await f.same<Page<CombinationRow>>(old + q, modern + q, token);
      expect(Object.keys(page).sort()).toEqual(["count", "limit", "list", "page"]);
      expect(page).toMatchObject({ count: 2, page: 1, limit: 15, list: [
        { id: hidden, status: 0, phase: "ended" }, { id: active, status: 1, phase: "ended" },
      ] });
      for (const row of page.list) {
        expect(row).toMatchObject({ count_people: 0, count_people_all: 0, count_people_pink: 0, group_count: 0, completed_group_count: 0 });
        expect(row.revision).toMatch(/^[a-f0-9]{64}$/u);
      }
      expect((await f.same<Page<CombinationRow>>(old + q + "&status=1&phase=ended", modern + q + "&status=1&phase=ended", token)).list.map(row => row.id)).toEqual([active]);
      const literal = "?keyword=" + encodeURIComponent(prefix + "-active%_");
      expect((await f.same<Page<CombinationRow>>(old + literal, modern + literal, token)).list.map(row => row.id)).toEqual([active]);
      const noLiteral = "?keyword=" + encodeURIComponent(prefix + "%_");
      expect((await f.same<Page<CombinationRow>>(old + noLiteral, modern + noLiteral, token)).count).toBe(0);
      const detail = await f.same<CombinationDetail>(old + "/" + active, modern + "/" + active, token);
      expect(detail).toMatchObject({ id: active, revision: page.list[1].revision, info: "synthetic definition", unit_name: "件",
        images: ["/static/combination-extra.png"], description: "<p>Synthetic definition</p>",
        shipping: { delivery_type: [1], freight: 2, postage: "3.00", temp_id: template }, owner: { type: 0, relation_id: 0 },
        source_metadata: { custom_form: "[]" }, items: [{ value: "Style", detail: ["single"] }],
        skus: [{ id: actSku, base_unique: baseUnique, unique: activityUnique, price: "12.00", cost: "5.25", ot_price: "20.00", quota_total: 6, remaining: 6, base_stock: 20, enabled: true }],
      });
      expect(detail.templates).toContainEqual({ id: template, name: prefix + "-template", owner_type: 0, relation_id: 0 });
      expect((await f.same<CombinationDetail>(old + "/" + hidden, modern + "/" + hidden, token)).skus).toEqual([]);
    }
    for (const id of [deleted, base + 97]) {
      const missing = await f.request(old + "/" + id, viewer.token), modernMissing = await f.request(modern + "/" + id, viewer.token);
      expect(missing.body).toEqual(modernMissing.body); expect(missing.body.status).toBe(404); expect(missing.cache).toBe("private, no-store");
    }
    for (const token of [undefined, opaque.token, activityOnly.token, statsOnly.token, disabled.token, (await f.wrongType(viewer.id)).token]) {
      for (const path of [old + q, old + "/" + active]) {
        const denied = await f.request(path, token); expect(denied.body.status).not.toBe(200); expect(denied.body.data).toBeNull(); expect(denied.cache).toContain("no-store");
      }
    }
    for (const path of [old + "?page=01", old + "?page=1&page=2", old + "?limit=101", old + "?phase=wrong", old + "?uid=1",
      old + "/0", old + "/01", old + "/%31", old + "/2147483648", old + "/" + active + "?owner=0", old + "/invalid-id"]) {
      const invalid = await f.request(path, viewer.token); expect(invalid.body.status, path).toBe(400); expect(invalid.body.data).toBeNull(); expect(invalid.cache).toContain("no-store");
    }
    for (const [path, method] of [[old + "/" + active, "POST"], [old + "/" + active, "DELETE"], [old + "/set_status/" + active + "/1", "PUT"]]) {
      for (const token of [viewer.token, opaque.token])
        expect((await f.request(path, token, method)).body, path).toMatchObject({ status: 400011, data: null });
      expect((await f.request(path + "?id=1", manager.token, method)).body, path).toMatchObject({ status: 400, data: null });
    }
    expect((await f.request(old + "/statistics", manager.token, "POST")).body).toMatchObject({ status: 400, data: null });
    for (const [path, method] of [[old + "/combine/list", "PUT"], [old + "/order_pink/" + active, "DELETE"]])
      expect((await f.request(path, manager.token, method)).body.status, path).toBe(501);

    // These six reads have their own grants. Neither the definition manager
    // nor an opaque legacy menu may open a group or activity report.
    const group = "/adminapi/activity/combination-groups", stats = "/adminapi/activity/combination-statistics/" + active;
    for (const suffix of ["/statistics", "/combine/list", "/order_pink/" + active,
      "/statistics/head/" + active, "/statistics/list/" + active, "/statistics/order/" + active]) {
      for (const token of [viewer.token, manager.token, opaque.token]) {
        const denied = await f.request(old + suffix, token);
        expect(denied.body, suffix).toMatchObject({ status: ApiErrorCode.ERR_AUTH, data: null });
        expect(denied.cache).toContain("no-store");
      }
    }
    const reporting = statsOnly.token;
    await f.same(old + "/statistics", group + "/head", reporting);
    const filter = "?combination_id=" + active;
    expect(await f.same(old + "/combine/list" + filter, group + filter, reporting)).toMatchObject({ count: 0, list: [] });
    expect(await f.same(old + "/statistics/head/" + active, stats + "/head", reporting))
      .toMatchObject({ id: active, people_count: 0, start_count: 0, success_count: 0, pay_count: 0 });
    for (const [legacy, current] of [["list", "groups"], ["order", "orders"]]) {
      expect(await f.same(old + "/statistics/" + legacy + "/" + active, stats + "/" + current, reporting))
        .toMatchObject({ count: 0, list: [] });
    }
    // No participation fixtures exist. A combination ID is not a leader's pink ID.
    const missingLeader = await f.request(old + "/order_pink/" + active, reporting);
    expect(missingLeader.body).toMatchObject({ status: 404, data: null });
    expect(missingLeader.cache).toContain("no-store");
    await f.head(old + "/statistics", reporting);
    await f.head(old + "/statistics/head/" + active, reporting);
    await f.head(old + q, viewer.token); await f.head(old + "/" + active, viewer.token);
    expect(await snapshot()).toEqual(before); for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  } finally {
    if (descriptionIds.length) await db`DELETE FROM public.store_product_description WHERE product_id=ANY(${db.array(descriptionIds)}::int[]) AND type=3`;
    if (resultIds.length) await db`DELETE FROM public.store_product_attr_result WHERE id=ANY(${db.array(resultIds)}::int[])`;
    if (attrIds.length) await db`DELETE FROM public.store_product_attr WHERE id=ANY(${db.array(attrIds)}::int[])`;
    if (skuIds.length) await db`DELETE FROM public.store_product_attr_value WHERE id=ANY(${db.array(skuIds)}::int[])`;
    if (combinationIds.length) await db`DELETE FROM public.store_combination WHERE id=ANY(${db.array(combinationIds)}::int[])`;
    if (templateIds.length) await db`DELETE FROM public.shipping_templates WHERE id=ANY(${db.array(templateIds)}::int[])`;
    if (sourceIds.length) await db`DELETE FROM public.store_product WHERE id=ANY(${db.array(sourceIds)}::int[])`;
    for (const spy of spies) spy.mockRestore(); await f.close();
  }
}, 60_000);

it("runs exact old bargain list and one nondeleted raw definition row on PG16 without changing operational history permissions", async () => {
  const f = await openAdminDefinitionReadFixture(), { db, base, prefix } = f;
  const old = "/adminapi/marketing/bargain", modern = "/adminapi/activity/bargain";
  const bargainIds: number[] = [];
  const spies = [vi.spyOn(AdminBargainRecordsService.prototype, "head"), vi.spyOn(AdminBargainRecordsService.prototype, "records"),
    vi.spyOn(AdminBargainRecordsService.prototype, "helpers"), vi.spyOn(AdminBargainRecordsService.prototype, "orders"),
    vi.spyOn(AdminCombinationService.prototype, "mutate"), vi.spyOn(globalThis, "fetch").mockRejectedValue(Error("No external definition I/O"))];
  try {
    const oldList = await f.menu(1, old), oldDetail = await f.menu(2, "marketing/bargain/<id>"),
      oldWrite = await f.menu(3, "marketing/bargain/<id>", "POST"), canonical = await f.menu(4, "activity/bargain"),
      statHead = await f.menu(5, "marketing/bargain/statistics/head/<id>"), statList = await f.menu(6, "marketing/bargain/statistics/list/<id>"),
      statOrder = await f.menu(7, "marketing/bargain/statistics/order/<id>");
    const viewer = await f.identity(1, "activity.view", "viewer"), manager = await f.identity(2, "activity.manage", "manager"),
      opaque = await f.identity(3, [oldList, oldDetail, oldWrite].join(","), "oldmenu"), prior = await f.identity(4, String(canonical), "newmenu"),
      combinationOnly = await f.identity(5, "combination.manage", "combi"), statsOnly = await f.identity(6, "bargain_statistics.view", "stats"),
      recordsOnly = await f.identity(7, "bargain_record.view", "records"), disabled = await f.identity(8, "activity.view", "disabled", 0),
      oldStats = await f.identity(9, [statHead, statList, statOrder].join(","), "oldstats");
    const insertBargain = async (offset: number, title: string, storeName: string, sort: number, status: number, isDel: number) => {
      const id = base + 70 + offset;
      await db`INSERT INTO public.store_bargain(id,store_name,title,image,images,price,min_price,cost,quota,quota_show,stock,people,num,bargain_max_price,bargain_min_price,
        unit_name,info,custom_form,rule,status,is_del,sort,delivery_type,freight,postage,start_time,stop_time)
        VALUES (${id},${storeName},${title},'/static/bargain.png','["/static/bargain-extra.png"]','12.00','8.00','5.25',6,8,6,3,2,'2.00','1.00',
          '件','synthetic definition','[]','synthetic rule',${status},${isDel},${sort},'1',2,'3.00','2024-06-15 00:00:00','2024-06-16 00:00:00')`;
      bargainIds.push(id); return id;
    };
    const active = await insertBargain(1, prefix + "-active%_", "legacy alternate name", 5, 1, 0),
      hidden = await insertBargain(2, "legacy alternate title", prefix + "-hidden", 7, 0, 0),
      deleted = await insertBargain(3, prefix + "-deleted", prefix + "-deleted", 9, 1, 1);
    const snapshot = async () => ({ auth: await f.snapshot(),
      bargains: await db`SELECT row_to_json(t) AS row FROM public.store_bargain t WHERE id=ANY(${db.array(bargainIds)}::int[]) ORDER BY id`,
    });
    const before = await snapshot(), authority = new AdminPermissionService(f.container);
    expect(await authority.resolveRulePermissionKeys([oldList, oldDetail, oldWrite].map(String))).toEqual([]);
    expect(await authority.resolveRulePermissionKeys([statHead, statList, statOrder].map(String))).toEqual([]);
    expect([...await authority.resolveAdminPermissionKeys({ level: 1, roles: String(opaque.roleId) })]).toEqual([]);
    expect(await authority.resolveRulePermissionKeys(String(canonical))).toEqual(["activity.view"]);
    const query = "?page=1&limit=20&keyword=" + encodeURIComponent(prefix);
    const sameList = async <T>(legacy: string, current: string, token: string) => {
      const a = await f.request<T>(legacy, token), b = await f.request<T>(current, token);
      expect(a.http).toBe(200); expect(a.http).toBe(b.http); expect(a.body).toEqual(b.body);
      expect(a.cache).toBe("private, no-store, max-age=0"); expect(a.cache).toBe(b.cache);
      expect(a.body.status).toBe(200); expect(a.body.data).not.toBeNull();
      return a.body.data!;
    };
    for (const token of [viewer.token, manager.token, prior.token]) {
      const page = await sameList<Page<BargainRow>>(old + query, modern + query, token);
      expect(Object.keys(page).sort()).toEqual(["count", "limit", "list", "page"]);
      expect(page).toMatchObject({ count: 2, page: 1, limit: 20, list: [{ id: hidden, status: 0 }, { id: active, status: 1 }] });
      const unpaged = "?keyword=" + encodeURIComponent(prefix);
      expect(await sameList<BargainRow[]>(old + unpaged, modern + unpaged, token)).toEqual(page.list);
      expect((await sameList<Page<BargainRow>>(old + query + "&status=1", modern + query + "&status=1", token)).list.map(row => row.id)).toEqual([active]);
      const literal = "?keyword=" + encodeURIComponent(prefix + "-active%_") + "&page=1";
      expect((await sameList<Page<BargainRow>>(old + literal, modern + literal, token)).list.map(row => row.id)).toEqual([active]);
      const noLiteral = "?keyword=" + encodeURIComponent(prefix + "%_") + "&page=1";
      expect((await sameList<Page<BargainRow>>(old + noLiteral, modern + noLiteral, token)).count).toBe(0);
      const keys = Object.keys(getTableColumns(storeBargain)).sort();
      for (const row of page.list) {
        const detail = await f.request<BargainRow>(old + "/" + row.id, token);
        expect(detail.http).toBe(200); expect(detail.body.status).toBe(200); expect(detail.cache).toBe("private, no-store");
        expect(detail.body.data).toEqual(row); expect(Object.keys(detail.body.data!).sort()).toEqual(keys);
      }
      expect(page.list[1]).toMatchObject({ id: active, title: prefix + "-active%_", price: "12.00", minPrice: "8.00", cost: "5.25",
        customForm: "[]", quota: 6, quotaShow: 8, rule: "synthetic rule", isDel: 0 });
    }
    for (const id of [deleted, base + 97]) {
      const missing = await f.request(old + "/" + id, viewer.token);
      expect(missing.body.status).toBe(404); expect(missing.body.data).toBeNull(); expect(missing.cache).toBe("private, no-store");
    }
    for (const token of [undefined, opaque.token, combinationOnly.token, statsOnly.token, recordsOnly.token, oldStats.token, disabled.token, (await f.wrongType(viewer.id)).token]) {
      for (const path of [old + query, old + "/" + active]) {
        const denied = await f.request(path, token); expect(denied.body.status).not.toBe(200); expect(denied.body.data).toBeNull(); expect(denied.cache).toContain("no-store");
      }
    }
    // Existing statistics routes are not new readers: definition roles and old
    // unproved statistics menu rows still cannot enter them. No history data
    // is generated or queried in this test.
    for (const suffix of ["head", "list", "order"]) for (const token of [viewer.token, manager.token, recordsOnly.token, oldStats.token]) {
      const denied = await f.request(old + "/statistics/" + suffix + "/" + active, token);
      expect(denied.body.status).not.toBe(200); expect(denied.body.data).toBeNull();
    }
    for (const path of [old + "?page=01", old + "?page=1&page=2", old + "?limit=101", old + "?status=all", old + "?phase=ended",
      old + "?owner=0", old + "/0", old + "/01", old + "/%31", old + "/2147483648", old + "/" + active + "?supplier_id=1", old + "/create"]) {
      const invalid = await f.request(path, viewer.token); expect(invalid.body.status, path).toBe(400); expect(invalid.body.data).toBeNull(); expect(invalid.cache).toContain("no-store");
    }
    for (const [path, method] of [[old + "/" + active, "POST"], [old + "/" + active, "DELETE"], [old + "/set_status/" + active + "/1", "PUT"]]) {
      for (const token of [viewer.token, opaque.token])
        expect((await f.request(path, token, method)).body, path).toMatchObject({ status: 400011, data: null });
      expect((await f.request(path + "?id=1", manager.token, method)).body, path).toMatchObject({ status: 400, data: null });
    }
    await f.head(old + "/" + active, viewer.token);
    expect(await snapshot()).toEqual(before); for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  } finally {
    if (bargainIds.length) await db`DELETE FROM public.store_bargain WHERE id=ANY(${db.array(bargainIds)}::int[])`;
    for (const spy of spies) spy.mockRestore(); await f.close();
  }
}, 60_000);
