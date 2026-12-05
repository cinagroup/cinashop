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

let container: Awaited<ReturnType<typeof openHostedQrDatabase>>;
beforeAll(async()=>{container=await openHostedQrDatabase();});
afterAll(async()=>{vi.restoreAllMocks();await container?.db.$client.end({timeout:5});});
type BaseCard={id:number;title:string;price:string;image_source:string;image:string;recommendation_target:RecommendationTarget};
type CardV2=BaseCard&{brand:WalletPublicBadge|null;labels:WalletPublicBadge[]};
type CardV3=BaseCard&{brand:WalletPublicBadge|null;labels:WalletLabelIconDto[]};
type Feed<T extends BaseCard=BaseCard>={version:1|2|3;page:number;limit:10;count:number;list:T[]};
type Product={brand?:number;labels?:string|null;type?:number;owner?:number;sort?:number;hot?:number;show?:number;del?:number;
  verify?:number;vip?:number;pid?:number;activity?:string;presale?:number;image?:string;price?:string};

it("reads actual style2 icons only for independently admitted labels using persisted label owner, paired safe media and fallback; freezes v1/v2 base and text projection",async()=>{
  const db=container.db.$client,key=randomUUID(),env={APP_KEY:key} as Env;
  const products:number[]=[],labels:number[]=[],brands:number[]=[],suppliers:number[]=[],stores:number[]=[],assets:number[]=[],bargains:number[]=[],users:number[]=[];
  const eligible:{id:number;sort:number}[]=[];
  const outbound=vi.spyOn(globalThis,"fetch").mockRejectedValue(Error("No external media I/O for wallet labels"));
  const findForAuth=vi.spyOn(container.userDao,"findForAuth"),readToken=vi.spyOn(tokenCache,"getTokenBucket"),clearToken=vi.spyOn(tokenCache,"clearToken");
  const app=new Hono<{Bindings:Env;Variables:AppVariables}>();
  app.use("*",async(c,next)=>{c.set("container",container);await next();});app.onError(errorHandler);app.route("/api",apiRoutes);
  async function shop(visible:number){
    const [row]=await db`INSERT INTO public.system_store(name,is_show,is_store,is_del) VALUES (${'icon-'+key},${visible},1,0) RETURNING id`;
    const id=row.id as number;stores.push(id);return id;
  }
  async function supplier(visible:number,offset:number){
    const adminId=1_800_000_000+(parseInt(key.slice(0,7),16)%100_000_000)+offset;
    const [row]=await db`INSERT INTO public.system_supplier(admin_id,supplier_name,is_show,is_del)
      VALUES (${adminId},${'icon-'+key.slice(0,8)},${visible},0) RETURNING id`;
    const id=row.id as number;suppliers.push(id);return id;
  }
  async function brand(name:string){
    const [row]=await db`INSERT INTO public.store_brand(brand_name,store_id,is_show,is_del) VALUES (${name},0,1,0) RETURNING id`;
    const id=row.id as number;brands.push(id);return id;
  }
  async function label(name:string,icon:string,patch:{type?:number;owner?:number;style?:number;status?:number;show?:number}={}){
    const [row]=await db`INSERT INTO public.store_product_label(label_name,type,relation_id,style_type,status,is_show,color,bg_color,border_color,icon)
      VALUES (${name},${patch.type??0},${patch.owner??0},${patch.style??2},${patch.status??1},${patch.show??1},
        '#private','#unprojected','#unprojected',${icon}) RETURNING id`;
    const id=row.id as number;labels.push(id);return id;
  }
  async function product(name:string,patch:Product={},admitted=true){
    const sort=patch.sort??2_000_000_010;
    const [row]=await db`INSERT INTO public.store_product(store_name,store_info,sort,is_hot,is_show,is_del,is_verify,
      is_vip_product,type,relation_id,pid,product_type,activity,is_presale_product,presale_start_time,presale_end_time,image,price,cost,vip_price,stock,brand_id,store_label_id)
      VALUES (${'icon-'+key+'-'+name},'fixture unprojected metadata',${sort},${patch.hot??1},${patch.show??1},${patch.del??0},${patch.verify??1},
        ${patch.vip??0},${patch.type??0},${patch.owner??0},${patch.pid??0},0,${patch.activity??'0'},${patch.presale??0},
        ${Math.floor(Date.now()/1000)-3600},${Math.floor(Date.now()/1000)+3600},
        ${patch.image??'/static/product.png'},${patch.price??'12.30'},1.25,2.10,8,${patch.brand??0},${patch.labels??null}) RETURNING id`;
    const id=row.id as number;products.push(id);if(admitted)eligible.push({id,sort});return id;
  }
  async function link(productId:number,type:number,relationId:number,status=1){
    await db`INSERT INTO public.store_product_relation(product_id,type,relation_id,status) VALUES (${productId},${type},${relationId},${status})`;
  }
  async function links(productId:number,brandId:number,ids:readonly number[]){
    if(brandId)await link(productId,2,brandId);
    for(const id of new Set(ids))await link(productId,3,id);
  }
  async function asset(type:number,owner:number,name:string,patch:{file?:number;module?:number;imageType?:number;mime?:string;path?:string}={}){
    const [row]=await db`INSERT INTO public.system_attachment(type,relation_id,module_type,file_type,image_type,name,att_type)
      VALUES (${type},${owner},${patch.module??1},${patch.file??1},${patch.imageType??8},${name},${patch.mime??'image/png'}) RETURNING att_id`;
    const id=row.att_id as number;assets.push(id);const canonical="/api/assets/"+id;
    await db`UPDATE public.system_attachment SET att_dir=${patch.path??canonical} WHERE att_id=${id}`;return canonical;
  }
  async function bargain(productId:number){
    const start=new Date(Date.now()-7200_000).toISOString(),stop=new Date(Date.now()+3600_000).toISOString();
    const [row]=await db`INSERT INTO public.store_bargain(id,product_id,title,store_name,status,is_del,type,relation_id,product_type,
      sort,start_time,stop_time,price,min_price,stock) VALUES (1000000+nextval(pg_get_serial_sequence('public.store_bargain','id')),
      ${productId},'icon activity','icon activity',1,0,0,0,0,100,${start},${stop},12.30,1.50,8) RETURNING id`;
    const id=row.id as number;bargains.push(id);return {id,stop};
  }
  async function member(){
    const [row]=await db`INSERT INTO public."user"(account,pwd,status,is_del,is_money_level,overdue_time)
      VALUES (${key.slice(0,25)+'-icon'},'wallet-icon-fixture',1,0,1,${Math.floor(Date.now()/1000)+86400}) RETURNING uid,pwd`;
    users.push(row.uid as number);return (await createToken(row.uid as number,'api',md5(row.pwd),key)).token;
  }
  async function request<T extends BaseCard>(version:1|2|3,query:string,headers:Record<string,string>={},bindings=env){
    const path="/api/v2/user/wallet_recommendations"+(version===1?"":"/v"+version);
    const response=await app.request(path+"?"+query,{headers},bindings);
    expect(response.status).toBe(200);expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
    return response.json<{status:number;msg:string;data:Feed<T>|null}>();
  }
  async function get<T extends BaseCard>(version:1|2|3,page=1,headers:Record<string,string>={},bindings=env){
    const body=await request<T>(version,"page="+page+"&limit=10",headers,bindings);
    expect(body.status,JSON.stringify(body)).toBe(200);expect(body.data).not.toBeNull();return body.data!;
  }
  const csv=(ids:readonly number[])=>ids.join(",");
  const badge=(id:number,name:string)=>({id,name});
  const blank={icon_source:"",icon:""};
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
  function textVersion(feed:Feed<CardV3>){
    return {...feed,version:2,list:feed.list.map(row=>({id:row.id,title:row.title,price:row.price,image_source:row.image_source,
      image:media(row.image_source,row.image),recommendation_target:row.recommendation_target,brand:row.brand,
      labels:row.labels.filter(x=>x.style_type===1).map(({id,name})=>({id,name}))}))};
  }
  function normalizedV2(feed:Feed<CardV2>){return {...feed,list:feed.list.map(row=>({...row,image:media(row.image_source,row.image)}))};}
  function normalizedV3(feed:Feed<CardV3>){return {...feed,list:feed.list.map(row=>({...row,image:media(row.image_source,row.image),
    labels:row.labels.map(label=>({...label,icon:media(label.icon_source,label.icon)}))}))};}

  try{
    const baseline=await get(1);
    const liveShop=await shop(1),hiddenShop=await shop(0),supplierA=await supplier(1,0),supplierB=await supplier(1,1),hiddenSupplier=await supplier(0,2);
    const realBrand=await brand("真实品牌");
    const adminAsset=await asset(1,0,"attachments/admin/1/"+key+"-platform.png");
    const aAsset=await asset(4,supplierA,"attachments/supplier/"+supplierA+"/"+key+".png");
    const bAsset=await asset(4,supplierB,"attachments/supplier/"+supplierB+"/"+key+".png");
    const oldMime=await asset(1,0,"attachments/admin/1/"+key+"-historical.png",{mime:""});
    const wrongMime=await asset(1,0,"attachments/admin/1/"+key+"-mime.png",{mime:"image/jpeg"});
    const wrongPrefix=await asset(1,0,"attachments/admin/2/"+key+"-prefix.png");
    const wrongModule=await asset(1,0,"attachments/admin/1/"+key+"-module.png",{module:2});
    const wrongFile=await asset(1,0,"attachments/admin/1/"+key+"-file.png",{file:2});
    const wrongR2=await asset(1,0,"attachments/admin/1/"+key+"-r2.png",{imageType:7});
    const wrongPath=await asset(1,0,"attachments/admin/1/"+key+"-path.png",{path:"/static/wrong.png"});
    const userAsset=await asset(3,1000,"attachments/user/1000/"+key+".png",{module:3});
    const text=await label("原始文字",aAsset+"?expires=1&signature=retired",{style:1});
    const platform=await label("平台图标",adminAsset+"?expires=1&signature=retired");
    const platformForeign=await label("平台标签拒绝供应商图片",aAsset);
    const ownA=await label("供应商甲图标",aAsset,{type:2,owner:supplierA});
    const sharedA=await label("供应商甲共享平台",adminAsset,{type:2,owner:supplierA});
    const foreignAssetA=await label("供应商甲拒绝乙图片",bAsset,{type:2,owner:supplierA});
    const ownB=await label("供应商乙图标",bAsset,{type:2,owner:supplierB});
    const conventional=await label("公共静态图标","/uploads/icon.webp");
    const httpsIcon=await label("公共HTTPS图标","https://cdn.example.com/icon.png?w=100");
    const historical=await label("历史MIME",oldMime);
    const deniedData:readonly [string,string][]=[
      ["无图标",""],["无附件","/api/assets/2147483647"],["错误MIME",wrongMime],["错误前缀",wrongPrefix],["错误模块",wrongModule],
      ["错误文件类型",wrongFile],["错误存储类型",wrongR2],["错误持久路径",wrongPath],["用户媒体",userAsset],
      ["私有别名","/kefuapi/assets/"+adminAsset.split("/").at(-1)],["外站私有别名","https://cdn.example.com"+adminAsset],
      ["私有查询","https://cdn.example.com/icon.png?token=private"],["编码路径","/static/%2e%2e/api/assets/123"],
    ];
    const denied:{id:number;name:string}[]=[];
    for(const [name,icon] of deniedData)denied.push({id:await label(name,icon),name});
    const hidden=await label("hidden",adminAsset,{show:0}),disabled=await label("disabled",adminAsset,{status:0}),
      missing=await label("removed",adminAsset),badName=await label(" invalid ",adminAsset),
      invisible=await label("\u200d",adminAsset),wrongStyle=await label("wrong style",adminAsset,{style:3}),
      wrongPlatform=await label("wrong platform owner",adminAsset,{owner:supplierA}),
      hiddenOwner=await label("hidden supplier label",adminAsset,{type:2,owner:hiddenSupplier}),
      conflict=await label("conflicting link",adminAsset),inactive=await label("inactive link",adminAsset),
      wrongType=await label("wrong relation type",adminAsset),stale=await label("stale CSV",adminAsset);
    await db`DELETE FROM public.store_product_label WHERE id=${missing}`;
    const admittedA=[platform,text,platform,platformForeign,conventional,httpsIcon,historical,...denied.map(x=>x.id)];
    const invalidA=[ownA,ownB,hidden,disabled,missing,badName,invisible,wrongStyle,wrongPlatform,hiddenOwner,conflict,inactive,wrongType,stale];
    const a=await product("platform",{brand:realBrand,labels:csv([...admittedA,...invalidA]),image:adminAsset,activity:"2,0",price:"9999999999.99"});
    await links(a,realBrand,[...admittedA,...invalidA.filter(id=>![inactive,wrongType,stale].includes(id))]);
    await link(a,3,platform);await link(a,3,conflict,0);await link(a,3,inactive,0);await link(a,4,wrongType);
    const liveBargain=await bargain(a);
    const bIds=[platform,platformForeign,ownA,sharedA,foreignAssetA,ownB,text,conventional];
    const b=await product("supplierA",{type:2,owner:supplierA,brand:realBrand,labels:csv(bIds),image:aAsset,presale:1,price:"0.00"});
    await links(b,realBrand,bIds);
    const cIds=[platform,ownA,ownB,text,platformForeign];
    const c=await product("supplierB",{type:2,owner:supplierB,brand:realBrand,labels:csv(cIds),image:bAsset});await links(c,realBrand,cIds);
    const dIds=[platform,ownA,text];
    const d=await product("store",{type:1,owner:liveShop,brand:realBrand,labels:csv(dIds)});await links(d,realBrand,dIds);
    const e=await product("stale",{brand:realBrand,labels:csv([platform])}); // no own authorization
    const f=await product("malformed",{labels:csv([platform])+",01"});await links(f,0,[platform]);
    const g=await product("overflow",{labels:csv(Array.from({length:101},()=>platform))});await links(g,0,[platform]);
    const h=await product("bounded",{labels:csv(Array.from({length:100},()=>platform))});await links(h,0,[platform]);
    await product("plain");await product("plain2");
    const tail=await product("tail",{sort:2_000_000_000,brand:realBrand,labels:csv([platform,text,conventional]),activity:"2,2",image:"/static/tail.png"});
    await links(tail,realBrand,[platform,text,conventional]);
    const blocked={sort:2147483647,brand:realBrand,labels:csv([platform])};
    const excluded=[
      await product("vip",{...blocked,vip:1},false),await product("hidden",{...blocked,show:0},false),
      await product("deleted",{...blocked,del:1},false),await product("unverified",{...blocked,verify:0},false),
      await product("nonhot",{...blocked,hot:0},false),await product("child",{...blocked,type:2,owner:supplierA,pid:a},false),
      await product("hidden-shop",{...blocked,type:1,owner:hiddenShop},false),
      await product("hidden-supplier",{...blocked,type:2,owner:hiddenSupplier},false),
    ];
    for(const id of excluded)await links(id,realBrand,[platform]);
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
    const v1=await get<BaseCard>(1),v2=await get<CardV2>(2),v3=await get<CardV3>(3);
    const tail1=await get<BaseCard>(1,2),tail2=await get<CardV2>(2,2),tail3=await get<CardV3>(3,2);
    expect(v1.version).toBe(1);expect(v2.version).toBe(2);expect(v3.version).toBe(3);
    expect(v3).toMatchObject({version:3,page:1,limit:10,count:baseline.count+11});
    expect(tail3).toMatchObject({version:3,page:2,limit:10,count:v3.count});
    expect(base(v3)).toEqual(base(v1));expect(base(v2)).toEqual(base(v1));expect(base(tail3)).toEqual(base(tail1));
    expect(textVersion(v3)).toEqual(normalizedV2(v2));expect(textVersion(tail3)).toEqual(normalizedV2(tail2));
    for(const feed of [v1,v2,v3,tail1,tail2,tail3])expect(Object.keys(feed).sort()).toEqual(["count","limit","list","page","version"]);
    for(const row of [...v1.list,...tail1.list])expect(Object.keys(row).sort()).toEqual(["id","image","image_source","price","recommendation_target","title"]);
    for(const row of [...v2.list,...tail2.list]){
      expect(Object.keys(row).sort()).toEqual(["brand","id","image","image_source","labels","price","recommendation_target","title"]);
      for(const label of row.labels)expect(Object.keys(label).sort()).toEqual(["id","name"]);
    }
    for(const row of [...v3.list,...tail3.list]){
      expect(Object.keys(row).sort()).toEqual(["brand","id","image","image_source","labels","price","recommendation_target","title"]);
      if(row.brand)expect(Object.keys(row.brand).sort()).toEqual(["id","name"]);
      for(const label of row.labels){
        expect(Object.keys(label).sort()).toEqual(["icon","icon_source","id","name","style_type"]);
        if(label.style_type===1)expect(label).toMatchObject(blank);else media(label.icon_source,label.icon);
      }
    }
    const order=eligible.slice().sort((x,y)=>y.sort-x.sort||y.id-x.id).map(x=>x.id);
    expect(v3.list.map(x=>x.id)).toEqual(order.slice(0,10));expect(tail3.list[0].id).toBe(tail);
    if(baseline.count===0){expect(tail3.list).toHaveLength(1);expect((await get<CardV3>(3,3)).list).toEqual([]);}
    const ours=[...v3.list,...tail3.list].filter(x=>order.includes(x.id));expect(ours).toHaveLength(11);
    expect(ours.some(x=>excluded.includes(x.id))).toBe(false);
    const card=(id:number)=>ours.find(x=>x.id===id)!;
    const iconOf=(id:number,labelId:number)=>card(id).labels.find(x=>x.id===labelId)!;
    expect(card(a)).toMatchObject({brand:badge(realBrand,"真实品牌"),price:"9999999999.99",image_source:adminAsset,
      recommendation_target:{version:1,product_id:a,kind:"bargain",id:liveBargain.id,ends_at:new Date(Date.parse(liveBargain.stop)+1).toISOString()}});
    expect(card(b)).toMatchObject({brand:badge(realBrand,"真实品牌"),price:"0.00",image_source:aAsset,
      recommendation_target:{version:1,product_id:b,kind:"presale",id:b,ends_at:null}});
    expect(card(a).labels.map(x=>x.id)).toEqual([...new Set(admittedA)]);
    expect(card(b).labels.map(x=>x.id)).toEqual(bIds.filter(id=>id!==ownB));
    expect(card(c).labels.map(x=>x.id)).toEqual(cIds.filter(id=>id!==ownA));
    expect(card(d).labels.map(x=>x.id)).toEqual([platform,text]);
    // A shared platform label must retain the same platform authority on
    // platform, Supplier and store products; a product owner never lends
    // its supplier attachment scope to a platform label.
    for(const id of [a,b,c,d]){
      expect(iconOf(id,platform)).toMatchObject({id:platform,name:"平台图标",style_type:2,icon_source:adminAsset});
      media(iconOf(id,platform).icon_source,iconOf(id,platform).icon);
      expect(iconOf(id,text)).toEqual({id:text,name:"原始文字",style_type:1,...blank});
    }
    for(const id of [a,b,c])expect(iconOf(id,platformForeign)).toEqual({id:platformForeign,name:"平台标签拒绝供应商图片",style_type:2,...blank});
    expect(iconOf(b,ownA)).toMatchObject({style_type:2,icon_source:aAsset});
    expect(iconOf(b,sharedA)).toMatchObject({style_type:2,icon_source:adminAsset});
    expect(iconOf(c,ownB)).toMatchObject({style_type:2,icon_source:bAsset});
    expect(iconOf(b,foreignAssetA)).toEqual({id:foreignAssetA,name:"供应商甲拒绝乙图片",style_type:2,...blank});
    expect(iconOf(a,historical)).toMatchObject({style_type:2,icon_source:oldMime});
    expect(iconOf(a,conventional)).toMatchObject({icon_source:"/uploads/icon.webp",icon:"/uploads/icon.webp"});
    expect(iconOf(a,httpsIcon)).toMatchObject({icon_source:"https://cdn.example.com/icon.png?w=100",icon:"https://cdn.example.com/icon.png?w=100"});
    for(const item of denied)expect(iconOf(a,item.id)).toEqual({id:item.id,name:item.name,style_type:2,...blank});
    for(const id of [e,f,g])expect(card(id).labels).toEqual([]);
    expect(card(h).labels.map(x=>x.id)).toEqual([platform]);
    for(const id of invalidA)expect(card(a).labels.some(x=>x.id===id)).toBe(false);
    // Actual optional signing failure: the tail has a conventional base
    // product image. Missing fixture signing key withholds only canonical
    // optional icon while text fallback and public conventional icon remain.
    if(baseline.count===0){
      const noKey=await get<CardV3>(3,2,{},{} as Env),noKeyCard=noKey.list[0];
      expect(base(noKey)).toEqual(base(tail1));
      expect(noKeyCard.labels).toEqual([
        {id:platform,name:"平台图标",style_type:2,...blank},
        {id:text,name:"原始文字",style_type:1,...blank},
        {id:conventional,name:"公共静态图标",style_type:2,icon_source:"/uploads/icon.webp",icon:"/uploads/icon.webp"},
      ]);
    }
    const credentials:Record<string,string>[]=[{Authorization:"Bearer "+token},{"Authori-zation":"Bearer "+token},
      {Authorization:"Bearer malformed"},{Authorization:"Bearer "+token,"Authori-zation":"unused"}];
    for(const headers of credentials)expect(normalizedV3(await get<CardV3>(3,1,headers))).toEqual(normalizedV3(v3));
    for(const invalid of ["","page=1","page=1&limit=10&version=3","page=1&limit=10&uid=1","page=0&limit=10",
      "page=1&limit=11","page=1&page=2&limit=10","page=1&limit=10&limit=10"]){
      for(const version of [1,2,3] as const){
        const body=await request(version,invalid,{Authorization:"Bearer "+token});expect(body.status,invalid).toBe(400);expect(body.data).toBeNull();
      }
    }
    expect(await snapshot()).toEqual(before);expect(outbound).not.toHaveBeenCalled();expect(findForAuth).not.toHaveBeenCalled();
    expect(readToken).not.toHaveBeenCalled();expect(clearToken).not.toHaveBeenCalled();
  }finally{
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
