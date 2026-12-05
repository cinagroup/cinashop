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
import type { WalletLabelIconDto } from "../src/services/product/WalletPublicLabelIconData";
import type { WalletFrameDto } from "../src/services/product/WalletPublicActivityFrameData";

let container: Awaited<ReturnType<typeof openHostedQrDatabase>>;
beforeAll(async()=>{container=await openHostedQrDatabase();});
afterAll(async()=>{vi.restoreAllMocks();await container?.db.$client.end({timeout:5});});
type BaseCard={id:number;title:string;price:string;image_source:string;image:string;recommendation_target:RecommendationTarget};
type CardV2=BaseCard&{brand:WalletPublicBadge|null;labels:WalletPublicBadge[]};
type CardV3=BaseCard&{brand:WalletPublicBadge|null;labels:WalletLabelIconDto[]};
type CardV4=CardV3&{activity_frame:WalletFrameDto|null};
type Feed<T extends BaseCard=BaseCard>={version:1|2|3|4;page:number;limit:10;count:number;list:T[]};
type Product={brand?:number;brandCom?:string;labels?:string|null;type?:number;owner?:number;sort?:number;hot?:number;
  show?:number;del?:number;verify?:number;vip?:number;pid?:number;image?:string;activity?:string;presale?:number;price?:string};
type Frame={scope?:number;start?:number;stop?:number;update?:number;sort?:number;status?:number;del?:number;pid?:number;type?:number;store?:number;kind?:number;image?:string};
type Aux={type?:number;scope?:number;product?:number;brand?:number;label?:number;isAll?:number;coupon?:number;limit?:number;surplus?:number;unique?:string};

it("reads the actual current legacy type5 platform frame winner only, proves strict modes and owner/media, expires safely without lower fallback, preserves v1-v3 exactly",async()=>{
  const db=container.db.$client,key=randomUUID(),env={APP_KEY:key} as Env,now=Math.floor(Date.now()/1000);
  const products:number[]=[],brands:number[]=[],labels:number[]=[],suppliers:number[]=[],stores:number[]=[],assets:number[]=[],frames:number[]=[],users:number[]=[],bargains:number[]=[];
  const eligible:{id:number;sort:number}[]=[];
  const outbound=vi.spyOn(globalThis,"fetch").mockRejectedValue(Error("No provider I/O for public activity frame"));
  const findForAuth=vi.spyOn(container.userDao,"findForAuth"),readToken=vi.spyOn(tokenCache,"getTokenBucket"),clearToken=vi.spyOn(tokenCache,"clearToken");
  const app=new Hono<{Bindings:Env;Variables:AppVariables}>();
  app.use("*",async(c,next)=>{c.set("container",container);await next();});app.onError(errorHandler);app.route("/api",apiRoutes);
  async function shop(visible:number){
    const [row]=await db`INSERT INTO public.system_store(name,is_show,is_store,is_del) VALUES (${'frame-'+key},${visible},1,0) RETURNING id`;
    const id=row.id as number;stores.push(id);return id;
  }
  async function supplier(visible:number,offset:number){
    const adminId=1_800_000_000+(parseInt(key.slice(0,7),16)%100_000_000)+offset;
    const [row]=await db`INSERT INTO public.system_supplier(admin_id,supplier_name,is_show,is_del)
      VALUES (${adminId},${'frame-'+key.slice(0,8)},${visible},0) RETURNING id`;
    const id=row.id as number;suppliers.push(id);return id;
  }
  async function brand(name:string,pid=0,show=1,storeId=0){
    const [row]=await db`INSERT INTO public.store_brand(brand_name,pid,store_id,is_show,is_del) VALUES (${name},${pid},${storeId},${show},0) RETURNING id`;
    const id=row.id as number;brands.push(id);return id;
  }
  async function label(name:string,icon="",patch:{type?:number;owner?:number;style?:number;status?:number;show?:number}={}){
    const [row]=await db`INSERT INTO public.store_product_label(label_name,type,relation_id,style_type,status,is_show,icon,color,bg_color)
      VALUES (${name},${patch.type??0},${patch.owner??0},${patch.style??1},${patch.status??1},${patch.show??1},${icon},'#unprojected','#private') RETURNING id`;
    const id=row.id as number;labels.push(id);return id;
  }
  async function product(name:string,patch:Product={},admitted=true){
    const sort=patch.sort??2_000_000_010;
    const [row]=await db`INSERT INTO public.store_product(store_name,store_info,sort,is_hot,is_show,is_del,is_verify,
      is_vip_product,type,relation_id,pid,product_type,activity,is_presale_product,presale_start_time,presale_end_time,image,price,cost,vip_price,stock,brand_id,brand_com,store_label_id)
      VALUES (${'frame-'+key+'-'+name},'fixture unprojected metadata',${sort},${patch.hot??1},${patch.show??1},${patch.del??0},${patch.verify??1},
        ${patch.vip??0},${patch.type??0},${patch.owner??0},${patch.pid??0},0,${patch.activity??'0'},${patch.presale??0},
        ${now-3600},${now+3600},${patch.image??'/static/base.png'},${patch.price??'12.30'},1.25,2.10,8,
        ${patch.brand??0},${patch.brandCom??''},${patch.labels??null}) RETURNING id`;
    const id=row.id as number;products.push(id);if(admitted)eligible.push({id,sort});return id;
  }
  async function link(productId:number,type:number,relationId:number,status=1){
    await db`INSERT INTO public.store_product_relation(product_id,type,relation_id,status) VALUES (${productId},${type},${relationId},${status})`;
  }
  async function asset(type:number,owner:number,name:string){
    const [row]=await db`INSERT INTO public.system_attachment(type,relation_id,module_type,file_type,image_type,name,att_type)
      VALUES (${type},${owner},1,1,8,${name},'image/png') RETURNING att_id`;
    const id=row.att_id as number;assets.push(id);const canonical="/api/assets/"+id;
    await db`UPDATE public.system_attachment SET att_dir=${canonical} WHERE att_id=${id}`;return canonical;
  }
  async function frame(name:string,patch:Frame={}){
    const stop=patch.stop??now+7200;
    const [row]=await db`INSERT INTO public.store_promotions(pid,type,store_id,promotions_type,name,image,product_partake_type,
      start_time,stop_time,status,is_del,update_time,sort,discount,title)
      VALUES (${patch.pid??0},${patch.type??1},${patch.store??0},${patch.kind??5},${name},${patch.image??'/static/frame.png'},
        ${patch.scope??1},${patch.start??now-3600},${stop},${patch.status??1},${patch.del??0},${patch.update??now-100},
        ${patch.sort??0},9.99,'unprojected fixture promotion') RETURNING id`;
    const id=row.id as number;frames.push(id);return {id,name,stop};
  }
  async function aux(frameId:number,scope:number,patch:Aux={}){
    await db`INSERT INTO public.store_promotions_auxiliary(promotions_id,type,product_partake_type,product_id,brand_id,store_label_id,
      is_all,coupon_id,limit_num,surplus_num,"unique")
      VALUES (${frameId},${patch.type??1},${patch.scope??scope},${patch.product??0},${patch.brand??0},${patch.label??0},
        ${patch.isAll??1},${patch.coupon??0},${patch.limit??0},${patch.surplus??0},${patch.unique??null})`;
  }
  async function removeFrame(id:number){
    await db`DELETE FROM public.store_promotions_auxiliary WHERE promotions_id=${id}`;
    await db`DELETE FROM public.store_promotions WHERE id=${id}`;
  }
  async function bargain(productId:number){
    const start=new Date(Date.now()-7200_000).toISOString(),stop=new Date(Date.now()+3600_000).toISOString();
    const [row]=await db`INSERT INTO public.store_bargain(id,product_id,title,store_name,status,is_del,type,relation_id,product_type,
      sort,start_time,stop_time,price,min_price,stock) VALUES (1000000+nextval(pg_get_serial_sequence('public.store_bargain','id')),
      ${productId},'frame fixture','frame fixture',1,0,0,0,0,100,${start},${stop},12.30,1.50,8) RETURNING id`;
    const id=row.id as number;bargains.push(id);return {id,stop};
  }
  async function member(){
    const [row]=await db`INSERT INTO public."user"(account,pwd,status,is_del,is_money_level,overdue_time)
      VALUES (${key.slice(0,25)+'-frame'},'wallet-frame-fixture',1,0,1,${now+86400}) RETURNING uid,pwd`;
    users.push(row.uid as number);return (await createToken(row.uid as number,'api',md5(row.pwd),key)).token;
  }
  async function request<T extends BaseCard>(version:1|2|3|4,query:string,headers:Record<string,string>={},bindings=env){
    const path="/api/v2/user/wallet_recommendations"+(version===1?"":"/v"+version);
    const response=await app.request(path+"?"+query,{headers},bindings);
    expect(response.status).toBe(200);expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
    return response.json<{status:number;msg:string;data:Feed<T>|null}>();
  }
  async function get<T extends BaseCard>(version:1|2|3|4,page=1,headers:Record<string,string>={},bindings=env){
    const body=await request<T>(version,"page="+page+"&limit=10",headers,bindings);
    expect(body.status,JSON.stringify(body)).toBe(200);expect(body.data).not.toBeNull();return body.data!;
  }
  const csv=(ids:readonly number[])=>ids.join(",");
  function media(source:string,preview:string){
    if(source.startsWith("/api/assets/")){
      expect(preview).toMatch(new RegExp("^"+source+"\\?expires=[1-9][0-9]*&signature=[A-Za-z0-9_-]{43}$"));
      const expiry=Number(new URL(preview,"https://fixture.invalid").searchParams.get("expires"));
      expect(expiry).toBeGreaterThan(Math.floor(Date.now()/1000));expect(expiry).toBeLessThanOrEqual(Math.floor(Date.now()/1000)+900);
      return source;
    }
    expect(preview).toBe(source);return preview;
  }
  function base<T extends BaseCard>(feed:Feed<T>){
    return {...feed,version:1,list:feed.list.map(row=>({id:row.id,title:row.title,price:row.price,image_source:row.image_source,
      image:media(row.image_source,row.image),recommendation_target:row.recommendation_target}))};
  }
  function normalizeV2(feed:Feed<CardV2>){return {...feed,list:feed.list.map(row=>({...row,image:media(row.image_source,row.image)}))};}
  function normalizeV3(feed:Feed<CardV3>){return {...feed,list:feed.list.map(row=>({...row,image:media(row.image_source,row.image),
    labels:row.labels.map(label=>({...label,icon:media(label.icon_source,label.icon)}))}))};}
  function stripFrame(feed:Feed<CardV4>):Feed<CardV3>{
    return {...feed,version:3,list:feed.list.map(({activity_frame:_frame,...row})=>row)};
  }
  function textVersion(feed:Feed<CardV3>){
    return {...feed,version:2,list:feed.list.map(row=>({...row,image:media(row.image_source,row.image),
      labels:row.labels.filter(x=>x.style_type===1).map(({id,name})=>({id,name}))}))};
  }
  function normalizeV4(feed:Feed<CardV4>){return {...feed,list:feed.list.map(row=>({...row,image:media(row.image_source,row.image),
    labels:row.labels.map(label=>({...label,icon:media(label.icon_source,label.icon)})),
    activity_frame:row.activity_frame?{...row.activity_frame,image:media(row.activity_frame.image_source,row.activity_frame.image)}:null}))};}

  try{
    const baseline=await get(1);
    const liveShop=await shop(1),hiddenShop=await shop(0),supplierA=await supplier(1,0),supplierB=await supplier(1,1);
    const ancestor=await brand("真实品牌上级"),leaf=await brand("真实品牌末级",ancestor),otherLeaf=await brand("其他品牌");
    const hiddenBrand=await brand("hidden",0,0),hiddenLabel=await label("hidden","",{show:0});
    const text=await label("真实文字"),icon=await label("真实图片标签","/uploads/badge.png",{style:2});
    const ownLabel=await label("自己的供应商标签","/static/own-label.png",{type:2,owner:supplierA,style:2});
    const foreignLabel=await label("外国供应商标签","/static/foreign-label.png",{type:2,owner:supplierB,style:2});
    const conflictLabel=await label("冲突关联标签");
    const platformAsset=await asset(1,0,"attachments/admin/1/"+key+".png");
    const supplierAsset=await asset(4,supplierA,"attachments/supplier/"+supplierA+"/"+key+".png");
    const pAll=await product("all",{image:platformAsset,labels:csv([text,icon]),activity:"2,0",price:"9999999999.99"});
    await link(pAll,3,text);await link(pAll,3,icon);const liveBargain=await bargain(pAll);
    const pInclude=await product("include");
    const pExclude=await product("exclude");
    const pBrand=await product("brand-ancestor",{brand:leaf,brandCom:csv([ancestor,leaf])});
    await link(pBrand,2,ancestor);await link(pBrand,2,ancestor);await link(pBrand,2,leaf);
    const pLabel=await product("label-owner",{type:2,owner:supplierA,labels:csv([ownLabel]),presale:1,price:"0.00"});
    await link(pLabel,3,ownLabel);
    const pStale=await product("stale-brand",{brand:otherLeaf,brandCom:""});
    await link(pStale,2,otherLeaf);await link(pStale,2,ancestor); // active relation not in current persisted path/leaf
    const pConflict=await product("conflicting-relation",{labels:csv([conflictLabel])});
    await link(pConflict,3,conflictLabel);await link(pConflict,3,conflictLabel,0);
    const pForeign=await product("foreign-label",{type:2,owner:supplierA,labels:csv([foreignLabel])});await link(pForeign,3,foreignLabel);
    const pDenied=await product("denied-frame-media",{type:2,owner:supplierA,image:supplierAsset});
    const pMalformed=await product("malformed-aux");
    const tail=await product("tail",{sort:2_000_000_000,image:"/static/tail.png",labels:csv([text,icon]),activity:"2,2"});
    await link(tail,3,text);await link(tail,3,icon);
    const blocked={sort:2147483647,brand:leaf,brandCom:csv([ancestor,leaf]),labels:csv([ownLabel])};
    const excluded=[
      await product("vip",{...blocked,vip:1},false),await product("hidden",{...blocked,show:0},false),
      await product("deleted",{...blocked,del:1},false),await product("unverified",{...blocked,verify:0},false),
      await product("nonhot",{...blocked,hot:0},false),await product("child",{...blocked,type:2,owner:supplierA,pid:pAll},false),
      await product("hidden-shop",{...blocked,type:1,owner:hiddenShop},false),
    ];
    // Active root all-frame, newest tie priority is update_time then ID, not sort.
    const all=await frame("全部边框",{image:platformAsset+"?expires=1&signature=retired",sort:32767,update:now-80});
    await aux(all.id,1,{scope:2,product:pForeign}); // stale wrong scope inert
    const oldInclude=await frame("旧同刻边框",{scope:2,update:now-50,sort:32767});await aux(oldInclude.id,2,{product:pInclude});
    const include=await frame("新同刻边框",{scope:2,update:now-50,sort:0,image:"/uploads/include.png"});
    await aux(include.id,2,{product:pInclude});await aux(include.id,2,{product:pInclude}); // exact duplicate valid
    await aux(include.id,2,{type:2,product:pAll}); // non-type1 inert
    const exclude=await frame("排除边框",{scope:3,update:now-40,image:"/static/exclude.png"});
    for(const row of eligible)if(row.id!==pExclude)await aux(exclude.id,3,{product:row.id});
    await aux(exclude.id,3,{product:pAll}); // identical duplicate exclusion
    const brandFrame=await frame("祖先品牌边框",{scope:4,update:now-30,image:"https://cdn.example.com/brand.png?w=100"});
    await aux(brandFrame.id,4,{brand:ancestor});
    const labelFrame=await frame("自己的标签边框",{scope:5,update:now-20,image:platformAsset});await aux(labelFrame.id,5,{label:ownLabel});
    const conflictFrame=await frame("冲突关联边框",{scope:5,update:now-10});await aux(conflictFrame.id,5,{label:conflictLabel});
    const foreignFrame=await frame("外国标签边框",{scope:5,update:now-9});await aux(foreignFrame.id,5,{label:foreignLabel});
    const deniedFrame=await frame("供应商资产不得授权平台边框",{scope:2,update:now-8,image:supplierAsset});await aux(deniedFrame.id,2,{product:pDenied});
    const malformedFrame=await frame("冲突辅助边框",{scope:2,update:now-7});
    await aux(malformedFrame.id,2,{product:pMalformed});await aux(malformedFrame.id,2,{product:pMalformed,isAll:0});
    // High priority non-candidates never replace a true active type5 root.
    for(const [name,patch] of [
      ["future",{start:now+3600,stop:now+7200}],["expired",{start:now-7200,stop:now-3600}],
      ["disabled",{status:0}],["deleted",{del:1}],["child",{pid:all.id}],["foreign-store",{store:liveShop}],
      ["foreign-type",{type:2}],["background",{kind:6}],["money",{kind:1}],
    ] as [string,Frame][])await frame(name,{...patch,update:now+400});
    const token=await member();
    const snapshot=async()=>({
      products:await db`SELECT row_to_json(p) AS row FROM public.store_product p WHERE id=ANY(${db.array(products)}::int[]) ORDER BY id`,
      relations:await db`SELECT row_to_json(r) AS row FROM public.store_product_relation r WHERE product_id=ANY(${db.array(products)}::int[]) ORDER BY id`,
      brands:await db`SELECT row_to_json(b) AS row FROM public.store_brand b WHERE id=ANY(${db.array(brands)}::int[]) ORDER BY id`,
      labels:await db`SELECT row_to_json(l) AS row FROM public.store_product_label l WHERE id=ANY(${db.array(labels)}::int[]) ORDER BY id`,
      frames:await db`SELECT row_to_json(f) AS row FROM public.store_promotions f WHERE id=ANY(${db.array(frames)}::int[]) ORDER BY id`,
      aux:await db`SELECT row_to_json(a) AS row FROM public.store_promotions_auxiliary a WHERE promotions_id=ANY(${db.array(frames)}::int[]) ORDER BY id`,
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
    const v1=await get<BaseCard>(1),v2=await get<CardV2>(2),v3=await get<CardV3>(3),v4=await get<CardV4>(4);
    const tail1=await get<BaseCard>(1,2),tail2=await get<CardV2>(2,2),tail3=await get<CardV3>(3,2),tail4=await get<CardV4>(4,2);
    expect(v4).toMatchObject({version:4,page:1,limit:10,count:baseline.count+11});
    expect(tail4).toMatchObject({version:4,page:2,limit:10,count:v4.count});
    expect(base(v4)).toEqual(base(v1));expect(base(v3)).toEqual(base(v1));expect(base(tail4)).toEqual(base(tail1));
    expect(normalizeV3(stripFrame(v4))).toEqual(normalizeV3(v3));expect(normalizeV3(stripFrame(tail4))).toEqual(normalizeV3(tail3));
    expect(textVersion(v3)).toEqual(normalizeV2(v2));expect(textVersion(tail3)).toEqual(normalizeV2(tail2));
    for(const row of [...v1.list,...tail1.list])expect(Object.keys(row).sort()).toEqual(["id","image","image_source","price","recommendation_target","title"]);
    for(const row of [...v2.list,...tail2.list,...v3.list,...tail3.list])expect(Object.keys(row).sort()).toEqual(["brand","id","image","image_source","labels","price","recommendation_target","title"]);
    for(const row of [...v4.list,...tail4.list]){
      expect(Object.keys(row).sort()).toEqual(["activity_frame","brand","id","image","image_source","labels","price","recommendation_target","title"]);
      if(row.activity_frame){expect(Object.keys(row.activity_frame).sort()).toEqual(["ends_at","id","image","image_source","name"]);
        media(row.activity_frame.image_source,row.activity_frame.image);}
    }
    const order=eligible.slice().sort((x,y)=>y.sort-x.sort||y.id-x.id).map(x=>x.id);
    expect(v4.list.map(x=>x.id)).toEqual(order.slice(0,10));expect(tail4.list[0].id).toBe(tail);
    if(baseline.count===0){expect(tail4.list).toHaveLength(1);expect((await get<CardV4>(4,3)).list).toEqual([]);}
    const ours=[...v4.list,...tail4.list].filter(x=>order.includes(x.id));expect(ours).toHaveLength(11);
    expect(ours.some(x=>excluded.includes(x.id))).toBe(false);
    const card=(id:number)=>ours.find(x=>x.id===id)!;
    function expected(id:number,persisted:{id:number;name:string;stop:number},source:string){
      expect(card(id).activity_frame).toMatchObject({id:persisted.id,name:persisted.name,ends_at:new Date((persisted.stop+1)*1000).toISOString(),image_source:source});
      media(card(id).activity_frame!.image_source,card(id).activity_frame!.image);
    }
    expected(pAll,all,platformAsset);expected(tail,all,platformAsset);expected(pInclude,include,"/uploads/include.png");
    expected(pExclude,exclude,"/static/exclude.png");expected(pBrand,brandFrame,"https://cdn.example.com/brand.png?w=100");
    expected(pLabel,labelFrame,platformAsset);
    for(const id of [pStale,pConflict,pForeign,pDenied,pMalformed])expect(card(id).activity_frame).toBeNull();
    expect(card(pAll)).toMatchObject({price:"9999999999.99",recommendation_target:{version:1,product_id:pAll,kind:"bargain",
      id:liveBargain.id,ends_at:new Date(Date.parse(liveBargain.stop)+1).toISOString()}});
    expect(card(pLabel)).toMatchObject({price:"0.00",recommendation_target:{version:1,product_id:pLabel,kind:"presale",id:pLabel,ends_at:null}});
    if(baseline.count===0){
      const noKey=await get<CardV4>(4,2,{},{} as Env);
      expect(noKey.list[0].activity_frame).toBeNull();
      expect(normalizeV3(stripFrame(noKey))).toEqual(normalizeV3(tail3)); // text/icon + base independent
    }
    const credentials:Record<string,string>[]=[{Authorization:"Bearer "+token},{"Authori-zation":"Bearer "+token},
      {Authorization:"Bearer malformed"},{Authorization:"Bearer "+token,"Authori-zation":"unused"}];
    for(const headers of credentials)expect(normalizeV4(await get<CardV4>(4,1,headers))).toEqual(normalizeV4(v4));
    for(const invalid of ["","page=1","page=1&limit=10&version=4","page=1&limit=10&uid=1","page=0&limit=10",
      "page=1&limit=11","page=1&page=2&limit=10","page=1&limit=10&limit=10"]){
      const body=await request(4,invalid,{Authorization:"Bearer "+token});expect(body.status,invalid).toBe(400);expect(body.data).toBeNull();
    }
    expect(await snapshot()).toEqual(before);

    // A malformed empty current exclusion is the actual high legacy winner
    // (NOT EXISTS), but strict proof withholds it; stale wrong-scope rows do
    // not grant all products or permit lower guessed frames.
    const empty=await frame("空排除边框",{scope:3,update:now+500});await aux(empty.id,3,{scope:2,product:pAll});
    const emptyBefore=await snapshot(),emptyPage=await get<CardV4>(4),emptyTail=await get<CardV4>(4,2);
    expect(emptyPage.list.every(x=>x.activity_frame===null)).toBe(true);expect(emptyTail.list.every(x=>x.activity_frame===null)).toBe(true);
    expect(normalizeV3(stripFrame(emptyPage))).toEqual(normalizeV3(v3));expect(await snapshot()).toEqual(emptyBefore);
    await removeFrame(empty.id);

    // Current relation proof must also be a visible catalog identity; the
    // exact high winner with malformed name/path is never replaced by lower.
    await db`UPDATE public.store_product SET brand_id=${hiddenBrand},brand_com='' WHERE id=${pAll}`;await link(pAll,2,hiddenBrand);
    const hiddenBrandFrame=await frame("隐藏品牌边框",{scope:4,update:now+510});await aux(hiddenBrandFrame.id,4,{brand:hiddenBrand});
    await db`UPDATE public.store_product SET store_label_id=${csv([hiddenLabel])} WHERE id=${pInclude}`;await link(pInclude,3,hiddenLabel);
    const hiddenLabelFrame=await frame("隐藏标签边框",{scope:5,update:now+511});await aux(hiddenLabelFrame.id,5,{label:hiddenLabel});
    const badName=await frame(" invalid ",{scope:2,update:now+512});await aux(badName.id,2,{product:pExclude});
    const badAlias=await frame("私有路径边框",{scope:2,update:now+513,image:"/kefuapi/assets/"+platformAsset.split("/").at(-1)});
    await aux(badAlias.id,2,{product:pBrand});
    const invalidBefore=await snapshot(),invalidPage=await get<CardV4>(4),invalidV3=await get<CardV3>(3);
    for(const id of [pAll,pInclude,pExclude,pBrand])expect(invalidPage.list.find(x=>x.id===id)!.activity_frame).toBeNull();
    expect(normalizeV3(stripFrame(invalidPage))).toEqual(normalizeV3(invalidV3));expect(await snapshot()).toEqual(invalidBefore);

    // Existing legacy active frame scan has a 200-row hard bound. Overflow
    // is optional-frame unavailable, not a partial guessed newest row or
    // failure of the counted base product and label page.
    const overflow=await db`INSERT INTO public.store_promotions(pid,type,store_id,promotions_type,name,image,product_partake_type,
      start_time,stop_time,status,is_del,update_time)
      SELECT 0,1,0,5,${'overflow-'+key}||'-'||n::text,'/static/frame.png',1,${now-3600},${now+7200},1,0,${now+600}+n
      FROM generate_series(1,201) AS n RETURNING id`;
    frames.push(...overflow.map(row=>row.id as number));
    const overflowBefore=await snapshot(),overflowPage=await get<CardV4>(4),overflowTail=await get<CardV4>(4,2);
    expect(overflowPage.list.every(x=>x.activity_frame===null)).toBe(true);expect(overflowTail.list.every(x=>x.activity_frame===null)).toBe(true);
    expect(normalizeV3(stripFrame(overflowPage))).toEqual(normalizeV3(invalidV3));expect(await snapshot()).toEqual(overflowBefore);
    expect(outbound).not.toHaveBeenCalled();expect(findForAuth).not.toHaveBeenCalled();expect(readToken).not.toHaveBeenCalled();expect(clearToken).not.toHaveBeenCalled();
  }finally{
    if(frames.length)await db`DELETE FROM public.store_promotions_auxiliary WHERE promotions_id=ANY(${db.array(frames)}::int[])`;
    if(frames.length)await db`DELETE FROM public.store_promotions WHERE id=ANY(${db.array(frames)}::int[])`;
    if(products.length)await db`DELETE FROM public.store_product_relation WHERE product_id=ANY(${db.array(products)}::int[])`;
    if(bargains.length)await db`DELETE FROM public.store_bargain WHERE id=ANY(${db.array(bargains)}::int[])`;
    if(products.length)await db`DELETE FROM public.store_product WHERE id=ANY(${db.array(products)}::int[])`;
    if(labels.length)await db`DELETE FROM public.store_product_label WHERE id=ANY(${db.array(labels)}::int[])`;
    if(assets.length)await db`DELETE FROM public.system_attachment WHERE att_id=ANY(${db.array(assets)}::int[])`;
    if(brands.length)await db`DELETE FROM public.store_brand WHERE id=ANY(${db.array(brands)}::int[])`;
    if(stores.length)await db`DELETE FROM public.system_store WHERE id=ANY(${db.array(stores)}::int[])`;
    if(suppliers.length)await db`DELETE FROM public.system_supplier WHERE id=ANY(${db.array(suppliers)}::int[])`;
    if(users.length)await db`DELETE FROM public."user" WHERE uid=ANY(${db.array(users)}::int[])`;
    outbound.mockRestore();findForAuth.mockRestore();readToken.mockRestore();clearToken.mockRestore();
  }
});
