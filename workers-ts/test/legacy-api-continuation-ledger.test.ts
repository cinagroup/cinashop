import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

type Counts = { php: number; ts: number; matched: number; executableMatched: number; retired: number; unavailable: number; actionableMissing: number };
type Surface = { before: Counts; after: Counts; addedExecutable: Record<string, string>; retired: string[]; unavailable: string[];
  actionableRemaining: string[]; openContractSubsetByDocument: Record<string, string[]> };
type Route = { method: string; path: string; target?: string };
const base = resolve(import.meta.dirname, '..');
const read = (file: string) => readFileSync(resolve(base, file));
const sha = (data: Buffer) => createHash('sha256').update(data).digest('hex');
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const authority = read('audit/legacy-route-authority.json');
const routes = JSON.parse(decoder.decode(authority)).surfaces as Record<string, Route[]>;
const snapshot = JSON.parse(decoder.decode(read('audit/legacy-api-continuation-20261211.json'))) as {
  baseline: string; authoritySha256: string; adminRoutesSha256: string; v1RoutesSha256: string; supplierRoutesSha256: string;
  before: Counts; after: Counts; surfaces: Record<string, Surface>; confirmedEmptyActions: string[];
};
const proof = JSON.parse(decoder.decode(read('test/fixtures/admin-legacy-operations-predecessor-20261211.json'))) as {
  predecessorCommit: string; report: { currentBackendSha256: string;
    insertions: { route: Route & { handler: string; availability: string } }[] };
};

it('reconciles the frozen authority with every method, handler and surface delta', () => {
  expect(sha(authority)).toBe('d3d8a19b4791c63a860fbb87b0948fed2df0b8bd320a5d09d9e753efedd8ed14');
  expect(snapshot.authoritySha256).toBe(sha(authority));
  expect(snapshot.adminRoutesSha256).toBe(proof.report.currentBackendSha256);
  expect(snapshot.baseline).toBe(proof.predecessorCommit);
  const currentV1 = read('src/routes/v1/index.ts');
  const predecessor = JSON.parse(decoder.decode(read('test/fixtures/legacy-image-base64-predecessor-20261211.json'))) as {
    sources: { file: string; current: { sha256: string; bytes: number }; predecessor: { sha256: string; bytes: number } }[];
  };
  const route = predecessor.sources[0];
  expect(route.file).toBe('workers-ts/src/routes/v1/index.ts');
  const v1 = currentV1.subarray(0, route.current.bytes);
  expect(decoder.decode(currentV1.subarray(route.current.bytes))).toBe(
    "v1Routes.post('/coupon/receive/batch', authMiddleware({ force: true }), UserActivityController.couponReceiveBatch);\n");
  expect(snapshot.v1RoutesSha256).toBe(sha(v1));
  expect(snapshot.v1RoutesSha256).toBe(route.current.sha256);
  expect(sha(v1.subarray(0, route.predecessor.bytes))).toBe(route.predecessor.sha256);
  const registration = decoder.decode(v1.subarray(route.predecessor.bytes));
  expect(registration).toBe("import * as LegacyImageBase64 from '@/controllers/api/v1/LegacyImageBase64Controller';\n"
    + "v1Routes.post('/image_base64', LegacyImageBase64.convert);\n");
  const apiReads = { 'POST /api/image_base64': 'LegacyImageBase64.convert' };
  const supplierSource = read('src/routes/supplierapi.ts');
  type SupplierIncrement = {
    predecessorCommit: string;
    source: { file: string; current: { sha256: string }; predecessor: { sha256: string };
      inverseEdits: { start: number; after: string[]; before: string[] }[] };
  };
  const invoice = JSON.parse(decoder.decode(read('test/fixtures/supplier-invoice-route-predecessor-20261211.json'))) as SupplierIncrement;
  const sheet = JSON.parse(decoder.decode(read('test/fixtures/supplier-sheet-info-route-predecessor-20261212.json'))) as SupplierIncrement;
  const copyright = JSON.parse(decoder.decode(read('test/fixtures/supplier-copyright-route-predecessor-20261212.json'))) as SupplierIncrement;
  const templates = JSON.parse(decoder.decode(read('test/fixtures/supplier-waybill-template-route-predecessor-20261212.json'))) as SupplierIncrement;
  const delivery = JSON.parse(decoder.decode(read('test/fixtures/supplier-delivery-list-route-predecessor-20261214.json'))) as SupplierIncrement;
  expect(delivery.predecessorCommit).toBe('c605c71c6caba0ce991e49d5dbaa32e039c96d45');
  const expr = JSON.parse(decoder.decode(read('test/fixtures/supplier-expr-template-route-predecessor-20261214.json'))) as Pick<SupplierIncrement, 'source'>;
  const quick = JSON.parse(decoder.decode(read('test/fixtures/supplier-category-quick-route-predecessor-20261214.json'))) as Pick<SupplierIncrement, 'source'>;
  const refusal = JSON.parse(decoder.decode(read('test/fixtures/supplier-refusal-route-predecessor-20261214.json'))) as Pick<SupplierIncrement, 'source'>;
  expect(refusal.source.current.sha256).toBe(sha(supplierSource));
  expect(refusal.source.predecessor).toStrictEqual(quick.source.current);
  expect(quick.source.predecessor).toStrictEqual(expr.source.current);
  expect(expr.source.predecessor).toStrictEqual(delivery.source.current);
  expect(delivery.source.predecessor).toStrictEqual(templates.source.current);
  expect(templates.predecessorCommit).toBe('960a8ea395cec1877cd333a1f765853078c3966f');
  expect(copyright.predecessorCommit).toBe('de357bb33edce3a926cf7a710271836832d02c3e');
  expect(invoice.predecessorCommit).toBe(snapshot.baseline);
  expect(sheet.predecessorCommit).toBe('6f452458da285b221c065b53fdf7bc25831c1440');
  expect(templates.source.current.sha256).toBe(snapshot.supplierRoutesSha256);
  expect(templates.source.predecessor).toStrictEqual(copyright.source.current);
  expect(copyright.source.predecessor).toStrictEqual(sheet.source.current);
  expect(sheet.source.predecessor).toStrictEqual(invoice.source.current);
  const physical = decoder.decode(supplierSource);
  const declarations = physical.match(/[^\n]*\n|[^\n]+$/gu) ?? [];
  const lines = [...declarations];
  // Subsequent additions shift the original invoice positions. Verify each block
  // against its actual source before checking the predecessor coordinates.
  let historicalDeclarations: string[] = [];
  for (const { source } of [refusal, quick, expr, delivery, templates, copyright, sheet, invoice]) {
    expect(source.file).toBe('workers-ts/src/routes/supplierapi.ts');
    expect(sha(Buffer.from(lines.join('')))).toBe(source.current.sha256);
    if (source === templates.source) historicalDeclarations = [...lines];
    for (const { start, after, before } of [...source.inverseEdits].reverse()) {
      expect(before).toStrictEqual([]);
      expect(lines.splice(start, after.length)).toStrictEqual(after);
    }
    expect(sha(Buffer.from(lines.join('')))).toBe(source.predecessor.sha256);
  }
  const supplierEntries = historicalDeclarations.flatMap(line => {
    const match = /^supplierapiRoutes\.get\('([^']+)', ((?:SupplierInvoiceRead|SupplierSheetInfo|SupplierCopyright)\.[a-zA-Z]+)\);\n$/u.exec(line);
    return match ? [['GET /supplierapi' + match[1], match[2]]] : [];
  });
  expect(supplierEntries).toHaveLength(6);
  const supplierReads = Object.fromEntries(supplierEntries);
  expect(supplierReads).toStrictEqual({
    'GET /supplierapi/order/express/temp': 'SupplierSheetInfo.templates',
    'GET /supplierapi/copyright': 'SupplierCopyright.read',
    'GET /supplierapi/order/sheet_info': 'SupplierSheetInfo.read',
    'GET /supplierapi/order/invoice/chart': 'SupplierInvoiceRead.chart',
    'GET /supplierapi/order/invoice/list': 'SupplierInvoiceRead.list',
    'GET /supplierapi/order/invoice_order_info/:id': 'SupplierInvoiceRead.orderInfo',
  });
  expect(snapshot.before).toEqual({ php: 1904, ts: 3110, matched: 1156, executableMatched: 1135, retired: 16, unavailable: 21, actionableMissing: 732 });
  expect(Object.keys(snapshot.surfaces).sort()).toEqual(Object.keys(routes).sort());
  const additions = Object.fromEntries(proof.report.insertions.map(({ route }) => {
    expect(route.availability).toBe('executable');
    return [route.method + ' /adminapi' + route.path, route.handler];
  }));
  expect(Object.keys(additions)).toHaveLength(proof.report.insertions.length);
  for (const [name, surface] of Object.entries(snapshot.surfaces)) {
    const { before, after, addedExecutable, retired, unavailable, actionableRemaining } = surface;
    const inserted = Object.keys(addedExecutable);
    expect(addedExecutable).toStrictEqual(name === 'admin' ? additions : name === 'supplier' ? supplierReads : name === 'api' ? apiReads : {});
    expect(after).toEqual({ ...before, ts: before.ts + inserted.length, matched: before.matched + inserted.length,
      executableMatched: before.executableMatched + inserted.length, actionableMissing: before.actionableMissing - inserted.length });
    expect(after.php).toBe(routes[name].length);
    expect(after.matched).toBe(after.unavailable + after.executableMatched);
    expect(after.php).toBe(after.matched + after.retired + after.actionableMissing);
    expect(retired).toHaveLength(after.retired);
    expect(unavailable).toHaveLength(after.unavailable);
    expect(actionableRemaining).toHaveLength(after.actionableMissing);
    const keys = new Set(routes[name].map(route => route.method + ' ' + route.path));
    for (const key of [...inserted, ...retired, ...unavailable, ...actionableRemaining])
      expect(keys.delete(key), key).toBe(true);
    const backlog = new Set(actionableRemaining);
    for (const [document, items] of Object.entries(surface.openContractSubsetByDocument)) {
      expect(existsSync(resolve(base, 'docs', document)), document).toBe(true);
      for (const key of items) expect(backlog.delete(key), key).toBe(true);
    }
    expect([...backlog], name).toEqual([]);
  }
  const empty = routes.admin.filter(route => route.target === 'v1.system.config.SystemGroupData'
    && route.method === 'GET' && route.path.endsWith('_data/:id')).map(route => 'GET ' + route.path).sort();
  expect(empty).toHaveLength(6);
  expect(snapshot.confirmedEmptyActions).toEqual(empty);
  const groups = snapshot.surfaces.admin.openContractSubsetByDocument['admin-legacy-sign-day-contract.md'];
  for (const action of empty) expect(groups).toContain(action);
  for (const stage of ['before', 'after'] as const) {
    for (const key of Object.keys(snapshot[stage]) as (keyof Counts)[])
      expect(Object.values(snapshot.surfaces).reduce((n, s) => n + s[stage][key], 0)).toBe(snapshot[stage][key]);
  }
});
