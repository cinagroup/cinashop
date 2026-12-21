import { build } from 'esbuild';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { expressCompany, systemAdmin, systemConfig, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const all = '/adminapi/serve/export_all', temp = '/adminapi/serve/export_temp';
const common = 'express.manage,waybill.manage', carriers = 'serve_carriers.view', templates = 'serve_templates.view';
const both = [common, carriers, templates].join(','), division = both + ',order.view', numeric = common + ',5781,5782';
const company = { name: '合成快递', code: 'DEMO_1' };
const template = { temp_id: 'T-1', title: '合成面单', pic: 'https://example.test/t.jpg' };
const upstream = { ...company, partner_id: 0, partner_key: 1, net: 0, check_man: 0, partner_name: 0, is_code: 1 };
const root = 'https://sms.crmeb.net/api/v2/';
const paths = [[all, carriers, ''], [temp, templates, '?com=DEMO_1']] as const;
let fixture: Awaited<ReturnType<typeof adminLegacyHttp>>;
let change: (() => Promise<unknown>) | undefined;
let reply: (() => Response) | undefined;
beforeAll(async () => {
  vi.spyOn(globalThis,'fetch').mockImplementation(async (url, init) => {
    if (String(url) === root + 'user/login') return Response.json({ status: 200, data: { access_token: 'synthetic' } });
    const companies = String(url) === root + 'expr/express';
    if (!companies && String(url) !== root + 'expr_dump/temp?com=DEMO_1') throw Error('unexpected remote request');
    expect(init?.method).toBe('GET');
    expect(init?.redirect).toBe('manual');
    await change?.();
    return reply ? reply() : Response.json({ status: 200, data: { data: [{ ...(companies ? upstream : template),
      secret: 'private' }], private: 'private' } });
  });
  fixture = await adminLegacyHttp([systemConfig, expressCompany], [both,division,numeric,common,carriers,templates,
    ...[carriers,templates].flatMap(key => [common+','+key, 'express.manage,'+key, 'waybill.manage,'+key])],
    crypto.randomUUID(), { syntheticWaybill:true });
  session.mockReturnValue(fixture.session);
  const { db } = fixture;
  await db.update(systemAdmin).set({ divisionId:1 }).where(eq(systemAdmin.id,8101));
  await db.insert(systemMenus).values(paths.map(([url,key],i)=>({id:5781+i,type:1,authType:2,access:1,
    methods:'GET',apiUrl:url.slice('/adminapi/'.length),uniqueAuth:key})));
  await db.insert(systemConfig).values([
    { id:1, menuName:'config_export_siid', value:'""' },
    { id:2, menuName:'config_export_siid', value:'"STORE0000001"',isStore:1 },
    { id:3, menuName:'config_export_open', value:'0' },
  ]);
},30000);
beforeEach(async () => {
  change=undefined; reply=undefined;
  vi.mocked(fetch).mockClear();
  await fixture.db.update(systemRole).set({rules:both}).where(eq(systemRole.id,8100));
  await fixture.db.update(systemConfig).set({value:'""'}).where(eq(systemConfig.id,1));
});
afterAll(async () => { vi.restoreAllMocks(); await fixture?.close(); });

async function read(url:string, role:string|null=both, headers?:Record<string,string>) {
  const response=await fixture.request(url,role,'GET',undefined,headers);
  expect(response.headers.get('cache-control')).toContain('private, no-store');
  const body=await response.json<{status:number;msg:string;data:unknown}>();
  expect(JSON.stringify(body)).not.toMatch(/private|synthetic|PRINTER|STORE000/);
  return body;
}

for (const [path,key,suffix] of paths) {
  it('isolates the exact grant for '+path+' from numeric menus, tenants and adjacent operations',async()=>{
    expect(requiredAdminPermission('GET',path)).toBe(key);
    expect(requiredAdminPermission('POST',path)).toBeNull();
    const url=path+suffix;
    for(const role of [null,'customer',numeric,division,common,key,'waybill.manage,'+key,'express.manage,'+key,
      common+','+(key===templates?carriers:templates)]) {
      const result=await read(url,role);
      expect(result.status,role??'anonymous').not.toBe(200);
      expect(result.data).toBeNull();
    }
    for(const header of ['X-Store-Id','X-Supplier-Id','X-Admin-Id','X-HTTP-Method-Override','Purpose','Sec-Fetch-Site'])
      expect(await read(url,both,{[header]:'other'})).toMatchObject({status:400,data:null});
    expect((await fixture.request(url,both,'HEAD')).status).toBe(405);
    expect(fetch).not.toHaveBeenCalled();
  });
  it('reads '+path+' before a local sync and does not open, issue or persist anything',async()=>{
    const snapshot=await fixture.db.select().from(systemConfig).orderBy(systemConfig.id);
    expect(await read(path+suffix,common+','+key)).toEqual({status:200,msg:'ok',data:{data:[path===all?company:template]}});
    const calls=vi.mocked(fetch).mock.calls.filter(([url])=>String(url)!==root+'user/login');
    expect(calls.map(([url])=>String(url))).toEqual([root+(path===all?'expr/express':'expr_dump/temp?com=DEMO_1')]);
    expect(JSON.stringify(calls)).not.toContain('STORE000');
    if(path===temp)expect(new Headers(calls[0][1]?.headers).get('version')).toBe('v1.1');
    expect(await fixture.db.select().from(expressCompany)).toEqual([]);
    expect(await fixture.db.select().from(systemConfig).orderBy(systemConfig.id)).toEqual(snapshot);
  });
  it('rechecks live access after the network call for '+path,async()=>{
    change=()=>fixture.db.update(systemRole).set({rules:common}).where(eq(systemRole.id,8100));
    expect(await read(path+suffix)).toMatchObject({status:ApiErrorCode.ERR_AUTH,data:null});
    expect(fetch).toHaveBeenCalled();
  });
  it('rejects incomplete, repeated and unsafe data without leaking provider errors on '+path,async()=>{
    const row=path===all?upstream:template;
    for(const data of [[row,row], [path===all?{...upstream,name:'<unsafe>'}:{...template,pic:'https://example.test/a?token=private'}],
      [{ secret:'private' }]]) {
      reply=()=>Response.json({status:200,data:{data}});
      expect(await read(path+suffix)).toMatchObject({status:502,data:null});
    }
    reply=()=>{ throw Error('private'); };
    expect(await read(path+suffix)).toMatchObject({status:502,data:null});
    reply=()=>Response.json({status:200,data:{data:[]}});
    expect(await read(path+suffix)).toMatchObject({status:200,data:{data:[]}});
  });
}

it('rejects query pollution and refuses invalid printer settings before provider access',async()=>{
  for(const url of [all+'?type=1',all+'?supplier_id=2',temp,temp+'?com=',temp+'?com=a&com=b',temp+'?com=A&uid=7',
    temp+'?com=%2F',temp+'?com=%FF',temp+'?com='+'x'.repeat(51)])
    expect(await read(url)).toMatchObject({status:400,data:null});
  await fixture.db.update(systemConfig).set({value:'"bad"'}).where(eq(systemConfig.id,1));
  expect(await read(temp+'?com=DEMO_1')).toMatchObject({status:503,data:null});
  expect(fetch).not.toHaveBeenCalled();
});

it('protects the printer identifier and detects a concurrent setting replacement',async()=>{
  await fixture.db.update(systemConfig).set({value:'"PRINTER0001"'}).where(eq(systemConfig.id,1));
  change=()=>fixture.db.update(systemConfig).set({value:'"PRINTER0002"'}).where(eq(systemConfig.id,1));
  expect(await read(temp+'?com=DEMO_1')).toMatchObject({status:409,data:null});
  const call=vi.mocked(fetch).mock.calls.find(([url])=>String(url).includes('expr_dump/temp'));
  expect(call).toBeDefined();
  expect(new Headers(call![1]?.headers).has('version')).toBe(false);
  expect(JSON.stringify(call)).not.toContain('PRINTER');
});

it('fails closed on absent credentials even with a cached provider session',async()=>{
  const saved=fixture.env.CRMEB_ONEPASS_SECRET_KEY;
  try {
    fixture.env.CRMEB_ONEPASS_SECRET_KEY='';
    for(const [path,,suffix] of paths) expect(await read(path+suffix)).toMatchObject({status:503,data:null});
    expect(fetch).not.toHaveBeenCalled();
  } finally { fixture.env.CRMEB_ONEPASS_SECRET_KEY=saved; }
});

it('executes both Admin client calls and refuses late and duplicate results',async()=>{
  const bundle=await build({entryPoints:['../view/admin-ts/src/api/serveExpress.ts'],bundle:true,
    external:['@/utils/request','@/utils/auth'],write:false,platform:'node',format:'cjs'});
  const module={exports:{} as {serviceCarriers():Promise<unknown>;serviceTemplates(com:string):Promise<unknown>}};
  let token='one',corrupt=false;
  new Function('module','require',bundle.outputFiles[0].text)(module,(name:string)=>{
    if(name==='@/utils/auth')return {getToken:()=>token};
    expect(name).toBe('@/utils/request');
    return {get:(path:string,opts:{params?:{com:string}})=>read('/adminapi'+path+(opts.params?'?'+new URLSearchParams(opts.params):'')),
      getData:async(pending:ReturnType<typeof read>)=>{
        const result=await pending;
        expect(result.status).toBe(200);
        return corrupt?{data:[template,template]}:result.data;
      }};
  });
  expect(await module.exports.serviceCarriers()).toEqual([company]);
  expect(await module.exports.serviceTemplates(company.code)).toEqual([template]);
  await expect(module.exports.serviceTemplates('a/b')).rejects.toThrow('编号无效');
  corrupt=true;
  await expect(module.exports.serviceTemplates(company.code)).rejects.toThrow('响应无效');
  corrupt=false; change=async()=>{token='two';};
  await expect(module.exports.serviceCarriers()).rejects.toThrow('查询已失效');
});
