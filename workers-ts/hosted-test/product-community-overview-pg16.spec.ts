import { createHmac, randomUUID } from "node:crypto";
import { Hono } from "hono";
import { beforeAll, afterAll, expect, it, vi } from "vitest";
import type { AppVariables, Env } from "../src/env";
import { errorHandler } from "../src/middleware/error";
import { apiRoutes } from "../src/routes";
import { createToken, md5 } from "../src/utils/jwt";
import * as tokenCache from "../src/utils/cache";
import { openHostedQrDatabase } from "./qr-pg16-database";

let container: Awaited<ReturnType<typeof openHostedQrDatabase>>;
beforeAll(async()=>{container=await openHostedQrDatabase();});
afterAll(async()=>{vi.restoreAllMocks();await container?.db.$client.end({timeout:5});});
type Picture={image_source:string;image:string};
type Product=Picture&{id:number;title:string};
type Post=Product&{content_type:1|2};
type Overview={version:2;product_id:number;page:number;limit:10;product:Product|null;list:Post[];count:number};
type Envelope<T>={status:number;msg:string;data:T|null};
type ProductPatch={type?:number;owner?:number;pid?:number;vip?:number;show?:number;del?:number;verify?:number;image?:string};
type PostPatch={type?:number;owner?:number;contentType?:number;status?:number;verify?:number;del?:number;star?:number;add?:number;image?:string;legacyProducts?:string};

it("reads the exact registered product community overview with independent public header authority, current post relation/owner/media and frozen v1 list, no actor or writes",async()=>{
  const db=container.db.$client,key=randomUUID(),env={APP_KEY:key} as Env,now=Math.floor(Date.now()/1000);
  const products:number[]=[],posts:number[]=[],users:number[]=[],stores:number[]=[],suppliers:number[]=[],assets:number[]=[];
  const expected:{id:number;star:number;add:number}[]=[];
  const network=vi.spyOn(globalThis,"fetch").mockRejectedValue(Error("No provider I/O for product community overview"));
  const app=new Hono<{Bindings:Env;Variables:AppVariables}>();
  app.use("*",async(c,next)=>{c.set("container",container);await next();});app.onError(errorHandler);app.route("/api",apiRoutes);
  const findForAuth=vi.spyOn(container.userDao,"findForAuth"),readToken=vi.spyOn(tokenCache,"getTokenBucket"),clearToken=vi.spyOn(tokenCache,"clearToken");
  async function shop(visible:number){
    const [row]=await db`INSERT INTO public.system_store(name,is_show,is_store,is_del) VALUES (${'community-'+key},${visible},1,0) RETURNING id`;
    const id=row.id as number;stores.push(id);return id;
  }
  async function supplier(offset:number){
    const adminId=1_700_000_000+(parseInt(key.slice(0,7),16)%100_000_000)+offset;
    const [row]=await db`INSERT INTO public.system_supplier(admin_id,supplier_name,is_show,is_del)
      VALUES (${adminId},${'community-'+key.slice(0,8)},1,0) RETURNING id`;
    const id=row.id as number;suppliers.push(id);return id;
  }
  async function customer(suffix:string,status=1,deleted=0){
    // Full account remains well within the actual varchar(32), including suffix.
    const account=key.replace(/-/g,"").slice(0,24)+"-"+suffix;
    expect(account.length).toBeLessThanOrEqual(32);
    const [row]=await db`INSERT INTO public."user"(account,pwd,nickname,status,is_del) VALUES (${account},'community-fixture','unprojected fixture author',${status},${deleted}) RETURNING uid,pwd`;
    const uid=row.uid as number;users.push(uid);return {uid,pwd:row.pwd as string};
  }
  async function asset(type:number,owner:number,module:number,name:string,mime="image/png"){
    expect(name.length).toBeLessThanOrEqual(100);
    const [row]=await db`INSERT INTO public.system_attachment(type,relation_id,module_type,file_type,image_type,name,att_type)
      VALUES (${type},${owner},${module},1,8,${name},${mime}) RETURNING att_id`;
    const id=row.att_id as number;assets.push(id);const ref="/api/assets/"+id;
    await db`UPDATE public.system_attachment SET att_dir=${ref} WHERE att_id=${id}`;return ref;
  }
  async function product(title:string,patch:ProductPatch={}){
    const [row]=await db`INSERT INTO public.store_product(store_name,store_info,image,type,relation_id,pid,product_type,is_vip_product,is_show,is_del,is_verify,price,cost,vip_price,stock)
      VALUES (${title},'unprojected product metadata',${patch.image??'/static/header.png'},${patch.type??0},${patch.owner??0},${patch.pid??0},0,
        ${patch.vip??0},${patch.show??1},${patch.del??0},${patch.verify??1},12.30,2.40,9.90,8) RETURNING id`;
    const id=row.id as number;products.push(id);return id;
  }
  async function post(title:string,patch:PostPatch={},admitted=false){
    const star=patch.star??1,add=patch.add??now;
    const [row]=await db`INSERT INTO public.community(title,image,content,video_url,product_id,type,relation_id,content_type,status,is_verify,is_del,star,add_time,like_num)
      VALUES (${title},${patch.image??'/static/post.png'},'fixture unprojected text','/static/unprojected.mp4',${patch.legacyProducts??null},${patch.type??0},${patch.owner??0},
        ${patch.contentType??1},${patch.status??1},${patch.verify??1},${patch.del??0},${star},${add},7) RETURNING id`;
    const id=row.id as number;posts.push(id);if(admitted)expected.push({id,star,add});return id;
  }
  async function link(postId:number,productId:number,type="community_product"){
    await db`INSERT INTO public.community_relevance(left_id,right_id,type) VALUES (${postId},${productId},${type})`;
  }
  const blank={image_source:"",image:""};
  function media(value:Picture){
    if(value.image_source.startsWith("/api/assets/")){
      expect(value.image).toMatch(new RegExp("^"+value.image_source+"\\?expires=[1-9][0-9]*&signature=[A-Za-z0-9_-]{43}$"));
      const parsed=new URL(value.image,"https://fixture.invalid"),expires=Number(parsed.searchParams.get("expires"));
      expect(expires).toBeGreaterThan(Math.floor(Date.now()/1000));expect(expires).toBeLessThanOrEqual(Math.floor(Date.now()/1000)+900);
      expect(parsed.searchParams.get("signature")).toBe(createHmac("sha256",key).update(`GET\n${value.image_source}\n${expires}`).digest("base64url"));
      return value.image_source;
    }
    expect(value.image).toBe(value.image_source);return value.image;
  }
  const normalize=(feed:Overview)=>({...feed,product:feed.product?{...feed.product,image:media(feed.product)}:null,
    list:feed.list.map(item=>({...item,image:media(item)}))});
  async function request(id:string,query:string,headers:Record<string,string>={},bindings=env){
    const response=await app.request(`/api/v2/product/${id}/community_overview?`+query,{headers},bindings);
    expect(response.status).toBe(200);expect(response.headers.get("Cache-Control")).toBe("no-store");expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
    return response.json<Envelope<Overview>>();
  }
  async function get(id:number,page=1,headers:Record<string,string>={},bindings=env){
    const body=await request(String(id),`page=${page}&limit=10`,headers,bindings);expect(body.status,JSON.stringify(body)).toBe(200);expect(body.data).not.toBeNull();return body.data!;
  }
  async function old(id:number,page=1){
    const response=await app.request(`/api/product/${id}/community?page=${page}&limit=10`,{},env);
    const body=await response.json<Envelope<{list:{id:number;title:string;image:string;content:string;content_type:number;like_num:number;add_time:number}[];count:number}>>();
    expect(body.status).toBe(200);return body.data!;
  }

  try{
    const activeShop=await shop(1),hiddenShop=await shop(0),supplierA=await supplier(0),supplierB=await supplier(1);
    const author=await customer("a"),other=await customer("b"),banned=await customer("c",0),deleted=await customer("d",1,1);
    const platform=await asset(1,0,1,`attachments/admin/1/${key}.png`),own=await asset(3,author.uid,3,`attachments/user/${author.uid}/${key}.png`),
      foreign=await asset(3,other.uid,3,`attachments/user/${other.uid}/${key}.png`),wrongMime=await asset(3,author.uid,3,`attachments/user/${author.uid}/${key}-mime.png`,"image/jpeg"),
      supplierImage=await asset(4,supplierA,1,`attachments/supplier/${supplierA}/${key}.png`),
      supplierForeign=await asset(4,supplierB,1,`attachments/supplier/${supplierB}/${key}.png`);
    const A=await product(" 实际商品 A ",{image:platform+"?expires=1&signature=retired"}),B=await product("实际商品 B",{image:"/uploads/header-b.png"}),
      vip=await product("不公开会员商品标题",{vip:1,image:platform}),child=await product("不公开子商品标题",{type:1,owner:activeShop,pid:A,image:platform}),
      supplierProduct=await product("实际供应商标题",{type:2,owner:supplierA,image:supplierImage}),
      deniedSupplierPicture=await product("供应商图片缺失",{type:2,owner:supplierA,image:supplierForeign}),
      unsafeHeader=await product("标题\u0085不可用",{image:platform}),storeProduct=await product("门店公开商品",{type:1,owner:activeShop,image:platform});
    const unavailable=[await product("hidden",{show:0}),await product("deleted",{del:1}),await product("unverified",{verify:0}),
      await product("hidden shop",{type:1,owner:hiddenShop}),await product("stale child",{type:1,owner:activeShop,pid:2147483647})];
    const make=async(title:string,patch:PostPatch={})=>{const id=await post(title,patch,true);await link(id,A);return id;};
    const top=await make("平台图片",{image:platform,star:2}),storePost=await make("门店图片",{type:1,owner:activeShop,image:platform,star:2});
    await link(top,A); // genuine duplicate relation must not duplicate count or list
    const ownPost=await make(" 真实作者图片 ",{type:2,owner:author.uid,image:own+"?expires=1&signature=retired"}),
      crossPost=await make("其他用户图片",{type:2,owner:author.uid,image:foreign}),
      platformAsUser=await make("错误图片来源",{type:2,owner:author.uid,image:platform}),
      userAsPlatform=await make("错误平台图片",{image:own}),
      mimePost=await make("图片格式不符",{type:2,owner:author.uid,image:wrongMime}),
      conventional=await make("常规公开图片",{type:2,owner:other.uid,image:"/uploads/post-b.png"}),
      legacyPath=await make("旧私有路径",{image:"/kefuapi/assets/"+platform.split("/").at(-1)}),
      noTitle=await make("不可展示\u0085标题",{image:"/static/valid-titleless.png"}),
      tail=await make("真实视频封面",{contentType:2,star:0,add:now-1,image:"https://cdn.example.com/public/cover.jpg?w=80"});
    const relatedB=await post("另一商品晒单",{legacyProducts:String(A)});await link(relatedB,B);await link(relatedB,A,"community_topic");
    const legacyOnly=await post("旧文本字段不授权",{legacyProducts:String(A)});await link(legacyOnly,A,"product");
    const blocked=[await post("hidden",{status:0}),await post("deleted",{del:1}),await post("rejected",{verify:-1}),
      await post("bad content type",{contentType:3}),await post("platform owner mismatch",{owner:author.uid}),
      await post("hidden store author",{type:1,owner:hiddenShop}),await post("inactive customer",{type:2,owner:banned.uid}),
      await post("deleted customer",{type:2,owner:deleted.uid}),await post("unrecognized owner",{type:3,owner:author.uid})];
    for(const id of blocked)await link(id,A);
    for(const id of [vip,child,unsafeHeader,...unavailable])await link(top,id);
    const token=(await createToken(author.uid,"api",md5(author.pwd),key)).token;
    const snapshot=async()=>({
      products:await db`SELECT row_to_json(p) AS row FROM public.store_product p WHERE id=ANY(${db.array(products)}::int[]) ORDER BY id`,
      posts:await db`SELECT row_to_json(p) AS row FROM public.community p WHERE id=ANY(${db.array(posts)}::int[]) ORDER BY id`,
      links:await db`SELECT row_to_json(r) AS row FROM public.community_relevance r WHERE left_id=ANY(${db.array(posts)}::int[]) ORDER BY id`,
      assets:await db`SELECT row_to_json(a) AS row FROM public.system_attachment a WHERE att_id=ANY(${db.array(assets)}::int[]) ORDER BY att_id`,
      customers:await db`SELECT row_to_json(u) AS row FROM public."user" u WHERE uid=ANY(${db.array(users)}::int[]) ORDER BY uid`,
      stores:await db`SELECT row_to_json(s) AS row FROM public.system_store s WHERE id=ANY(${db.array(stores)}::int[]) ORDER BY id`,
      suppliers:await db`SELECT row_to_json(s) AS row FROM public.system_supplier s WHERE id=ANY(${db.array(suppliers)}::int[]) ORDER BY id`,
      userVisits:await db`SELECT COUNT(*)::int AS count FROM public.user_visit`,userSearches:await db`SELECT COUNT(*)::int AS count FROM public.user_search`,
      productVisits:await db`SELECT COUNT(*)::int AS count FROM public.store_visit`,productLogs:await db`SELECT COUNT(*)::int AS count FROM public.store_product_log`,
      comments:await db`SELECT COUNT(*)::int AS count FROM public.community_comment`,authorRecords:await db`SELECT COUNT(*)::int AS count FROM public.community_user`,
    });
    const before=await snapshot(),first=await get(A),second=await get(A,2),oldFirst=await old(A),oldSecond=await old(A,2);
    expect(first).toMatchObject({version:2,product_id:A,page:1,limit:10,count:11,product:{id:A,title:"实际商品 A",image_source:platform}});
    expect(second).toMatchObject({version:2,product_id:A,page:2,limit:10,count:11,product:{id:A,title:"实际商品 A",image_source:platform}});
    expect(Object.keys(first).sort()).toEqual(["count","limit","list","page","product","product_id","version"]);
    expect(Object.keys(first.product!).sort()).toEqual(["id","image","image_source","title"]);
    expect(media(first.product!)).toBe(platform);expect(media(second.product!)).toBe(platform);
    const order=expected.slice().sort((a,b)=>b.star-a.star||b.add-a.add||b.id-a.id).map(x=>x.id);
    expect(first.list.map(x=>x.id)).toEqual(order.slice(0,10));expect(second.list.map(x=>x.id)).toEqual([tail]);
    expect(oldFirst.count).toBe(first.count);expect(oldSecond.count).toBe(second.count);
    expect(oldFirst.list.map(x=>x.id)).toEqual(first.list.map(x=>x.id));expect(oldSecond.list.map(x=>x.id)).toEqual([tail]);
    expect(Object.keys(oldFirst.list[0]).sort()).toEqual(["add_time","content","content_type","id","image","like_num","title"]);
    expect(oldFirst.list[0]).toMatchObject({content:"fixture unprojected text",like_num:7});
    const cards=new Map([...first.list,...second.list].map(row=>[row.id,row]));
    for(const row of cards.values()){expect(Object.keys(row).sort()).toEqual(["content_type","id","image","image_source","title"]);media(row);}
    expect(cards.get(top)).toMatchObject({image_source:platform});expect(cards.get(storePost)).toMatchObject({image_source:platform});
    expect(cards.get(ownPost)).toMatchObject({title:"真实作者图片",image_source:own});
    for(const id of [crossPost,platformAsUser,userAsPlatform,mimePost,legacyPath])expect(cards.get(id)).toMatchObject(blank);
    expect(cards.get(conventional)).toMatchObject({image_source:"/uploads/post-b.png",image:"/uploads/post-b.png"});
    expect(cards.get(noTitle)).toMatchObject({title:"",image_source:"/static/valid-titleless.png",image:"/static/valid-titleless.png"});
    expect(cards.get(tail)).toMatchObject({content_type:2,image_source:"https://cdn.example.com/public/cover.jpg?w=80"});
    expect(blocked.every(id=>!cards.has(id))).toBe(true);expect(cards.has(relatedB)).toBe(false);expect(cards.has(legacyOnly)).toBe(false);
    expect(await get(A,3)).toMatchObject({page:3,count:11,list:[]});expect(await get(A,1001)).toMatchObject({page:1001,count:11,list:[]});
    expect(await get(B)).toMatchObject({product_id:B,product:{id:B,title:"实际商品 B",image_source:"/uploads/header-b.png",image:"/uploads/header-b.png"},count:1,list:[{id:relatedB}]});
    for(const id of [vip,child,unsafeHeader]){
      expect(await get(id)).toMatchObject({product_id:id,product:null,count:1,list:[{id:top}]});
      expect((await old(id)).list.map(row=>row.id)).toEqual([top]);
    }
    const s=await get(supplierProduct),store=await get(storeProduct);
    expect(s).toMatchObject({product:{id:supplierProduct,title:"实际供应商标题",image_source:supplierImage},count:0,list:[]});expect(media(s.product!)).toBe(supplierImage);
    expect(store).toMatchObject({product:{id:storeProduct,title:"门店公开商品",image_source:platform},count:0,list:[]});expect(media(store.product!)).toBe(platform);
    expect(await get(deniedSupplierPicture)).toMatchObject({product:{id:deniedSupplierPicture,title:"供应商图片缺失",...blank},count:0,list:[]});
    for(const id of unavailable){const body=await request(String(id),"page=1&limit=10");expect(body.status).toBe(404);expect(body.data).toBeNull();}
    for(const query of ["","page=1","page=1&limit=11","page=0&limit=10","page=01&limit=10","page=1002&limit=10","page=1&page=2&limit=10",
      "page=1&limit=10&limit=10","page=1&limit=10&uid=1","page=1&limit=10&id=1","page=1&limit=10&productId=1"]){
      const body=await request(String(A),query,{Authorization:"Bearer "+token});expect(body.status,query).toBe(400);expect(body.data).toBeNull();
    }
    for(const id of ["0","01","-1","1.0","2147483648","%31"]){const body=await request(id,"page=1&limit=10");expect(body.status,id).toBe(400);expect(body.data).toBeNull();}
    const credentials:Record<string,string>[]=[{Authorization:"Bearer "+token},{"Authori-zation":"Bearer "+token},{Authorization:"Bearer malformed"},
      {Authorization:"Bearer "+token,"Authori-zation":"irrelevant"}];
    for(const headers of credentials)expect(normalize(await get(A,1,headers))).toEqual(normalize(first));
    const unsigned=await get(A,1,{},{} as Env);expect(unsigned.product).toMatchObject({id:A,title:"实际商品 A",...blank});
    expect(unsigned.list.find(row=>row.id===ownPost)).toMatchObject(blank);
    expect(unsigned.list.find(row=>row.id===conventional)).toMatchObject({image_source:"/uploads/post-b.png",image:"/uploads/post-b.png"});
    expect(await snapshot()).toEqual(before);expect(network).not.toHaveBeenCalled();expect(findForAuth).not.toHaveBeenCalled();expect(readToken).not.toHaveBeenCalled();expect(clearToken).not.toHaveBeenCalled();
  }finally{
    if(posts.length)await db`DELETE FROM public.community_relevance WHERE left_id=ANY(${db.array(posts)}::int[])`;
    if(posts.length)await db`DELETE FROM public.community WHERE id=ANY(${db.array(posts)}::int[])`;
    if(products.length)await db`DELETE FROM public.store_product WHERE id=ANY(${db.array(products)}::int[])`;
    if(assets.length)await db`DELETE FROM public.system_attachment WHERE att_id=ANY(${db.array(assets)}::int[])`;
    if(stores.length)await db`DELETE FROM public.system_store WHERE id=ANY(${db.array(stores)}::int[])`;
    if(suppliers.length)await db`DELETE FROM public.system_supplier WHERE id=ANY(${db.array(suppliers)}::int[])`;
    if(users.length)await db`DELETE FROM public."user" WHERE uid=ANY(${db.array(users)}::int[])`;
    network.mockRestore();findForAuth.mockRestore();readToken.mockRestore();clearToken.mockRestore();
  }
});
