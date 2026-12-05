import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { AppVariables, Env } from '../src/env';
import { errorHandler } from '../src/middleware/error';
import { v1Routes } from '../src/routes/v1';
import { createToken, md5 } from '../src/utils/jwt';
import * as tokenCache from '../src/utils/cache';
import { openHostedQrDatabase } from './qr-pg16-database';

let container: Awaited<ReturnType<typeof openHostedQrDatabase>>;
beforeAll(async () => { container = await openHostedQrDatabase(); });
afterAll(async () => { vi.restoreAllMocks(); await container?.db.$client.end({timeout:5}); });

type Card = {id:number;store_name:string;store_info:string;image:string;preview_image:string;sales:number;star:string;
  recommendation_target:{version:1;product_id:number;kind:string;id:number|null;ends_at:string|null}};
type Suggestion = {id:number;store_name:string};
type Seed = {id:number;name:string;sort:number;sales:number;ficti:number;collect:number;star:string};
type Product = Partial<Omit<Seed,'id'|'name'>> & {
  show?:number;del?:number;verify?:number;vip?:number;type?:number;owner?:number;pid?:number;productType?:number;
  activity?:string;presale?:number;image?:string;keyword?:string;
};

it('reads actual public literal suggestions and all three ranked previews with bounded admission, media and navigation, without telemetry or writes', async () => {
  const db=container.db.$client,key=randomUUID(),env={APP_KEY:key} as Env,term='discover-'+key;
  const outbound=vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('No provider I/O for search discovery'));
  const clearToken=vi.spyOn(tokenCache,'clearToken');
  const products:number[]=[], stores:number[]=[], suppliers:number[]=[], assets:number[]=[], bargains:number[]=[], users:number[]=[];
  const all:Seed[]=[];
  const app=new Hono<{Bindings:Env;Variables:AppVariables}>();
  app.use('*',async(c,next)=>{c.set('container',container);await next();});
  app.onError(errorHandler);app.route('/api',v1Routes);
  async function shop(visible:number) {
    const [row]=await db`INSERT INTO public.system_store(name,is_show,is_store,is_del)
      VALUES (${'synthetic '+key},${visible},1,0) RETURNING id`;
    const id=row.id as number;stores.push(id);return id;
  }
  async function supplier(active:number,number:number) {
    const adminId=1_800_000_000+(parseInt(key.slice(0,7),16)%100_000_000)+number;
    const [row]=await db`INSERT INTO public.system_supplier(admin_id,supplier_name,is_show,is_del)
      VALUES (${adminId},${'synthetic '+key.slice(0,8)},${active},0) RETURNING id`;
    const id=row.id as number;suppliers.push(id);return id;
  }
  async function product(name:string,patch:Product={},eligible=true) {
    const seed={name,sort:patch.sort??100,sales:patch.sales??1,ficti:patch.ficti??0,collect:patch.collect??1,star:patch.star??'3.0'};
    const [row]=await db`INSERT INTO public.store_product(store_name,store_info,keyword,sort,sales,ficti,collect,star,
      is_show,is_del,is_verify,is_vip_product,type,relation_id,pid,product_type,activity,is_presale_product,presale_start_time,presale_end_time,image,price,stock)
      VALUES (${name},${'真实搜索预览说明'},${patch.keyword??''},${seed.sort},${seed.sales},${seed.ficti},${seed.collect},${seed.star},
        ${patch.show??1},${patch.del??0},${patch.verify??1},${patch.vip??0},${patch.type??0},${patch.owner??0},${patch.pid??0},${patch.productType??0},
        ${patch.activity??'0'},${patch.presale??0},${Math.floor(Date.now()/1000)-3600},${Math.floor(Date.now()/1000)+3600},
        ${patch.image??'/static/synthetic-discovery.png'},12.30,8) RETURNING id`;
    const id=row.id as number;products.push(id); if(eligible)all.push({id,...seed});return id;
  }
  async function asset(type:number,owner:number,name:string) {
    const [row]=await db`INSERT INTO public.system_attachment(type,relation_id,module_type,file_type,image_type,name,att_type)
      VALUES (${type},${owner},1,1,8,${name},'image/png') RETURNING att_id`;
    const id=row.att_id as number;assets.push(id);
    await db`UPDATE public.system_attachment SET att_dir=${'/api/assets/'+id} WHERE att_id=${id}`;
    return '/api/assets/'+id;
  }
  async function activity(productId:number,sort:number,active:boolean,type=0,owner=0) {
    const start=new Date(Date.now()-7200_000).toISOString(),stop=new Date(Date.now()+(active?3600_000:-3600_000)).toISOString();
    const [row]=await db`INSERT INTO public.store_bargain(id,product_id,title,store_name,status,is_del,type,relation_id,product_type,
      sort,start_time,stop_time,price,min_price,stock)
      VALUES (1000000+nextval(pg_get_serial_sequence('public.store_bargain','id')),${productId},'synthetic discovery','synthetic discovery',
        1,0,${type},${owner},0,${sort},${start},${stop},12.30,1.50,8) RETURNING id`;
    const id=row.id as number;bargains.push(id);return {id,stop};
  }
  async function member(paid:number) {
    const [row]=await db`INSERT INTO public."user"(account,pwd,status,is_del,is_money_level,overdue_time)
      VALUES (${key.slice(0,27)+'-'+paid},'synthetic-search',1,0,${paid},${Math.floor(Date.now()/1000)+86400}) RETURNING uid,pwd`;
    const uid=row.uid as number;users.push(uid);return (await createToken(uid,'api',md5(row.pwd),key)).token;
  }
  async function request<T>(path:string,query=new URLSearchParams(),token='') {
    const response=await app.request('/api/'+path+'?'+query.toString(),{headers:token?{Authorization:'Bearer '+token}:{}},env);
    expect(response.status,path).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    return response.json<{status:number;msg:string;data:T}>();
  }
  async function get<T>(path:string,query=new URLSearchParams(),token='') {
    const body=await request<T>(path,query,token);expect(body.status,JSON.stringify(body)).toBe(200);return body.data;
  }
  const suggest=(keyword:string,token='')=>get<{keyword:string;list:Suggestion[]}>('search/keyword',new URLSearchParams({keyword}),token);
  const recommend=(type:string,token='',query=new URLSearchParams())=>get<Card[]>('search/recommend/'+type,query,token);
  const ids=(rows:{id:number}[])=>rows.map(row=>row.id);
  try {
    const liveShop=await shop(1),hiddenShop=await shop(0);
    const liveSupplier=await supplier(1,0),hiddenSupplier=await supplier(0,1);
    const platformImage=await asset(1,0,'attachments/admin/1/'+key+'.png');
    const foreignImage=await asset(4,hiddenSupplier,'attachments/supplier/'+hiddenSupplier+'/'+key+'.png');
    const seeded:number[]=[];
    for(let i=0;i<12;i++) seeded.push(await product(term+'-'+i,{
      sort:2_000_000_000+i%3,
      sales:2_000_000_000+(i<4?900-i*100:i%4*10),ficti:i===1?100:0,
      collect:2_000_000_000+i*7,star:i%3===0?'5.0':i%3===1?'4.9':'4.8',
      activity:i<=1?'2,0':'0',presale:i===2?1:0,
      image:i===0?platformImage:i===3?foreignImage:'/static/synthetic-discovery.png',
    }));
    const tieA=await product(term+'-tie-a',{sort:2_000_000_010,sales:2_000_000_100,star:'5.0',collect:2_000_000_030});
    const tieB=await product(term+'-tie-b',{sort:2_000_000_010,sales:2_000_000_100,star:'5.0',collect:2_000_000_030});
    const storeParent=await product(term+'-store-parent',{type:1,owner:liveShop});
    const supplierParent=await product(term+'-supplier-parent',{type:2,owner:liveSupplier});
    const blocked={sort:2147483647,sales:2_100_000_000,star:'9.9',collect:2_100_000_000};
    const vip=await product(term+'-vip',{...blocked,vip:1},false);
    const hidden=await product(term+'-hidden',{...blocked,show:0},false);
    const deleted=await product(term+'-deleted',{...blocked,del:1},false);
    const unverified=await product(term+'-unverified',{...blocked,verify:0},false);
    const child=await product(term+'-child',{...blocked,type:2,owner:liveSupplier,pid:seeded[0]},false);
    const badShop=await product(term+'-bad-shop',{...blocked,type:1,owner:hiddenShop},false);
    const badSupplier=await product(term+'-bad-supplier',{...blocked,type:2,owner:hiddenSupplier},false);
    const missingOwner=await product(term+'-missing-owner',{...blocked,type:2,owner:2147483647},false);
    const badPlatform=await product(term+'-bad-platform',{...blocked,owner:liveShop},false);
    const badProductType=await product(term+'-bad-type',{...blocked,productType:9},false);
    const wildcardA=await product(term+'-percent%mark');
    await product(term+'-percentXmark');
    const wildcardB=await product(term+'-under_score');
    await product(term+'-underXscore');
    const literalName=term+'-<b>literal</b>';
    const literal=await product(literalName);
    const mixedName=term+'-MixedCase'; const mixed=await product(mixedName);
    await product('unrelated-'+key,{keyword:term+'-metadata-only'});
    const active=await activity(seeded[0],100,true);
    await activity(seeded[0],300,false); // expired higher priority
    await activity(seeded[0],400,true,1,liveShop); // foreign owner cannot become navigation target
    await activity(seeded[1],500,false); // fallback is the actual product, not an activity ID
    const normal=await member(0),paid=await member(1);

    const snapshot=async()=>({
      products:await db`SELECT row_to_json(p) AS row FROM public.store_product p WHERE id=ANY(${db.array(products)}::int[]) ORDER BY id`,
      bargains:await db`SELECT row_to_json(b) AS row FROM public.store_bargain b WHERE id=ANY(${db.array(bargains)}::int[]) ORDER BY id`,
      images:await db`SELECT row_to_json(a) AS row FROM public.system_attachment a WHERE att_id=ANY(${db.array(assets)}::int[]) ORDER BY att_id`,
      history:await db`SELECT row_to_json(s) AS row FROM public.user_search s ORDER BY id`,
      visits:await db`SELECT row_to_json(v) AS row FROM public.user_visit v ORDER BY id`,
      config:await db`SELECT row_to_json(c) AS row FROM public.system_config c ORDER BY id`,
      carts:await db`SELECT COUNT(*)::int AS count FROM public.store_cart`,
      wallets:await db`SELECT COUNT(*)::int AS count FROM public.store_coupon_user`,
      grants:await db`SELECT COUNT(*)::int AS count FROM public.store_coupon_issue_user`,
    });
    const before=await snapshot();

    const bySuggestion=(a:Seed,b:Seed)=>b.sort-a.sort||b.sales-a.sales||b.id-a.id;
    const expectedSuggestions=all.filter(row=>row.name.includes(term)).sort(bySuggestion).slice(0,10).map(row=>({id:row.id,store_name:row.name}));
    const result=await suggest(term);
    expect(result).toEqual({keyword:term,list:expectedSuggestions});
    expect(ids(result.list).slice(0,2)).toEqual([tieB,tieA]);
    expect(result.list).toHaveLength(10);
    expect(await suggest(term,paid)).toEqual(result); // suggestions always guest/non-VIP
    expect(await suggest(' '+term+' ')).toEqual({keyword:' '+term+' ',list:expectedSuggestions});
    expect(await suggest(term+'-store-parent')).toEqual({keyword:term+'-store-parent',list:[{id:storeParent,store_name:term+'-store-parent'}]});
    expect(await suggest(term+'-supplier-parent')).toEqual({keyword:term+'-supplier-parent',list:[{id:supplierParent,store_name:term+'-supplier-parent'}]});
    expect((await suggest(term+'-percent%mark')).list.map(r=>r.id)).toEqual([wildcardA]);
    expect((await suggest(term+'-under_score')).list.map(r=>r.id)).toEqual([wildcardB]);
    expect((await suggest(literalName)).list).toEqual([{id:literal,store_name:literalName}]);
    expect((await suggest(term+'-metadata-only')).list).toEqual([]);
    expect(await suggest(term.toUpperCase())).toEqual({keyword:term.toUpperCase(),list:expectedSuggestions});
    expect((await suggest(term+'-mixedCASE')).list).toEqual([{id:mixed,store_name:mixedName}]);
    for(const keyword of ['', '%','   ','nonmatching-'+key,term+'-vip',term+'-hidden',term+'-deleted',term+'-unverified',
      term+'-child',term+'-bad-shop',term+'-bad-supplier',term+'-missing-owner',term+'-bad-platform',term+'-bad-type']) {
      expect(await suggest(keyword)).toEqual({keyword,list:[]});
    }
    for(const q of ['keyword=a&keyword=b','keyword%5B%5D=a','keyword=a&keyword%5B0%5D=x','Keyword=a','keyword=%00','keyword=a%0A',
      'keyword=%7F','keyword='+encodeURIComponent('名'.repeat(256))]) {
      const invalid=await request<null>('search/keyword',new URLSearchParams(q));expect(invalid.status,q).toBe(400);expect(invalid.data).toBeNull();
    }

    const metric=(r:Seed,type:string)=>type==='2'?Number(r.star):type==='3'?r.collect:r.sales+r.ficti;
    const expectedRank=(type:string)=>all.slice().sort((a,b)=>metric(b,type)-metric(a,type)||b.sort-a.sort||b.id-a.id).slice(0,8).map(row=>row.id);
    const first=await recommend('1'),stars=await recommend('2'),collected=await recommend('3');
    expect(ids(first)).toEqual(expectedRank('1'));expect(ids(stars)).toEqual(expectedRank('2'));expect(ids(collected)).toEqual(expectedRank('3'));
    expect(ids(first)).not.toEqual(ids(collected));expect(ids(first)).not.toEqual(ids(stars));
    expect(ids(await recommend('unknown'))).toEqual(ids(first));
    expect(ids(await recommend('1','',new URLSearchParams({page:'8',limit:'1'})))).toEqual(ids(first));
    expect(ids(await recommend('1',normal))).toEqual(ids(first));
    expect(ids(await recommend('1',paid))).toContain(vip); // established signed legacy catalogue behavior
    expect(ids(await recommend('1','invalid-token'))).toEqual(ids(first));
    for(const row of [...first,...stars,...collected]) {
      expect(row.recommendation_target.version).toBe(1);expect(row.recommendation_target.product_id).toBe(row.id);
      expect(row.store_info).toBe('真实搜索预览说明');expect(typeof row.preview_image).toBe('string');
      expect([vip,hidden,deleted,unverified,child,badShop,badSupplier,missingOwner,badPlatform,badProductType]).not.toContain(row.id);
    }
    const activeCard=first.find(row=>row.id===seeded[0])!,expiredCard=first.find(row=>row.id===seeded[1])!;
    expect(activeCard.recommendation_target).toEqual({version:1,product_id:seeded[0],kind:'bargain',id:active.id,ends_at:new Date(Date.parse(active.stop)+1).toISOString()});
    expect(activeCard.image).toBe(platformImage);
    expect(activeCard.preview_image).toMatch(new RegExp('^'+platformImage+'\\?expires=\\d+&signature=[A-Za-z0-9_-]+$'));
    expect(expiredCard.recommendation_target).toEqual({version:1,product_id:seeded[1],kind:'product',id:seeded[1],ends_at:null});
    expect(first.find(row=>row.id===seeded[2])!.recommendation_target).toEqual({version:1,product_id:seeded[2],kind:'presale',id:seeded[2],ends_at:null});
    const foreignCard=first.find(row=>row.id===seeded[3])!;
    expect(foreignCard.image).toBe(foreignImage);expect(foreignCard.preview_image).toBe('');
    expect(await snapshot()).toEqual(before);
    expect(outbound).not.toHaveBeenCalled();expect(clearToken).not.toHaveBeenCalled();
  } finally {
    if(bargains.length)await db`DELETE FROM public.store_bargain WHERE id=ANY(${db.array(bargains)}::int[])`;
    if(products.length)await db`DELETE FROM public.store_product WHERE id=ANY(${db.array(products)}::int[])`;
    if(assets.length)await db`DELETE FROM public.system_attachment WHERE att_id=ANY(${db.array(assets)}::int[])`;
    if(stores.length)await db`DELETE FROM public.system_store WHERE id=ANY(${db.array(stores)}::int[])`;
    if(suppliers.length)await db`DELETE FROM public.system_supplier WHERE id=ANY(${db.array(suppliers)}::int[])`;
    if(users.length)await db`DELETE FROM public."user" WHERE uid=ANY(${db.array(users)}::int[])`;
    outbound.mockRestore();clearToken.mockRestore();
  }
});
