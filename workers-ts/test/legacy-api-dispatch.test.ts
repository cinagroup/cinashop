import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { createApp } from '@/app';
import { adminapiRoutes } from '@/routes/adminapi';
import { supplierAuthMiddleware } from '@/middleware/supplier-auth';
import { supplierPermissionMiddleware } from '@/middleware/supplier-permission';

type Surface = { addedExecutable: Record<string,string>; actionableRemaining: string[] };
const ledger = JSON.parse(readFileSync(resolve(import.meta.dirname, '../audit/legacy-api-continuation-20261211.json'), 'utf8')) as {
  surfaces: Record<string,Surface>;
  before: { actionableMissing: number };
  erpRuntimeReview: Record<string,string[]>;
  confirmedEmptyActions: string[];
};
const added = Object.values(ledger.surfaces).flatMap(s => Object.keys(s.addedExecutable));
const pending = Object.values(ledger.surfaces).flatMap(s => s.actionableRemaining);
const erp = new Set(Object.values(ledger.erpRuntimeReview).flat());
const app = createApp();
const supplierPublic = new Set(['GET /supplierapi/captcha_store','GET /supplierapi/ajcaptcha','POST /supplierapi/ajcheck']);
const supplierGuards = [supplierAuthMiddleware, supplierPermissionMiddleware];
const fallbacks = new Map(['/adminapi/*','/supplierapi/*'].map(path => {
  const all = app.routes.filter(row => row.method === 'ALL' && row.path === path);
  return [path,all.at(-1)!] as const;
}));

// Resolve the actual Hono dispatch order without invoking business handlers.
// The PHP snapshot has one optional segment on the legacy DIY save address.
function probes(template: string) {
  const path = template.replace('/[:id]', '/:id?');
  const examples = new Set([path.replace(/:\w+\??/gu, '1')]);
  const named: Record<string,string> = {
    '/adminapi/system/clear/:type': 'recycle',
    '/adminapi/setting/notification/set_status/:type/:status/:id': 'is_system',
    '/adminapi/setting/config/edit_new_build/:type': 'city_deliver',
    '/adminapi/setting/config/user/:type': 'register',
    '/adminapi/diy/get_color_change/:type': 'color_change',
  };
  examples.add(path.replace(/:\w+\??/gu, key => {
    if (key === ':type' && named[path]) return named[path];
    if (key === ':name') return 'pc_logo';
    if (key === ':queueType') return '7';
    if (key === ':cacheType') return '3';
    if (key === ':scan_token') return 'a'.repeat(32);
    if (key === ':status') return '0';
    return '123';
  }));
  if (path.endsWith('/:id?')) examples.add(path.slice(0,-5));
  return { path, examples };
}

function dispatch(method: string, path: string) {
  return app.router.match(method,path)[0].map(([[,route]])=>route);
}

it('routes each added action and each ERP runtime exception to its own chain before any fallback', () => {
  expect(new Set([...added,...pending]).size).toBe(ledger.before.actionableMissing);
  expect([...erp].sort()).toEqual([...ledger.surfaces.erp.actionableRemaining].sort());
  const errors: string[] = [];
  // The supplier realm has two wildcard guards before the wildcard fallback.
  for (const [path, fallback] of fallbacks) {
    const handlers = app.routes.filter(row => row.method === 'ALL' && row.path === path);
    expect(handlers.slice(0,-1).map(row=>row.handler)).toEqual(path==='/supplierapi/*' ? supplierGuards : []);
    expect(fallback).toBeDefined();
  }
  for (const key of [...added,...erp]) {
    const [method,template] = key.split(' ');
    const { path, examples } = probes(template);
    const declared = app.routes.filter(row => row.method === method && row.path === path);
    for (const sample of examples) {
      const chain = dispatch(method,sample);
      const actual = chain.filter(row => row.method !== 'ALL');
      const before = chain.slice(0,chain.indexOf(declared.at(-1)!));
      if (path.startsWith('/supplierapi/')) {
        const guards = before.filter(row => row.method === 'ALL' && row.path === '/supplierapi/*');
        expect(guards.map(row=>row.handler),key).toEqual(supplierPublic.has(key) ? [] : supplierGuards);
      }
      if (!declared.length || !declared.every((row,i) => actual[i] === row) ||
          before.some(row => row === fallbacks.get(row.path))) {
        errors.push(key + ' via ' + sample + ' matched ' + [...new Set(actual.map(row=>row.path))].join(', '));
      }
    }
  }
  expect(errors).toEqual([]);
});

it('keeps unresolved and confirmed empty actions outside concrete handlers', () => {
  const errors: string[] = [];
  for (const key of pending.filter(key => !erp.has(key))) {
    const [method,template] = key.split(' ');
    for (const path of probes(template).examples) {
      const chain = dispatch(method,path);
      const fallback = '/' + path.split('/')[1] + '/*';
      // Only the group-data read has its own no-store middleware before
      // the Admin fallback. The supplier guards each match the realm path.
      const expected = path.startsWith('/supplierapi/') ? [fallback,fallback,fallback]
        : template === '/adminapi/setting/group_data/:id' ? ['/adminapi/setting/group_data/*',fallback] : [fallback];
      expect(chain.filter(row=>row.path!=='/*').map(row=>row.path),key).toEqual(expected);
      if (chain.some(row=>row.method!=='ALL') || !fallbacks.has(fallback) || chain.at(-1)!==fallbacks.get(fallback))
        errors.push(key + ' matched ' + [...new Set(chain.map(row=>row.path))].join(', '));
    }
  }
  expect(errors).toEqual([]);
});

it('does not serve modern details or edit forms for the six empty PHP read actions or the comment-only Admin test page', async () => {
  expect(ledger.confirmedEmptyActions).toHaveLength(7);
  expect(ledger.confirmedEmptyActions).toContain('GET /adminapi/index');
  for (const key of ledger.confirmedEmptyActions) {
    const [method,template] = key.split(' ');
    expect(method).toBe('GET');
    const path = template.slice('/adminapi'.length).replace(':id','123');
    const response = await adminapiRoutes.request(path,{method});
    expect(await response.json(), key).toMatchObject({status:501,data:null});
    if (path.startsWith('/setting/group_data/')) expect(response.headers.get('cache-control')).toContain('no-store');
  }
});

it('does not let new parameter routes capture other registered literal addresses', () => {
  const dynamic = new Set(added.filter(key=>key.includes(':')).map(key=>key.replace('[:id]',':id?')));
  const errors = new Set<string>();
  for (const row of app.routes) {
    if (row.method==='ALL' || /[:*]/u.test(row.path)) continue;
    const first = dispatch(row.method,row.path).find(other => other.method===row.method);
    if (first && dynamic.has(row.method+' '+first.path))
      errors.add(row.method+' '+row.path+' intercepted by '+first.path);
  }
  expect([...errors]).toEqual([]);
});
