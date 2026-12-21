import { build } from 'esbuild';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemRole, systemMenus, systemConfig, wechatReply, qrcode } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { OfficialAccountQrcodeService } from '@/services/wechat/OfficialAccountQrcodeService';
import { replyCodeOrigin } from '@/services/wechat/ReplyCodeOrigin';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const path = '/adminapi/app/wechat/code_reply/', view = 'wechat_content.view', manage = 'wechat_content.manage';
const divided = view + ',order.view', denied = [divided, 'wechat_qrcode.manage', 'wechat_menu.manage', '7219'];
const ticket = 'demo+test/1=';
const url = 'https://mp.weixin.qq.com/cgi-bin/showqrcode?ticket=demo%2Btest%2F1%3D';
const ready = { id: 11, thirdType: 'reply', thirdId: 1, type: 2, status: 1, ticket, url, qrcodeUrl: 'PRIVATE', scan: 234 };
const origins = new Map<string,string>();
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('unexpected external request'));
  f = await adminLegacyHttp([wechatReply, qrcode, systemConfig], [view, manage, ...denied]);
  await f.exec('CREATE UNIQUE INDEX qrcode_third_type_third_id_uq ON qrcode (third_type,third_id)');
  session.mockReturnValue(f.session);
  f.env.CONFIG_KV = {
    get: async (key:string) => origins.get(key) ?? null,
    put: async (key:string,value:string) => { origins.set(key,value); },
    delete: async (key:string) => { origins.delete(key); },
  } as unknown as typeof f.env.CONFIG_KV;
  await f.db.insert(systemConfig).values([
    {id:1,menuName:'wechat_appid',value:'"wx-example"'},
    {id:2,menuName:'wechat_appsecret',value:'"synthetic"'},
  ]);
  await f.db.update(systemAdmin).set({ divisionId: 2 }).where(eq(systemAdmin.id, 8102));
  await f.db.insert(systemMenus).values({ id: 7219, type: 1, authType: 2, access: 1, methods: 'GET', apiUrl: path + ':id' });
}, 30000);
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear();
  await f.db.update(systemRole).set({ rules: view }).where(eq(systemRole.id, 8100));
  origins.clear();
  const proof = replyCodeOrigin(f.env,'wx-example',1,ticket);
  origins.set(proof.key,proof.value);
  await f.db.delete(wechatReply);
  await f.db.delete(qrcode);
  await f.db.insert(wechatReply).values([1,2,3,4,5].map(id => ({
    id, data: 'PRIVATE', type: 'text', status: id === 3 ? 0 : 1, hide: id === 4 ? 1 : 0,
  })));
  await f.db.insert(qrcode).values([ready, { ...ready, id: 12, thirdType: 'wechatqrcode', thirdId: 2, ticket: 'channel' },
    { ...ready, id: 13, thirdId: 3, ticket: "disabled" }, { ...ready, id: 14, thirdId: 4, ticket: "hidden" },
    { ...ready, id: 15, thirdId: 5, status: 0, url: '', ticket: '' }]);
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });

async function read(id = '1', role: string | null = view, headers?: Record<string,string>) {
  const response = await f.request(path + id, role, 'GET', undefined, headers);
  expect(response.headers.get('cache-control')).toContain('no-store');
  const result = await response.json<{status:number;msg:string;data:unknown}>();
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|SELECT |qrcode_url|third_type|demo\+test/u);
  if (result.status !== 200) expect(result.data).toBeNull();
  return result;
}

it('requires the platform content grant and checks the live session even after the role changes', async () => {
  for (const method of ['GET','HEAD']) expect(requiredAdminPermission(method, path + '1')).toBe(view);
  for (const method of ['POST','PUT','DELETE']) expect(requiredAdminPermission(method, path + '1')).toBeNull();
  expect((await read('1', null)).status).toBe(ApiErrorCode.ERR_LOGIN);
  expect((await read('1','customer')).status).not.toBe(200);
  for (const other of denied) expect((await read('1',other)).status,other).toBe(ApiErrorCode.ERR_AUTH);
  expect((await read('1',manage)).status).toBe(200);
  await f.db.update(systemRole).set({ rules:'wechat_qrcode.manage' }).where(eq(systemRole.id,8100));
  expect((await read()).status).toBe(ApiErrorCode.ERR_AUTH);
});

it('returns only a matched permanent reply image and never creates or updates a code', async () => {
  const before = await f.db.select().from(qrcode).orderBy(qrcode.id);
  const result = await read();
  expect(result.status,result.msg).toBe(200);
  expect(result.data).toEqual({id:1,status:'ready',url});
  for (const id of [2,5]) expect((await read(String(id))).data).toEqual({id,status:'pending',url:''});
  for (const id of [3,4,6]) expect((await read(String(id))).status).not.toBe(200);
  expect(await f.db.select().from(qrcode).orderBy(qrcode.id)).toEqual(before);
});

it('rejects extra selectors, ambiguous ids and cross-site or prefetched requests', async () => {
  for (const input of ['0','01','%31','1.0','2147483648','1?refresh=1','1?id=2','1?uid=1&uid=2'])
    expect((await read(input)).status,input).not.toBe(200);
  for (const header of ['x-store-id','x-merchant-id','x-supplier-id','x-tenant-id','sec-fetch-site','purpose'])
    expect((await read('1',view,{[header]:'cross-site'})).status,header).not.toBe(200);
});

it('withholds mismatched, temporary, malformed or disabled provider rows', async () => {
  for (const change of [{type:1},{expireSeconds:60},{status:2},{ticket:''},{ticket:'bad\n'},{url:url+'#fragment'},
    {url:'https://other.example/private'},{url:url.replace('demo','different')}]) {
    await f.db.update(qrcode).set({...ready,...change}).where(eq(qrcode.id,11));
    expect((await read()).status).not.toBe(200);
  }
  await f.db.update(qrcode).set({...ready,status:0}).where(eq(qrcode.id,11));
  expect((await read()).data).toEqual({id:1,status:'pending',url:''});
});

it('executes the admin client against the route and rejects substitutions or late session changes', async () => {
  const bundle = await build({entryPoints:['../view/admin-ts/src/api/replyCode.ts'],bundle:true,
    external:['@/utils/request','@/utils/auth'],write:false,platform:'node',format:'cjs'});
  const module = {exports:{} as {downloadReplyCode(id:number,signal?:AbortSignal):Promise<unknown>}};
  let token = 'a', override: unknown;
  const get = vi.fn((target:string) => {
    expect('/adminapi'+target).toBe(path+'1');
    return read();
  });
  new Function('module','require',bundle.outputFiles[0].text)(module,(name:string) => {
    if (name === '@/utils/auth') return {getToken:()=>token};
    expect(name).toBe('@/utils/request');
    return {get,getData:async(p:ReturnType<typeof read>) => { const result = await p; return override ?? result.data; }};
  });
  const download = module.exports.downloadReplyCode;
  await expect(download(0)).rejects.toThrow();
  await expect(download(1,AbortSignal.abort())).rejects.toThrow();
  expect(get).not.toHaveBeenCalled();
  const valid = {id:1,status:'ready',url};
  expect(await download(1)).toEqual(valid);
  for (const change of [{id:2},{status:'pending'},{url:'javascript:alert(1)'},{url:url+'&another=1'},{url:url+'%' }]) {
    override = {...valid,...change};
    await expect(download(1)).rejects.toThrow();
  }
  override = undefined;
  const pending = download(1); token = 'b';
  await expect(pending).rejects.toThrow();
});

it('requires a unique active ticket and exact evidence of issuance for this account, id and ticket', async () => {
  await f.db.update(qrcode).set({ticket}).where(eq(qrcode.id,12));
  expect((await read()).status).not.toBe(200);
  await f.db.update(qrcode).set({ticket:'other'}).where(eq(qrcode.id,12));
  origins.clear();
  expect((await read()).status).toBe(503);
  const {key} = replyCodeOrigin(f.env,'wx-example',1,ticket);
  for (const proof of [replyCodeOrigin(f.env,'another-app',1,ticket), replyCodeOrigin(f.env,'wx-example',2,ticket),
    replyCodeOrigin(f.env,'wx-example',1,'other')]) {
    origins.set(key,proof.value);
    expect((await read()).status).toBe(503);
  }
});

it('rechecks live authority after the external receipt lookup', async () => {
  const original = f.env.CONFIG_KV.get;
  try {
    f.env.CONFIG_KV.get = (async (key:string) => {
      await f.db.update(systemRole).set({rules:'order.view'}).where(eq(systemRole.id,8100));
      return origins.get(key);
    }) as typeof original;
    expect((await read()).status).toBe(ApiErrorCode.ERR_AUTH);
  } finally { f.env.CONFIG_KV.get = original; }
});

it('never adopts a previously imported code and binds a freshly issued one before publication', async () => {
  origins.clear();
  const provider = vi.fn(async (input:Parameters<typeof fetch>[0]) =>
    new URL(String(input)).pathname.endsWith('/token')
      ? Response.json({access_token:'demo-token',expires_in:7200})
      : Response.json({ticket,url:'https://weixin.qq.com/q/demo'}));
  const writer = new OfficialAccountQrcodeService(f.session.container,f.env,provider);
  const message = {action:'provisionOfficialAccountQrcode',thirdType:'reply',thirdId:1} as const;
  expect(await writer.processProvision(message)).toEqual({status:'ready',reused:true});
  expect(origins.size).toBe(0);
  expect(provider).not.toHaveBeenCalled();
  await f.db.delete(qrcode).where(eq(qrcode.id,11));
  expect(await writer.processProvision(message)).toEqual({status:'ready',reused:false});
  expect(provider).toHaveBeenCalledTimes(2);
  expect((await read()).data).toEqual({id:1,status:'ready',url});
  expect(JSON.stringify([...origins])).not.toMatch(/wx-example|demo\+test|synthetic/);
});

it('leaves the placeholder unpublished if the origin receipt cannot be stored', async () => {
  const original = f.env.CONFIG_KV.put;
  const writer = new OfficialAccountQrcodeService(f.session.container,f.env,async input =>
    new URL(String(input)).pathname.endsWith('/token') ? Response.json({access_token:'demo-token',expires_in:7200})
      : Response.json({ticket:'another',url:'https://weixin.qq.com/q/example'}));
  try {
    f.env.CONFIG_KV.put = async () => { throw Error('PRIVATE'); };
    await expect(writer.processProvision({action:'provisionOfficialAccountQrcode',thirdType:'reply',thirdId:5}))
      .rejects.toMatchObject({code:503});
    expect((await f.db.select().from(qrcode).where(eq(qrcode.id,15)))[0]).toMatchObject({status:0,ticket:'',url:''});
  } finally { f.env.CONFIG_KV.put = original; }
});
