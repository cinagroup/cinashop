import { build } from 'esbuild';
import { resolve } from 'node:path';
import { asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { memberCard, memberCardBatch, systemAdmin, systemLog, systemMenus, systemRole } from '@/models/schema';
import { createContainerFromDb } from '@/lib/di';
import { AdminPermissionService, assertDelegablePermissions, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));
const manage = 'paid_membership.manage', download = 'membership_card.export';
const both = manage + ',' + download, other = download + ',' + manage, menu = manage + ',9021';
const create = '/adminapi/user/member_batch/save/0', prefix = '/adminapi/export/memberCard/';
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('network forbidden'));
  f = await adminLegacyHttp([memberCard, memberCardBatch, systemLog], [both, other, manage, download, menu]);
  session.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values({ id:9021, apiUrl:prefix + ':id', authType:2, methods:'GET' });
}, 30000);
afterAll(async () => {
  expect(fetch).not.toHaveBeenCalled();
  vi.restoreAllMocks();
  await f?.close();
});
function input(total_num = 3) {
  return { delivery:'export', request_id:crypto.randomUUID(), title:'合成测试', total_num, use_day:30, status:0, sort:0, remark:'' };
}
type Receipt = { id:number; ticket:string; issued_count:number; expires_at:number };
async function issue(data=input()) {
  const res = await f.request(create, both, 'POST', JSON.stringify(data));
  expect(res.headers.get('cache-control')).toContain('no-store');
  const body = await res.json() as { status:number; data:Receipt };
  expect(body).toMatchObject({status:200,data:{issued_count:data.total_num,ticket:expect.any(String)}});
  expect(Object.keys(body.data).sort()).toEqual(['expires_at','id','issued_count','ticket']);
  return body.data;
}
function get({id,ticket}:Receipt, role:string|null=both, extra:Record<string,string>={}, path=prefix + id) {
  return f.request(path, role, 'GET', undefined,
    {'X-Admin-Confirmed':'export-member-card:' + id,'X-Member-Card-Ticket':ticket,...extra});
}
async function refused(response: Response | Promise<Response>) {
  const res = await response;
  const body = await res.json() as {status:number};
  expect(body.status).not.toBe(200);
  expect(body).toHaveProperty('data',null);
}
it('delivers exactly one complete set of actual credentials, never from an ordinary or historical batch', async () => {
  const data = input(257), receipt = await issue(data);
  await refused(f.request(create, both, 'POST', JSON.stringify(data)));
  const cards = await f.db.select().from(memberCard).where(eq(memberCard.cardBatchId,receipt.id)).orderBy(asc(memberCard.id));
  const responses = await Promise.all([get(receipt),get(receipt)]);
  for(const res of responses) expect(res.headers.get('cache-control')).toContain('no-store');
  const results = await Promise.all(responses.map(res=>res.json() as Promise<{status:number}>));
  expect(results.filter(row=>row.status===200)).toMatchObject([{data:{
    header:['卡号','卡密'],filekey:['card_number','card_password'],filename:'会员卡_'+receipt.id,
    export:cards.map(row=>({card_number:row.cardNumber,card_password:row.cardPassword})),
  }}]);
  expect(cards).toHaveLength(257);
  expect(cards.every(row=>/^[A-HJ-NP-Z2-9]{12}$/.test(row.cardPassword))).toBe(true);
  await refused(get(receipt));
  const logs = await f.db.select().from(systemLog);
  expect(logs.filter(row=>row.path.startsWith(prefix))).toHaveLength(1);
  expect(JSON.stringify(logs)).not.toContain(receipt.ticket.split('.')[1]);
  for(const row of cards) expect(JSON.stringify(logs)).not.toContain(row.cardPassword);
  const {delivery:_,...plain}=input();
  const original=await (await f.request(create,both,'POST',JSON.stringify(plain))).json() as {data:{id:number}};
  expect(original.data).toHaveProperty('cards');
  await refused(get({...receipt,id:original.data.id}));
});
it('rejects old numeric menus, missing grants, foreign sessions, prefetch, query, and tampered claims',async()=>{
  for (const role of [manage,download,menu,'customer',null])
    await refused(f.request(create,role,'POST',JSON.stringify(input())));
  const receipt=await issue(), second=await issue();
  for(const role of [manage,download,menu,'customer',other,null]) await refused(get(receipt,role));
  for(const [key,value] of [['Origin','https://outside.invalid'],['Sec-Purpose','prefetch'],['Range','bytes=0-1'],
    ['X-Admin-Confirmed',''],['X-Member-Card-Ticket',''],['X-Admin-Id','8100']]) await refused(get(receipt,both,{[key]:value}));
  await refused(get({...receipt,ticket:receipt.ticket.slice(0,-1)+(receipt.ticket.endsWith('0')?'1':'0')}));
  await refused(get({...receipt,id:second.id}));
  await refused(get(receipt,both,{},prefix + receipt.id + '?page=1'));
  await refused(get(receipt,both,{},prefix + '0' + receipt.id));
  expect((await f.request(prefix + receipt.id,both,'HEAD')).headers.get('cache-control')).toContain('no-store');
  expect(await (await get(receipt)).json()).toMatchObject({status:200});
});
it('refuses changed cards, batches, and an expired delivery even when the session is valid',async()=>{
  const a=await issue(), b=await issue(), expired=await issue();
  await f.db.update(memberCard).set({useUid:17,useTime:11}).where(eq(memberCard.cardBatchId,a.id));
  await f.db.update(memberCardBatch).set({title:'已变更'}).where(eq(memberCardBatch.id,b.id));
  await refused(get(a)); await refused(get(b));
  const clock=vi.spyOn(Date,'now').mockReturnValue(expired.expires_at*1000);
  try { await refused(get(expired)); } finally { clock.mockRestore(); }
});
it('rechecks authority and commits consumption only with the receipt',async()=>{
  const receipt=await issue();
  await f.db.update(systemAdmin).set({divisionId:1}).where(eq(systemAdmin.id,8100));
  try { await refused(get(receipt)); } finally { await f.db.update(systemAdmin).set({divisionId:0}).where(eq(systemAdmin.id,8100)); }
  await f.db.update(systemRole).set({rules:manage}).where(eq(systemRole.id,8100));
  try { await refused(get(receipt)); } finally { await f.db.update(systemRole).set({rules:both}).where(eq(systemRole.id,8100)); }
  await f.exec("ALTER TABLE system_log ADD CONSTRAINT no_delivery CHECK (action NOT LIKE 'export;%') NOT VALID");
  try { await refused(get(receipt)); } finally { await f.exec('ALTER TABLE system_log DROP CONSTRAINT no_delivery'); }
  expect(await (await get(receipt)).json()).toMatchObject({status:200});
});

it('runs the Admin client through both handlers and downloads only the complete matching CSV in the original session',async()=>{
  const root=resolve(import.meta.dirname,'../../view/admin-ts');
  const script=await build({absWorkingDir:root,stdin:{resolveDir:root,contents:`
    export {default as request} from './src/utils/request';
    export {createAdminSessionScope} from './src/utils/adminSessionScope';
    export {downloadNewBatch} from './src/api/membershipCardExport';
  `},platform:'browser',format:'esm',write:false,bundle:true,define:{'import.meta.env.DEV':'false'},alias:{'@':resolve(root,'src')}});
  const session=JSON.stringify({userInfo:{id:8100,level:1},menus:[],uniqueAuth:[manage,download]});
  const setItem=vi.fn(), click=vi.fn(), link={click,href:'',download:''};
  const site=Object.assign(new EventTarget(),{location:{pathname:'/member'}});
  const object=vi.spyOn(URL,'createObjectURL').mockReturnValue('blob:fixture');
  const revoke=vi.spyOn(URL,'revokeObjectURL').mockImplementation(()=>{});
  try {
    const api = await import('data:text/javascript;base64,'+Buffer.from(script.outputFiles[0].text).toString('base64'));
    vi.stubGlobal('window',site);
    vi.stubGlobal('localStorage',{getItem:(key:string)=>key==='admin_token'?'synthetic':session,setItem});
    vi.stubGlobal('document',{createElement:()=>link});
    const calls:string[]=[];
    let mode='ok';
    api.request.defaults.adapter=async (config:{url:string;method:string;data?:string;headers:Record<string,string>})=>{
      calls.push(config.url);
      const post=config.method==='post';
      const headers:Record<string,string>=post?{}:{'X-Admin-Confirmed':config.headers['X-Admin-Confirmed'],'X-Member-Card-Ticket':config.headers['X-Member-Card-Ticket']};
      const response=await f.request('/adminapi'+config.url,both,config.method.toUpperCase(),config.data,headers);
      const data=await response.json() as {data:{export:{card_password:string}[]}};
      if(post && mode==='changed') site.dispatchEvent(new Event('admin-session-changed'));
      if(!post && mode==='corrupt') data.data.export[0].card_password='=1+2';
      return {config,data,status:response.status,headers:{}};
    };
    async function run(){
      const scope=api.createAdminSessionScope();
      try { await api.downloadNewBatch(input(),scope); } finally { scope.dispose(); }
    }
    await run();
    expect(calls).toEqual(['/user/member_batch/save/0',expect.stringMatching(/^\/export\/memberCard\/[1-9]\d*$/)]);
    const id=Number(calls[1].split('/').at(-1));
    const actual=await f.db.select().from(memberCard).where(eq(memberCard.cardBatchId,id)).orderBy(asc(memberCard.id));
    expect(link.download).toBe('会员卡_'+id+'.csv');
    expect(await (object.mock.calls[0][0] as Blob).text()).toBe(['card_number,card_password',
      ...actual.map(row=>row.cardNumber+','+row.cardPassword)].join('\r\n'));
    expect(revoke).toHaveBeenCalledWith(link.href);
    mode='changed'; await expect(run()).rejects.toThrow();
    expect(calls).toHaveLength(3);
    mode='corrupt'; await expect(run()).rejects.toThrow('卡密内容无效');
    expect(click).toHaveBeenCalledTimes(1);
    expect(setItem).not.toHaveBeenCalled();
  } finally {object.mockRestore();revoke.mockRestore();vi.unstubAllGlobals();}
});

it('rolls back batches when a trigger suppresses the initial export receipt',async()=>{
  const before=await f.db.select().from(memberCardBatch).orderBy(asc(memberCardBatch.id));
  await f.exec(`CREATE FUNCTION suppress_delivery() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF NEW.action LIKE 'batch_export;%' THEN RETURN NULL; END IF; RETURN NEW; END $$;
    CREATE TRIGGER missing_receipt BEFORE INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION suppress_delivery();`);
  try {
    await refused(f.request(create,both,'POST',JSON.stringify(input())));
    expect(await f.db.select().from(memberCardBatch).orderBy(asc(memberCardBatch.id))).toEqual(before);
  } finally { await f.exec('DROP TRIGGER missing_receipt ON system_log; DROP FUNCTION suppress_delivery();'); }
});

it('requires an explicit nondelegable-by-default export grant and exact GET', async()=>{
  const service=new AdminPermissionService(createContainerFromDb(f.db));
  expect(service.permissionTree().filter(group=>group.children.some(item=>item.key===download)).map(group=>group.key))
    .toEqual(['paid_membership']);
  expect(await service.resolveRulePermissionKeys('9021')).not.toContain(download);
  expect(await service.resolveRulePermissionKeys(manage)).not.toContain(download);
  expect(()=>assertDelegablePermissions(new Set([manage]),[download])).toThrow();
  expect(()=>assertDelegablePermissions(new Set([download]),[download])).not.toThrow();
  for(const id of [':id','1','2147483647']){
    expect(requiredAdminPermission('GET',prefix+id)).toBe(download);
    for(const verb of ['HEAD','POST','PUT','DELETE','PATCH'])
      expect(requiredAdminPermission(verb,prefix+id)).toBeNull();
  }
  for(const id of ['0','01','-1','2147483648','1/2','%31'])
    expect(requiredAdminPermission('GET',prefix+id)).not.toBe(download);
});
