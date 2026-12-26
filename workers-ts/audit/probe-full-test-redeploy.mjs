// Read-only release smoke check. Prints statuses/hashes, never response data or credentials.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { sites } from '../../view/domains/frontends.mjs';

const sha256 = value => createHash('sha256').update(value).digest('hex');
const apps = [
  ['pc', 'https://shop.cinaseek.ai', '../../view/pc-ts/dist/'],
  ['admin', 'https://cinashop-admin.pages.dev', '../../view/admin-ts/dist/'],
  ['h5', 'https://cinashop-h5.pages.dev', '../../view/uniapp-ts/dist/build/h5/'],
  ['supplier', 'https://cinashop-supplier.pages.dev', '../../view/supplier-ts/dist/'],
  ['kefu', 'https://cinashop-kefu.pages.dev', '../../view/kefu-ts/dist/'],
];
const api = 'https://api.shop.cinaseek.si';
const legacyApi = 'https://cinashop-api.cinagroup.workers.dev';
const aliases = new Map([
  ['https://shop.cinaseek.ai', ['https://shop.cinaseek.si', 'https://cinashop-pc.pages.dev']],
  [api, [legacyApi]],
]);
for (const [domain, project] of sites) {
  const origin = 'https://' + project;
  aliases.set(origin, [...(aliases.get(origin) ?? []), 'https://' + domain]);
}
const entries = apps.flatMap(([name, origin, directory]) => [
  [name, origin, directory],
  ...(aliases.get(origin) ?? []).map(alias => [new URL(alias).hostname, alias, directory]),
]);
async function request(url, options = {}) {
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(20000), ...options });
  const chunks = []; let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.length;
    if (size > 5 * 1024 * 1024) throw new Error('Response exceeds smoke-check limit');
    chunks.push(chunk);
  }
  return { response, bytes: Buffer.concat(chunks) };
}
async function guarded(name, fn) {
  try { return { name, ...await fn() }; }
  catch (error) { return { name, pass: false, error: error.name, code: error.cause?.code ?? null }; }
}
const results = await Promise.all(entries.map(([name, origin, directory]) => guarded(name, async () => {
  const { response, bytes } = await request(origin + '/');
  const html = bytes.toString('utf8');
  // The storefront loads the catalog dictionary before the Vue entry.
  const script = html.match(/<script[^>]*\bsrc="(\/assets\/[^"]+\.js)"/)?.[1];
  if (!script) throw new Error('Missing entry script');
  const assetUrl = new URL(script, origin);
  if (assetUrl.origin !== origin || !/^\/assets\/[a-zA-Z0-9_.-]+\.js$/.test(assetUrl.pathname)) throw new Error('Unexpected entry asset');
  const asset = await request(assetUrl.href);
  const local = await readFile(new URL(directory + assetUrl.pathname.slice(1), import.meta.url));
  const localHash = sha256(local); const remoteHash = sha256(asset.bytes);
  return { origin, http: response.status, assetHttp: asset.response.status, script,
    localHash, remoteHash, pass: response.status === 200 && asset.response.status === 200
      && response.headers.get('content-type')?.includes('text/html') && localHash === remoteHash };
})));
const jsonTargets = [
  ['health', api + '/health', 'health'],
  ['api-bootstrap', api + '/api/site_config', 200],
  ['api-anonymous', api + '/supplierapi/config', 410000],
  ['pc-bootstrap', apps[0][1] + '/api/site_config', 200],
  ['pc-products', apps[0][1] + '/api/products?page=1&limit=1', 200],
  ['admin-bootstrap', apps[1][1] + '/api/site_config', 200],
  ['h5-bootstrap', apps[2][1] + '/api/site_config', 200],
  ['supplier-bootstrap', apps[3][1] + '/supplierapi/login/info', 200],
  ['admin-anonymous', apps[1][1] + '/adminapi/config/list', 410000],
  ['supplier-anonymous', apps[3][1] + '/supplierapi/config', 410000],
  ['kefu-anonymous', apps[4][1] + '/kefuapi/service/info', 410000],
];
const endpoints = jsonTargets.flatMap(([name, url, expected]) => {
  const { origin, pathname, search } = new URL(url);
  return [[name, url, expected], ...(aliases.get(origin) ?? []).map(alias =>
    [name + '-' + new URL(alias).hostname, alias + pathname + search, expected])];
});
results.push(...await Promise.all(endpoints.map(([name, url, expected]) => guarded(name, async () => {
  const { origin } = new URL(url);
  const { response, bytes } = await request(url, { headers: { Origin: origin, Referer: origin + '/' } });
  const json = JSON.parse(bytes.toString('utf8'));
  const value = expected === 'health' ? json.ok === true : json.status;
  return { http: response.status, observed: value, pass: response.status === 200
    && response.headers.get('content-type')?.includes('json')
    && value === (expected === 'health' ? true : expected)
    && (expected !== 410000 || json.data == null) };
}))));
const branded = entries.map(([, origin]) => origin).filter(origin => !origin.endsWith('.pages.dev'));
branded.push(api);
results.push(...await Promise.all(branded.map(origin => guarded('https-' + origin, async () => {
  const { response } = await request(origin.replace('https:', 'http:') + '/', {
    method: 'HEAD', redirect: 'manual',
  });
  return { http: response.status, pass: [301, 308].includes(response.status)
    && response.headers.get('location') === origin + '/' };
}))));
const pcOrigins = ['https://shop.cinaseek.ai', 'https://shop.cinaseek.si'];
for (const base of [api, legacyApi]) {
  for (const origin of [...pcOrigins, 'https://cinaseek.ai', 'https://cinashop-admin.pages.dev', 'https://shop-admin.cinaseek.si',
    'https://admin.shop.cinaseek.si', 'https://supplier.shop.cinaseek.si', 'https://kefu.shop.cinaseek.si']) {
    results.push(await guarded('cors-' + base + '-' + origin, async () => {
      const { response } = await request(base + '/api/site_config', {
        method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'GET' },
      });
      const allowed = response.headers.get('access-control-allow-origin');
      return { http: response.status, allowed, pass: response.status === 204
        && allowed === (pcOrigins.includes(origin) ? origin : null) };
    }));
  }
}
for (const [host, path] of [
  ['admin', '/adminapi/config/list'], ['supplier', '/supplierapi/config'],
  ['kefu', '/kefuapi/service/info'], ['m', '/api/site_config'],
]) {
  const origin = 'https://' + host + '.shop.cinaseek.si';
  results.push(await guarded('reject-sibling-' + host, async () => {
    const { response } = await request(origin + path, {
      method: 'OPTIONS', headers: { Origin: 'https://shop.cinaseek.si', 'Access-Control-Request-Method': 'GET' },
    });
    return { http: response.status, pass: response.status === 403 && !response.headers.has('access-control-allow-origin') };
  }));
}
for (const origin of [pcOrigins[1], 'https://m.shop.cinaseek.si']) {
  results.push(await guarded('return-' + origin, async () => {
    const id = 'xx' + '0'.repeat(30);
    const { response } = await request(origin + '/offline-payment-return?orderId=' + id + '&success=1', { redirect: 'manual' });
    const path = origin === pcOrigins[1] ? '/user/offline-result' : '/#/pages/annex/offline_result/index';
    const location = new URL(response.headers.get('location'), origin);
    return { http: response.status, pass: response.status === 303 && location.href === origin + path + '?orderId=' + id };
  }));
}
console.log(JSON.stringify({ capturedAt: new Date().toISOString(), mode: 'read-only-full-test-redeploy',
  passed: results.every(result => result.pass), results }, null, 2));
if (results.some(result => !result.pass)) process.exitCode = 1;
