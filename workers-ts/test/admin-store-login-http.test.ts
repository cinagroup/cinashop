import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemStore, systemStoreStaff as staff, systemMenus, systemLog, user } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { createToken, md5 } from '@/utils/jwt';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session, redis } = vi.hoisted(()=>({session:vi.fn(),redis:vi.fn()}));
vi.mock('@/lib/di',async orig=>({...await orig<typeof import('@/lib/di')>(),
  createAdminDatabaseSession:session,createManagerDatabaseSession:session}));
vi.mock('@/utils/cache',async orig=>({...await orig<typeof import('@/utils/cache')>(),getRedis:redis}));
const path='/adminapi/store/store/login/', login='/api/store/manager/order/login';
const full='store.manage,store_login.manage', denied=['store.manage','store_login.manage','store.manage,92777',full+',order.view'];
const password='fixture-password', memberPwd='fixture-customer', values=new Map<string,string>();
const cache={
  set:vi.fn(async (key:string,value:string,opts:{nx:boolean;ex:number})=>{
    if(!opts.nx||opts.ex<=0||opts.ex>120||values.has(key))return null;
    values.set(key,value); return 'OK';
  }),
  getdel:vi.fn(async (key:string)=>{const value=values.get(key);values.delete(key);return value;}),
};
let f:Awaited<ReturnType<typeof adminLegacyHttp>>, pwd:string;
const tokens=new Map<number,string>();
beforeAll(async()=>{
  vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('No external service'));
  f=await adminLegacyHttp([systemStore,staff,systemLog,user],[full,...denied]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({divisionId:7}).where(eq(systemAdmin.id,8104));
  await f.db.insert(systemMenus).values({id:92777,apiUrl:'store/store/login/:id',methods:'GET',access:1,authType:2,uniqueAuth:'store_login.manage'});
  for(const uid of [77,78]){
    tokens.set(uid,(await createToken(uid,'api',md5(memberPwd),f.env.APP_KEY)).token);
    await f.db.insert(user).values({uid,account:'member'+uid,pwd:memberPwd,status:1});
  }
  pwd=await bcrypt.hash(password,10);
},30000);
beforeEach(async()=>{
  redis.mockReturnValue(cache); values.clear();cache.set.mockClear();cache.getdel.mockClear();
  await f.db.delete(systemLog);await f.db.delete(staff);await f.db.delete(systemStore);
  await f.db.insert(systemStore).values([{id:5,isStore:1,isShow:1,name:'store5'},{id:6,isStore:1,isShow:1,name:'store6'}]);
  await f.db.insert(staff).values({id:9,storeId:5,uid:77,level:0,isManager:1,isAdmin:1,
    verifyStatus:1,account:'fixture-master',pwd});
});
afterAll(async()=>{vi.restoreAllMocks();await f?.close();});

async function body(response:Response){
  expect(response.headers.get('cache-control')).toContain('private, no-store');
  const result=await response.json<{status:number;msg:string;data:{code:string;store_id:number;expires_at:number}}>();
  expect(JSON.stringify(result)).not.toMatch(/fixture-|member77|token|\$2[ab]|store5/u);
  return result;
}
async function issue(role:string|null=full,suffix='5',headers:Record<string,string>={}){
  return body(await f.request(path+suffix,role,'GET',undefined,{'X-Admin-Confirmed':'store-login:5',...headers}));
}
async function select(code:string,pass=password,uid=77){
  return body(await f.request(login,null,'POST',JSON.stringify({code,password:pass}),{Authorization:'Bearer '+tokens.get(uid)}));
}

it('requires explicit platform grants and deliberate same-origin GET',async()=>{
  expect(requiredAdminPermission('GET',path+'5')).toBe('store_login.manage');
  expect(requiredAdminPermission('POST',path+'5')).toBeNull();
  for(const role of [null,'customer',...denied])expect((await issue(role)).status).not.toBe(200);
  for(const key of ['Purpose','Sec-Fetch-Site','Origin','X-Admin-Confirmed','X-Store-Id','X-User-Id','X-Method-Override'])
    expect((await issue(full,'5',{[key]:'other'})).status,key).toBe(400);
  for(const suffix of ['5?id=5','05','6'])expect((await issue(full,suffix)).status).not.toBe(200);
  expect((await f.request(path+'5',full,'HEAD')).status).toBe(405);
  expect(cache.set).not.toHaveBeenCalled();
  expect(await f.db.select().from(systemLog)).toEqual([]);
});

it('opens only the selected primary after independent user and staff authentication, once',async()=>{
  const result=await issue();
  expect(result).toMatchObject({status:200,data:{store_id:5}});
  const {code}=result.data;
  expect(code).toMatch(/^5\.[\w-]{32}$/u);
  expect(JSON.stringify([...values])).not.toContain(code);
  const logs=await f.db.select().from(systemLog);
  expect(logs).toMatchObject([{adminId:8100,type:'store_login_entry'}]);
  expect(JSON.stringify(logs)).not.toContain(code);
  expect((await select(code,password,78)).status).toBe(409);
  expect((await select(code.slice(0,2)+'x'.repeat(32))).status).toBe(409);
  expect((await select(code)).data).toEqual({store_id:5,staff_id:9,actor_uid:77});
  expect((await select(code)).status).toBe(409);
  const next=(await issue()).data.code;
  expect((await select(next,'wrong')).status).toBe(409);
  expect((await select(next)).status).toBe(409);
  expect(values.size).toBe(0);
});

it('rejects extra selectors, duplicate JSON and an admin bearer at the manager endpoint',async()=>{
  const {code}=(await issue()).data;
  for(const text of [JSON.stringify({code,password,uid:77}),JSON.stringify({code,password,store_id:5}),
    `{"code":"${code}","code":"${code}","password":"x"}`, 'x'.repeat(1025)]){
    const response=await f.request(login,null,'POST',text,{Authorization:'Bearer '+tokens.get(77)});
    expect((await body(response)).status).not.toBe(200);
  }
  expect((await body(await f.request(login,full,'POST',JSON.stringify({code,password})))).status).not.toBe(200);
  expect(cache.getdel).not.toHaveBeenCalled();
});

it.each([{uid:0},{status:0},{isAdmin:0},{isManager:0},{isDel:1},{orderStatus:0},{verifyStatus:0},{level:1},{storeId:6},{pwd:'invalid'}])(
  'rejects changed or unbound store identity %o at both ends',async change=>{
    const {code}=(await issue()).data;
    await f.db.update(staff).set(change).where(eq(staff.id,9));
    expect((await select(code)).status).not.toBe(200);
    expect((await issue()).status).not.toBe(200);
  });

it('rejects duplicate primaries, ambiguous accounts and changed store versions',async()=>{
  const {code}=(await issue()).data;
  await f.db.update(systemStore).set({name:'another'}).where(eq(systemStore.id,5));
  expect((await select(code)).status).toBe(409);
  await f.db.insert(staff).values({id:10,storeId:5,uid:78,level:0,isAdmin:1,account:'another'});
  expect((await issue()).status).toBe(409);
  await f.db.update(staff).set({storeId:6,account:'Fixture-Master'}).where(eq(staff.id,10));
  expect((await issue()).status).toBe(409);
});

it('discards expired selections and changes during password verification',async()=>{
  const {code}=(await issue()).data;
  const clock=vi.spyOn(Date,'now').mockReturnValue(Date.now()+121000);
  try {expect((await select(code)).status).toBe(409);} finally {clock.mockRestore();}
  const next=(await issue()).data.code;
  const compare=vi.spyOn(bcrypt,'compare').mockImplementationOnce(async()=>{
    await f.db.update(systemStore).set({isShow:0}).where(eq(systemStore.id,5));return true;
  });
  try {expect((await select(next)).status).toBe(409);expect(compare).toHaveBeenCalledOnce();}
  finally {compare.mockRestore();}
});

it('fails closed without a cache, on transport failure or when the audit is changed',async()=>{
  redis.mockReturnValueOnce(null);
  expect((await issue()).status).toBe(503);
  cache.set.mockRejectedValueOnce(Error('fixture-error'));
  expect((await issue()).status).toBe(503);
  await f.exec(`CREATE FUNCTION reject_entry() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN NEW.action := 'changed'; RETURN NEW; END $$;
    CREATE TRIGGER reject_entry BEFORE INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION reject_entry()`);
  try { expect((await issue()).status).not.toBe(200); }
  finally {await f.exec('DROP TRIGGER reject_entry ON system_log; DROP FUNCTION reject_entry()');}
  expect(values.size).toBe(0);
});

it('rolls back audit-time staff changes and publishes no code',async()=>{
  await f.exec(`CREATE FUNCTION invalidate_store_entry() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN UPDATE system_store_staff SET status=0 WHERE id=9; RETURN NEW; END $$;
    CREATE TRIGGER invalidate_store_entry AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION invalidate_store_entry()`);
  try {
    expect((await issue()).status).toBe(409);
    expect(await f.db.select().from(systemLog)).toEqual([]);
    expect(await f.db.select({status:staff.status}).from(staff)).toEqual([{status:1}]);
    expect(cache.set).not.toHaveBeenCalled();
  } finally {await f.exec('DROP TRIGGER invalidate_store_entry ON system_log; DROP FUNCTION invalidate_store_entry()');}
});

it('does not accept a modified proof or a cache failure as store authentication',async()=>{
  const {code}=(await issue()).data;
  const [key]=values.keys();
  values.set(key,(Math.floor(Date.now()/1000)+90)+'.'+'a'.repeat(64));
  expect((await select(code)).status).toBe(409);
  const next=(await issue()).data.code;
  cache.getdel.mockRejectedValueOnce(Error('fixture-cache'));
  expect((await select(next)).status).toBe(503);
});
