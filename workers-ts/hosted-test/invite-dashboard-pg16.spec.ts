import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { afterAll,beforeAll,expect,it,vi } from 'vitest';
import type { AppVariables,Env } from '../src/env';
import { errorHandler } from '../src/middleware/error';
import { v2Routes } from '../src/routes/v2';
import { createToken,md5 } from '../src/utils/jwt';
import * as tokenCache from '../src/utils/cache';
import { openHostedQrDatabase } from './qr-pg16-database';

let container:Awaited<ReturnType<typeof openHostedQrDatabase>>;
beforeAll(async()=>{container=await openHostedQrDatabase();});
afterAll(async()=>{vi.restoreAllMocks();await container?.db.$client.end({timeout:5});});

type Row={uid:number;nickname:string;avatar:string;spread_time:string};
type Dashboard={version:1;owner_uid:number;tab:0|1;page:number;limit:number;price:string;agreement:string;list:Row[];count:number};
type LegacyInfo={price:string;agreement:string;list:Array<{nickname:string;price:string}>};

it('serves the actual signed personal invitation outcome dashboard, exact income and paging with no global carousel or writes',async()=>{
  const db=container.db.$client,key=randomUUID(),env={APP_KEY:key} as Env,stamp=1704067200;
  const outbound=vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('No provider I/O for invitation dashboard'));
  const clearToken=vi.spyOn(tokenCache,'clearToken');
  const users:number[]=[],brokerage:number[]=[],assets:number[]=[],agreements:number[]=[];
  const app=new Hono<{Bindings:Env;Variables:AppVariables}>();
  app.use('*',async(c,next)=>{c.set('container',container);await next()});
  app.onError(errorHandler);app.route('/api/v2',v2Routes);
  async function member(name:string,owner=0,paid=0,extra:{status?:number;isDel?:number;deleteTime?:string|null;spreadTime?:number}={}){
    const [row]=await db`INSERT INTO public."user"(account,pwd,nickname,avatar,phone,real_name,status,is_del,delete_time,
      spread_uid,spread_time,pay_count,brokerage_price,now_money)
      VALUES (${key.slice(0,20)+'-'+users.length},'synthetic-invite-pwd',${name},'', '13800000000','private-name',
        ${extra.status??1},${extra.isDel??0},${extra.deleteTime??null},${owner},${extra.spreadTime??stamp},${paid},321.09,987.65)
      RETURNING uid,pwd`;
    const uid=row.uid as number;users.push(uid);return {uid,pwd:String(row.pwd),token:(await createToken(uid,'api',md5(row.pwd),key)).token};
  }
  async function credit(uid:number,amount:string,pm:number,type:string,status=1){
    const [row]=await db`INSERT INTO public.user_brokerage(uid,number,pm,type,status)
      VALUES (${uid},${amount},${pm},${type},${status}) RETURNING id`;
    brokerage.push(row.id as number);
  }
  async function image(uid:number){
    const [row]=await db`INSERT INTO public.system_attachment(type,relation_id,module_type,file_type,image_type,name,att_type)
      VALUES (3,${uid},3,1,8,${'attachments/user/'+uid+'/'+key+'.png'},'image/png') RETURNING att_id`;
    const id=row.att_id as number;assets.push(id);const ref='/api/assets/'+id;
    await db`UPDATE public.system_attachment SET att_dir=${ref} WHERE att_id=${id}`;return ref;
  }
  async function rule(type:number,content:string){
    const [row]=await db`INSERT INTO public.agreement(type,title,content,sort,status)
      VALUES (${type},'synthetic rule',${content},1000,0) RETURNING id`;
    agreements.push(row.id as number);
  }
  async function request<T>(path:string,token='',headers?:Record<string,string>,privateView=true){
    const response=await app.request('/api/v2/'+path,{headers:headers??(token?{Authorization:'Bearer '+token}:{})},env);
    expect(response.status,path).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    if(privateView){
      expect(response.headers.get('pragma')).toBe('no-cache');
      expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    }
    return response.json<{status:number;msg:string;data:T}>();
  }
  const query=(tab=0,page=1,limit=5)=>'agent/invite_dashboard?'+new URLSearchParams({tab:String(tab),page:String(page),limit:String(limit)});
  async function get(token:string,tab=0,page=1,limit=5,headers?:Record<string,string>){
    const body=await request<Dashboard>(query(tab,page,limit),token,headers);
    expect(body.status,JSON.stringify(body)).toBe(200);return body.data;
  }
  async function reject(path:string,token='',headers?:Record<string,string>,auth=true){
    const body=await request<null>(path,token,headers);expect(auth?[410000,410001,410002]:[400]).toContain(body.status);expect(body.data).toBeNull();
  }
  try{
    const a=await member('owner-A'),b=await member('GLOBAL-PRIVATE-NICKNAME');
    const children:Array<Awaited<ReturnType<typeof member>>>=[];
    for(let i=0;i<7;i++)children.push(await member('A-direct-'+i,a.uid,i%2,{spreadTime:i===0?0:stamp}));
    const blocked=await member('A-blocked',a.uid,1,{status:0});
    const deleted=await member('A-deleted',a.uid,1,{isDel:1});
    const deleteTime=await member('A-delete-time',a.uid,1,{deleteTime:'2026-01-01T00:00:00Z'});
    const indirect=await member('A-indirect',children[0]!.uid,1);
    const bChild=await member('B-private-referral',b.uid,1);
    // Historical self-referential corruption must never count as a direct friend.
    await db`UPDATE public."user" SET spread_uid=${a.uid} WHERE uid=${a.uid}`;
    const ownAvatar=await image(children[6]!.uid),foreignAvatar=await image(bChild.uid);
    await db`UPDATE public."user" SET avatar=${ownAvatar} WHERE uid=${children[6]!.uid}`;
    await db`UPDATE public."user" SET avatar=${foreignAvatar} WHERE uid=${children[5]!.uid}`;
    await db`UPDATE public."user" SET avatar='javascript:unsafe' WHERE uid=${children[4]!.uid}`;
    await db`UPDATE public."user" SET avatar='/static/synthetic-avatar.png' WHERE uid=${children[3]!.uid}`;
    await db`UPDATE public."user" SET avatar=${foreignAvatar} WHERE uid=${bChild.uid}`;
    await credit(a.uid,'0.10',1,'one_brokerage');
    await credit(a.uid,'0.20',1,'two_brokerage',0); // frozen historical credit, not withdrawable
    await credit(a.uid,'10.01',1,'one_brokerage');
    await credit(a.uid,'500.00',1,'refund');
    await credit(a.uid,'600.00',1,'extract_fail');
    await credit(a.uid,'700.00',0,'extract');
    await credit(a.uid,'-2.00',1,'one_brokerage'); // malformed historical negative credit: excluded in new view only
    await credit(b.uid,'777.77',1,'one_brokerage');
    await rule(1,'<p>MEMBER RULE NOT FOR INVITE</p>');
    await rule(2,'<p onclick="bad()">真实邀请规则</p><ul><li>邀请后可查看成果</li></ul><a href="https://example.invalid/private">规则链接文字</a><img src="'+foreignAvatar+'"><script>bad()</script>');

    const snapshot=async()=>({
      users:await db`SELECT row_to_json(u) AS row FROM public."user" u WHERE uid=ANY(${db.array(users)}::int[]) ORDER BY uid`,
      income:await db`SELECT row_to_json(b) AS row FROM public.user_brokerage b WHERE id=ANY(${db.array(brokerage)}::int[]) ORDER BY id`,
      assets:await db`SELECT row_to_json(a) AS row FROM public.system_attachment a WHERE att_id=ANY(${db.array(assets)}::int[]) ORDER BY att_id`,
      rules:await db`SELECT row_to_json(a) AS row FROM public.agreement a WHERE id=ANY(${db.array(agreements)}::int[]) ORDER BY id`,
      orders:await db`SELECT count(*)::int AS count FROM public.store_order`,
      wallets:await db`SELECT count(*)::int AS count FROM public.store_coupon_user`,
      grants:await db`SELECT count(*)::int AS count FROM public.store_coupon_issue_user`,
    });
    const before=await snapshot();
    const ids=(rows:Row[])=>rows.map(row=>row.uid);
    const order=children.map(row=>row.uid).reverse();
    const first=await get(a.token);
    expect(Object.keys(first).sort()).toEqual(['agreement','count','limit','list','owner_uid','page','price','tab','version']);
    expect(first).toMatchObject({version:1,owner_uid:a.uid,tab:0,page:1,limit:5,price:'10.31',count:7});
    expect(ids(first.list)).toEqual(order.slice(0,5));
    for(const row of first.list)expect(Object.keys(row).sort()).toEqual(['avatar','nickname','spread_time','uid']);
    expect(first.list[0]).toMatchObject({uid:children[6]!.uid,nickname:'A-direct-6',spread_time:'2024.01.01 08:00'});
    expect(first.list[0]!.avatar).toMatch(new RegExp('^'+ownAvatar+'\\?expires=\\d+&signature=[A-Za-z0-9_-]+$'));
    expect(first.list[1]!.avatar).toBe('');expect(first.list[2]!.avatar).toBe('');
    expect(first.list[3]!.avatar).toBe('/static/synthetic-avatar.png');
    expect(first.agreement).toContain('<p>真实邀请规则</p>');expect(first.agreement).toContain('<a>规则链接文字</a>');
    expect(first.agreement).not.toMatch(/MEMBER RULE|onclick|href=|src=|<img|<script|bad\(\)/iu);
    expect(JSON.stringify(first)).not.toMatch(/GLOBAL-PRIVATE-NICKNAME|777\.77|B-private-referral|private-name|13800000000|321\.09|987\.65/);
    const second=await get(a.token,0,2);
    expect(second).toMatchObject({owner_uid:a.uid,tab:0,page:2,count:7,price:'10.31',agreement:first.agreement});
    expect(ids(second.list)).toEqual(order.slice(5));expect(second.list[1]!.spread_time).toBe('');
    expect(await get(a.token,0,3)).toMatchObject({owner_uid:a.uid,page:3,count:7,list:[]});
    expect(ids((await get(a.token,1)).list)).toEqual([children[5]!.uid,children[3]!.uid,children[1]!.uid]);
    expect((await get(a.token,1)).count).toBe(3);
    const other=await get(b.token);
    expect(other).toMatchObject({owner_uid:b.uid,price:'777.77',count:1});
    expect(ids(other.list)).toEqual([bChild.uid]);expect(JSON.stringify(other)).not.toContain('A-direct');
    expect(other.list[0]!.avatar).toMatch(new RegExp('^'+foreignAvatar+'\\?expires=\\d+&signature=[A-Za-z0-9_-]+$'));
    expect([blocked.uid,deleted.uid,deleteTime.uid,indirect.uid,a.uid,b.uid,bChild.uid].some(id=>ids([...first.list,...second.list]).includes(id))).toBe(false);
    expect(ids((await get(a.token,0,1,5,{'Authori-zation':'Bearer '+a.token})).list)).toEqual(ids(first.list));

    for(const raw of ['','tab=0&page=1','tab=0&page=1&limit=5&uid='+b.uid,'tab=0&page=1&limit=5&owner_uid='+b.uid,
      'tab=0&tab=1&page=1&limit=5','tab=0&page=1&page=2&limit=5','tab=0&page=1&limit=5&limit=5','tab=2&page=1&limit=5',
      'tab=01&page=1&limit=5','tab=0&page=01&limit=5','tab=0&page=1001&limit=5','tab=0&page=1&limit=21','tab=0&page=1&limit=5%0A']) {
      await reject('agent/invite_dashboard?'+raw,a.token,undefined,false);
    }
    await reject(query());await reject(query(),'invalid-token');
    await reject(query(),'',{'Authori-zation':''});
    await reject(query(),'',{'Authorization':'Bearer '+a.token,'Authori-zation':'Bearer '+b.token});
    const stale=(await createToken(a.uid,'api',md5('synthetic old password'),key)).token;
    const expired=(await createToken(a.uid,'api',md5(a.pwd),key,'cinashop',Math.floor(Date.now()/1000)-8*86400)).token;
    await reject(query(),stale);await reject(query(),expired);

    // Old compatibility endpoints retain their original wire and data semantics.
    const legacyList=await request<{list:Row[];count:number}>('agent/agent_user_list/1?page=1&limit=20',a.token,undefined,false);
    expect(legacyList.status).toBe(200);
    expect(ids(legacyList.data.list)).toContain(blocked.uid); // legacy view did not add active-status filter
    expect(ids(legacyList.data.list)).not.toContain(bChild.uid);
    const legacyInfo=await request<LegacyInfo>('agent/agent_info',a.token,undefined,false);
    expect(legacyInfo.status).toBe(200);expect(legacyInfo.data.price).toBe('8.31'); // unchanged malformed negative legacy sum
    expect(legacyInfo.data.list).toContainEqual({nickname:'GLOBAL-PRIVATE-NICKNAME',price:'777.77'});
    expect(legacyInfo.data.agreement).not.toMatch(/onclick|<script/iu);
    expect(await snapshot()).toEqual(before);

    // Invalidate the synthetic owner specifically during the final real
    // middleware recheck. The earlier RR snapshot must not be published.
    const original=container.userDao.findForAuth.bind(container.userDao);
    let aCalls=0;
    const revoke=vi.spyOn(container.userDao,'findForAuth').mockImplementation(async(uid)=>{
      if(uid===a.uid&&++aCalls===3)await db`UPDATE public."user" SET pwd='synthetic-revoked-pwd' WHERE uid=${a.uid}`;
      return original(uid);
    });
    try{await reject(query(),a.token);expect(aCalls).toBe(3);}
    finally{revoke.mockRestore();await db`UPDATE public."user" SET pwd=${a.pwd} WHERE uid=${a.uid}`;}
    expect(await snapshot()).toEqual(before);
    expect(outbound).not.toHaveBeenCalled();expect(clearToken).not.toHaveBeenCalled();
  }finally{
    if(brokerage.length)await db`DELETE FROM public.user_brokerage WHERE id=ANY(${db.array(brokerage)}::int[])`;
    if(assets.length)await db`DELETE FROM public.system_attachment WHERE att_id=ANY(${db.array(assets)}::int[])`;
    if(users.length)await db`DELETE FROM public."user" WHERE uid=ANY(${db.array(users)}::int[])`;
    if(agreements.length)await db`DELETE FROM public.agreement WHERE id=ANY(${db.array(agreements)}::int[])`;
    outbound.mockRestore();clearToken.mockRestore();
  }
});
