import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { expect, it, vi } from "vitest";
import type { AppVariables, Env } from "../src/env";
import { errorHandler } from "../src/middleware/error";
import { adminapiRoutes } from "../src/routes/adminapi";
import { AdminPermissionService } from "../src/services/admin/AdminPermissionService";
import { AdminPaidMembershipService } from "../src/services/user/AdminPaidMembershipService";
import { AdminMembershipRightAuthorService } from "../src/services/admin/AdminMembershipRightAuthorService";
import { MembershipScanService } from "../src/services/user/MembershipScanService";
import { createToken, md5 } from "../src/utils/jwt";
import { openHostedQrDatabase } from "./qr-pg16-database";

type Plan = { id: number; type: string; title: string; vip_day: number; price: string; pre_price: string; is_label: number; sort: number; is_del: number; add_time: number };
type Right = { id: number; right_type: string; title: string; show_title: string; image: string; explain: string; content: string; number: number; sort: number; status: number; add_time: number };
type Terms = { id: number; type: number; title: string; content: string | null; sort: number; status: number; addTime: number };
type Page<T> = { list: T[]; count: number };
type Body<T> = { status: number; msg: string; data: T | null };
const old = "/adminapi/user/member/", current = "/adminapi/member/";
const paths = ["ship", "ship_select", "agreement", "right"] as const;

it("reads exactly the current definitions with live admin authorization, complete limits, old numeric authority preservation and unchanged persisted state", async () => {
  const container = await openHostedQrDatabase(), db = container.db.$client;
  // Use the existing disposable hosted fixture connection, not another
  // embedded URI. Every synthetic admin authentication value is generated
  // here and is never written into tracked fixtures or logs.
  const connectionOptions = db.options;
  const connection = new URL("postgresql://fixture.invalid");
  const pass = (connectionOptions as unknown as {pass: unknown}).pass;
  if (typeof pass !== "string" || !pass || connectionOptions.host.length !== 1) throw Error("Unexpected hosted fixture connection");
  connection.hostname = connectionOptions.host[0]; connection.port = String(connectionOptions.port[0]);
  connection.username = connectionOptions.user; connection.password = pass; connection.pathname = "/" + connectionOptions.database;
  const key = randomUUID(), password = randomUUID(), prefix = "d300-" + key;
  const env = { APP_KEY: key, HYPERDRIVE_ADMIN: {connectionString: connection.toString()} } as Env;
  const app = new Hono<{Bindings: Env; Variables: AppVariables}>();
  app.use("*", async (c,next) => { c.set("container",container); await next(); });
  app.onError(errorHandler); app.route("/adminapi",adminapiRoutes);
  const base = 1_700_000_000 + (parseInt(key.slice(0,7),16) % 100_000_000);
  const menus: number[] = [], roles: number[] = [], admins: number[] = [], plans: number[] = [], rights: number[] = [], agreements: number[] = [];
  const forbidden = [vi.spyOn(AdminPaidMembershipService.prototype, "batches"), vi.spyOn(AdminPaidMembershipService.prototype, "cards"),
    vi.spyOn(AdminPaidMembershipService.prototype, "records"), vi.spyOn(AdminPaidMembershipService.prototype, "saveBatch"),
    vi.spyOn(AdminPaidMembershipService.prototype, "setBatchValue"), vi.spyOn(AdminPaidMembershipService.prototype, "setCardStatus"),
    vi.spyOn(AdminPaidMembershipService.prototype, "savePlan"), vi.spyOn(AdminPaidMembershipService.prototype, "setPlanStatus"),
    vi.spyOn(AdminPaidMembershipService.prototype, "saveRight"), vi.spyOn(AdminPaidMembershipService.prototype, "saveRightContent"),
    vi.spyOn(AdminPaidMembershipService.prototype, "saveAgreement"), vi.spyOn(AdminMembershipRightAuthorService.prototype, "list"),
    vi.spyOn(AdminMembershipRightAuthorService.prototype, "save"), vi.spyOn(AdminMembershipRightAuthorService.prototype, "saveContent"),
    vi.spyOn(MembershipScanService.prototype, "memberScan"),
    vi.spyOn(globalThis,"fetch").mockRejectedValue(Error("External I/O is not allowed in this definition fixture"))];
  async function menu(offset: number, apiUrl: string, method = "GET", menuPath = "", uniqueAuth = "", access = 1, deleted = 0, type = 1) {
    const id = base + offset;
    await db`INSERT INTO public.system_menus(id,type,auth_type,api_url,methods,access,is_del,menu_path,unique_auth)
      VALUES (${id},${type},${menuPath ? 1 : 2},${apiUrl},${method},${access},${deleted},${menuPath},${uniqueAuth})`;
    menus.push(id); return id;
  }
  async function identity(offset: number, rule: string, suffix: string, status = 1) {
    const roleId = base + 30 + offset, adminId = base + 60 + offset;
    const account = key.replace(/-/g,"").slice(0,20) + "-" + suffix;
    expect(account.length).toBeLessThanOrEqual(32);
    await db`INSERT INTO public.system_role(id,type,relation_id,role_name,rules,level,status)
      VALUES (${roleId},1,0,${"d300-"+suffix},${rule},1,1)`; roles.push(roleId);
    await db`INSERT INTO public.system_admin(id,account,pwd,roles,level,admin_type,status,is_del)
      VALUES (${adminId},${account},${password},${String(roleId)},1,1,${status},0)`; admins.push(adminId);
    return { id: adminId, roleId, token: (await createToken(adminId,"admin",md5(password),key)).token };
  }
  async function plan(offset: number, name: string, type: string, deleted: number, sort: number) {
    const id = base + 100 + offset;
    await db`INSERT INTO public.member_ship(id,type,title,vip_day,price,pre_price,is_label,sort,is_del,add_time)
      VALUES (${id},${type},${prefix+"-"+name},30,19.90,9.25,1,${sort},${deleted},1700000000)`;
    plans.push(id); return id;
  }
  async function right(offset: number, name: string, content: string | null, status: number) {
    const id = base + 200 + offset;
    await db`INSERT INTO public.member_right(id,right_type,title,show_title,image,explain,content,number,sort,status,add_time)
      VALUES (${id},${"fixture-"+name},${prefix+"-"+name},'显示标题','/raw-fixture-image','未扩展的权益说明',${content},2,2147483647,${status},1700000001)`;
    rights.push(id); return id;
  }
  async function terms(offset: number, type: number, content: string | null) {
    const id = base + 300 + offset;
    await db`INSERT INTO public.agreement(id,type,title,content,sort,status,add_time)
      VALUES (${id},${type},${prefix+"-terms"},${content},9,0,1700000002)`;
    agreements.push(id); return id;
  }
  async function request<T>(path: string, token?: string, method = "GET") {
    const r = await app.request(path,{method,headers:token ? {Authorization:"Bearer " + token} : {}},env);
    return { http: r.status, cache: r.headers.get("Cache-Control"), body: await r.json<Body<T>>() };
  }
  async function same<T>(suffix: string, token: string) {
    const a = await request<T>(old+suffix,token), b = await request<T>(current+suffix,token);
    expect(a.http).toBe(200); expect(a.cache).toBe("private, no-store");
    expect(a.body.status,suffix).toBe(200); expect(a.body).toEqual(b.body);
    return a.body.data;
  }
  async function snapshot() {
    return {
      plans: await db`SELECT row_to_json(t) AS row FROM public.member_ship t ORDER BY id`,
      rights: await db`SELECT row_to_json(t) AS row FROM public.member_right t ORDER BY id`,
      agreements: await db`SELECT row_to_json(t) AS row FROM public.agreement t ORDER BY id`,
      roles: await db`SELECT row_to_json(t) AS row FROM public.system_role t WHERE id=ANY(${db.array(roles)}::int[]) ORDER BY id`,
      admins: await db`SELECT row_to_json(t) AS row FROM public.system_admin t WHERE id=ANY(${db.array(admins)}::int[]) ORDER BY id`,
      menus: await db`SELECT row_to_json(t) AS row FROM public.system_menus t WHERE id=ANY(${db.array(menus)}::int[]) ORDER BY id`,
      logs: await db`SELECT count(*)::int AS count FROM public.system_log`,
    };
  }
  try {
    const menuRead = await menu(1,old+"ship"), menuOptions = await menu(2,"user/member/ship_select","HEAD"),
      menuRight = await menu(3,"user/member/right","GET,PUT"), menuTerms = await menu(4,old+"agreement"),
      oldMutation = await menu(5,"user/member_right/save/<id>","POST"), oldGetMutation = await menu(6,"user/member_ship/set_ship_status"),
      currentMenu = await menu(7,"member/ship"), currentWrite = await menu(8,"member_ship/save/<id>","POST"),
      page = await menu(9,"","","/member"), oldPage = await menu(10,"","","/admin/user/member/index"),
      explicitExisting = await menu(11,old+"right","GET","","paid_membership.view"),
      unrelatedAuditedPage = await menu(12,"","","/admin/marketing/discount/list","marketing-discount-list"),
      noAccess = await menu(13,old+"ship","GET","","",0), deletedMenu = await menu(14,old+"right","GET","","",1,1),
      nonPlatform = await menu(15,old+"agreement","GET","","",1,0,2);
    const viewer = await identity(1,"paid_membership.view","viewer"), manager = await identity(2,"paid_membership.manage","manager"),
      userViewer = await identity(3,"user.view","user"),
      userManager = await identity(4,"user.manage","user-mgr"),
      oldNumeric = await identity(5,[menuRead,menuOptions,menuRight,menuTerms,oldMutation,oldGetMutation].join(","),"oldmenu"),
      newNumeric = await identity(6,String(currentMenu),"newmenu"),
      oldPageOnly = await identity(7,[page,oldPage].join(","),"oldpage"),
      explicitNumeric = await identity(8,String(explicitExisting),"explicit"),
      unrelated = await identity(9,"level.manage,order.manage","other"),
      disabled = await identity(10,"paid_membership.view","disabled",0);
    const permission = new AdminPermissionService(container);
    const examples: Array<[number,string[]]> = [
      [menuRead,["user.view"]],[menuOptions,["user.view"]],[menuRight,["user.manage","user.view"]],[menuTerms,["user.view"]],
      [oldMutation,["user.manage","user.view"]],[oldGetMutation,["user.view"]],[currentMenu,["paid_membership.view"]],
      [currentWrite,["paid_membership.manage","paid_membership.view"]],[page,[]],[oldPage,[]],[explicitExisting,["paid_membership.view"]],
      [unrelatedAuditedPage,["time_discount.view"]],[noAccess,[]],[deletedMenu,[]],[nonPlatform,[]],
    ];
    // Prior broad user/ API inference (including mixed HTTP methods) versus
    // the current actual SQL-backed admin menu resolution. The membership
    // page-shaped rows were not in the existing SQL allowlist; no new page
    // admission or numeric paid-member grant is introduced.
    for (const [id,expected] of examples) expect((await permission.resolveRulePermissionKeys(String(id))).sort()).toEqual(expected);
    for (const [admin,expected] of [[oldNumeric,["user.manage","user.view"]],[newNumeric,["paid_membership.view"]],
      [oldPageOnly,[]],[explicitNumeric,["paid_membership.view"]]] as const) {
      expect([...await permission.resolveAdminPermissionKeys({level:1,roles:String(admin.roleId)})].sort()).toEqual(expected);
    }
    const absent = await same<Terms>("agreement",viewer.token);
    // No type-one definition is seeded by migrations; other hosted cases
    // must clean their synthetic type-one rows, not have this test erase them.
    expect(absent).toBeNull();
    await terms(1,32760,"This unrelated definition is not a membership agreement");
    expect(await same<Terms>("agreement",viewer.token)).toBeNull();
    const agreementId = await terms(2,1,null);
    const primary = await plan(1,"primary","month",0,2147483647),
      tie = await plan(2,"same-sort","year",0,2147483647),
      removed = await plan(3,"removed","quarter",1,2147483647),
      unusual = await plan(4,"nonzero-deletion","free",2,2147483647);
    const raw = "<p>原始定义 & 日常条款</p>";
    const r1 = await right(1,"disabled",null,0), r2 = await right(2,"raw",raw,1);
    const before = await snapshot();
    for (const token of [viewer.token,manager.token,newNumeric.token,explicitNumeric.token]) {
      const p = (await same<Page<Plan>>("ship",token))!;
      expect(Object.keys(p).sort()).toEqual(["count","list"]);
      expect(p.list.slice(0,2).map(row=>row.id)).toEqual([primary,tie]);
      expect(p.list[0]).toMatchObject({type:"month",vip_day:30,price:"19.90",pre_price:"9.25",is_label:1,is_del:0,add_time:1700000000});
      expect(Object.keys(p.list[0]).sort()).toEqual(["add_time","id","is_del","is_label","pre_price","price","sort","title","type","vip_day"]);
      expect(p.list.every(row=>row.is_del===0)).toBe(true);
      const both = (await same<Page<Plan>>("ship?include_deleted=1",token))!;
      expect(both.list.slice(0,4).map(row=>row.id)).toEqual([primary,tie,removed,unusual]);
      expect(both.list.slice(0,4).map(row=>row.is_del)).toEqual([0,0,1,2]);
      expect(both.count).toBeGreaterThanOrEqual(p.count+2);
      const first = (await same<Page<Plan>>("ship?page=1&limit=1&include_deleted=0",token))!;
      const second = (await same<Page<Plan>>("ship?page=2&limit=1",token))!;
      expect(first).toEqual({count:p.count,list:[p.list[0]]});
      expect(second).toEqual({count:p.count,list:[p.list[1]]});
      expect(await same<Page<Plan>>("ship?page=10001&limit=1",token)).toEqual({count:p.count,list:[]});
      const options = (await same<Array<Pick<Plan,"id"|"title"|"type">>>("ship_select",token))!;
      expect(options.slice(0,2)).toEqual(p.list.slice(0,2).map(({id,title,type})=>({id,title,type})));
      expect(options.every(row=>Object.keys(row).sort().join(",")==="id,title,type")).toBe(true);
      expect(options.find(row=>row.id===removed || row.id===unusual)).toBeUndefined();
      const definitions = (await same<Page<Right>>("right",token))!;
      expect(definitions.count).toBe(definitions.list.length);
      expect(definitions.list.filter(row=>[r1,r2].includes(row.id)).map(row=>row.id)).toEqual([r1,r2]);
      expect(definitions.list.find(row=>row.id===r1)).toMatchObject({content:"",status:0,image:"/raw-fixture-image",number:2});
      const rawRight = definitions.list.find(row=>row.id===r2)!;
      expect(rawRight).toMatchObject({content:raw,status:1});
      expect(Object.keys(rawRight).sort()).toEqual(["add_time","content","explain","id","image","number","right_type","show_title","sort","status","title"]);
      const agreement = (await same<Terms>("agreement",token))!;
      expect(agreement).toEqual({id:agreementId,type:1,title:prefix+"-terms",content:null,sort:9,status:0,addTime:1700000002});
    }
    const wrongType = (await createToken(viewer.id,"api",md5(password),key)).token;
    const wrongClaim = (await createToken(viewer.id,"admin",md5(randomUUID()),key)).token;
    for (const suffix of paths) {
      for (const token of [undefined,userViewer.token,userManager.token,oldNumeric.token,oldPageOnly.token,unrelated.token,disabled.token,wrongType,wrongClaim]) {
        const denied = await request(old+suffix,token);
        expect(denied.http).toBe(200); expect(denied.cache).toBe("private, no-store");
        expect(denied.body.status).not.toBe(200); expect(denied.body.data).toBeNull();
      }
      const head = await app.request(old+suffix,{method:"HEAD",headers:{Authorization:"Bearer "+viewer.token}},env);
      expect(head.status).toBe(200); expect(head.headers.get("Cache-Control")).toBe("private, no-store"); expect(await head.text()).toBe("");
      for (const method of ["POST","PUT","DELETE"]) expect((await request(old+suffix,manager.token,method)).body.status).toBe(501);
    }
    for (const suffix of ["ship?page=01","ship?page=102&limit=100","ship?limit=101","ship?uid=1","ship?includeDeleted=1","ship?include_deleted=true",
      "ship?include_deleted=1&include_deleted=0","ship?page=1&page=2","right?author=1","right?limit=1","agreement?type=1","ship_select?include_deleted=1"]) {
      const invalid = await request(old+suffix,viewer.token);
      expect(invalid.cache).toBe("private, no-store"); expect(invalid.body.status,suffix).toBe(400); expect(invalid.body.data).toBeNull();
    }
    for (const [method,path] of [
      ["GET","/user/member_batch/index"],["POST","/user/member_batch/save/1"],["GET","/user/member_card/index/1"],
      ["POST","/user/member_ship/save/1"],["DELETE","/user/member_ship/delete/1"],["GET","/user/member/record"],
    ]) expect((await request("/adminapi"+path,userManager.token,method)).body.status,path).toBe(400011);
    for (const [path,query,confirmation] of [
      ["/user/member_card/set_status","card_batch_id=1&card_id=2&status=1","card:1:2:1"],
      ["/user/member_batch/set_value/1","field=status&value=0","batch:1:all:0"],
      ["/user/member_ship/set_ship_status","id=1&is_del=0","plan:1:is_del:0"],
    ]) {
      for (const suffix of ["", "?" + query]) {
        const invalid = await request("/adminapi"+path+suffix,manager.token);
        expect(invalid.body,path).toMatchObject({status:400,data:null});expect(invalid.cache).toContain("no-store");
      }
      for (const token of [viewer.token,userManager.token,oldNumeric.token]) {
        const denied = await app.request("/adminapi"+path+"?"+query,{headers:{
          Authorization:"Bearer "+token,"X-Confirm-Membership-Status":confirmation,
        }},env);
        expect(await denied.json(),path).toMatchObject({status:400011,data:null});expect(denied.headers.get("Cache-Control")).toContain("no-store");
      }
    }
    for (const path of ["/user/member_right/save/1", "/user/member/save/content/1", "/user/member_agreement/save/1"]) {
      for (const token of [viewer.token,userManager.token,oldNumeric.token])
        expect((await request("/adminapi"+path,token,"POST")).body,path).toMatchObject({status:400011,data:null});
    }
    for (const token of [userManager.token,oldNumeric.token])
      expect((await request("/adminapi/user/member_scan",token)).body).toMatchObject({status:400011,data:null});
    expect((await request("/adminapi/user/member_scan?uid=1",viewer.token)).body).toMatchObject({status:400,data:null});
    for (const [method,path] of [
      ["POST","/user/member_scan"], ["GET","/user/member_scan/1"],
    ]) expect((await request("/adminapi"+path,manager.token,method)).body.status,path).toBe(501);
    expect(await snapshot()).toEqual(before);

    // Distinct cap fixture: options deliberately match the existing 100-row
    // selector instead of falsely reporting that all active plans fit.
    const added = await db`INSERT INTO public.member_ship(id,type,title,sort,is_del)
      SELECT ${base+400}+n,'month',${prefix}||'-cap-'||n,2147483646,0 FROM generate_series(1,101) n RETURNING id`;
    const capPlanIds = added.map(row=>row.id as number); plans.push(...capPlanIds);
    const cap = (await same<Array<Pick<Plan,"id"|"title"|"type">>>("ship_select",viewer.token))!;
    expect(cap.length).toBe(100); expect(cap.some(row=>row.id===capPlanIds.at(-1))).toBe(false);
    await db`DELETE FROM public.member_ship WHERE id=ANY(${db.array(capPlanIds)}::int[])`;

    const addedRights = await db`INSERT INTO public.member_right(id,right_type,title)
      SELECT ${base+600}+n,'bounded-fixture',${prefix}||'-right-cap-'||n FROM generate_series(1,101) n RETURNING id`;
    const capRightIds = addedRights.map(row=>row.id as number); rights.push(...capRightIds);
    const rowCap = await request(old+"right",viewer.token);
    expect(rowCap.cache).toBe("private, no-store"); expect(rowCap.body.status).toBe(400); expect(rowCap.body.data).toBeNull();
    await db`DELETE FROM public.member_right WHERE id=ANY(${db.array(capRightIds)}::int[])`;

    async function oversize(path: string) {
      const denied = await request(old+path,viewer.token);
      expect(denied.cache).toBe("private, no-store"); expect(denied.body.status).toBe(400); expect(denied.body.data).toBeNull();
    }
    // Reject both oversized preflight raw UTF-8 text and a bounded raw
    // value whose complete escaped JSON envelope exceeds the same budget.
    await db`UPDATE public.member_right SET content=repeat('x',1048577) WHERE id=${r2}`; await oversize("right");
    await db`UPDATE public.member_right SET content=repeat(chr(1),180000) WHERE id=${r2}`; await oversize("right");
    await db`UPDATE public.member_right SET content=${raw} WHERE id=${r2}`;
    await db`UPDATE public.agreement SET content=${raw} WHERE id=${agreementId}`;
    expect((await same<Terms>("agreement",viewer.token))!.content).toBe(raw);
    await db`UPDATE public.agreement SET content=repeat('x',1048577) WHERE id=${agreementId}`; await oversize("agreement");
    await db`UPDATE public.agreement SET content=repeat(chr(1),180000) WHERE id=${agreementId}`; await oversize("agreement");
    await db`UPDATE public.agreement SET content=NULL WHERE id=${agreementId}`;
    expect(await snapshot()).toEqual(before);
    for (const spy of forbidden) expect(spy).not.toHaveBeenCalled();
  } finally {
    try {
      if (agreements.length) await db`DELETE FROM public.agreement WHERE id=ANY(${db.array(agreements)}::int[])`;
      if (rights.length) await db`DELETE FROM public.member_right WHERE id=ANY(${db.array(rights)}::int[])`;
      if (plans.length) await db`DELETE FROM public.member_ship WHERE id=ANY(${db.array(plans)}::int[])`;
      if (admins.length) await db`DELETE FROM public.system_admin WHERE id=ANY(${db.array(admins)}::int[])`;
      if (roles.length) await db`DELETE FROM public.system_role WHERE id=ANY(${db.array(roles)}::int[])`;
      if (menus.length) await db`DELETE FROM public.system_menus WHERE id=ANY(${db.array(menus)}::int[])`;
    } finally { for (const spy of forbidden) spy.mockRestore(); await db.end({timeout:5}); }
  }
}, 120_000);
