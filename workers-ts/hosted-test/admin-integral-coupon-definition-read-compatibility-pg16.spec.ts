import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { getTableColumns } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { AppVariables, Env } from "../src/env";
import { errorHandler } from "../src/middleware/error";
import { storeIntegral } from "../src/models/schema";
import { adminapiRoutes } from "../src/routes/adminapi";
import { AdminPermissionService } from "../src/services/admin/AdminPermissionService";
import { AdminCouponIssueService, type CouponIssueRow } from "../src/services/admin/AdminCouponIssueService";
import { AdminCouponTemplateService, type CouponTemplateRow } from "../src/services/admin/AdminCouponTemplateService";
import { createToken, md5 } from "../src/utils/jwt";
import { openHostedQrDatabase } from "./qr-pg16-database";

let container: Awaited<ReturnType<typeof openHostedQrDatabase>>;
beforeAll(async () => { container = await openHostedQrDatabase(); });
afterAll(async () => { vi.restoreAllMocks(); await container?.db.$client.end({ timeout: 5 }); });

type Integral = typeof storeIntegral.$inferSelect;
type Page<T> = { list: T[]; count: number; page: number; limit: number };
type Body<T> = { status: number; msg: string; data: T | null };
const root = "/adminapi/marketing/";
const legacyIntegral = root + "integral_product", detail = root + "integral/";
const legacyTemplate = root + "coupon/list", legacyIssue = root + "coupon/released";
const relations = root + "coupon/";

it("reads only the current bounded integral and coupon definitions with distinct live admin auth and no mutation or external I/O", async () => {
  const db = container.db.$client, key = randomUUID(), password = randomUUID(), prefix = "d299-" + key;
  const env = { APP_KEY: key, HYPERDRIVE_ADMIN: { connectionString: "postgresql://qr_fixture:qr_fixture@127.0.0.1:5432/cinashop_qr_hosted" } } as Env;
  const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
  app.use("*", async (c, next) => { c.set("container", container); await next(); });
  app.onError(errorHandler); app.route("/adminapi", adminapiRoutes);
  const network = vi.spyOn(globalThis, "fetch").mockRejectedValue(Error("No external I/O for synthetic catalog reads"));
  const forbidden = [vi.spyOn(AdminCouponTemplateService.prototype, "mutate"), vi.spyOn(AdminCouponTemplateService.prototype, "issues"),
    vi.spyOn(AdminCouponTemplateService.prototype, "detail"), vi.spyOn(AdminCouponTemplateService.prototype, "products"),
    vi.spyOn(AdminCouponIssueService.prototype, "mutate"), vi.spyOn(AdminCouponIssueService.prototype, "claims"),
    vi.spyOn(AdminCouponIssueService.prototype, "copy"), vi.spyOn(AdminCouponIssueService.prototype, "detail"),
    vi.spyOn(AdminCouponIssueService.prototype, "products")];
  const base = 1_700_000_000 + (parseInt(key.slice(0, 7), 16) % 100_000_000);
  const menus: number[] = [], roles: number[] = [], admins: number[] = [], integrals: number[] = [], templates: number[] = [],
    issues: number[] = [], products: number[] = [], categories: number[] = [], brands: number[] = [];
  async function menu(offset: number, apiUrl: string, method = "GET", menuPath = "", uniqueAuth = "") {
    const id = base + offset;
    await db`INSERT INTO public.system_menus(id,type,auth_type,api_url,methods,access,is_del,menu_path,unique_auth)
      VALUES (${id},1,${menuPath ? 1 : 2},${apiUrl},${method},1,0,${menuPath},${uniqueAuth})`;
    menus.push(id); return id;
  }
  async function identity(offset: number, rule: string, suffix: string, status = 1) {
    const roleId = base + offset + 30, adminId = base + offset + 60, account = key.replace(/-/g, "").slice(0, 20) + "-" + suffix;
    expect(account.length).toBeLessThanOrEqual(32);
    await db`INSERT INTO public.system_role(id,type,relation_id,role_name,rules,level,status)
      VALUES (${roleId},1,0,${"d299-" + suffix},${rule},1,1)`; roles.push(roleId);
    await db`INSERT INTO public.system_admin(id,account,pwd,roles,level,admin_type,status,is_del)
      VALUES (${adminId},${account},${password},${String(roleId)},1,1,${status},0)`; admins.push(adminId);
    return { id: adminId, roleId, token: (await createToken(adminId, "admin", md5(password), key)).token };
  }
  async function integral(offset: number, name: string, status: number, deleted: number, sort: number) {
    const id = base + offset + 100;
    await db`INSERT INTO public.store_integral(id,store_name,product_id,image,images,unit_name,integral,price,ot_price,quota,quota_show,
      stock,sales,num,is_show,is_del,once_num,delivery_type,freight,custom_form,system_form_id,store_label_id,ensure_id,specs,status,sort,add_time)
      VALUES (${id},${prefix + "-" + name},${base + 201},'/fixture-image','[]','fixture',130,9.50,12.00,10,3,
        7,2,1,${status},${deleted},1,'1',2,'{"fixture":true}',0,'[]','[]','[]',${status},${sort},1700000000)`;
    integrals.push(id); return id;
  }
  async function template(offset: number, name: string, scope: number, productIds: string, categoryId: number, status: number, deleted: number, sort: number) {
    const id = base + offset + 120;
    await db`INSERT INTO public.store_coupon_template(id,title,scope_type,category_id,product_ids,coupon_price,use_min_price,valid_days,sort,status,is_del,add_time)
      VALUES (${id},${prefix + "-" + name},${scope},${categoryId},${productIds},2.25,10.50,15,${sort},${status},${deleted},1700000000)`;
    templates.push(id); return id;
  }
  async function issue(offset: number, name: string, scope: number, productId: number, categoryId: number, brandId: number, status: number, deleted: number) {
    const id = base + offset + 150;
    await db`INSERT INTO public.store_coupon_issue(id,coupon_type,coupon_title,title,type,coupon_price,use_min_price,product_id,legacy_product_ids,
      category_id,legacy_category_id,brand_id,legacy_brand_id,category,total_count,remain_count,receive_limit,receive_type,day,is_permanent,
      is_del,status,rule,sort,add_time) VALUES (${id},${scope},${prefix + "-" + name},${prefix + "-" + name},1,2.25,10.50,
      ${String(productId)},${productId ? String(productId) : ""},${String(categoryId)},${categoryId},${String(brandId)},${brandId},0,7,3,1,1,15,0,
      ${deleted},${status},'fixture terms',9,1700000000)`;
    issues.push(id); return id;
  }
  async function request<T>(path: string, token?: string, method = "GET") {
    const r = await app.request(path, { method, headers: token ? { Authorization: "Bearer " + token } : {} }, env);
    return { http: r.status, cache: r.headers.get("Cache-Control"), body: await r.json<Body<T>>() };
  }
  async function same<T>(legacy: string, modern: string, query: string, token: string) {
    const a = await request<T>(legacy + query, token), b = await request<T>(modern + query, token);
    expect(a).toEqual(b); expect(a.http).toBe(200); expect(a.cache).toContain("private, no-store");
    expect(a.body.status, JSON.stringify(a.body)).toBe(200); expect(a.body.data).not.toBeNull(); return a.body.data!;
  }
  try {
    const oldIntegral = await menu(1, legacyIntegral), oldDetail = await menu(2, "marketing/integral/<id>"),
      oldTemplate = await menu(3, "marketing/coupon/list"), oldIssue = await menu(4, legacyIssue),
      oldCategory = await menu(5, "marketing/integral/category/<id>"), batchMenu = await menu(6, "marketing/integral/batch", "POST"),
      currentActivity = await menu(7, "activity/integral"), currentTemplate = await menu(8, "marketing/coupon-templates"),
      currentIssue = await menu(9, "marketing/coupon-issues"), pointMenu = await menu(10, "marketing/user-point/list"),
      historicalTemplatePage = await menu(11, "", "", "/admin/marketing/store_coupon/index"), historicalIssuePage = await menu(12, "", "", "/admin/marketing/store_coupon_issue/index");
    const activity = await identity(1, "activity.view", "activity"), manager = await identity(2, "activity.manage", "manager"),
      treader = await identity(3, "coupon_template.view", "template"), ireader = await identity(4, "coupon.view", "issue"),
      record = await identity(5, "coupon_record.view", "record"), publisher = await identity(6, "coupon_template_issue.manage", "publisher"),
      numeric = await identity(7, [oldIntegral, oldDetail, oldTemplate, oldIssue, oldCategory].join(","), "oldmenu"),
      canonical = await identity(8, [currentActivity, currentTemplate, currentIssue].join(","), "current"),
      disabled = await identity(9, "activity.manage,coupon_template.manage,coupon.manage", "disabled", 0),
      categoryOnly = await identity(10, "integral_category.manage", "categories"), pointsOnly = await identity(11, String(pointMenu), "points"),
      batch = await identity(12, String(batchMenu), "batch"),
      tmanager = await identity(13, "coupon_template.manage", "tmpl-mgr"), imanager = await identity(14, "coupon.manage", "iss-mgr"),
      templatePageOnly = await identity(15, String(historicalTemplatePage), "tpl-page"),
      issuePageOnly = await identity(16, String(historicalIssuePage), "iss-page"),
      authorizedPublisher = await identity(17, "coupon_template_issue.manage,coupon_template.view", "pub-form");
    const productId = base + 201, categoryId = base + 202, brandId = base + 203;
    await db`INSERT INTO public.store_product(id,store_name,is_del) VALUES (${productId},${prefix + "-product"},0)`; products.push(productId);
    await db`INSERT INTO public.store_product_category(id,pid,type,relation_id,cate_name,is_show) VALUES (${categoryId},0,0,0,${prefix + "-category"},1)`; categories.push(categoryId);
    await db`INSERT INTO public.store_brand(id,pid,store_id,brand_name,is_show,is_del) VALUES (${brandId},0,0,${prefix + "-brand"},1,0)`; brands.push(brandId);
    const active = await integral(1, "integral%_", 1, 0, 7), hidden = await integral(2, "integral-hidden", 0, 0, 9),
      deleted = await integral(3, "integral-deleted", 1, 1, 99);
    const templateProduct = await template(1, "template%_", 2, String(productId), 0, 1, 0, 10),
      templateCategory = await template(2, "template-category", 1, "", categoryId, 0, 0, 12);
    await template(3, "template-deleted", 0, "", 0, 1, 1, 99);
    const issueProduct = await issue(1, "issue%_", 2, productId, 0, 0, 1, 0),
      issueCategory = await issue(2, "issue-category", 1, 0, categoryId, 0, 0, 0),
      issueBrand = await issue(3, "issue-brand", 3, 0, 0, brandId, 1, 0);
    await issue(4, "issue-deleted", 0, 0, 0, 0, 1, 1);
    await db`INSERT INTO public.store_coupon_product(coupon_id,product_id) VALUES (${issueProduct},${productId})`;
    await db`INSERT INTO public.store_coupon_template_issue(issue_id,template_id,issued_at,source_revision)
      VALUES (${issueProduct},${templateProduct},1700000000,${"a".repeat(64)})`;
    const snapshot = async () => ({
      integrals: await db`SELECT row_to_json(t) AS row FROM public.store_integral t WHERE id=ANY(${db.array(integrals)}::int[]) ORDER BY id`,
      templates: await db`SELECT row_to_json(t) AS row FROM public.store_coupon_template t WHERE id=ANY(${db.array(templates)}::int[]) ORDER BY id`,
      issues: await db`SELECT row_to_json(t) AS row FROM public.store_coupon_issue t WHERE id=ANY(${db.array(issues)}::int[]) ORDER BY id`,
      proof: await db`SELECT row_to_json(t) AS row FROM public.store_coupon_template_issue t WHERE issue_id=ANY(${db.array(issues)}::int[]) ORDER BY issue_id`,
      scopes: await db`SELECT row_to_json(t) AS row FROM public.store_coupon_product t WHERE coupon_id=ANY(${db.array(issues)}::int[]) ORDER BY coupon_id,product_id`,
      products: await db`SELECT row_to_json(t) AS row FROM public.store_product t WHERE id=ANY(${db.array(products)}::int[])`,
      categories: await db`SELECT row_to_json(t) AS row FROM public.store_product_category t WHERE id=ANY(${db.array(categories)}::int[])`,
      brands: await db`SELECT row_to_json(t) AS row FROM public.store_brand t WHERE id=ANY(${db.array(brands)}::int[])`,
      roles: await db`SELECT row_to_json(t) AS row FROM public.system_role t WHERE id=ANY(${db.array(roles)}::int[]) ORDER BY id`,
      admins: await db`SELECT row_to_json(t) AS row FROM public.system_admin t WHERE id=ANY(${db.array(admins)}::int[]) ORDER BY id`,
      menus: await db`SELECT row_to_json(t) AS row FROM public.system_menus t WHERE id=ANY(${db.array(menus)}::int[]) ORDER BY id`,
      claimantCounts: await db`SELECT (SELECT count(*)::int FROM public.store_coupon_user) AS owned,
        (SELECT count(*)::int FROM public.store_coupon_issue_user) AS received, (SELECT count(*)::int FROM public.system_log) AS logs`,
    });
    const before = await snapshot(), auth = new AdminPermissionService(container);
    expect(await auth.resolveRulePermissionKeys([oldIntegral, oldDetail, oldTemplate, oldIssue, oldCategory].map(String))).toEqual([]);
    expect([...await auth.resolveAdminPermissionKeys({ level: 1, roles: String(numeric.roleId) })]).toEqual([]);
    expect((await auth.resolveRulePermissionKeys(String(batchMenu))).sort()).toEqual(["integral_batch.manage", "integral_batch.view"]);
    expect(await auth.resolveRulePermissionKeys(String(pointMenu))).toEqual(["integral_log.view"]);
    expect(await auth.resolveRulePermissionKeys(String(currentActivity))).toEqual(["activity.view"]);
    expect(await auth.resolveRulePermissionKeys(String(currentTemplate))).toEqual(["coupon_template.view"]);
    expect(await auth.resolveRulePermissionKeys(String(currentIssue))).toEqual(["coupon.view"]);
    // Existing live SQL admits API rows and only the audited page tuples.
    // These two page-shaped fixtures are not on that whitelist; downstream
    // page-path recognition alone never grants a role capability.
    expect(await auth.resolveRulePermissionKeys(String(historicalTemplatePage))).toEqual([]);
    expect(await auth.resolveRulePermissionKeys(String(historicalIssuePage))).toEqual([]);
    expect([...await auth.resolveAdminPermissionKeys({ level: 1, roles: String(templatePageOnly.roleId) })]).toEqual([]);
    expect([...await auth.resolveAdminPermissionKeys({ level: 1, roles: String(issuePageOnly.roleId) })]).toEqual([]);
    const query = "?page=1&limit=15&keyword=" + encodeURIComponent(prefix);
    const integralModern = "/adminapi/activity/integral", templateModern = root + "coupon-templates", issueModern = root + "coupon-issues";
    for (const token of [activity.token, manager.token, canonical.token]) {
      const page = await same<Page<Integral>>(legacyIntegral, integralModern, query, token);
      expect(page).toMatchObject({ count: 2, page: 1, limit: 15, list: [{ id: hidden, status: 0, isShow: 0 }, { id: active, integral: 130, price: "9.50", customForm: '{"fixture":true}' }] });
      expect(page.list.map(row => row.id)).toEqual([hidden, active]);
      expect(Object.keys(page.list[0]).sort()).toEqual(Object.keys(getTableColumns(storeIntegral)).sort());
      const array = await same<Integral[]>(legacyIntegral, integralModern, "?keyword=" + encodeURIComponent(prefix), token);
      expect(array).toEqual(page.list);
      expect((await same<Page<Integral>>(legacyIntegral, integralModern, query + "&status=1", token)).list.map(row => row.id)).toEqual([active]);
      expect((await same<Page<Integral>>(legacyIntegral, integralModern, "?page=1&keyword=" + encodeURIComponent(prefix + "-integral%_"), token)).list.map(row => row.id)).toEqual([active]);
      for (const row of page.list) {
        const single = await request<Integral>(detail + row.id, token); expect(single.cache).toBe("private, no-store"); expect(single.body.status).toBe(200); expect(single.body.data).toEqual(row);
      }
      for (const id of [deleted, base + 299]) expect((await request(detail + id, token)).body.status).toBe(404);
    }
    for (const token of [treader.token, tmanager.token, canonical.token]) {
      const page = await same<Page<CouponTemplateRow>>(legacyTemplate, templateModern, query + "&status=", token);
      expect(page).toMatchObject({ count: 2, page: 1, limit: 15, list: [{ id: templateCategory, valid: true, category_name: prefix + "-category", issue_count: 0 },
        { id: templateProduct, valid: true, coupon_price: "2.25", use_min_price: "10.50", issue_count: 1, products: [{ id: productId, store_name: prefix + "-product", deleted: false }] }] });
      expect(page.list.map(row => row.id)).toEqual([templateCategory, templateProduct]);
      expect(Object.keys(page.list[0]).sort()).toEqual(["add_time", "category_id", "category_name", "coupon_price", "deleted", "id", "issue_count", "issues", "product_ids", "products",
        "revision", "scope_type", "sort", "status", "title", "use_min_price", "valid", "valid_days"].sort());
      expect((await same<Page<CouponTemplateRow>>(legacyTemplate, templateModern, query, token)).list.map(row => row.id)).toEqual([templateProduct]);
      expect((await same<Page<CouponTemplateRow>>(legacyTemplate, templateModern, "?keyword=" + encodeURIComponent(prefix + "-template%_"), token)).list.map(row => row.id)).toEqual([templateProduct]);
    }
    for (const token of [ireader.token, imanager.token, canonical.token]) {
      const page = await same<Page<CouponIssueRow>>(legacyIssue, issueModern, query + "&status=&discount_type=1&receive_type=1", token);
      expect(page.list.map(row => row.id)).toEqual([issueBrand, issueCategory, issueProduct]); expect(page.count).toBe(3);
      expect(page.list[0]).toMatchObject({ brand_id: brandId, brand_name: prefix + "-brand", valid: true });
      expect(page.list[1]).toMatchObject({ category_id: categoryId, category_name: prefix + "-category", valid: true });
      expect(page.list[2]).toMatchObject({ product_ids: [productId], products: [{ id: productId, store_name: prefix + "-product", deleted: false }],
        valid: true, coupon_price: "2.25", use_min_price: "10.50", total_count: 7, remain_count: 3, source_template: { template_id: templateProduct, source_revision: "a".repeat(64) } });
      for (const row of page.list) {
        expect(Object.keys(row).sort()).toEqual(["id", "title", "discount_type", "scope_type", "category", "category_id", "brand_id", "product_ids", "coupon_price", "use_min_price", "valid_days",
          "use_start_time", "use_end_time", "start_time", "end_time", "receive_type", "is_permanent", "total_count", "rule", "status", "sort",
          "deleted", "remain_count", "receive_limit", "add_time", "cid", "app_type", "source_template", "revision", "valid", "issues", "category_name", "brand_name", "products", "copy_input"].sort());
        expect(row.copy_input).not.toBeNull(); expect(Object.keys(row.copy_input!).sort()).toEqual(["title", "discount_type", "scope_type", "category", "category_id",
          "brand_id", "product_ids", "coupon_price", "use_min_price", "valid_days", "use_start_time", "use_end_time", "start_time", "end_time", "receive_type", "is_permanent", "total_count", "rule", "status", "sort"].sort());
      }
      expect((await same<Page<CouponIssueRow>>(legacyIssue, issueModern, query, token)).list.map(row => row.id)).toEqual([issueBrand, issueProduct]);
      expect((await same<Page<CouponIssueRow>>(legacyIssue, issueModern, "?keyword=" + encodeURIComponent(prefix + "-issue%_"), token)).list.map(row => row.id)).toEqual([issueProduct]);
    }
    const nonadmin = (await createToken(activity.id, "api", md5(password), key)).token;
    for (const token of [undefined, record.token, publisher.token, numeric.token, disabled.token, categoryOnly.token, pointsOnly.token, batch.token, templatePageOnly.token, issuePageOnly.token, nonadmin])
      for (const path of [legacyIntegral + query, detail + active, legacyTemplate + query, legacyIssue + query]) {
        const denied = await request(path, token); expect(denied.body.status, path).not.toBe(200); expect(denied.body.data).toBeNull(); expect(denied.cache).toBe("private, no-store");
      }
    for (const [path, token] of [[legacyIntegral, ireader.token], [detail + active, treader.token], [legacyTemplate, ireader.token],
      [legacyTemplate, activity.token], [legacyIssue, treader.token], [legacyIssue, activity.token]]) expect((await request(path, token)).body.status).toBe(400011);
    for (const [path, token] of [[legacyIntegral, activity.token], [legacyTemplate, treader.token], [legacyIssue, ireader.token]]) {
      for (const suffix of ["?page=01", "?page=1&page=2", "?limit=101", "?page=10002&limit=1", "?keyword=a&keyword=b", "?uid=1", "?keyword=x%00"]) {
        const invalid = await request(path + suffix, token); expect(invalid.body.status, path + suffix).toBe(400); expect(invalid.body.data).toBeNull(); expect(invalid.cache).toBe("private, no-store");
      }
    }
    for (const suffix of ["0", "01", "2147483648", active + "?uid=1", active + "?status=1"]) {
      const invalid = await request(detail + suffix, activity.token); expect(invalid.body.status, suffix).toBe(400); expect(invalid.body.data).toBeNull();
    }
    for (const path of [root + "integral", detail + "statistics", detail + "order/list", detail + "order/chart"])
      expect((await request(path, manager.token)).body.status).toBe(400011);
    expect((await request(detail + "batch", batch.token, "POST")).body.status).toBe(400);
    expect((await request(detail + "batch", manager.token, "POST")).body.status).toBe(400011);
    for (const method of ["DELETE", "POST"]) {
      const denied = await request(detail + active, activity.token, method);
      expect(denied.body, method).toMatchObject({ status: 400011, data: null });
      expect(denied.cache).toBe("private, no-store");
      // No revision for deletion and no JSON body for an update.
      const incomplete = await request(detail + active, manager.token, method);
      expect(incomplete.body, method).toMatchObject({ status: 400, data: null });
      expect(incomplete.cache).toBe("private, no-store");
    }
    for (const [path, token] of [[legacyTemplate, tmanager.token], [legacyIssue, imanager.token]])
      expect((await request(path, token, "POST")).body.status, path).toBe(501);
    const unconfirmed = await request(relations + "status/1/1", imanager.token);
    expect(unconfirmed.body).toMatchObject({ status: 400, data: null });
    expect(unconfirmed.cache).toBe("private, no-store");
    const publishPath = relations + "issue/" + templateProduct, statusPath = legacyIssue + "/" + issueProduct + "/status";
    for (const token of [publisher.token, treader.token, tmanager.token, numeric.token])
      expect((await request(publishPath, token)).body).toMatchObject({ status: 400011, data: null });
    for (const token of [ireader.token, tmanager.token, numeric.token])
      expect((await request(statusPath, token)).body).toMatchObject({ status: 400011, data: null });
    const publication = await request(publishPath, authorizedPublisher.token), statusForm = await request(statusPath, imanager.token);
    expect(publication.cache).toBe("private, no-store"); expect(statusForm.cache).toBe("private, no-store");
    expect(publication.body).toMatchObject({ status: 200, data: { action: "marketing/coupon/issue/" + templateProduct,
      method: "POST", template: { id: templateProduct, product_ids: [productId], coupon_price: "2.25" } } });
    expect(statusForm.body).toMatchObject({ status: 200, data: { action: "marketing/coupon/released/status/" + issueProduct,
      method: "PUT", rules: [{ field: "status", value: 1 }, { field: "revision", type: "hidden" }, { field: "request_id", type: "hidden" }] } });
    for (const [path, method, token] of [[legacyIssue + "/" + issueProduct, "DELETE", ireader.token],
      [relations + "copy/1", "GET", record.token], [relations + "user", "GET", imanager.token],
      [relations + "grant", "GET", record.token], [legacyIssue + "/issue_log/" + issueProduct, "GET", imanager.token]])
      expect((await request(path, token, method)).body.status, path).toBe(400011);
    for (const [path, token] of [[legacyIntegral + query, activity.token], [detail + active, activity.token], [legacyTemplate + query, treader.token], [legacyIssue + query, ireader.token]]) {
      const head = await app.request(path, { method: "HEAD", headers: { Authorization: "Bearer " + token } }, env);
      expect(head.status).toBe(200); expect(head.headers.get("Cache-Control")).toContain("private, no-store"); expect(await head.text()).toBe("");
    }
    expect(await snapshot()).toEqual(before);
    for (const spy of forbidden) expect(spy).not.toHaveBeenCalled();
    expect(network).not.toHaveBeenCalled();
  } finally {
    if (issues.length) {
      await db`DELETE FROM public.store_coupon_template_issue WHERE issue_id=ANY(${db.array(issues)}::int[])`;
      await db`DELETE FROM public.store_coupon_product WHERE coupon_id=ANY(${db.array(issues)}::int[])`;
      await db`DELETE FROM public.store_coupon_issue WHERE id=ANY(${db.array(issues)}::int[])`;
    }
    if (templates.length) await db`DELETE FROM public.store_coupon_template WHERE id=ANY(${db.array(templates)}::int[])`;
    if (integrals.length) await db`DELETE FROM public.store_integral WHERE id=ANY(${db.array(integrals)}::int[])`;
    if (products.length) await db`DELETE FROM public.store_product WHERE id=ANY(${db.array(products)}::int[])`;
    if (categories.length) await db`DELETE FROM public.store_product_category WHERE id=ANY(${db.array(categories)}::int[])`;
    if (brands.length) await db`DELETE FROM public.store_brand WHERE id=ANY(${db.array(brands)}::int[])`;
    if (admins.length) await db`DELETE FROM public.system_admin WHERE id=ANY(${db.array(admins)}::int[])`;
    if (roles.length) await db`DELETE FROM public.system_role WHERE id=ANY(${db.array(roles)}::int[])`;
    if (menus.length) await db`DELETE FROM public.system_menus WHERE id=ANY(${db.array(menus)}::int[])`;
    for (const spy of forbidden) spy.mockRestore();
    network.mockRestore();
  }
}, 45_000);
