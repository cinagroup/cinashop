import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { beforeAll, afterAll, expect, it, vi } from "vitest";
import type { AppVariables, Env } from "../src/env";
import { errorHandler } from "../src/middleware/error";
import { apiRoutes } from "../src/routes";
import { createToken, md5 } from "../src/utils/jwt";
import * as tokenCache from "../src/utils/cache";
import { openHostedQrDatabase } from "./qr-pg16-database";
import type { RecommendationTarget } from "../src/services/product/RecommendationNavigationService";

let container: Awaited<ReturnType<typeof openHostedQrDatabase>>;
beforeAll(async () => { container = await openHostedQrDatabase(); });
afterAll(async () => { vi.restoreAllMocks(); await container?.db.$client.end({timeout:5}); });

type Card = {id:number;title:string;price:string;image_source:string;image:string;recommendation_target:RecommendationTarget};
type Feed = {version:1;page:number;limit:10;count:number;list:Card[]};
type Product = {sort?:number;hot?:number;show?:number;del?:number;verify?:number;vip?:number;type?:number;owner?:number;
  pid?:number;productType?:number;activity?:string;presale?:number;image?:string;price?:string};

it("reads the exact anonymous wallet feed in stable pages with persisted public product and media authority, independent of supplied authentication and without mutations", async () => {
  const db=container.db.$client,key=randomUUID(),env={APP_KEY:key} as Env;
  const products:number[]=[], stores:number[]=[], suppliers:number[]=[], assets:number[]=[], bargains:number[]=[], users:number[]=[];
  const eligible:{id:number;sort:number}[]=[];
  const outbound=vi.spyOn(globalThis,"fetch").mockRejectedValue(Error("No external I/O for public wallet recommendations"));
  const findForAuth=vi.spyOn(container.userDao,"findForAuth");
  const readToken=vi.spyOn(tokenCache,"getTokenBucket"),clearToken=vi.spyOn(tokenCache,"clearToken");
  const app=new Hono<{Bindings:Env;Variables:AppVariables}>();
  app.use("*",async(c,next)=>{c.set("container",container);await next();});
  app.onError(errorHandler);app.route("/api",apiRoutes);

  async function shop(visible:number) {
    const [row]=await db`INSERT INTO public.system_store(name,is_show,is_store,is_del)
      VALUES (${'wallet-hot-'+key},${visible},1,0) RETURNING id`;
    const id=row.id as number;stores.push(id);return id;
  }
  async function supplier(visible:number,offset:number) {
    const adminId=1_800_000_000+(parseInt(key.slice(0,7),16)%100_000_000)+offset;
    const [row]=await db`INSERT INTO public.system_supplier(admin_id,supplier_name,is_show,is_del)
      VALUES (${adminId},${'wallet-hot-'+key.slice(0,8)},${visible},0) RETURNING id`;
    const id=row.id as number;suppliers.push(id);return id;
  }
  async function product(name:string,patch:Product={},admitted=true) {
    const sort=patch.sort??2_000_000_010;
    const [row]=await db`INSERT INTO public.store_product(store_name,store_info,sort,is_hot,is_show,is_del,is_verify,
      is_vip_product,type,relation_id,pid,product_type,activity,is_presale_product,presale_start_time,presale_end_time,image,price,cost,vip_price,stock)
      VALUES (${name},'fixture private-unprojected product metadata',${sort},${patch.hot??1},${patch.show??1},${patch.del??0},${patch.verify??1},
      ${patch.vip??0},${patch.type??0},${patch.owner??0},${patch.pid??0},${patch.productType??0},${patch.activity??'0'},${patch.presale??0},
      ${Math.floor(Date.now()/1000)-3600},${Math.floor(Date.now()/1000)+3600},
      ${patch.image??'/static/wallet-hot.png'},${patch.price??'12.30'},1.25,2.10,8) RETURNING id`;
    const id=row.id as number;products.push(id);if(admitted)eligible.push({id,sort});return id;
  }
  async function asset(type:number,owner:number,name:string) {
    const [row]=await db`INSERT INTO public.system_attachment(type,relation_id,module_type,file_type,image_type,name,att_type)
      VALUES (${type},${owner},1,1,8,${name},'image/png') RETURNING att_id`;
    const id=row.att_id as number;assets.push(id);
    await db`UPDATE public.system_attachment SET att_dir=${'/api/assets/'+id} WHERE att_id=${id}`;
    return '/api/assets/'+id;
  }
  async function bargain(productId:number,sort:number,active:boolean,type=0,owner=0) {
    const start=new Date(Date.now()-7200_000).toISOString(),stop=new Date(Date.now()+(active?3600_000:-3600_000)).toISOString();
    const [row]=await db`INSERT INTO public.store_bargain(id,product_id,title,store_name,status,is_del,type,relation_id,product_type,
      sort,start_time,stop_time,price,min_price,stock)
      VALUES (1000000+nextval(pg_get_serial_sequence('public.store_bargain','id')),${productId},'wallet fixture','wallet fixture',
        1,0,${type},${owner},0,${sort},${start},${stop},12.30,1.50,8) RETURNING id`;
    const id=row.id as number;bargains.push(id);return {id,stop};
  }
  async function member() {
    const [row]=await db`INSERT INTO public."user"(account,pwd,status,is_del,is_money_level,overdue_time)
      VALUES (${key.slice(0,25)+'-vip'},'wallet-hot-fixture',1,0,1,${Math.floor(Date.now()/1000)+86400}) RETURNING uid,pwd`;
    users.push(row.uid as number);return (await createToken(row.uid as number,'api',md5(row.pwd),key)).token;
  }
  async function request(query:string,headers:Record<string,string>={}) {
    const response=await app.request("/api/v2/user/wallet_recommendations?"+query,{headers},env);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
    return response.json<{status:number;msg:string;data:Feed|null}>();
  }
  async function get(page=1,headers:Record<string,string>={}) {
    const body=await request("page="+page+"&limit=10",headers);expect(body.status,JSON.stringify(body)).toBe(200);
    expect(body.data).not.toBeNull();return body.data!;
  }
  const ids=(rows:Card[])=>rows.map(row=>row.id);
  const empty={image_source:"",image:""};
  function expectSigned(row:Card,source:string) {
    expect(row.image_source).toBe(source);
    expect(row.image).toMatch(new RegExp("^"+source+"\\?expires=[1-9][0-9]*&signature=[A-Za-z0-9_-]{43}$"));
    const expiry=Number(new URL(row.image,"https://fixture.invalid").searchParams.get("expires"));
    expect(expiry).toBeGreaterThan(Math.floor(Date.now()/1000));
    expect(expiry).toBeLessThanOrEqual(Math.floor(Date.now()/1000)+900);
  }

  try {
    const baseline=await get();
    const liveShop=await shop(1),hiddenShop=await shop(0),liveSupplier=await supplier(1,0),hiddenSupplier=await supplier(0,1);
    const platformImage=await asset(1,0,"attachments/admin/1/"+key+".png");
    const supplierImage=await asset(4,liveSupplier,"attachments/supplier/"+liveSupplier+"/"+key+".png");
    const foreignImage=await asset(4,hiddenSupplier,"attachments/supplier/"+hiddenSupplier+"/"+key+".png");
    const names=(name:string)=>"wallet-hot-"+key+"-"+name;
    const ordinary=await product(names("ordinary"),{activity:"2,0",image:platformImage+"?expires=1&signature=retired",price:"9999999999.99"});
    const expired=await product(names("expired"),{activity:"2,0",image:foreignImage});
    const presale=await product(names("presale"),{type:2,owner:liveSupplier,presale:1,image:supplierImage,price:"0.00"});
    const https=await product(names("https"),{image:"https://cdn.example.com/wallet.png?w=100&v=2"});
    const alias=await product(names("alias"),{image:"/kefuapi/assets/"+platformImage.split("/").at(-1)});
    const query=await product(names("query"),{image:"https://cdn.example.com/p.png?token=not-public"});
    const uploads=await product(names("uploads"),{image:"/uploads/wallet.webp"});
    const blank=await product(names("blank"),{image:""});
    const shopParent=await product(names("shop-parent"),{type:1,owner:liveShop,image:platformImage});
    const staticId=await product(names("static"));
    const unavailable=await product(names("unavailable"),{sort:2_000_000_000,activity:"2,2"});
    const blocked={sort:2_147_483_647};
    const hidden=await product(names("hidden"),{...blocked,show:0},false);
    const removed=await product(names("deleted"),{...blocked,del:1},false);
    const unverified=await product(names("unverified"),{...blocked,verify:0},false);
    const nonhot=await product(names("nonhot"),{...blocked,hot:0},false);
    const vip=await product(names("vip"),{...blocked,vip:1},false);
    const child=await product(names("child"),{...blocked,type:2,owner:liveSupplier,pid:ordinary},false);
    const wrongPlatform=await product(names("wrong-platform"),{...blocked,owner:liveShop},false);
    const hiddenStore=await product(names("hidden-store"),{...blocked,type:1,owner:hiddenShop},false);
    const hiddenSupplierId=await product(names("hidden-supplier"),{...blocked,type:2,owner:hiddenSupplier},false);
    const missingOwner=await product(names("missing-owner"),{...blocked,type:2,owner:2147483647},false);
    const invalidKind=await product(names("invalid-kind"),{...blocked,productType:9},false);
    const excluded=[hidden,removed,unverified,nonhot,vip,child,wrongPlatform,hiddenStore,hiddenSupplierId,missingOwner,invalidKind];
    const liveBargain=await bargain(ordinary,100,true);
    await bargain(ordinary,300,false);
    await bargain(ordinary,400,true,1,liveShop);
    await bargain(expired,500,false);
    const token=await member();

    const snapshot=async()=>({
      products:await db`SELECT row_to_json(p) AS row FROM public.store_product p WHERE id=ANY(${db.array(products)}::int[]) ORDER BY id`,
      bargains:await db`SELECT row_to_json(b) AS row FROM public.store_bargain b WHERE id=ANY(${db.array(bargains)}::int[]) ORDER BY id`,
      stores:await db`SELECT row_to_json(s) AS row FROM public.system_store s WHERE id=ANY(${db.array(stores)}::int[]) ORDER BY id`,
      suppliers:await db`SELECT row_to_json(s) AS row FROM public.system_supplier s WHERE id=ANY(${db.array(suppliers)}::int[]) ORDER BY id`,
      attachments:await db`SELECT row_to_json(a) AS row FROM public.system_attachment a WHERE att_id=ANY(${db.array(assets)}::int[]) ORDER BY att_id`,
      accounts:await db`SELECT row_to_json(u) AS row FROM public."user" u WHERE uid=ANY(${db.array(users)}::int[]) ORDER BY uid`,
      visits:await db`SELECT row_to_json(v) AS row FROM public.user_visit v ORDER BY id`,
      history:await db`SELECT row_to_json(s) AS row FROM public.user_search s ORDER BY id`,
      config:await db`SELECT row_to_json(c) AS row FROM public.system_config c ORDER BY id`,
      carts:await db`SELECT COUNT(*)::int AS count FROM public.store_cart`,
      wallets:await db`SELECT COUNT(*)::int AS count FROM public.store_coupon_user`,
      grants:await db`SELECT COUNT(*)::int AS count FROM public.store_coupon_issue_user`,
    });
    const before=await snapshot();
    const ordered=eligible.slice().sort((a,b)=>b.sort-a.sort||b.id-a.id).map(row=>row.id);
    const first=await get(),second=await get(2);
    expect(Object.keys(first).sort()).toEqual(["count","limit","list","page","version"]);
    expect(first).toMatchObject({version:1,page:1,limit:10,count:baseline.count+11});
    expect(second).toMatchObject({version:1,page:2,limit:10,count:first.count});
    // All 11 fixtures outrank normal legacy rows, if any exist. Ten-card
    // offset, same-count echo and deterministic ties are independent of them.
    expect(ids(first.list)).toEqual(ordered.slice(0,10));
    expect(ids(second.list)[0]).toBe(ordered[10]);
    if (baseline.count===0) { expect(ids(second.list)).toEqual([unavailable]);expect((await get(3)).list).toEqual([]); }
    expect((await get(1000)).list).not.toContainEqual(expect.objectContaining({id:ordinary}));
    const own=[...first.list,...second.list.filter(row=>ordered.includes(row.id))];
    for(const row of own) {
      expect(Object.keys(row).sort()).toEqual(["id","image","image_source","price","recommendation_target","title"]);
      expect(row.title.startsWith("wallet-hot-"+key)).toBe(true);
      expect(row.price).toMatch(/^(?:0|[1-9][0-9]{0,9})\.[0-9]{2}$/);
      expect(row.recommendation_target).toMatchObject({version:1,product_id:row.id});
      expect(excluded).not.toContain(row.id);
    }
    const card=(id:number)=>own.find(row=>row.id===id)!;
    expect(card(ordinary).price).toBe("9999999999.99");
    expect(card(presale).price).toBe("0.00");
    expect(card(ordinary).recommendation_target).toEqual({version:1,product_id:ordinary,kind:"bargain",id:liveBargain.id,ends_at:new Date(Date.parse(liveBargain.stop)+1).toISOString()});
    expect(card(expired).recommendation_target).toEqual({version:1,product_id:expired,kind:"product",id:expired,ends_at:null});
    expect(card(presale).recommendation_target).toEqual({version:1,product_id:presale,kind:"presale",id:presale,ends_at:null});
    expect(card(unavailable).recommendation_target).toEqual({version:1,product_id:unavailable,kind:"unavailable",id:null,ends_at:null});
    expectSigned(card(ordinary),platformImage);expectSigned(card(presale),supplierImage);expectSigned(card(shopParent),platformImage);
    for(const id of [expired,alias,query,blank])expect(card(id)).toMatchObject(empty);
    for(const id of [https,uploads,staticId])expect(card(id).image).toBe(card(id).image_source);
    expect(card(https).image).toBe("https://cdn.example.com/wallet.png?w=100&v=2");
    expect(card(uploads).image).toBe("/uploads/wallet.webp");
    expect(card(staticId).image).toBe("/static/wallet-hot.png");
    // Capabilities are refreshed per response, so compare the complete narrow
    // public projection except for only the newly signed preview strings.
    const identity=(feed:Feed)=>({...feed,list:feed.list.map(row=>({...row,image:row.image_source}))});
    for(const headers of [{Authorization:"Bearer "+token},{"Authori-zation":"Bearer "+token},
      {Authorization:"Bearer not-a-token"},{Authorization:"Bearer "+token,"Authori-zation":"irrelevant"}]) {
      const supplied=await get(1,headers);
      expect(identity(supplied)).toEqual(identity(first));
      for(const row of supplied.list.filter(row=>row.image_source.startsWith("/api/assets/")))expectSigned(row,row.image_source);
    }
    for(const invalid of ["","page=1","limit=10","page=0&limit=10","page=01&limit=10","page=1001&limit=10",
      "page=1%0A&limit=10","page=1&page=2&limit=10","page=1&limit=10&limit=10","page=1&limit=11",
      "page=1&limit=10&uid=1","page=1&limit=10&view=member_level","page%5B%5D=1&limit=10"]) {
      const body=await request(invalid,{Authorization:"Bearer "+token});
      expect(body.status,invalid).toBe(400);expect(body.data).toBeNull();
    }
    expect(await snapshot()).toEqual(before);
    expect(findForAuth).not.toHaveBeenCalled();expect(readToken).not.toHaveBeenCalled();expect(clearToken).not.toHaveBeenCalled();expect(outbound).not.toHaveBeenCalled();
  } finally {
    if(bargains.length)await db`DELETE FROM public.store_bargain WHERE id=ANY(${db.array(bargains)}::int[])`;
    if(products.length)await db`DELETE FROM public.store_product WHERE id=ANY(${db.array(products)}::int[])`;
    if(assets.length)await db`DELETE FROM public.system_attachment WHERE att_id=ANY(${db.array(assets)}::int[])`;
    if(stores.length)await db`DELETE FROM public.system_store WHERE id=ANY(${db.array(stores)}::int[])`;
    if(suppliers.length)await db`DELETE FROM public.system_supplier WHERE id=ANY(${db.array(suppliers)}::int[])`;
    if(users.length)await db`DELETE FROM public."user" WHERE uid=ANY(${db.array(users)}::int[])`;
    outbound.mockRestore();findForAuth.mockRestore();readToken.mockRestore();clearToken.mockRestore();
  }
});
