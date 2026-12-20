import { transform } from 'esbuild';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { systemMenus } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));
const path = '/adminapi/r', grant = 'route_directory.view', history = 'legacy_runtime.view';
const role = history + ',' + grant, division = role + ',user.view', numeric = history + ',461,462';
const expanded = role + ',queue_stop.manage', root = 'system.view';
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external request'));
  f = await adminLegacyHttp([], [role, division, numeric, root, expanded, grant, history, 'system.manage']);
  session.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values([
    { id:461,apiUrl:path,methods:'GET',authType:2,access:1 },
    { id:462,apiUrl:'r',methods:'GET',authType:2,access:1,uniqueAuth:grant },
  ]);
  await f.exec('update system_admin set division_id=4 where id=8101; update system_admin set level=0 where id=8103');
}, 30000);
afterAll(async () => {
  try { expect(fetch).not.toHaveBeenCalled(); } finally { vi.restoreAllMocks(); await f?.close(); }
});
async function read(query = '', key: string | null = role, headers?: Record<string, string>) {
  const response = await f.request(path + query, key, 'GET', undefined, headers);
  expect(response.headers.get('cache-control')).toContain('no-store');
  const raw = await response.text();
  expect(raw).not.toMatch(/synthetic-|AdminRouteDirectory|system_admin|route_directory\.view|Bearer /u);
  return JSON.parse(raw);
}

it('rejects anonymous, other realms, partial grants, forged numeric menus and branches', async () => {
  expect(requiredAdminPermission('GET',path)).toBe(grant);
  expect(requiredAdminPermission('HEAD',path)).toBe(grant);
  expect(requiredAdminPermission('POST',path)).toBeNull();
  expect((await read('',null)).status).toBe(ApiErrorCode.ERR_LOGIN);
  expect((await read('','customer')).status).toBe(ApiErrorCode.ERR_BANNED);
  for (const key of [history,grant,division,numeric,'system.manage'])
    expect((await read('', key)).status, key).toBe(ApiErrorCode.ERR_AUTH);
  const head = await f.request(path,role,'HEAD');
  expect(head.headers.get('cache-control')).toContain('no-store');
  expect(await head.text()).toBe('');
});

it('returns only guarded registered templates after permission filtering, without invoking them', async () => {
  const response = await read('?limit=100');
  expect(response.status).toBe(200);
  const rows: {method:string; path:string}[] = response.data.list;
  expect(rows).toContainEqual({method:'GET',path});
  expect(rows).toContainEqual({method:'GET',path:'/adminapi/queue/index'});
  expect(response.data.count).toBe(rows.length);
  const keys = rows.map(row => row.path + ' ' + row.method);
  expect(keys).toEqual([...new Set(keys)].sort());
  for (const row of rows) {
    expect(Object.keys(row).sort()).toEqual(['method','path']);
    expect(row.path.startsWith('/adminapi/')).toBe(true);
    expect([grant,history]).toContain(requiredAdminPermission(row.method,row.path));
  }
  expect((await read('?page=2&limit=1')).data).toEqual({list:rows.slice(1,2),count:rows.length});
  expect((await read('?page=99999')).data).toEqual({list:[],count:rows.length});
  const query = '?keyword=QUEUE%2Fstop&method=GET';
  expect((await read(query)).data).toEqual({count:0,list:[]});
  for (const key of [expanded,root]) {
    expect((await read(query,key)).data).toEqual({count:1,list:[{method:'GET',path:'/adminapi/queue/stop/wrong_queue/:id'}]});
    expect((await read(query.replace('GET','POST'),key)).data.count).toBe(0);
  }
  expect((await read('?keyword=/adminapi/login/info',root)).data.count).toBe(0);
});

it('re-reads the role on subsequent requests and never caches an expanded directory for a smaller grant', async () => {
  const query = '?keyword=queue/stop';
  try {
    await f.exec("update system_role set rules='legacy_runtime.view,route_directory.view' where id=8104");
    expect((await read(query,expanded)).data.count).toBe(0);
    await f.exec("update system_role set rules='legacy_runtime.view' where id=8104");
    expect((await read(query,expanded)).status).toBe(ApiErrorCode.ERR_AUTH);
  } finally {
    await f.exec("update system_role set rules='legacy_runtime.view,route_directory.view,queue_stop.manage' where id=8104");
  }
});

it('rejects ambiguous input, credentials in filters and overridden scope', async () => {
  for (const query of ['page=0','limit=101','page=01','page=100000','method=get','method=ALL','keyword=%00',
    'keyword=%FF','keyword=a&%6beyword=b','keyword='+'x'.repeat(121),'keyword=x%3Fy%3D1','user_id=1'])
    expect((await read('?'+query)).status,query).toBe(400);
  for (const key of ['x-admin-id','x-division-id','x-supplier-id','x-http-method-override','content-length'])
    expect((await read('',role,{[key]:'1'})).status,key).toBe(400);
});

it('loads only on demand, clears stale results on edits, failure and session changes', async () => {
  const root = resolve(import.meta.dirname, '../../view/admin-ts');
  const require = createRequire(resolve(root, 'package.json')), vue = require('vue'), compiler = require('@vue/compiler-sfc');
  const filename = resolve(root,'src/components/RouteDirectory.vue');
  const { descriptor, errors } = compiler.parse(readFileSync(filename,'utf8'),{filename});
  expect(errors).toEqual([]);
  const script = compiler.compileScript(descriptor,{id:'directory'});
  expect(compiler.compileTemplate({source:descriptor.template.content,filename,id:'directory',
    compilerOptions:{bindingMetadata:script.bindings}}).errors).toEqual([]);
  const auth = vue.reactive({ token:'old', userInfo:{level:1}, uniqueAuth:role.split(',') });
  const pending: Array<{ signal:AbortSignal; resolve:(value:unknown)=>void; reject:()=>void }> = [];
  const get = vi.fn((_url:string, options:{signal:AbortSignal}) => new Promise((resolve,reject) => {
    pending.push({signal:options.signal,resolve,reject});
  }));
  async function load(text:string, deps:Record<string,unknown>) {
    const {code} = await transform(text,{format:'cjs',loader:'ts'});
    const module = {exports:{}};
    new Function('require','module','exports',code)((name:string)=>deps[name],module,module.exports);
    return module.exports as any;
  }
  const api = await load(readFileSync(resolve(root,'src/api/routeDirectory.ts'),'utf8'),{
    '@/utils/request':{__esModule:true,default:{get},getData:(value:unknown)=>value},
  });
  const component = (await load(script.content,{vue,'@/api/routeDirectory':api,'@/stores/auth':{useAuthStore:()=>auth}})).default;
  const renderer = vue.createRenderer({createComment:()=>({}),insert(){},remove(){},parentNode:()=>null,nextSibling:()=>null});
  let view:ReturnType<typeof component.setup>;
  const app = renderer.createApp({setup(){view=component.setup({},{expose(){}});return ()=>null;}});
  const data = {count:1,list:[{method:'GET',path}]};
  app.mount({});
  try {
    expect(get).not.toHaveBeenCalled();
    view.open.value = true;
    view.keyword.value = 'queue';
    expect(pending[0].signal.aborted).toBe(true);
    const second = view.load(1);
    expect(get).toHaveBeenLastCalledWith('/r',{params:{page:1,limit:20,method:undefined,keyword:'queue'},signal:pending[1].signal});
    pending[1].resolve({list:[],count:0});
    await second;
    pending[0].resolve(data);
    await vue.nextTick();
    expect(view.rows.value).toEqual([]);
    const failed = view.load(1);
    pending[2].reject();
    await failed;
    expect(view.failed.value).toBe(true);
    const resolved = view.load(1);
    pending[3].resolve(data);
    await resolved;
    expect(view.rows.value).toEqual(data.list);
    auth.token='new';
    expect(view.open.value).toBe(false);
    expect(view.rows.value).toEqual([]);
    view.open.value = true;
    auth.uniqueAuth = [history];
    expect(pending[4].signal.aborted).toBe(true);
    expect(view.allowed.value).toBe(false);
    pending[4].resolve(data);
    await vue.nextTick();
    expect(view.rows.value).toEqual([]);
  } finally { app.unmount(); }
});
