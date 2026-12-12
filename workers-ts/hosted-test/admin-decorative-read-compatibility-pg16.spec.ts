import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { AppVariables, Env } from "../src/env";
import { errorHandler } from "../src/middleware/error";
import { adminapiRoutes } from "../src/routes/adminapi";
import { AdminPermissionService } from "../src/services/admin/AdminPermissionService";
import { AdminActivityFrameService } from "../src/services/admin/AdminActivityFrameService";
import { createToken, md5 } from "../src/utils/jwt";
import { openHostedQrDatabase } from "./qr-pg16-database";

let container: Awaited<ReturnType<typeof openHostedQrDatabase>>;
beforeAll(async () => { container = await openHostedQrDatabase(); });
afterAll(async () => { vi.restoreAllMocks(); await container?.db.$client.end({ timeout: 5 }); });

type Family = "activity_frame" | "activity_background";
type ListRow = { id: number; promotionsType: number; type: number; storeId: number; pid: number; isDel: number; name: string;
  image: string; status: number; start_status: number; product_count: number; product_id: number[]; revision: string };
type List = { list: ListRow[]; count: number; page: number; limit: number };
type Detail = { info: ListRow & { products: { id: number; store_name: string; is_show: number }[]; brands: unknown[]; labels: unknown[] } };
type Body<T> = { status: number; msg: string; data: T | null };

it("serves only four historic decorative definition reads through actual scoped Admin auth and existing PG16 snapshots, without writes", async () => {
  const db = container.db.$client, key = randomUUID(), password = "decorative-fixture";
  const env = { APP_KEY: key, HYPERDRIVE_ADMIN: { connectionString: "postgresql://qr_fixture:qr_fixture@127.0.0.1:5432/cinashop_qr_hosted" } } as Env;
  const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
  app.use("*", async (c, next) => { c.set("container", container); await next(); });
  app.onError(errorHandler); app.route("/adminapi", adminapiRoutes);
  const network = vi.spyOn(globalThis, "fetch").mockRejectedValue(Error("No external I/O for synthetic decorative definition reads"));
  const mutate = vi.spyOn(AdminActivityFrameService.prototype, "mutate"), choices = vi.spyOn(AdminActivityFrameService.prototype, "choices");
  const base = 1_700_000_000 + (parseInt(key.slice(0, 7), 16) % 100_000_000);
  const promotions: number[] = [], products: number[] = [], menus: number[] = [], roles: number[] = [], admins: number[] = [];
  const prefix = "d293-" + key, now = Math.floor(Date.now() / 1000);
  const legacy = (family: Family) => "/adminapi/marketing/" + family + "/";
  const modern = (family: Family) => "/adminapi/marketing/" + family.replace("_", "-");
  async function menu(id: number, menuPath: string, uniqueAuth: string) {
    expect(await db`SELECT id FROM public.system_menus WHERE id=${id}`).toEqual([]);
    await db`INSERT INTO public.system_menus(id,type,auth_type,api_url,methods,access,is_del,menu_path,unique_auth)
      VALUES (${id},1,1,'','',1,0,${menuPath},${uniqueAuth})`;
    menus.push(id);
  }
  async function identity(offset: number, rule: string, suffix: string, status = 1) {
    const roleId = base + offset + 20, adminId = base + offset + 40, account = key.replace(/-/g, "").slice(0, 23) + "-" + suffix;
    expect(account.length).toBeLessThanOrEqual(32);
    await db`INSERT INTO public.system_role(id,type,relation_id,role_name,rules,level,status)
      VALUES (${roleId},1,0,${"decor-" + suffix},${rule},1,1)`; roles.push(roleId);
    await db`INSERT INTO public.system_admin(id,account,pwd,roles,level,admin_type,status,is_del)
      VALUES (${adminId},${account},${password},${String(roleId)},1,1,${status},0)`; admins.push(adminId);
    return { id: adminId, roleId, token: (await createToken(adminId, "admin", md5(password), key)).token };
  }
  async function product(suffix: string, show: number) {
    const [row] = await db`INSERT INTO public.store_product(store_name,image,is_show,is_del,is_verify,pid,price,stock)
      VALUES (${prefix+"-"+suffix},'/static/decorative-product.png',${show},0,1,0,12.30,8) RETURNING id`;
    const id = Number(row.id); products.push(id); return id;
  }
  async function promotion(offset: number, kind: number, suffix: string, patch: { pid?: number; type?: number; store?: number; del?: number; status?: number; scope?: number; updated?: number } = {}) {
    const id = base + offset + 100;
    await db`INSERT INTO public.store_promotions(id,pid,type,store_id,promotions_type,name,image,product_partake_type,start_time,stop_time,status,is_del,update_time,add_time)
      VALUES (${id},${patch.pid??0},${patch.type??1},${patch.store??0},${kind},${prefix+"-"+suffix},'/static/decorative.png',
      ${patch.scope??1},${now-3600},${now+3600},${patch.status??1},${patch.del??0},${patch.updated??now-30},${now-3600})`;
    promotions.push(id); return id;
  }
  async function selection(promotionId: number, productId: number) {
    await db`INSERT INTO public.store_promotions_auxiliary(promotions_id,type,product_partake_type,product_id) VALUES (${promotionId},1,2,${productId})`;
  }
  async function request<T>(path: string, token?: string, method = "GET") {
    const response = await app.request(path, { method, headers: token ? { Authorization: "Bearer " + token } : {} }, env);
    return { http: response.status, cache: response.headers.get("Cache-Control"), body: await response.json<Body<T>>() };
  }
  async function same<T>(family: Family, historicalSuffix: string, modernSuffix: string, token: string) {
    const old = await request<T>(modern(family) + modernSuffix, token), alias = await request<T>(legacy(family) + historicalSuffix, token);
    expect(alias).toEqual(old); expect(alias.http).toBe(200); expect(alias.cache).toBe("private, no-store, max-age=0");
    expect(alias.body.status, JSON.stringify(alias.body)).toBe(200); expect(alias.body.data).not.toBeNull(); return alias.body.data!;
  }
  try {
    await menu(1541, "/admin/marketing/activity_frame", "admin-marketing-activity_frame");
    await menu(1542, "/admin/marketing/activity_background", "admin-marketing-activity_background");
    const frameView = await identity(1, "activity_frame.view", "frview"), backgroundView = await identity(2, "activity_background.view", "bgview"),
      frameManager = await identity(3, "activity_frame.manage", "frmgr"), backgroundManager = await identity(4, "activity_background.manage", "bgmgr"),
      numericFrame = await identity(5, "1541", "frnum"), numericBackground = await identity(6, "1542", "bgnum"),
      generic = await identity(7, "activity.manage", "generic"), disabled = await identity(8, "activity_frame.view", "disabled", 0);
    const visible = await product("eligible", 1), hidden = await product("hidden", 0);
    const frame = await promotion(1, 5, "frame-active", { scope: 2, updated: now - 10 });
    const frameStopped = await promotion(2, 5, "frame-stopped", { status: 0 });
    const background = await promotion(3, 6, "background-active", { scope: 2, updated: now - 10 });
    const backgroundStopped = await promotion(4, 6, "background-stopped", { status: 0 });
    for (const id of [frame, background]) { await selection(id, visible); await selection(id, hidden); }
    const frameChild = await promotion(5, 5, "frame-child", { pid: frame });
    const backgroundChild = await promotion(6, 6, "background-child", { pid: background });
    const frameStore = await promotion(7, 5, "frame-store", { type: 2, store: 1 });
    const backgroundStore = await promotion(8, 6, "background-store", { type: 2, store: 1 });
    const frameDeleted = await promotion(9, 5, "frame-deleted", { del: 1 });
    const backgroundDeleted = await promotion(10, 6, "background-deleted", { del: 1 });
    const wrongKind = await promotion(11, 1, "other-promotion");
    const snapshot = async () => ({
      promotions: await db`SELECT row_to_json(p) AS row FROM public.store_promotions p WHERE id=ANY(${db.array(promotions)}::int[]) ORDER BY id`,
      selected: await db`SELECT row_to_json(a) AS row FROM public.store_promotions_auxiliary a WHERE promotions_id=ANY(${db.array(promotions)}::int[]) ORDER BY id`,
      products: await db`SELECT row_to_json(p) AS row FROM public.store_product p WHERE id=ANY(${db.array(products)}::int[]) ORDER BY id`,
      roles: await db`SELECT row_to_json(r) AS row FROM public.system_role r WHERE id=ANY(${db.array(roles)}::int[]) ORDER BY id`,
      admins: await db`SELECT row_to_json(a) AS row FROM public.system_admin a WHERE id=ANY(${db.array(admins)}::int[]) ORDER BY id`,
      menus: await db`SELECT row_to_json(m) AS row FROM public.system_menus m WHERE id=ANY(${db.array(menus)}::int[]) ORDER BY id`,
      logs: await db`SELECT COUNT(*)::int AS count FROM public.system_log`,
    });
    const before = await snapshot(), permission = new AdminPermissionService(container);
    expect(await permission.resolveRulePermissionKeys("1541")).toEqual(["activity_frame.view"]);
    expect(await permission.resolveRulePermissionKeys("1542")).toEqual(["activity_background.view"]);
    const query = "?page=1&limit=15&name=" + encodeURIComponent(prefix);
    const families = [
      { name: "activity_frame" as const, kind: 5, active: frame, stopped: frameStopped, tokens: [frameView.token, frameManager.token, numericFrame.token],
        deniedTokens: [backgroundView.token, backgroundManager.token, numericBackground.token],
        excluded: [background, backgroundStopped, frameChild, frameStore, frameDeleted, wrongKind] },
      { name: "activity_background" as const, kind: 6, active: background, stopped: backgroundStopped,
        tokens: [backgroundView.token, backgroundManager.token, numericBackground.token],
        deniedTokens: [frameView.token, frameManager.token, numericFrame.token],
        excluded: [frame, frameStopped, backgroundChild, backgroundStore, backgroundDeleted, wrongKind] },
    ];
    for (const f of families) {
      for (const token of f.tokens) {
        const list = await same<List>(f.name, "list"+query, query, token);
        expect(Object.keys(list).sort()).toEqual(["count", "limit", "list", "page"]);
        expect(list).toMatchObject({ count: 2, page: 1, limit: 15, list: [{ id: f.active, promotionsType: f.kind, start_status: 1 }, { id: f.stopped, promotionsType: f.kind, start_status: -1 }] });
        expect(list.list[0]).toMatchObject({ type:1, storeId:0, pid:0, isDel:0, image:"/static/decorative.png", product_count:1 });
        expect(list.list[0].revision).toMatch(/^[a-f0-9]{64}$/u);
        const active = await same<List>(f.name, "list"+query+"&status=1", query+"&status=1", token);
        expect(active.count).toBe(1); expect(active.list.map(r=>r.id)).toEqual([f.active]);
        const detail = await same<Detail>(f.name, "info/"+f.active, "/"+f.active, token);
        expect(Object.keys(detail)).toEqual(["info"]);
        expect(detail.info).toMatchObject({ id:f.active, promotionsType:f.kind, product_count:1, product_id:[visible,hidden], brands:[], labels:[] });
        expect(detail.info.products.map(p=>[p.id,p.is_show])).toEqual([[visible,1],[hidden,0]]);
      }
      for (const id of f.excluded) {
        const absent = await request(legacy(f.name)+"info/"+id, f.tokens[0]);
        expect(absent).toEqual(await request(modern(f.name)+"/"+id, f.tokens[0]));
        expect(absent.body.status).toBe(404); expect(absent.body.data).toBeNull();
      }
      for (const token of [undefined, generic.token, disabled.token, ...f.deniedTokens,
        (await createToken(frameView.id,"api",md5(password),key)).token])
        for (const suffix of ["list"+query,"info/"+f.active]) {
          const denial=await request(legacy(f.name)+suffix,token);
          expect(denial.body.status).not.toBe(200); expect(denial.body.data).toBeNull(); expect(denial.cache).toContain("no-store");
        }
      for (const suffix of ["list?page=01","list?page=1&page=2","list?limit=51","list?promotions_type=6","list?name=a%00b",
        "list?time=2026-02-30%2000:00:00%20-%202026-03-01%2000:00:00","info/0","info/01","info/%31","info/"+f.active+"?uid=1"]) {
        const invalid=await request(legacy(f.name)+suffix,f.tokens[0]);
        expect(invalid.body.status,suffix).toBe(400); expect(invalid.body.data).toBeNull(); expect(invalid.cache).toContain("no-store");
      }
      for (const [suffix,method] of [["save/"+f.active,"POST"],["del/"+f.active,"DELETE"]]) {
        for (const token of [f.tokens[0], f.tokens[2], generic.token, ...f.deniedTokens]) {
          const denial=await request(legacy(f.name)+suffix,token,method);
          expect(denial.body.status,suffix).toBe(400011); expect(denial.body.data).toBeNull(); expect(denial.cache).toContain("no-store");
        }
        const invalid=await request(legacy(f.name)+suffix+"?owner=7",f.tokens[1],method);
        expect(invalid.body.status,suffix).toBe(400); expect(invalid.body.data).toBeNull(); expect(invalid.cache).toContain("no-store");
      }
      const unconfirmed=await request(legacy(f.name)+"set_status/"+f.active+"/0",f.tokens[1]);
      expect(unconfirmed.body.status).toBe(400); expect(unconfirmed.body.data).toBeNull(); expect(unconfirmed.cache).toContain("no-store");
      for (const [suffix,method] of [["save/"+f.active,"GET"],["del/"+f.active,"GET"],
        ["list","POST"],["info/"+f.active,"PUT"],["create","GET"],["info/"+f.active+"/extra","GET"]]) {
        const absent=await request(legacy(f.name)+suffix,f.tokens[1],method);
        expect(absent.body.status,suffix).toBe(501); expect(absent.body.data).toBeNull();
      }
      const head=await app.request(legacy(f.name)+"info/"+f.active,{method:"HEAD",headers:{Authorization:"Bearer "+f.tokens[0]}},env);
      expect(head.status).toBe(200);expect(head.headers.get("Cache-Control")).toBe("private, no-store, max-age=0");expect(await head.text()).toBe("");
    }
    expect(await snapshot()).toEqual(before);
    expect(mutate).not.toHaveBeenCalled(); expect(choices).not.toHaveBeenCalled(); expect(network).not.toHaveBeenCalled();
  } finally {
    if (promotions.length) {
      await db`DELETE FROM public.store_promotions_auxiliary WHERE promotions_id=ANY(${db.array(promotions)}::int[])`;
      await db`DELETE FROM public.store_promotions WHERE id=ANY(${db.array(promotions)}::int[])`;
    }
    if(products.length) await db`DELETE FROM public.store_product WHERE id=ANY(${db.array(products)}::int[])`;
    if(admins.length) await db`DELETE FROM public.system_admin WHERE id=ANY(${db.array(admins)}::int[])`;
    if(roles.length) await db`DELETE FROM public.system_role WHERE id=ANY(${db.array(roles)}::int[])`;
    if(menus.length) await db`DELETE FROM public.system_menus WHERE id=ANY(${db.array(menus)}::int[])`;
    network.mockRestore();mutate.mockRestore();choices.mockRestore();
  }
},45_000);
