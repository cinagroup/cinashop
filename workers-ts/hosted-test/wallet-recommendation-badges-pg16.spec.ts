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
import type { WalletPublicBadge } from "../src/services/product/WalletPublicBadgeData";

let container: Awaited<ReturnType<typeof openHostedQrDatabase>>;
beforeAll(async () => { container=await openHostedQrDatabase(); });
afterAll(async () => { vi.restoreAllMocks();await container?.db.$client.end({timeout:5}); });

type BaseCard={id:number;title:string;price:string;image_source:string;image:string;recommendation_target:RecommendationTarget};
type Card=BaseCard&{brand:WalletPublicBadge|null;labels:WalletPublicBadge[]};
type Feed<T extends BaseCard=BaseCard>={version:1|2;page:number;limit:10;count:number;list:T[]};
type Product={brand?:number;labels?:string|null;type?:number;owner?:number;sort?:number;hot?:number;show?:number;del?:number;
  verify?:number;vip?:number;pid?:number;activity?:string;presale?:number;image?:string;price?:string};

it("reads only own active persisted public brand and text badge links on the exact counted guest page, preserving the strict version 1 read and every base field",async()=>{
  const db=container.db.$client,key=randomUUID(),env={APP_KEY:key} as Env;
  const products:number[]=[],brands:number[]=[],labels:number[]=[],suppliers:number[]=[],stores:number[]=[],assets:number[]=[],bargains:number[]=[],users:number[]=[];
  const eligible:{id:number;sort:number}[]=[];
  const outbound=vi.spyOn(globalThis,"fetch").mockRejectedValue(Error("No external I/O for public badges"));
  const findForAuth=vi.spyOn(container.userDao,"findForAuth"),readToken=vi.spyOn(tokenCache,"getTokenBucket"),clearToken=vi.spyOn(tokenCache,"clearToken");
  const app=new Hono<{Bindings:Env;Variables:AppVariables}>();
  app.use("*",async(c,next)=>{c.set("container",container);await next();});app.onError(errorHandler);app.route("/api",apiRoutes);
  async function shop(visible:number){
    const [row]=await db`INSERT INTO public.system_store(name,is_show,is_store,is_del) VALUES (${'badge-'+key},${visible},1,0) RETURNING id`;
    const id=row.id as number;stores.push(id);return id;
  }
  async function supplier(visible:number,offset:number){
    const adminId=1_800_000_000+(parseInt(key.slice(0,7),16)%100_000_000)+offset;
    const [row]=await db`INSERT INTO public.system_supplier(admin_id,supplier_name,is_show,is_del)
      VALUES (${adminId},${'badge-'+key.slice(0,8)},${visible},0) RETURNING id`;
    const id=row.id as number;suppliers.push(id);return id;
  }
  async function brand(name:string,patch:{owner?:number;show?:number;del?:number}={}){
    const [row]=await db`INSERT INTO public.store_brand(brand_name,store_id,is_show,is_del) VALUES (${name},${patch.owner??0},${patch.show??1},${patch.del??0}) RETURNING id`;
    const id=row.id as number;brands.push(id);return id;
  }
  async function label(name:string,patch:{type?:number;owner?:number;style?:number;status?:number;show?:number}={}){
    const [row]=await db`INSERT INTO public.store_product_label(label_name,type,relation_id,style_type,status,is_show,color,bg_color,border_color,icon)
      VALUES (${name},${patch.type??0},${patch.owner??0},${patch.style??1},${patch.status??1},${patch.show??1},
        '#private','#not-projected','#not-projected','/static/badge-icon.png') RETURNING id`;
    const id=row.id as number;labels.push(id);return id;
  }
  async function product(name:string,patch:Product={},admitted=true){
    const sort=patch.sort??2_000_000_010;
    const [row]=await db`INSERT INTO public.store_product(store_name,store_info,sort,is_hot,is_show,is_del,is_verify,
      is_vip_product,type,relation_id,pid,product_type,activity,is_presale_product,presale_start_time,presale_end_time,image,price,cost,vip_price,stock,brand_id,store_label_id)
      VALUES (${'badge-'+key+'-'+name},'synthetic unprojected metadata',${sort},${patch.hot??1},${patch.show??1},${patch.del??0},${patch.verify??1},
        ${patch.vip??0},${patch.type??0},${patch.owner??0},${patch.pid??0},0,${patch.activity??'0'},${patch.presale??0},
        ${Math.floor(Date.now()/1000)-3600},${Math.floor(Date.now()/1000)+3600},
        ${patch.image??'/static/badge-product.png'},${patch.price??'12.30'},1.25,2.10,8,${patch.brand??0},${patch.labels??null}) RETURNING id`;
    const id=row.id as number;products.push(id);if(admitted)eligible.push({id,sort});return id;
  }
  async function link(productId:number,type:number,relationId:number,status=1){
    await db`INSERT INTO public.store_product_relation(product_id,type,relation_id,status) VALUES (${productId},${type},${relationId},${status})`;
  }
  async function links(productId:number,brandId:number,ids:readonly number[]){
    if(brandId)await link(productId,2,brandId);
    for(const id of ids)await link(productId,3,id);
  }
  async function asset(type:number,owner:number,name:string){
    const [row]=await db`INSERT INTO public.system_attachment(type,relation_id,module_type,file_type,image_type,name,att_type)
      VALUES (${type},${owner},1,1,8,${name},'image/png') RETURNING att_id`;
    const id=row.att_id as number;assets.push(id);
    await db`UPDATE public.system_attachment SET att_dir=${'/api/assets/'+id} WHERE att_id=${id}`;
    return '/api/assets/'+id;
  }
  async function bargain(productId:number){
    const start=new Date(Date.now()-7200_000).toISOString(),stop=new Date(Date.now()+3600_000).toISOString();
    const [row]=await db`INSERT INTO public.store_bargain(id,product_id,title,store_name,status,is_del,type,relation_id,product_type,
      sort,start_time,stop_time,price,min_price,stock) VALUES (1000000+nextval(pg_get_serial_sequence('public.store_bargain','id')),
      ${productId},'badge activity','badge activity',1,0,0,0,0,100,${start},${stop},12.30,1.50,8) RETURNING id`;
    const id=row.id as number;bargains.push(id);return {id,stop};
  }
  async function member(){
    const [row]=await db`INSERT INTO public."user"(account,pwd,status,is_del,is_money_level,overdue_time)
      VALUES (${key.slice(0,25)+'-badge'},'wallet-badge-fixture',1,0,1,${Math.floor(Date.now()/1000)+86400}) RETURNING uid,pwd`;
    users.push(row.uid as number);return (await createToken(row.uid as number,'api',md5(row.pwd),key)).token;
  }
  async function request<T extends BaseCard>(version:1|2,query:string,headers:Record<string,string>={}){
    const path="/api/v2/user/wallet_recommendations"+(version===2?"/v2":"");
    const response=await app.request(path+"?"+query,{headers},env);
    expect(response.status).toBe(200);expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
    return response.json<{status:number;msg:string;data:Feed<T>|null}>();
  }
  async function get<T extends BaseCard>(version:1|2,page=1,headers:Record<string,string>={}){
    const body=await request<T>(version,"page="+page+"&limit=10",headers);
    expect(body.status,JSON.stringify(body)).toBe(200);expect(body.data).not.toBeNull();return body.data!;
  }
  const csv=(ids:readonly number[])=>ids.join(",");
  const none={brand:null,labels:[]};
  const badge=(id:number,name:string)=>({id,name});
  function media(row:BaseCard){
    if(row.image_source.startsWith("/api/assets/")){
      expect(row.image).toMatch(new RegExp("^"+row.image_source+"\\?expires=[1-9][0-9]*&signature=[A-Za-z0-9_-]{43}$"));
      const expiry=Number(new URL(row.image,"https://fixture.invalid").searchParams.get("expires"));
      expect(expiry).toBeGreaterThan(Math.floor(Date.now()/1000));expect(expiry).toBeLessThanOrEqual(Math.floor(Date.now()/1000)+900);
      return row.image_source;
    }
    expect(row.image).toBe(row.image_source);return row.image;
  }
  function base<T extends BaseCard>(feed:Feed<T>){
    return {...feed,version:1,list:feed.list.map(row=>({id:row.id,title:row.title,price:row.price,image_source:row.image_source,
      image:media(row),recommendation_target:row.recommendation_target}))};
  }

  try{
    const baseline=await get(1);
    const liveShop=await shop(1),hiddenShop=await shop(0),supplierA=await supplier(1,0),supplierB=await supplier(1,1),hiddenSupplier=await supplier(0,2);
    const visibleBrand=await brand("真实品牌"),wideBrand=await brand("字".repeat(100)),hiddenBrand=await brand("hidden",{show:0}),
      deletedBrand=await brand("deleted",{del:1}),foreignBrand=await brand("foreign",{owner:liveShop}),invalidBrand=await brand(" trailing ");
    const platformA=await label("公开甲"),platformB=await label("公开乙"),ownA=await label("供应商甲",{type:2,owner:supplierA}),ownB=await label("供应商乙",{type:2,owner:supplierB});
    const wrongPlatform=await label("wrong platform",{owner:supplierA}),hiddenOwnerLabel=await label("hidden supplier",{type:2,owner:hiddenSupplier}),
      imageStyle=await label("image style",{style:2}),disabled=await label("disabled",{status:0}),hidden=await label("hidden",{show:0}),
      missing=await label("removed"),badName=await label(" bad "),invisible=await label("\u200d"),control=await label("a\u0085b"),wrongType=await label("wrong type"),
      conflict=await label("conflicting association"),inactive=await label("inactive association"),wide=await label("😀".repeat(255));
    await db`DELETE FROM public.store_product_label WHERE id=${missing}`;
    const platformAsset=await asset(1,0,"attachments/admin/1/"+key+".png");
    const supplierAsset=await asset(4,supplierA,"attachments/supplier/"+supplierA+"/"+key+".png");
    const aIds=[platformB,platformA,platformB,ownA,wrongPlatform,hiddenOwnerLabel,imageStyle,disabled,hidden,missing,badName,invisible,control,wrongType,conflict,inactive];
    const a=await product("platform",{brand:visibleBrand,labels:csv(aIds),image:platformAsset,activity:"2,0",price:"9999999999.99"});
    await links(a,visibleBrand,[...new Set(aIds)].filter(x=>x!==wrongType&&x!==inactive));await link(a,2,visibleBrand);await link(a,3,platformB);await link(a,4,wrongType);await link(a,3,conflict,0);await link(a,3,inactive,0);
    const active=await bargain(a);
    const b=await product("supplierA",{type:2,owner:supplierA,brand:visibleBrand,labels:csv([ownA,platformA,ownB,wrongPlatform]),image:supplierAsset,price:"0.00",presale:1});
    await links(b,visibleBrand,[ownA,platformA,ownB,wrongPlatform]);
    const c=await product("supplierB",{type:2,owner:supplierB,brand:hiddenBrand,labels:csv([ownA,ownB,platformB])});
    await links(c,hiddenBrand,[ownA,ownB,platformB]);
    const d=await product("store",{type:1,owner:liveShop,brand:deletedBrand,labels:csv([ownA,platformA,platformB])});
    await links(d,deletedBrand,[ownA,platformA,platformB]);
    const e=await product("foreignbrand-malformed-label",{brand:foreignBrand,labels:csv([platformA])+",01"});
    await links(e,foreignBrand,[platformA]);
    const f=await product("stale",{brand:visibleBrand,labels:csv([platformA])}); // another product's active links don't authorize these
    const g=await product("relation-only",{labels:csv([wrongType])});
    await link(g,2,visibleBrand);await link(g,4,wrongType);
    const h=await product("conflicting",{brand:visibleBrand,labels:csv([platformA])});
    await links(h,visibleBrand,[platformA]);await link(h,2,visibleBrand,0);await link(h,3,platformA,0);
    const i=await product("overflow",{brand:2147483647,labels:csv(Array.from({length:101},()=>platformA))});
    await links(i,2147483647,[platformA]);
    const j=await product("bounded",{brand:invalidBrand,labels:csv(Array.from({length:100},()=>platformB))});
    await links(j,invalidBrand,[platformB]);
    const k=await product("tail",{sort:2_000_000_000,brand:wideBrand,labels:csv([wide]),activity:"2,2",image:"https://cdn.example.com/badge.png?w=100"});
    await links(k,wideBrand,[wide]);
    const blocked={sort:2147483647,brand:visibleBrand,labels:csv([platformA])};
    const excluded=[
      await product("vip",{...blocked,vip:1},false),await product("hidden",{...blocked,show:0},false),
      await product("deleted",{...blocked,del:1},false),await product("unverified",{...blocked,verify:0},false),
      await product("nonhot",{...blocked,hot:0},false),await product("child",{...blocked,type:2,owner:supplierA,pid:a},false),
      await product("hidden-shop",{...blocked,type:1,owner:hiddenShop},false),
      await product("hidden-supplier",{...blocked,type:2,owner:hiddenSupplier},false),
      await product("wrong-platform",{...blocked,owner:supplierA},false),
    ];
    for(const id of excluded)await links(id,visibleBrand,[platformA]);
    const token=await member();
    const snapshot=async()=>({
      products:await db`SELECT row_to_json(p) AS row FROM public.store_product p WHERE id=ANY(${db.array(products)}::int[]) ORDER BY id`,
      relations:await db`SELECT row_to_json(r) AS row FROM public.store_product_relation r WHERE product_id=ANY(${db.array(products)}::int[]) ORDER BY id`,
      brands:await db`SELECT row_to_json(b) AS row FROM public.store_brand b WHERE id=ANY(${db.array(brands)}::int[]) ORDER BY id`,
      labels:await db`SELECT row_to_json(l) AS row FROM public.store_product_label l WHERE id=ANY(${db.array(labels)}::int[]) ORDER BY id`,
      suppliers:await db`SELECT row_to_json(s) AS row FROM public.system_supplier s WHERE id=ANY(${db.array(suppliers)}::int[]) ORDER BY id`,
      stores:await db`SELECT row_to_json(s) AS row FROM public.system_store s WHERE id=ANY(${db.array(stores)}::int[]) ORDER BY id`,
      bargains:await db`SELECT row_to_json(b) AS row FROM public.store_bargain b WHERE id=ANY(${db.array(bargains)}::int[]) ORDER BY id`,
      assets:await db`SELECT row_to_json(a) AS row FROM public.system_attachment a WHERE att_id=ANY(${db.array(assets)}::int[]) ORDER BY att_id`,
      accounts:await db`SELECT row_to_json(u) AS row FROM public."user" u WHERE uid=ANY(${db.array(users)}::int[]) ORDER BY uid`,
      visits:await db`SELECT row_to_json(v) AS row FROM public.user_visit v ORDER BY id`,
      searches:await db`SELECT row_to_json(s) AS row FROM public.user_search s ORDER BY id`,
      configs:await db`SELECT row_to_json(c) AS row FROM public.system_config c ORDER BY id`,
      carts:await db`SELECT COUNT(*)::int AS count FROM public.store_cart`,
      wallets:await db`SELECT COUNT(*)::int AS count FROM public.store_coupon_user`,
      grants:await db`SELECT COUNT(*)::int AS count FROM public.store_coupon_issue_user`,
    });
    const before=await snapshot();
    const v1=await get<BaseCard>(1),v2=await get<Card>(2),tail1=await get<BaseCard>(1,2),tail2=await get<Card>(2,2);
    expect(Object.keys(v1).sort()).toEqual(["count","limit","list","page","version"]);
    expect(Object.keys(v2).sort()).toEqual(["count","limit","list","page","version"]);
    expect(v1.version).toBe(1);expect(v2.version).toBe(2);expect(tail1.version).toBe(1);expect(tail2.version).toBe(2);
    expect(v2).toMatchObject({version:2,page:1,limit:10,count:baseline.count+11});
    expect(tail2).toMatchObject({version:2,page:2,limit:10,count:v2.count});
    expect(base(v2)).toEqual(base(v1));expect(base(tail2)).toEqual(base(tail1));
    for(const row of [...v1.list,...tail1.list])expect(Object.keys(row).sort()).toEqual(["id","image","image_source","price","recommendation_target","title"]);
    for(const row of [...v2.list,...tail2.list]){
      expect(Object.keys(row).sort()).toEqual(["brand","id","image","image_source","labels","price","recommendation_target","title"]);
      if(row.brand)expect(Object.keys(row.brand).sort()).toEqual(["id","name"]);
      for(const label of row.labels)expect(Object.keys(label).sort()).toEqual(["id","name"]);
    }
    const expectedOrder=eligible.slice().sort((x,y)=>y.sort-x.sort||y.id-x.id).map(x=>x.id);
    expect(v2.list.map(x=>x.id)).toEqual(expectedOrder.slice(0,10));
    expect(tail2.list[0].id).toBe(k);
    if(baseline.count===0){
      expect(tail2.list).toHaveLength(1);expect((await get<Card>(2,3)).list).toEqual([]);
    }
    const our=[...v2.list,...tail2.list].filter(x=>expectedOrder.includes(x.id));
    expect(our).toHaveLength(11);expect(our.some(x=>excluded.includes(x.id))).toBe(false);
    const card=(id:number)=>our.find(x=>x.id===id)!;
    expect(card(a)).toMatchObject({brand:badge(visibleBrand,"真实品牌"),labels:[badge(platformB,"公开乙"),badge(platformA,"公开甲")],
      price:"9999999999.99",image_source:platformAsset,recommendation_target:{version:1,product_id:a,kind:"bargain",id:active.id,ends_at:new Date(Date.parse(active.stop)+1).toISOString()}});
    expect(card(b)).toMatchObject({brand:badge(visibleBrand,"真实品牌"),labels:[badge(ownA,"供应商甲"),badge(platformA,"公开甲")],price:"0.00",image_source:supplierAsset,
      recommendation_target:{version:1,product_id:b,kind:"presale",id:b,ends_at:null}});
    expect(card(c)).toMatchObject({brand:null,labels:[badge(ownB,"供应商乙"),badge(platformB,"公开乙")]});
    expect(card(d)).toMatchObject({brand:null,labels:[badge(platformA,"公开甲"),badge(platformB,"公开乙")]});
    for(const id of [e,f,g,h,i])expect(card(id)).toMatchObject(none);
    expect(card(j)).toMatchObject({brand:null,labels:[badge(platformB,"公开乙")]});
    expect(card(k)).toMatchObject({brand:badge(wideBrand,"字".repeat(100)),labels:[badge(wide,"😀".repeat(255))],
      recommendation_target:{version:1,product_id:k,kind:"unavailable",id:null,ends_at:null}});
    const normalized=(feed:Feed<Card>)=>({...feed,list:feed.list.map(row=>({...row,image:media(row)}))});
    const credentials:Record<string,string>[]=[{Authorization:"Bearer "+token},{"Authori-zation":"Bearer "+token},
      {Authorization:"Bearer malformed"},{Authorization:"Bearer "+token,"Authori-zation":"unused"}];
    for(const headers of credentials)expect(normalized(await get<Card>(2,1,headers))).toEqual(normalized(v2));
    for(const invalid of ["","page=1","page=1&limit=10&version=2","page=1&limit=10&uid=1","page=0&limit=10","page=01&limit=10",
      "page=1&limit=11","page=1&page=2&limit=10","page=1&limit=10&limit=10","page=1001&limit=10"]){
      for(const version of [1,2] as const){
        const body=await request(version,invalid,{Authorization:"Bearer "+token});expect(body.status,invalid).toBe(400);expect(body.data).toBeNull();
      }
    }
    expect(await snapshot()).toEqual(before);expect(outbound).not.toHaveBeenCalled();expect(findForAuth).not.toHaveBeenCalled();
    expect(readToken).not.toHaveBeenCalled();expect(clearToken).not.toHaveBeenCalled();
  }finally{
    if(products.length)await db`DELETE FROM public.store_product_relation WHERE product_id=ANY(${db.array(products)}::int[])`;
    if(bargains.length)await db`DELETE FROM public.store_bargain WHERE id=ANY(${db.array(bargains)}::int[])`;
    if(products.length)await db`DELETE FROM public.store_product WHERE id=ANY(${db.array(products)}::int[])`;
    if(assets.length)await db`DELETE FROM public.system_attachment WHERE att_id=ANY(${db.array(assets)}::int[])`;
    if(labels.length)await db`DELETE FROM public.store_product_label WHERE id=ANY(${db.array(labels)}::int[])`;
    if(brands.length)await db`DELETE FROM public.store_brand WHERE id=ANY(${db.array(brands)}::int[])`;
    if(stores.length)await db`DELETE FROM public.system_store WHERE id=ANY(${db.array(stores)}::int[])`;
    if(suppliers.length)await db`DELETE FROM public.system_supplier WHERE id=ANY(${db.array(suppliers)}::int[])`;
    if(users.length)await db`DELETE FROM public."user" WHERE uid=ANY(${db.array(users)}::int[])`;
    outbound.mockRestore();findForAuth.mockRestore();readToken.mockRestore();clearToken.mockRestore();
  }
});
