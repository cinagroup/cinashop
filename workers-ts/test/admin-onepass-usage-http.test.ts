import { build } from 'esbuild';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession:session }));
const path = '/adminapi/serve/record', root = 'https://sms.crmeb.net/api/v2/';
const grant = 'serve_records.view', base = 'express.manage,waybill.manage', full = base+','+grant;
const roles = [full,full+',order.view',base,grant,base+',5783',base+',serve_templates.view,serve_carriers.view',
  'express.manage,'+grant, 'waybill.manage,'+grant];
const number = 'TEST-1234567', date = '2026-11-15 17:40:13', secrets = /synthetic|TEST-123|private|138000|access_token|to_name|siid/iu;
const record = { code:'SAMPLE',add_time:date,_resultcode:'成功',from_name:'private',to_name:'13800000000',
  content:{ content:[{status:'private'}] },siid:'private',order_id:'private' };
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
let replacement: (() => Response) | undefined;
let hook: ((method: string) => Promise<unknown>) | undefined;

beforeAll(async () => {
  vi.spyOn(globalThis,'fetch').mockImplementation(async (url,init) => {
    const target = new URL(String(url));
    await hook?.(init?.method ?? '');
    if (target.pathname.endsWith('/user/login')) return Response.json({status:200,data:{access_token:'synthetic-bearer'}});
    if (replacement) return replacement();
    const id = target.pathname.endsWith('/expr/record') ? { number } : { num:number };
    return Response.json({status:200,data:{count:1,list:[{...record,...id}]}});
  });
  f = await adminLegacyHttp([], roles, crypto.randomUUID(), {syntheticWaybill:true});
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({divisionId:1}).where(eq(systemAdmin.id,8101));
  await f.db.insert(systemMenus).values({id:5783,type:1,authType:2,access:1,methods:'GET',apiUrl:'serve/record',uniqueAuth:grant});
},30000);
beforeEach(async () => {
  replacement = undefined;
  hook = undefined;
  vi.mocked(fetch).mockClear();
  await f.db.update(systemRole).set({rules:full}).where(eq(systemRole.id,8100));
});
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

async function read(query: string, role:string|null=full, headers?:Record<string,string>) {
  const reply = await f.request(path+query,role,'GET',undefined,headers);
  expect(reply.headers.get('cache-control')).toContain('private, no-store');
  const body = await reply.json<{status:number;data:unknown}>();
  expect(JSON.stringify(body)).not.toMatch(secrets);
  return body;
}

it('requires a platform operator with explicit usage, express and waybill grants', async () => {
  expect(requiredAdminPermission('GET',path)).toBe(grant);
  expect(requiredAdminPermission('POST',path)).toBeNull();
  for (const role of [null,'customer',...roles.slice(1)]) {
    expect((await read('?type=2',role)).status,String(role)).not.toBe(200);
  }
  for (const name of ['X-Store-Id','X-Supplier-Id','X-Admin-Id','Sec-Fetch-Site','X-Http-Method-Override','Purpose'])
    expect((await read('?type=2',full,{[name]:'other'})).status).toBe(400);
  expect((await f.request(path+'?type=2',full,'HEAD')).status).toBe(405);
  expect(fetch).not.toHaveBeenCalled();
});

it('rejects malformed queries and caller-selected applications before provider authentication', async () => {
  for (const q of ['', 'type=1','type=2&type=3','type=2&appid=1','type=2&num='+number,'type=3','type=3&num=TEST%2F1',
    'type=2&limit=101','type=2&page=01','type=2&page=502','type=2&created_at=2026-02-29+00:00:00|2026-03-01+00:00:00',
    'type=2&created_at=2026-03-01+00:00:00|2026-02-28+00:00:00'])
    expect((await read('?'+q)).status,q).toBe(400);
  const saved = f.env.CRMEB_ONEPASS_SECRET_KEY;
  try {
    delete f.env.CRMEB_ONEPASS_SECRET_KEY;
    expect((await read('?type=2')).status).toBe(503);
  } finally { f.env.CRMEB_ONEPASS_SECRET_KEY = saved; }
  expect(fetch).not.toHaveBeenCalled();
});

it.each([2,3])('reads only usage records for service %i with bounded, redacted output',async type => {
  const range = date+'|'+date;
  const q = new URLSearchParams({type:String(type),page:'1',limit:'1',created_at:range});
  if (type===3) q.set('num',number);
  expect(await read('?'+q)).toEqual({status:200,msg:'ok',data:{type,page:1,limit:1,count:1,
    list:[{code:'SAMPLE',number_tail:'4567',add_time:date,status:'成功'}]}});
  const calls = vi.mocked(fetch).mock.calls;
  expect(calls).toHaveLength(2);
  expect(calls[0][0]).toBe(root+'user/login');
  expect(calls[0][1]).toMatchObject({method:'POST',redirect:'manual'});
  const form = calls[0][1]?.body as FormData;
  expect(form.get('access_key')).toBe(f.env.CRMEB_ONEPASS_ACCESS_KEY);
  expect(form.get('secret_key')).toBe(f.env.CRMEB_ONEPASS_SECRET_KEY);
  q.delete('type');
  expect(calls[1][0]).toBe(root+(type===2?'expr_dump':'expr')+'/record?'+q);
  expect(calls[1][1]).toMatchObject({method:'GET',redirect:'manual',headers:{Authorization:'Bearer-synthetic-bearer'}});
  expect(calls[1][1]?.body).toBeUndefined();
});

it.each(['POST','GET'])('rechecks the database role after the %s leg',async method => {
  hook = async current => {
    if (method === current) await f.db.update(systemRole).set({rules:base}).where(eq(systemRole.id,8100));
  };
  expect((await read('?type=2')).status).not.toBe(200);
  expect(fetch).toHaveBeenCalledTimes(method==='POST'?1:2);
});

it('fails closed on wrong identities, untrusted content, pagination, redirects and transport errors',async () => {
  for (const item of [{...record,number:'OTHER1234'}, {...record,number,code:'synthetic-bearer'},
    {...record,number,code:'13800000000'}, {...record,number,code:'id-'+number.toLowerCase()},
    {...record,number,add_time:'2026-04-31 11:00:00'}, {...record,number,code:'<script>'}]) {
    replacement = () => Response.json({status:200,data:{count:1,list:[item]}});
    expect(await read('?type=3&num='+number)).toMatchObject({status:502,data:null});
  }
  for (const response of [
    () => Response.json({status:200,data:{count:20,list:[]}}),
    () => Response.json({status:400,msg:'private'}),
    () => new Response('{"status":400,"status":200,"data":{"count":0,"list":[]}}'),
    () => Response.redirect('https://other.invalid/'),
    () => new Response('x'.repeat(1048577)),
    () => { throw Error('private'); },
  ]) {
    replacement = response;
    expect(await read('?type=2')).toMatchObject({status:502,data:null});
  }
  replacement = () => Response.json({status:200,data:{count:1,list:[{...record,num:number,_resultcode:'private'}]}});
  expect(await read('?type=2')).toMatchObject({status:200,data:{list:[{status:'其他'}]}});
  replacement = () => Response.json({status:200,data:{count:0,list:[]}});
  expect(await read('?type=2')).toMatchObject({status:200,data:{count:0,list:[]}});
});

it('runs the Admin client through HTTP and discards replies after session replacement or cancellation',async () => {
  const bundle = await build({entryPoints:['../view/admin-ts/src/api/onePassUsage.ts'],bundle:true,
    external:['@/utils/request','@/utils/auth'],write:false,platform:'node',format:'cjs'});
  const module = {exports:{} as {getUsage(q:Record<string,unknown>,signal:AbortSignal):Promise<unknown>}};
  let token='one';
  new Function('module','require',bundle.outputFiles[0].text)(module,(name:string)=>{
    if(name==='@/utils/auth')return {getToken:()=>token};
    expect(name).toBe('@/utils/request');
    return {get:(url:string,opts:{params:Record<string,string>})=>{
      expect(url).toBe('/serve/record');
      return read('?'+new URLSearchParams(opts.params));
    },getData:async(pending:ReturnType<typeof read>)=>(await pending).data};
  });
  const control = new AbortController();
  const call = () => module.exports.getUsage({type:3,page:1,limit:20,num:number},control.signal);
  expect(await call()).toMatchObject({list:[{number_tail:'4567'}]});
  hook = async () => { token='two'; };
  await expect(call()).rejects.toThrow('无效');
  hook = async () => control.abort();
  await expect(call()).rejects.toThrow('无效');
});
