import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { AppVariables, Env } from "../src/env";
import { errorHandler } from "../src/middleware/error";
import { adminapiRoutes } from "../src/routes/adminapi";
import { AdminPermissionService } from "../src/services/admin/AdminPermissionService";
import { AdminArticleService } from "../src/services/content/AdminArticleService";
import { createToken, md5 } from "../src/utils/jwt";
import { openHostedQrDatabase } from "./qr-pg16-database";

let container: Awaited<ReturnType<typeof openHostedQrDatabase>>;
beforeAll(async () => { container = await openHostedQrDatabase(); });
afterAll(async () => { vi.restoreAllMocks(); await container?.db.$client.end({ timeout: 5 }); });

type ArticleRow = { id: number; cid: number; title: string; status: number; image_input: string; image_preview: string;
  category_title: string | null; product_id: number; product_name: string | null };
type Detail = ArticleRow & { content: string; is_del: number };
type CategoryRow = { id: number; title: string; status: number; image: string; image_preview: string };
type List<T> = { list: T[]; count: number; page: number; limit: number };
type Body<T> = { status: number; msg: string; data: T | null };

it("serves exact CMS reads through existing live Admin permissions and disposable PG16 article DTOs without writes", async () => {
  const db = container.db.$client, key = randomUUID(), password = "cms-read-fixture";
  const env = { APP_KEY: key, HYPERDRIVE_ADMIN: { connectionString: "postgresql://qr_fixture:qr_fixture@127.0.0.1:5432/cinashop_qr_hosted" } } as Env;
  const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
  app.use("*", async (c, next) => { c.set("container", container); await next(); });
  app.onError(errorHandler); app.route("/adminapi", adminapiRoutes);
  const network = vi.spyOn(globalThis, "fetch").mockRejectedValue(Error("No external I/O for synthetic CMS reads"));
  const save = vi.spyOn(AdminArticleService.prototype, "save"), remove = vi.spyOn(AdminArticleService.prototype, "remove"),
    relation = vi.spyOn(AdminArticleService.prototype, "setProduct"),
    saveCategory = vi.spyOn(AdminArticleService.prototype, "saveCategory"),
    categoryStatus = vi.spyOn(AdminArticleService.prototype, "setCategoryStatus"),
    removeCategory = vi.spyOn(AdminArticleService.prototype, "removeCategory");
  const base = 1_700_000_000 + (parseInt(key.slice(0, 7), 16) % 100_000_000);
  const articles: number[] = [], categories: number[] = [], roles: number[] = [], admins: number[] = [], menus: number[] = [];
  const prefix = "d292-" + key, legacy = "/adminapi/cms/", modern = "/adminapi/article/";
  async function menu(offset: number, apiUrl: string) {
    const id = base + offset;
    await db`INSERT INTO public.system_menus(id,type,auth_type,api_url,methods,access,is_del,menu_path,unique_auth)
      VALUES (${id},1,2,${apiUrl},'GET',1,0,'','')`;
    menus.push(id); return id;
  }
  async function identity(offset: number, rule: string, suffix: string, status = 1) {
    const roleId = base + offset + 20, adminId = base + offset + 40;
    const account = key.replace(/-/g, "").slice(0, 23) + "-" + suffix;
    expect(account.length).toBeLessThanOrEqual(32);
    await db`INSERT INTO public.system_role(id,type,relation_id,role_name,rules,level,status)
      VALUES (${roleId},1,0,${"cms-" + suffix},${rule},1,1)`; roles.push(roleId);
    await db`INSERT INTO public.system_admin(id,account,pwd,roles,level,admin_type,status,is_del)
      VALUES (${adminId},${account},${password},${String(roleId)},1,1,${status},0)`; admins.push(adminId);
    return { id: adminId, roleId, token: (await createToken(adminId, "admin", md5(password), key)).token };
  }
  async function category(offset: number, title: string, status: number, sort: number, deleted = 0) {
    const id = base + offset + 60;
    await db`INSERT INTO public.article_category(id,title,image,status,sort,is_del,add_time)
      VALUES (${id},${prefix + "-" + title},'/static/cms-category.png',${status},${sort},${deleted},1700000000)`;
    categories.push(id); return id;
  }
  async function article(offset: number, cid: number, title: string, status: number, sort: number, body: string, deleted = 0) {
    const id = base + offset + 80;
    await db`INSERT INTO public.system_article(id,cid,title,author,content,synopsis,image_input,status,sort,is_del,add_time)
      VALUES (${id},${cid},${prefix + "-" + title},'Synthetic fixture',${body},'Synthetic summary','/static/cms-article.png',${status},${sort},${deleted},1700000000)`;
    articles.push(id);
    await db`INSERT INTO public.article_content(nid,content) VALUES (${id},${"<p>Mirrored synthetic " + title + "</p>"})`;
    return id;
  }
  async function request<T>(root: string, suffix: string, token?: string, method = "GET") {
    const response = await app.request(root + suffix, { method, headers: token ? { Authorization: "Bearer " + token } : {} }, env);
    return { http: response.status, cache: response.headers.get("Cache-Control"), body: await response.json<Body<T>>() };
  }
  async function same<T>(current: string, historical: string, token: string) {
    const previous = await request<T>(modern, current, token), alias = await request<T>(legacy, historical, token);
    expect(alias).toEqual(previous); expect(alias.http).toBe(200); expect(alias.cache).toBe("private, no-store");
    expect(alias.body.status, JSON.stringify(alias.body)).toBe(200); expect(alias.body.data).not.toBeNull();
    return alias.body.data!;
  }
  try {
    const absolute = await menu(1, legacy + "cms"), relative = await menu(2, "cms/cms/:id"), categoryMenu = await menu(3, legacy + "category");
    const viewer = await identity(1, "article.view", "viewer"), manager = await identity(2, "article.manage", "manager"),
      unrelated = await identity(3, "config.view", "config"), numeric = await identity(4, [absolute, relative, categoryMenu].join(","), "numeric"),
      disabled = await identity(5, "article.view", "disabled", 0);
    const cat = await category(1, "published-category", 1, 10), inactiveCat = await category(2, "draft-category", 0, 10);
    const deletedCat = await category(3, "deleted-category", 1, 20, 1);
    const published = await article(1, cat, "published", 1, 10, "<p>Stored synthetic article</p>");
    const draft = await article(2, cat, "draft", 0, 10, "");
    const other = await article(3, inactiveCat, "other", 1, 20, "<p>Other synthetic article</p>");
    const deleted = await article(4, cat, "deleted", 1, 99, "<p>Deleted synthetic article</p>", 1);
    const before = async () => ({
      articles: await db`SELECT row_to_json(a) AS row FROM public.system_article a WHERE id=ANY(${db.array(articles)}::int[]) ORDER BY id`,
      bodies: await db`SELECT row_to_json(b) AS row FROM public.article_content b WHERE nid=ANY(${db.array(articles)}::int[]) ORDER BY nid`,
      categories: await db`SELECT row_to_json(c) AS row FROM public.article_category c WHERE id=ANY(${db.array(categories)}::int[]) ORDER BY id`,
      roles: await db`SELECT row_to_json(r) AS row FROM public.system_role r WHERE id=ANY(${db.array(roles)}::int[]) ORDER BY id`,
      admins: await db`SELECT row_to_json(a) AS row FROM public.system_admin a WHERE id=ANY(${db.array(admins)}::int[]) ORDER BY id`,
      menus: await db`SELECT row_to_json(m) AS row FROM public.system_menus m WHERE id=ANY(${db.array(menus)}::int[]) ORDER BY id`,
      logs: await db`SELECT COUNT(*)::int AS count FROM public.system_log`,
    });
    const snapshot = await before();
    const service = new AdminPermissionService(container);
    expect(await service.resolveRulePermissionKeys([String(absolute), String(relative), String(categoryMenu)])).toEqual([]);
    expect([...await service.resolveAdminPermissionKeys({ level: 1, roles: String(numeric.roleId) })]).toEqual([]);
    const query = "?page=1&limit=15&title=" + encodeURIComponent(prefix);
    for (const token of [viewer.token, manager.token]) {
      const list = await same<List<ArticleRow>>("list" + query, "cms" + query, token);
      expect(Object.keys(list).sort()).toEqual(["count", "limit", "list", "page"]);
      expect(list).toMatchObject({ count: 3, page: 1, limit: 15, list: [{ id: other, status: 1 }, { id: draft, status: 0 }, { id: published, status: 1 }] });
      for (const row of list.list) {
        expect(Object.keys(row).sort()).toEqual(["add_time", "author", "category_title", "cid", "id", "image_input", "image_preview",
          "is_banner", "is_hot", "product_id", "product_name", "sort", "status", "synopsis", "title", "visit"]);
        expect(row.image_input).toBe("/static/cms-article.png");
        expect(row.image_preview).toBe("/static/cms-article.png");
      }
      const filteredQuery = query + "&cid=" + cat + "&status=1";
      const filtered = await same<List<ArticleRow>>("list" + filteredQuery, "cms" + filteredQuery, token);
      expect(filtered.count).toBe(1); expect(filtered.list.map(row => row.id)).toEqual([published]);
      const publishedDetail = await same<Detail>("detail/" + published, "cms/" + published, token);
      expect(Object.keys(publishedDetail).sort()).toEqual(["add_time", "author", "category_title", "cid", "content", "id", "image_input",
        "image_preview", "is_banner", "is_del", "is_hot", "likes", "product_id", "product_name", "share_synopsis", "share_title",
        "sort", "status", "synopsis", "title", "url", "visit"]);
      expect(publishedDetail).toMatchObject({ id: published, cid: cat, content: "<p>Stored synthetic article</p>", is_del: 0 });
      const draftDetail = await same<Detail>("detail/" + draft, "cms/" + draft, token);
      expect(draftDetail).toMatchObject({ id: draft, status: 0, content: "<p>Mirrored synthetic draft</p>" });
      const categoryRows = await same<List<CategoryRow>>("category" + query, "category" + query, token);
      expect(Object.keys(categoryRows).sort()).toEqual(["count", "limit", "list", "page"]);
      expect(categoryRows).toMatchObject({ count: 2, list: [{ id: cat, status: 1 }, { id: inactiveCat, status: 0 }] });
      for (const row of categoryRows.list) {
        expect(Object.keys(row).sort()).toEqual(["add_time", "hidden", "id", "image", "image_preview", "intr", "pid", "sort", "status", "title"]);
        expect(row.image_preview).toBe("/static/cms-category.png");
        const detail = await request<CategoryRow>(legacy, "category/" + row.id, token);
        expect(detail.body).toMatchObject({ status: 200, data: row });
        expect(detail.body.data).toEqual(row);
        expect(detail.cache).toBe("private, no-store");
      }
      const activeCategories = await same<List<CategoryRow>>("category" + query + "&status=1", "category" + query + "&status=1", token);
      expect(activeCategories.count).toBe(1); expect(activeCategories.list.map(row => row.id)).toEqual([cat]);
    }
    for (const token of [undefined, unrelated.token, numeric.token, disabled.token, (await createToken(viewer.id, "api", md5(password), key)).token])
      for (const suffix of ["cms" + query, "cms/" + published, "category" + query, "category/" + cat]) {
        const denied = await request(legacy, suffix, token);
        expect(denied.body.status).not.toBe(200); expect(denied.body.data).toBeNull(); expect(denied.cache).toContain("no-store");
      }
    for (const suffix of ["cms?page=01", "cms?page=1&page=2", "cms?uid=1", "cms?limit=101", "cms?cid=0", "cms?status=2",
      "cms/0", "cms/01", "cms/2147483648", "cms/%31", "cms/" + published + "?uid=1", "cms/00", "category?cid=1", "category?limit=501",
      "category/01", "category/" + deletedCat, "category/" + cat + "?uid=1"]) {
      const invalid = await request(legacy, suffix, viewer.token);
      expect(invalid.body.status, suffix).toBe(400); expect(invalid.body.data).toBeNull(); expect(invalid.cache).toContain("no-store");
    }
    const deletedAlias = await request(legacy, "cms/" + deleted, viewer.token);
    expect(deletedAlias).toEqual(await request(modern, "detail/" + deleted, viewer.token));
    expect(deletedAlias.body.status).toBe(400); expect(deletedAlias.body.data).toBeNull();
    for (const suffix of ["cms/create", "cms/" + published + "/edit", "category/create", "category/" + cat + "/edit"]) {
      for (const token of [viewer.token, numeric.token]) {
        const denied = await request(legacy, suffix, token);
        expect(denied.body, suffix).toMatchObject({ status: 400011, data: null });
        expect(denied.cache).toContain("no-store");
      }
      expect((await request(legacy, suffix + "?id=1", manager.token)).body).toMatchObject({ status: 400, data: null });
    }
    for (const token of [viewer.token, manager.token]) {
      const options = await request<{ id: number; value: number; status: number }[]>(legacy, "category_list", token);
      expect(options.body.status).toBe(200);
      expect(options.body.data).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: cat, value: cat, status: 1 }),
        expect.objectContaining({ id: inactiveCat, value: inactiveCat, status: 0 }),
      ]));
      expect(options.body.data!.some(row => row.id === deletedCat)).toBe(false);
    }
    expect((await request(legacy, "cms/create", manager.token)).body).toMatchObject({
      status: 200, data: { method: "POST", action: "cms/cms" },
    });
    expect((await request(legacy, "cms/" + draft + "/edit", manager.token)).body).toMatchObject({
      status: 200, data: { method: "PUT", action: "cms/cms/" + draft, rules: expect.arrayContaining([
        expect.objectContaining({ field: "content", value: "<p>Mirrored synthetic draft</p>" }),
      ]) },
    });
    for (const [suffix, method] of [["cms/edit/" + published, "GET"],
      ["cms/" + published + "/set_show/0", "GET"], ["cms/" + published, "PATCH"], ["category/" + cat, "PATCH"]]) {
      const response = await request(legacy, suffix, manager.token, method);
      expect(response.body.status, suffix).toBe(501); expect(response.body.data).toBeNull();
    }
    for (const [suffix, method] of [["cms", "POST"], ["cms/" + published, "PUT"], ["cms/" + published, "DELETE"],
      ["cms/relation/" + published, "PUT"], ["cms/unrelation/" + published, "PUT"], ["category", "POST"],
      ["category/" + cat, "PUT"], ["category/" + cat, "DELETE"], ["category/set_status/" + cat + "/0", "PUT"]]) {
      for (const token of [viewer.token, numeric.token])
        expect((await request(legacy, suffix, token, method)).body, suffix).toMatchObject({ status: 400011, data: null });
      expect((await request(legacy, suffix + "?id=1", manager.token, method)).body, suffix).toMatchObject({ status: 400, data: null });
    }
    const head = await app.request(legacy + "cms/" + published, { method: "HEAD", headers: { Authorization: "Bearer " + viewer.token } }, env);
    expect(head.status).toBe(200); expect(head.headers.get("Cache-Control")).toBe("private, no-store"); expect(await head.text()).toBe("");
    expect(await before()).toEqual(snapshot);
    for (const write of [save, remove, saveCategory, categoryStatus, removeCategory, relation]) expect(write).not.toHaveBeenCalled();
    expect(network).not.toHaveBeenCalled();
  } finally {
    if (articles.length) {
      await db`DELETE FROM public.article_content WHERE nid=ANY(${db.array(articles)}::int[])`;
      await db`DELETE FROM public.system_article WHERE id=ANY(${db.array(articles)}::int[])`;
    }
    if (categories.length) await db`DELETE FROM public.article_category WHERE id=ANY(${db.array(categories)}::int[])`;
    if (admins.length) await db`DELETE FROM public.system_admin WHERE id=ANY(${db.array(admins)}::int[])`;
    if (roles.length) await db`DELETE FROM public.system_role WHERE id=ANY(${db.array(roles)}::int[])`;
    if (menus.length) await db`DELETE FROM public.system_menus WHERE id=ANY(${db.array(menus)}::int[])`;
    network.mockRestore(); save.mockRestore(); remove.mockRestore(); saveCategory.mockRestore(); categoryStatus.mockRestore(); removeCategory.mockRestore();
  }
});
