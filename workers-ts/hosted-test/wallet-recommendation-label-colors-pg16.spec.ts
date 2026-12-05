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
import type { WalletLabelPaletteDto, WalletLabelPalette } from "../src/services/product/WalletPublicLabelPaletteData";

let container: Awaited<ReturnType<typeof openHostedQrDatabase>>;
beforeAll(async()=>{container=await openHostedQrDatabase();});
afterAll(async()=>{vi.restoreAllMocks();await container?.db.$client.end({timeout:5});});
type BaseCard={id:number;title:string;price:string;image_source:string;image:string;recommendation_target:RecommendationTarget};
type CardV2=BaseCard&{brand:WalletPublicBadge|null;labels:WalletPublicBadge[]};
type CardV3=BaseCard&{brand:WalletPublicBadge|null;labels:WalletLabelIconDto[]};
type CardV4=CardV3&{activity_frame:WalletFrameDto|null};
type CardV5=Omit<CardV4,"labels">&{labels:WalletLabelPaletteDto[]};
type Feed<T extends BaseCard=BaseCard>={version:1|2|3|4|5;page:number;limit:10;count:number;list:T[]};
type Product={brand?:number;labels?:string|null;type?:number;owner?:number;sort?:number;hot?:number;show?:number;del?:number;verify?:number;
  vip?:number;pid?:number;image?:string;activity?:string;presale?:number;price?:string};
type Label={type?:number;owner?:number;style?:number;status?:number;show?:number;icon?:string;color?:string;bg?:string;border?:string};

it("reads only independently admitted actual style1 opaque text palettes with accessible contrast and explicit absent border, freezes all v1-v4 base, icons and frame",async()=>{
  const db=container.db.$client,key=randomUUID(),env={APP_KEY:key} as Env,now=Math.floor(Date.now()/1000);
  const products:number[]=[],brands:number[]=[],labels:number[]=[],suppliers:number[]=[],stores:number[]=[],assets:number[]=[],frames:number[]=[],users:number[]=[],bargains:number[]=[];
  const eligible:{id:number;sort:number}[]=[];
  const outbound=vi.spyOn(globalThis,"fetch").mockRejectedValue(Error("No provider I/O for wallet label palettes"));
  const findForAuth=vi.spyOn(container.userDao,"findForAuth"),readToken=vi.spyOn(tokenCache,"getTokenBucket"),clearToken=vi.spyOn(tokenCache,"clearToken");
  const app=new Hono<{Bindings:Env;Variables:AppVariables}>();
  app.use("*",async(c,next)=>{c.set("container",container);await next();});app.onError(errorHandler);app.route("/api",apiRoutes);
  async function shop(visible:number){
    const [row]=await db`INSERT INTO public.system_store(name,is_show,is_store,is_del) VALUES (${'palette-'+key},${visible},1,0) RETURNING id`;
    const id=row.id as number;stores.push(id);return id;
  }
  async function supplier(visible:number,offset:number){
    const adminId=1_800_000_000+(parseInt(key.slice(0,7),16)%100_000_000)+offset;
    const [row]=await db`INSERT INTO public.system_supplier(admin_id,supplier_name,is_show,is_del)
      VALUES (${adminId},${'palette-'+key.slice(0,8)},${visible},0) RETURNING id`;
    const id=row.id as number;suppliers.push(id);return id;
  }
  async function brand(name:string){
    const [row]=await db`INSERT INTO public.store_brand(brand_name,store_id,is_show,is_del) VALUES (${name},0,1,0) RETURNING id`;
    const id=row.id as number;brands.push(id);return id;
  }
  async function label(name:string,patch:Label={}){
    const [row]=await db`INSERT INTO public.store_product_label(label_name,type,relation_id,style_type,status,is_show,icon,color,bg_color,border_color)
      VALUES (${name},${patch.type??0},${patch.owner??0},${patch.style??1},${patch.status??1},${patch.show??1},${patch.icon??''},
        ${patch.color??'#123'},${patch.bg??'#fff'},${patch.border??''}) RETURNING id`;
    const id=row.id as number;labels.push(id);return id;
  }
  async function product(name:string,patch:Product={},admitted=true){
    const sort=patch.sort??2_000_000_010;
    const [row]=await db`INSERT INTO public.store_product(store_name,store_info,sort,is_hot,is_show,is_del,is_verify,
      is_vip_product,type,relation_id,pid,product_type,activity,is_presale_product,presale_start_time,presale_end_time,image,price,cost,vip_price,stock,brand_id,store_label_id)
      VALUES (${'palette-'+key+'-'+name},'fixture unprojected metadata',${sort},${patch.hot??1},${patch.show??1},${patch.del??0},${patch.verify??1},
        ${patch.vip??0},${patch.type??0},${patch.owner??0},${patch.pid??0},0,${patch.activity??'0'},${patch.presale??0},
        ${now-3600},${now+3600},${patch.image??'/static/base.png'},${patch.price??'12.30'},1.25,2.10,8,${patch.brand??0},${patch.labels??null}) RETURNING id`;
    const id=row.id as number;products.push(id);if(admitted)eligible.push({id,sort});return id;
  }
  async function link(productId:number,type:number,relationId:number,status=1){
    await db`INSERT INTO public.store_product_relation(product_id,type,relation_id,status) VALUES (${productId},${type},${relationId},${status})`;
  }
  async function links(productId:number,brandId:number,ids:readonly number[]){
    if(brandId)await link(productId,2,brandId);
    for(const id of new Set(ids))await link(productId,3,id);
  }
  async function asset(type:number,owner:number,name:string){
    const [row]=await db`INSERT INTO public.system_attachment(type,relation_id,module_type,file_type,image_type,name,att_type)
      VALUES (${type},${owner},1,1,8,${name},'image/png') RETURNING att_id`;
    const id=row.att_id as number;assets.push(id);const canonical="/api/assets/"+id;
    await db`UPDATE public.system_attachment SET att_dir=${canonical} WHERE att_id=${id}`;return canonical;
  }
  async function frame(image:string){
    const stop=now+7200,name="真实活动边框";
    const [row]=await db`INSERT INTO public.store_promotions(pid,type,store_id,promotions_type,name,image,product_partake_type,
      start_time,stop_time,status,is_del,update_time) VALUES (0,1,0,5,${name},${image},1,${now-3600},${stop},1,0,${now+100})
      RETURNING id`;
    const id=row.id as number;frames.push(id);return {id,name,stop};
  }
  async function bargain(productId:number){
    const start=new Date(Date.now()-7200_000).toISOString(),stop=new Date(Date.now()+3600_000).toISOString();
    const [row]=await db`INSERT INTO public.store_bargain(id,product_id,title,store_name,status,is_del,type,relation_id,product_type,
      sort,start_time,stop_time,price,min_price,stock) VALUES (1000000+nextval(pg_get_serial_sequence('public.store_bargain','id')),
      ${productId},'palette fixture','palette fixture',1,0,0,0,0,100,${start},${stop},12.30,1.50,8) RETURNING id`;
    const id=row.id as number;bargains.push(id);return {id,stop};
  }
  async function member(){
    const [row]=await db`INSERT INTO public."user"(account,pwd,status,is_del,is_money_level,overdue_time)
      VALUES (${key.slice(0,25)+'-palette'},'wallet-palette-fixture',1,0,1,${now+86400}) RETURNING uid,pwd`;
    users.push(row.uid as number);return (await createToken(row.uid as number,'api',md5(row.pwd),key)).token;
  }
  async function request<T extends BaseCard>(version:1|2|3|4|5,query:string,headers:Record<string,string>={},bindings=env){
    const path="/api/v2/user/wallet_recommendations"+(version===1?"":"/v"+version);
    const response=await app.request(path+"?"+query,{headers},bindings);
    expect(response.status).toBe(200);expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
    return response.json<{status:number;msg:string;data:Feed<T>|null}>();
  }
  async function get<T extends BaseCard>(version:1|2|3|4|5,page=1,headers:Record<string,string>={},bindings=env){
    const body=await request<T>(version,"page="+page+"&limit=10",headers,bindings);
    expect(body.status,JSON.stringify(body)).toBe(200);expect(body.data).not.toBeNull();return body.data!;
  }
  const csv=(ids:readonly number[])=>ids.join(",");
  const rgb=(r:number,g:number,b:number)=>({r,g,b});
  const palette=(text:ReturnType<typeof rgb>,background:ReturnType<typeof rgb>,border:ReturnType<typeof rgb>|null):WalletLabelPalette=>({text,background,border});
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
  function normalizeV4(feed:Feed<CardV4>){return {...feed,list:feed.list.map(row=>({...row,image:media(row.image_source,row.image),
    labels:row.labels.map(label=>({...label,icon:media(label.icon_source,label.icon)})),
    activity_frame:row.activity_frame?{...row.activity_frame,image:media(row.activity_frame.image_source,row.activity_frame.image)}:null}))};}
  function normalizeV5(feed:Feed<CardV5>){return {...feed,list:feed.list.map(row=>({...row,image:media(row.image_source,row.image),
    labels:row.labels.map(label=>({...label,icon:media(label.icon_source,label.icon)})),
    activity_frame:row.activity_frame?{...row.activity_frame,image:media(row.activity_frame.image_source,row.activity_frame.image)}:null}))};}
  function stripPalette(feed:Feed<CardV5>):Feed<CardV4>{
    return {...feed,version:4,list:feed.list.map(row=>({...row,labels:row.labels.map(({palette:_palette,...label})=>label)}))};
  }
  function stripFrame(feed:Feed<CardV4>):Feed<CardV3>{return {...feed,version:3,list:feed.list.map(({activity_frame:_frame,...row})=>row)};}
  function textVersion(feed:Feed<CardV3>){
    return {...feed,version:2,list:feed.list.map(row=>({...row,image:media(row.image_source,row.image),
      labels:row.labels.filter(x=>x.style_type===1).map(({id,name})=>({id,name}))}))};
  }

  try{
    const baseline=await get(1);
    const liveShop=await shop(1),hiddenShop=await shop(0),supplierA=await supplier(1,0),supplierB=await supplier(1,1);
    const realBrand=await brand("真实品牌");
    const platformAsset=await asset(1,0,"attachments/admin/1/"+key+".png");
    const supplierAsset=await asset(4,supplierA,"attachments/supplier/"+supplierA+"/"+key+".png");
    const liveFrame=await frame(platformAsset+"?expires=1&signature=retired");
    const explicit=await label("实际无边框",{color:"#123",bg:"#fff",border:""});
    const opaque4=await label("四位不透明",{color:"#fffF",bg:"#000",border:"#aBcF"});
    const opaque8=await label("八位不透明",{color:"#000000ff",bg:"#FFFFFFFF",border:"#112233ff"});
    const rgbLabel=await label("实际RGB",{color:"RGB( 1 , 2 , 3 )",bg:"rgba(255,255,255,1)",border:"rgb(10,20,30)"});
    const threshold=await label("临界可读",{color:"#767676",bg:"#fff"});
    const ownA=await label("真实供应商甲",{type:2,owner:supplierA,color:"#fff",bg:"#000",border:"#123"});
    const ownB=await label("真实供应商乙",{type:2,owner:supplierB,color:"#000",bg:"#fff"});
    const denied:readonly {name:string;patch:Label}[]=[
      {name:"对比度不足",patch:{color:"#777777",bg:"#fff"}},{name:"历史红底不足",patch:{color:"#fff",bg:"#e93323"}},
      {name:"透明文字",patch:{color:"transparent"}},{name:"透明背景",patch:{bg:"transparent"}},{name:"非空透明边框",patch:{border:"transparent"}},
      {name:"半透明短色",patch:{color:"#1234"}},{name:"半透明长色",patch:{bg:"#ffffffaa"}},{name:"半透明RGBA",patch:{border:"rgba(1,2,3,.5)"}},
      {name:"错误RGB参数",patch:{color:"rgb(1,2,3,1)"}},{name:"错误RGBA参数",patch:{color:"rgba(1,2,3)"}},
      {name:"错误分量",patch:{color:"rgb(256,0,0)"}},{name:"百分比",patch:{color:"rgb(10%,0,0)"}},
      {name:"CSS变量",patch:{color:"var(--token)"}},{name:"CSS地址",patch:{bg:"url(https://example.com/a)"}},
      {name:"命名颜色",patch:{border:"red"}},{name:"未规范空格",patch:{border:"#fff "}},
      {name:"控制字符",patch:{color:"rgb(1,\t2,3)"}},{name:"空前景",patch:{color:""}},{name:"空背景",patch:{bg:""}},
    ];
    const deniedIds:number[]=[];
    for(const item of denied)deniedIds.push(await label(item.name,item.patch));
    const style2=await label("真实图片标签",{style:2,icon:platformAsset,color:"#fff",bg:"#000",border:"#123"});
    const style2Fallback=await label("图片失败回退",{style:2,icon:"/kefuapi/assets/"+platformAsset.split("/").at(-1),color:"#fff",bg:"#000",border:"#123"});
    const style2Public=await label("普通图片标签",{style:2,icon:"/uploads/label.png",color:"#fff",bg:"#000"});
    const hidden=await label("hidden",{show:0}),disabled=await label("disabled",{status:0}),badName=await label(" invalid "),
      wrongOwner=await label("wrongOwner",{owner:supplierA}),conflict=await label("conflict"),wrongType=await label("wrongType"),
      stale=await label("stale"),missing=await label("removed");
    await db`DELETE FROM public.store_product_label WHERE id=${missing}`;
    const rich=[opaque4,explicit,opaque4,opaque8,rgbLabel,threshold,...deniedIds,style2,style2Fallback,style2Public];
    const invalid=[hidden,disabled,badName,wrongOwner,conflict,wrongType,stale,missing,ownA,ownB];
    const p1=await product("platform",{brand:realBrand,labels:csv([...rich,...invalid]),image:platformAsset,activity:"2,0",price:"9999999999.99"});
    await links(p1,realBrand,[...rich,...invalid.filter(id=>id!==wrongType&&id!==stale)]);await link(p1,3,opaque4);
    await link(p1,3,conflict,0);await link(p1,4,wrongType);const liveBargain=await bargain(p1);
    const p2=await product("supplierA",{type:2,owner:supplierA,brand:realBrand,labels:csv([ownA,explicit,ownB,style2,style2Fallback]),
      image:supplierAsset,presale:1,price:"0.00"});await links(p2,realBrand,[ownA,explicit,ownB,style2,style2Fallback]);
    const p3=await product("supplierB",{type:2,owner:supplierB,brand:realBrand,labels:csv([ownA,ownB,explicit])});
    await links(p3,realBrand,[ownA,ownB,explicit]);
    const p4=await product("store",{type:1,owner:liveShop,labels:csv([ownA,explicit])});await links(p4,0,[ownA,explicit]);
    const p5=await product("invalid",{labels:csv([hidden,conflict,wrongType,stale,missing])});
    await links(p5,0,[hidden,conflict,missing]);await link(p5,3,conflict,0);await link(p5,4,wrongType);
    const p6=await product("malformed",{labels:csv([explicit])+",01"});await links(p6,0,[explicit]);
    const p7=await product("overflow",{labels:csv(Array.from({length:101},()=>explicit))});await links(p7,0,[explicit]);
    const p8=await product("style2-only",{labels:csv([style2Fallback])});await links(p8,0,[style2Fallback]);
    const p9=await product("bounded",{labels:csv(Array.from({length:100},()=>threshold))});await links(p9,0,[threshold]);
    await product("plain");
    const tail=await product("tail",{sort:2_000_000_000,image:"/static/tail.png",labels:csv([explicit,style2Public]),activity:"2,2"});
    await links(tail,0,[explicit,style2Public]);
    const blocked={sort:2147483647,brand:realBrand,labels:csv([explicit])};
    const excluded=[
      await product("vip",{...blocked,vip:1},false),await product("hidden",{...blocked,show:0},false),
      await product("deleted",{...blocked,del:1},false),await product("unverified",{...blocked,verify:0},false),
      await product("nonhot",{...blocked,hot:0},false),await product("child",{...blocked,type:2,owner:supplierA,pid:p1},false),
      await product("hidden-shop",{...blocked,type:1,owner:hiddenShop},false),
    ];
    for(const id of excluded)await links(id,realBrand,[explicit]);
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
    const v1=await get<BaseCard>(1),v2=await get<CardV2>(2),v3=await get<CardV3>(3),v4=await get<CardV4>(4),v5=await get<CardV5>(5);
    const tail1=await get<BaseCard>(1,2),tail2=await get<CardV2>(2,2),tail3=await get<CardV3>(3,2),
      tail4=await get<CardV4>(4,2),tail5=await get<CardV5>(5,2);
    expect(v5).toMatchObject({version:5,page:1,limit:10,count:baseline.count+11});
    expect(tail5).toMatchObject({version:5,page:2,limit:10,count:v5.count});
    expect(base(v5)).toEqual(base(v1));expect(base(tail5)).toEqual(base(tail1));
    expect(normalizeV4(stripPalette(v5))).toEqual(normalizeV4(v4));expect(normalizeV4(stripPalette(tail5))).toEqual(normalizeV4(tail4));
    expect(normalizeV3(stripFrame(v4))).toEqual(normalizeV3(v3));expect(normalizeV3(stripFrame(tail4))).toEqual(normalizeV3(tail3));
    expect(textVersion(v3)).toEqual(normalizeV2(v2));expect(textVersion(tail3)).toEqual(normalizeV2(tail2));
    for(const row of [...v1.list,...tail1.list])expect(Object.keys(row).sort()).toEqual(["id","image","image_source","price","recommendation_target","title"]);
    for(const row of [...v2.list,...tail2.list])for(const label of row.labels)expect(Object.keys(label).sort()).toEqual(["id","name"]);
    for(const row of [...v3.list,...tail3.list,...v4.list,...tail4.list])
      for(const label of row.labels)expect(Object.keys(label).sort()).toEqual(["icon","icon_source","id","name","style_type"]);
    for(const row of [...v5.list,...tail5.list]){
      expect(Object.keys(row).sort()).toEqual(["activity_frame","brand","id","image","image_source","labels","price","recommendation_target","title"]);
      for(const label of row.labels){
        expect(Object.keys(label).sort()).toEqual(["icon","icon_source","id","name","palette","style_type"]);
        if(label.style_type===2)expect(label.palette).toBeNull();
        if(label.palette){
          expect(Object.keys(label.palette).sort()).toEqual(["background","border","text"]);
          for(const color of [label.palette.text,label.palette.background,label.palette.border].filter(x=>x!==null)){
            expect(Object.keys(color!).sort()).toEqual(["b","g","r"]);
            expect(Object.values(color!).every(n=>Number.isInteger(n)&&n>=0&&n<=255)).toBe(true);
          }
        }
      }
    }
    const order=eligible.slice().sort((x,y)=>y.sort-x.sort||y.id-x.id).map(x=>x.id);
    expect(v5.list.map(x=>x.id)).toEqual(order.slice(0,10));expect(tail5.list[0].id).toBe(tail);
    if(baseline.count===0){expect(tail5.list).toHaveLength(1);expect((await get<CardV5>(5,3)).list).toEqual([]);}
    const ours=[...v5.list,...tail5.list].filter(x=>order.includes(x.id));expect(ours).toHaveLength(11);expect(ours.some(x=>excluded.includes(x.id))).toBe(false);
    const card=(id:number)=>ours.find(x=>x.id===id)!;
    const badge=(id:number,labelId:number)=>card(id).labels.find(x=>x.id===labelId)!;
    expect(card(p1).labels.map(x=>x.id)).toEqual([...new Set(rich)]);
    const noBorder=palette(rgb(17,34,51),rgb(255,255,255),null);
    expect(badge(p1,explicit).palette).toEqual(noBorder);
    expect(badge(p1,opaque4).palette).toEqual(palette(rgb(255,255,255),rgb(0,0,0),rgb(170,187,204)));
    expect(badge(p1,opaque8).palette).toEqual(palette(rgb(0,0,0),rgb(255,255,255),rgb(17,34,51)));
    expect(badge(p1,rgbLabel).palette).toEqual(palette(rgb(1,2,3),rgb(255,255,255),rgb(10,20,30)));
    expect(badge(p1,threshold).palette).toEqual(palette(rgb(118,118,118),rgb(255,255,255),null));
    for(const id of deniedIds)expect(badge(p1,id)).toMatchObject({style_type:1,palette:null,icon_source:"",icon:""});
    for(const id of invalid)expect(card(p1).labels.some(x=>x.id===id)).toBe(false);
    expect(card(p2).labels.map(x=>x.id)).toEqual([ownA,explicit,style2,style2Fallback]);
    expect(badge(p2,ownA).palette).toEqual(palette(rgb(255,255,255),rgb(0,0,0),rgb(17,34,51)));
    expect(card(p3).labels.map(x=>x.id)).toEqual([ownB,explicit]);
    expect(badge(p3,ownB).palette).toEqual(palette(rgb(0,0,0),rgb(255,255,255),null));
    expect(card(p4).labels.map(x=>x.id)).toEqual([explicit]);for(const id of [p2,p3,p4,tail])expect(badge(id,explicit).palette).toEqual(noBorder);
    for(const id of [p5,p6,p7])expect(card(id).labels).toEqual([]);
    expect(badge(p1,style2)).toMatchObject({style_type:2,icon_source:platformAsset,palette:null});
    expect(badge(p1,style2Fallback)).toMatchObject({style_type:2,icon_source:"",icon:"",palette:null});
    expect(badge(p8,style2Fallback)).toMatchObject({style_type:2,icon_source:"",icon:"",palette:null});
    expect(card(p9).labels.map(x=>x.id)).toEqual([threshold]);
    expect(badge(tail,style2Public)).toMatchObject({style_type:2,icon_source:"/uploads/label.png",icon:"/uploads/label.png",palette:null});
    expect(card(p1)).toMatchObject({price:"9999999999.99",recommendation_target:{version:1,product_id:p1,kind:"bargain",id:liveBargain.id,
      ends_at:new Date(Date.parse(liveBargain.stop)+1).toISOString()},
      activity_frame:{id:liveFrame.id,name:liveFrame.name,ends_at:new Date((liveFrame.stop+1)*1000).toISOString(),image_source:platformAsset}});
    expect(card(p2)).toMatchObject({price:"0.00",recommendation_target:{version:1,product_id:p2,kind:"presale",id:p2,ends_at:null},
      activity_frame:{id:liveFrame.id,image_source:platformAsset}});
    if(baseline.count===0){
      const noKey=await get<CardV5>(5,2,{},{} as Env),oldNoKey=await get<CardV4>(4,2,{},{} as Env);
      expect(noKey.list[0].activity_frame).toBeNull();expect(normalizeV4(stripPalette(noKey))).toEqual(normalizeV4(oldNoKey));
      expect(noKey.list[0].labels[0].palette).toEqual(noBorder);
    }
    const credentials:Record<string,string>[]=[{Authorization:"Bearer "+token},{"Authori-zation":"Bearer "+token},
      {Authorization:"Bearer malformed"},{Authorization:"Bearer "+token,"Authori-zation":"unused"}];
    for(const headers of credentials)expect(normalizeV5(await get<CardV5>(5,1,headers))).toEqual(normalizeV5(v5));
    for(const invalidQuery of ["","page=1","page=1&limit=10&version=5","page=1&limit=10&uid=1","page=0&limit=10","page=1&limit=11",
      "page=1&page=2&limit=10","page=1&limit=10&limit=10"]){
      const body=await request(5,invalidQuery,{Authorization:"Bearer "+token});expect(body.status,invalidQuery).toBe(400);expect(body.data).toBeNull();
    }
    expect(await snapshot()).toEqual(before);expect(outbound).not.toHaveBeenCalled();expect(findForAuth).not.toHaveBeenCalled();
    expect(readToken).not.toHaveBeenCalled();expect(clearToken).not.toHaveBeenCalled();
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
