import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemLog, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const path = '/adminapi/serve/open', grant = 'serve_open.manage';
const base = 'express.manage,waybill.manage', queryRole = base + ',' + grant;
const full = queryRole + ',product.manage,product_collect.manage', division = full + ',order.view', other = full + ',notification.view';
const denied = [base,grant,base + ',1707',grant + ',express.manage',grant + ',waybill.manage',base + ',serve_account.view'];
const root = 'https://sms.crmeb.net/api/v2/';
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const key = 'synthetic-key', secret = 'synthetic-secret', account = '13800000001', token = 'synthetic-token';
const ok = (data: unknown) => Response.json({ status: 200, data });
let id: string, opened: boolean, send: () => Response, profile: () => Response;
let hook: ((stage: string) => Promise<unknown>) | undefined;
const network = vi.fn<typeof fetch>(async url => {
  const stage = String(url).slice(root.length);
  await hook?.(stage);
  if (stage === 'user/login') return ok({ access_token: token });
  if (stage === 'user/info') return profile();
  if (stage === 'expr/open' || stage === 'copy/open') return send();
  throw Error('unexpected request');
});
const writes = () => network.mock.calls.filter(([url]) => String(url).endsWith('/open'));
const logs = () => f.db.select().from(systemLog).orderBy(systemLog.id);
const rules = (value: string) => f.db.update(systemRole).set({ rules: value }).where(eq(systemRole.id, 8100));
beforeAll(async () => {
  vi.stubGlobal('fetch', network);
  f = await adminLegacyHttp([systemLog], [full, division, queryRole, other, ...denied,
    queryRole + ',product.manage', queryRole + ',product_collect.manage']);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 3 }).where(eq(systemAdmin.id, 8101));
  await f.db.insert(systemMenus).values({ id: 1707, type: 1, authType: 2, access: 1,
    methods: 'GET', apiUrl: 'serve/open', uniqueAuth: grant });
}, 30000);
beforeEach(async () => {
  network.mockReset();
  await rules(full);
  await f.db.delete(systemLog);
  Object.assign(f.env, { CRMEB_ONEPASS_ACCESS_KEY: key, CRMEB_ONEPASS_SECRET_KEY: secret, CRMEB_ONEPASS_ACCOUNT: account });
  id = crypto.randomUUID();
  hook = undefined;
  opened = false;
  profile = () => ok({ account, query: { open: Number(opened) }, copy: { open: Number(opened) } });
  send = () => { opened = true; return ok([]); };
});
afterAll(async () => { vi.unstubAllGlobals(); await f?.close(); });

async function activate(params = '', role: string | null = full, extra: Record<string,string> = {}) {
  expect(fetch).toBe(network);
  const result = await f.request(path + params, role, 'GET', undefined, { 'Idempotency-Key': id,
    'X-Admin-Confirmed': params === '?type=1' ? 'onepass-open-copy' : 'onepass-open-query', ...extra });
  expect(result.headers.get('cache-control')).toContain('no-store');
  const body = await result.json<{ status: number; data: unknown }>();
  expect(JSON.stringify(body)).not.toMatch(/synthetic|13800000001|access_token|private/iu);
  return body;
}

it('requires exact authority, target-specific confirmation and a non-speculative GET', async () => {
  expect(requiredAdminPermission('GET',path)).toBe(grant);
  for (const method of ['HEAD','PUT','POST','DELETE']) expect(requiredAdminPermission(method,path)).toBeNull();
  for (const role of [null, 'customer', division, ...denied]) expect((await activate('',role)).status).not.toBe(200);
  for (const role of [queryRole,queryRole + ',product.manage',queryRole + ',product_collect.manage'])
    expect((await activate('?type=1',role)).status).not.toBe(200);
  for (const k of ['sec-purpose','purpose','sec-fetch-site','sec-fetch-dest','x-method-override','x-store-id','x-supplier-id',
    'x-merchant-id','x-division-id','x-admin-id','if-none-match','range','origin','idempotency-key','x-admin-confirmed'])
    expect((await activate('',full,{[k]:'other'})).status,k).toBe(400);
  for (const query of ['?type=-1','?type=00','?type=2','?type=1&type=0','?type=','?type=0&force=1','?account=x','?%74ype=0'])
    expect((await activate(query)).status).toBe(400);
  expect((await activate('?type=1',full,{'X-Admin-Confirmed':'onepass-open-query'})).status).toBe(400);
  const head = await f.request(path,full,'HEAD',undefined,{'Idempotency-Key':id,'X-Admin-Confirmed':'onepass-open-query'});
  expect(head.status).toBe(405);
  expect(head.headers.get('allow')).toBe('GET');
  expect(head.headers.get('cache-control')).toContain('no-store');
  expect(await (await f.request(path,full,'GET')).json()).toMatchObject({ status: 400, data: null });
  expect(network).not.toHaveBeenCalled();
  expect(await logs()).toEqual([]);
});

it.each(['','?type=0','?type=1'])('commits intent before a single activation, then verifies the target %s',async params => {
  const op = params === '?type=1' ? 'copy/open' : 'expr/open';
  hook = async stage => {
    if (stage === op) expect((await logs()).map(row => row.action)).toEqual([expect.stringMatching(/^intent:[a-f0-9]{64}$/u)]);
  };
  const result = await activate(params);
  expect(result).toEqual({ status: 200, msg: '开通成功', data: { type: Number(params === '?type=1'), request_id: id, isOpen: true } });
  expect(network.mock.calls.map(([url]) => url)).toEqual(['user/login','user/info',op,'user/info'].map(s => root + s));
  const init = writes()[0][1];
  expect(init).toMatchObject({method:'POST',redirect:'manual',signal:expect.any(AbortSignal)});
  expect(init?.body).toBeInstanceOf(URLSearchParams);
  expect(String(init?.body)).toBe('');
  expect(new Headers(init?.headers).get('authorization')).toBe('Bearer-' + token);
  expect(await activate(params)).toEqual(result);
  const rows = await logs();
  expect(rows).toHaveLength(2);
  expect(rows[1].action).toBe(rows[0].action.replace(/^intent:/u,'verified:'));
  expect(JSON.stringify(rows)).not.toMatch(/synthetic|13800000001/iu);
  expect((await activate(params,other)).status).toBe(409);
  expect((await activate(op === 'expr/open' ? '?type=1' : '')).status).toBe(409);
  id = crypto.randomUUID();
  expect((await activate(params)).status).toBe(409);
  expect(writes()).toHaveLength(1);
});

it('does not activate a previously enabled service or act on another account or ambiguous state',async()=>{
  for (const data of [{account:'other',query:{open:0}},{account,query:{open:'0'}},{account,query:{open:0,account:'other'}},{account}]) {
    profile = () => ok(data);
    expect((await activate()).status).toBe(502);
  }
  expect(await logs()).toEqual([]);
  profile = () => ok({account,query:{open:1},copy:{open:0}});
  expect((await activate('',queryRole)).status).toBe(200);
  expect(writes()).toHaveLength(0);
});

it('binds the readback to the same service and only reconciles a prior uncertain request after verification',async()=>{
  profile = () => ok({account,query:{open:0},copy:{open:1}});
  expect((await activate()).status).toBe(502);
  expect((await activate('?type=0')).status).toBe(409);
  expect(await logs()).toHaveLength(1);
  profile = () => ok({account,query:{open:1}});
  expect((await activate()).status).toBe(200);
  expect(await logs()).toHaveLength(2);
  expect(writes()).toHaveLength(1);
});

it('does not automatically retry rejected, malformed or lost responses',async()=>{
  for (const failure of [()=>ok(false),()=>ok({success:false}),()=>ok({account:'other'}),()=>Response.json({status:400,msg:secret}),
    ()=>new Response('{"status":200,"status":200}'),()=>new Response('x'.repeat(16385)),()=>{throw Error(token);}]){
    send = failure;
    network.mockClear();
    expect((await activate()).status).toBe(502);
    expect((await activate()).status).toBe(409);
    expect(writes()).toHaveLength(1);
    expect(await logs()).toHaveLength(1);
    await f.db.delete(systemLog);
  }
});

it.each(['user/login','user/info','copy/open','readback'])('rechecks live authority during %s',async step=>{
  hook = async stage => {
    if ((stage === 'user/info' && opened ? 'readback' : stage) === step) await rules(base);
  };
  expect((await activate('?type=1')).status).not.toBe(200);
  const issued = ['copy/open','readback'].includes(step);
  expect(await logs()).toHaveLength(issued ? 1 : 0);
  expect(writes()).toHaveLength(issued ? 1 : 0);
});

it.each(['intent','verified'])('requires a committed %s journal entry and preserves uncertain outcomes',async phase=>{
  await f.db.execute(sql.raw("ALTER TABLE system_log ADD CONSTRAINT receipt CHECK(action NOT LIKE '"+phase+":%')"));
  try { expect((await activate()).status).not.toBe(200); }
  finally { await f.db.execute(sql.raw('ALTER TABLE system_log DROP CONSTRAINT receipt')); }
  expect(await logs()).toHaveLength(phase==='intent'?0:1);
  expect(writes()).toHaveLength(phase==='intent'?0:1);
  expect((await activate()).status).toBe(200);
  expect(writes()).toHaveLength(1);
});

it('rejects a concurrent retry while the original activation is in flight',async()=>{
  let release!:()=>void, entered!:()=>void;
  const hold = new Promise<void>(resolve=>{ release=resolve; });
  const applying = new Promise<void>(resolve=>{ entered=resolve; });
  hook = async stage => { if (stage==='expr/open') { entered(); await hold; } };
  const first = activate();
  try {
    await Promise.race([applying,first.then(()=>{ throw Error('activation did not reach provider'); })]);
    expect((await activate('?type=0')).status).toBe(409);
    expect(writes()).toHaveLength(1);
  } finally { release(); }
  expect((await first).status).toBe(200);
  expect(await logs()).toHaveLength(2);
});
