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
  baseline: string; authoritySha256: string; adminRoutesSha256: string; supplierRoutesSha256: string; consumerRoutesSha256: string;
  adminSupportingUploads: Record<string, string>;
  adminSupportingReads: Record<string, string>;
  before: Counts; after: Counts; surfaces: Record<string, Surface>; confirmedEmptyActions: string[];
  controllerReview: { absentSupplierFiles: Record<string,string[]>; undeclaredOnCommon: string[];
    adminMethodSha256: Record<string,string> };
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
  const consumer = read('src/routes/v1/index.ts');
  expect(snapshot.consumerRoutesSha256).toBe(sha(consumer));
  const raw = read('test/fixtures/consumer-coupon-image-predecessor-20261218.json');
  expect(sha(raw)).toBe('145fb029c66900bdc0f18ccb3eab2390b215ba7ac5f6fddc95fdb210fde97122');
  const route = JSON.parse(decoder.decode(raw)).sources[0] as {
    current: { bytes: number; sha256: string }; predecessor: { bytes: number; sha256: string };
  };
  const switchRaw = read('test/fixtures/consumer-account-switch-predecessor-20261220.json');
  expect(sha(switchRaw)).toBe('21d33c31b9d583109bb0e6b14f4a539e9a5e3cb403416a960b7e275dd32fa87f');
  const [switchRoute] = JSON.parse(decoder.decode(switchRaw)).sources;
  const cancelRaw = read('test/fixtures/consumer-account-cancellation-predecessor-20261220.json');
  expect(sha(cancelRaw)).toBe('e86fb167aea864b375accc9ab3fc08283be3adbea8c320ba00c74a8a35b76b77');
  const [cancelRoute] = JSON.parse(decoder.decode(cancelRaw)).sources;
  const storeRaw = read('test/fixtures/primary-store-login-route-predecessor-20261220.json');
  expect(sha(storeRaw)).toBe('a5d8bf3a4307e1c963a9ddde4e7653b26f82f912732860d8a5aa683813d60902');
  const [storeRoute] = JSON.parse(decoder.decode(storeRaw)).sources;
  expect(storeRoute.current.sha256).toBe(sha(consumer));
  expect(storeRoute.predecessor).toStrictEqual(cancelRoute.current);
  expect(cancelRoute.current.sha256).toBe(sha(consumer.subarray(0, cancelRoute.current.bytes)));
  expect(cancelRoute.predecessor).toStrictEqual(switchRoute.current);
  expect(switchRoute.current.sha256).toBe(sha(consumer.subarray(0, switchRoute.current.bytes)));
  expect(switchRoute.predecessor).toStrictEqual(route.current);
  expect(route.current.sha256).toBe(sha(consumer.subarray(0, route.current.bytes)));
  expect(sha(consumer.subarray(0, route.predecessor.bytes))).toBe(route.predecessor.sha256);
  const lines = decoder.decode(consumer.subarray(route.predecessor.bytes)).trimEnd().split('\n');
  expect(lines).toEqual([
    "import * as LegacyImageBase64 from '@/controllers/api/v1/LegacyImageBase64Controller';",
    "import * as BatchCoupon from '@/controllers/api/v1/BatchCouponController';",
    "v1Routes.post('/image_base64', LegacyImageBase64.convert);",
    "v1Routes.post('/coupon/receive/batch', authMiddleware({ force: true }), BatchCoupon.receive);",
    "import * as AccountSwitch from '@/controllers/api/v1/AccountSwitchController';",
    "v1Routes.post('/switch_h5', AccountSwitch.privateResponse, authMiddleware({ force: true, readOnly: true }), AccountSwitch.exchange);",
    "import * as AccountCancellation from '@/controllers/api/v1/AccountCancellationController';",
    "v1Routes.post('/cancel/user/prepare', AccountCancellation.privateResponse, authMiddleware({ force: true, readOnly: true }), AccountCancellation.prepare);",
    "v1Routes.get('/cancel/user', AccountCancellation.privateResponse, AccountCancellation.confirm);",
    "import * as PrimaryStoreLogin from '@/controllers/api/v1/PrimaryStoreLoginController';",
    "v1Routes.post('/store/manager/order/login', PrimaryStoreLogin.privateLogin, managerAuth, PrimaryStoreLogin.login);",
  ]);
  const consumerActions = {
    'GET /api/cancel/user': 'AccountCancellation.confirm',
    'POST /api/image_base64': 'LegacyImageBase64.convert',
    'POST /api/coupon/receive/batch': 'BatchCoupon.receive',
    'POST /api/switch_h5': 'AccountSwitch.exchange',
  };
  const supplierSource = read('src/routes/supplierapi.ts');
  expect(snapshot.supplierRoutesSha256).toBe(sha(supplierSource));
  const invoice = JSON.parse(decoder.decode(read('test/fixtures/supplier-invoice-route-predecessor-20261211.json'))) as {
    predecessorCommit: string; source: { current: { sha256: string }; inverseEdits: { after: string[]; before: string[] }[] };
  };
  expect(invoice.predecessorCommit).toBe(snapshot.baseline);
  const waybill = JSON.parse(decoder.decode(read('test/fixtures/supplier-waybill-route-predecessor-20261213.json'))) as {
    predecessorCommit: string; source: { current: { sha256: string }; predecessor: { sha256: string };
      inverseEdits: { after: string[]; before: string[] }[] };
  };
  expect(waybill.predecessorCommit).toBe('b9fd7ba9169addd4641d087dbda2c824fe51c923');
  const refusal = JSON.parse(decoder.decode(read('test/fixtures/supplier-refusal-route-predecessor-20261214.json'))) as typeof waybill;
  expect(refusal.predecessorCommit).toBe('b8eb3ff3dbb78d36027b7aa1fb32b6a20c3a391d');
  const copyright = JSON.parse(decoder.decode(read('test/fixtures/supplier-copyright-route-predecessor-20261214.json'))) as typeof waybill;
  expect(copyright.predecessorCommit).toBe('c2eceed526250a50348fa503a5703c99e206ad1a');
  const fulfillment = JSON.parse(decoder.decode(read('test/fixtures/supplier-fulfillment-route-predecessor-20261215.json'))) as typeof waybill;
  expect(fulfillment.predecessorCommit).toBe('54e8fd8b113071216e091402670c86b30d093473');
  expect(copyright.source.current).toStrictEqual(fulfillment.source.predecessor);
  const receipt = JSON.parse(decoder.decode(read('test/fixtures/supplier-receipt-route-predecessor-20261219.json'))) as typeof waybill;
  expect(receipt.predecessorCommit).toBe('56be69480d0758cf0618f1f9a7d5ec6340e43e28');
  expect(fulfillment.source.current).toStrictEqual(receipt.source.predecessor);
  const issued = JSON.parse(decoder.decode(read('test/fixtures/supplier-issued-label-route-predecessor-20261219.json'))) as typeof waybill;
  expect(issued.predecessorCommit).toBe('2c0fb734723fee3fefc383038c2fde05c0517113');
  expect(receipt.source.current).toStrictEqual(issued.source.predecessor);
  const customer = JSON.parse(decoder.decode(read('test/fixtures/supplier-customer-route-predecessor-20261219.json'))) as typeof waybill;
  expect(customer.predecessorCommit).toBe('e3a7249d689c53f71387ccb7c8af9c37cad516e9');
  expect(issued.source.current).toStrictEqual(customer.source.predecessor);
  const processing = JSON.parse(decoder.decode(read('test/fixtures/supplier-invoice-process-route-predecessor-20261219.json'))) as typeof waybill;
  expect(processing.predecessorCommit).toBe('453df697a0ef42ee103bec3883c9e6cbe5164062');
  expect(processing.source.predecessor).toStrictEqual(customer.source.current);
  const referral = JSON.parse(decoder.decode(read('test/fixtures/supplier-referral-route-predecessor-20261219.json'))) as typeof waybill;
  expect(referral.predecessorCommit).toBe('16882c4068909bd2a5c2d49099dbaee07a6553ae');
  expect(referral.source.predecessor).toStrictEqual(processing.source.current);
  const manual = JSON.parse(decoder.decode(read('test/fixtures/supplier-manual-dispatch-route-predecessor-20261219.json'))) as typeof waybill;
  expect(manual.predecessorCommit).toBe('52381a7399a9bf31870425e3aa559ee7deb8a2a0');
  expect(manual.source.predecessor).toStrictEqual(referral.source.current);
  expect(manual.source.current.sha256).toBe('36379e88f763ce43668b80a70850af6bd7c75b6894454c13f54a763d0b1e0b48');
  const pointRoutes = JSON.parse(decoder.decode(read('test/fixtures/supplier-integral-refund-route-predecessor-20261219.json'))) as typeof waybill;
  expect(pointRoutes.source.predecessor).toStrictEqual(manual.source.current);
  expect(pointRoutes.source.current.sha256).toBe('1cb39411572a816606417212aa5b9a24e4519b8d33a5a773b7a8b474d4635cad');
  const archives = JSON.parse(decoder.decode(read('test/fixtures/supplier-order-archive-route-predecessor-20261219.json'))) as typeof waybill;
  expect(archives.source.predecessor).toStrictEqual(pointRoutes.source.current);
  const videoRaw = read('test/fixtures/supplier-video-grant-route-predecessor-20261219.json');
  expect(sha(videoRaw)).toBe('4a8011d4cf3b05f10922335f7e95448119b5249bd784d894717c1ec12cd65c1d');
  const video = JSON.parse(decoder.decode(videoRaw)) as typeof waybill;
  expect(video.source.predecessor).toStrictEqual(archives.source.current);
  const visitsRaw = read('test/fixtures/supplier-visit-route-predecessor-20261219.json');
  expect(sha(visitsRaw)).toBe('bce35e5c8503bf77ba5b7632e86ae1d390d03ff52f176fe030febd127885aa06');
  const visits = JSON.parse(decoder.decode(visitsRaw)) as typeof waybill;
  expect(visits.source.predecessor).toStrictEqual(video.source.current);
  const loginRaw = read('test/fixtures/supplier-login-captcha-route-predecessor-20261219.json');
  expect(sha(loginRaw)).toBe('2e0e3533cf08f48e0c6a63d6582e572c799119bd9150a0c92925737c9b393ad0');
  const login = JSON.parse(decoder.decode(loginRaw)) as typeof waybill;
  expect(login.source.predecessor).toStrictEqual(visits.source.current);
  const currentLogin = decoder.decode(read('src/routes/supplierapi.ts'));
  const imageLine = "supplierapiRoutes.get('/captcha_store', exactSupplierRead, SupplierLoginCaptcha.imageCode);\n";
  expect(currentLogin.split('\n')[60]+'\n').toBe(imageLine);
  expect(sha(Buffer.from(currentLogin))).toBe(snapshot.supplierRoutesSha256);
  expect(sha(Buffer.from(currentLogin.replace(imageLine,'')))).toBe(login.source.current.sha256);
  const loginActions = {
    'GET /supplierapi/captcha_store':'SupplierLoginCaptcha.imageCode',
    'GET /supplierapi/ajcaptcha':'SupplierLoginCaptcha.challenge',
    'POST /supplierapi/ajcheck':'SupplierLoginCaptcha.verify',
  };
  for (const [method,name,line,target] of [['GET','ajcaptcha',22,'ajcaptcha'],['POST','ajcheck',24,'ajcheck'],
    ['GET','captcha_store',31,'captcha'],['POST','is_captcha',26,'getAjCaptcha']] as const) {
    expect(routes.supplier.filter(row=>row.path==='/supplierapi/'+name && row.method===method))
      .toMatchObject([{line,target:'Login/'+target}]);
  }
  expect(login.source.inverseEdits[2].after.map(line=>line.trim())).toEqual([
    "supplierapiRoutes.post('/is_captcha', exactLoginWrite, SupplierLoginCaptcha.enabled);",
    "supplierapiRoutes.get('/ajcaptcha', exactSupplierRead, SupplierLoginCaptcha.challenge);",
    "supplierapiRoutes.post('/ajcheck', exactLoginWrite, SupplierLoginCaptcha.verify);",
  ]);
  expect(visits.source.inverseEdits).toEqual([{start:362,before:[],
    after:["supplierapiRoutes.get('/user/visit_list/:id', SupplierCustomerRead.visits);\n"]}]);
  const visitPath = '/supplierapi/user/visit_list/:id';
  expect(routes.supplier.find(row => row.path === visitPath && row.method === 'GET'))
    .toMatchObject({line:437,target:'user.User/visitList'});
  expect(video.source.inverseEdits).toEqual([
    { start: 35, before: [], after: ["import { privateExactAdminRead as exactVideoRead } from '@/middleware/private-exact-admin-read';\n"] },
    { start: 121, before: [], after: ["supplierapiRoutes.use('/product/product/get_temp_keys', exactVideoRead);\n"] },
    { start: 162, before: [], after: ["supplierapiRoutes.get('/product/product/get_temp_keys', SupplierVideo.tempKeys);\n"] },
  ]);
  const videoKeys = '/supplierapi/product/product/get_temp_keys';
  expect(routes.supplier.find(row => row.path === videoKeys && row.method === 'GET'))
    .toMatchObject({ line: 193, target: 'product.StoreProduct/getTempKeys' });
  expect(archives.source.inverseEdits).toEqual([
    { start: 10, before: [], after: ["import * as SupplierOrderArchive from '@/controllers/supplier/SupplierOrderArchiveController';\n"] },
    { start: 96, before: [], after: ["supplierapiRoutes.use('/order/info/*', SupplierOrderArchive.privateResponse);\n",
      "supplierapiRoutes.use('/order/del/*', SupplierOrderArchive.privateResponse);\n",
      "supplierapiRoutes.use('/order/dels', SupplierOrderArchive.privateResponse);\n"] },
    { start: 335, before: [], after: ["supplierapiRoutes.delete('/order/del/:id', SupplierOrderArchive.remove);\n",
      "supplierapiRoutes.post('/order/dels', SupplierOrderArchive.batch);\n"] },
  ]);
  expect(routes.supplier.find(row => row.path === '/supplierapi/order/del/:id' && row.method === 'DELETE'))
    .toMatchObject({ line: 367, target: 'Order/del' });
  expect(routes.supplier.find(row => row.path === '/supplierapi/order/dels' && row.method === 'POST'))
    .toMatchObject({ line: 369, target: 'Order/del_orders' });
  const archiveActions = { 'DELETE /supplierapi/order/del/:id': 'SupplierOrderArchive.remove',
    'POST /supplierapi/order/dels': 'SupplierOrderArchive.batch' };
  expect(pointRoutes.source.inverseEdits).toEqual([
    { start: 10, before: [], after: ["import * as SupplierIntegralRefund from '@/controllers/supplier/SupplierOrderIntegralRefundController';\n"] },
    { start: 95, before: [], after: ["supplierapiRoutes.use('/order/refund_integral/*', SupplierIntegralRefund.privateResponse);\n"] },
    { start: 331, before: [], after: ["supplierapiRoutes.get('/order/refund_integral/:id', SupplierIntegralRefund.form);\n",
      "supplierapiRoutes.put('/order/refund_integral/:id', SupplierIntegralRefund.save);\n"] },
  ]);
  const pointPath = '/supplierapi/order/refund_integral/:id';
  expect(routes.supplier.find(row => row.path === pointPath && row.method === 'GET'))
    .toMatchObject({ line: 361, target: 'Order/refund_integral' });
  expect(routes.supplier.find(row => row.path === pointPath && row.method === 'PUT'))
    .toMatchObject({ line: 363, target: 'Order/update_refund_integral' });
  const pointActions = { ['GET ' + pointPath]: 'SupplierIntegralRefund.form', ['PUT ' + pointPath]: 'SupplierIntegralRefund.save' };
  expect(manual.source.inverseEdits).toEqual([
    { start: 9, before: [], after: ["import * as SupplierManualBatch from '@/controllers/supplier/SupplierManualBatchController';\n"] },
    { start: 93, before: [], after: ["supplierapiRoutes.use('/order/hand/batch_delivery', SupplierManualBatch.privateResponse);\n"] },
    { start: 360, before: [], after: ["supplierapiRoutes.get('/order/hand/batch_delivery', SupplierManualBatch.submit);\n"] },
  ]);
  const manualPath = '/supplierapi/order/hand/batch_delivery';
  expect(routes.supplier.find(row => row.path === manualPath && row.method === 'GET'))
    .toMatchObject({ line: 351, target: 'Order/hand_batch_delivery' });
  const manualActions = { ['GET ' + manualPath]: 'SupplierManualBatch.submit' };
  expect(referral.source.inverseEdits).toEqual([{ start: 346, before: [],
    after: ["supplierapiRoutes.get('/user/spread_list/:id', SupplierCustomerRead.referrals);\n"] }]);
  const referralActions = { 'GET /supplierapi/user/spread_list/:id': 'SupplierCustomerRead.referrals' };
  const invoiceProcessing = Object.fromEntries(processing.source.inverseEdits.flatMap(edit => {
    expect(edit.before).toStrictEqual([]);
    return edit.after.flatMap(line => {
      const match = /^supplierapiRoutes\.post\('([^']+)', (SupplierInvoiceProcess\.save)\);\n$/u.exec(line);
      return match ? [['POST /supplierapi' + match[1], match[2]]] : [];
    });
  }));
  expect(invoiceProcessing).toStrictEqual({ 'POST /supplierapi/order/invoice/set/:id': 'SupplierInvoiceProcess.save' });
  const customerActions = Object.fromEntries(customer.source.inverseEdits.flatMap(edit => {
    expect(edit.before).toStrictEqual([]);
    return edit.after.flatMap(line => {
      const match = /^supplierapiRoutes\.get\('([^']+)', (SupplierCustomerRead\.(?:detail|summary))\);\n$/u.exec(line);
      return match ? [['GET /supplierapi' + match[1], match[2]]] : [];
    });
  }));
  expect(customerActions).toStrictEqual({
    'GET /supplierapi/user/user/:id': 'SupplierCustomerRead.detail',
    'GET /supplierapi/user/one_info/:id': 'SupplierCustomerRead.summary',
  });
  const receiptActions = Object.fromEntries(receipt.source.inverseEdits.flatMap(edit => {
    expect(edit.before).toStrictEqual([]);
    return edit.after.flatMap(line => {
      const match = /^supplierapiRoutes\.get\('([^']+)', (SupplierReceipt\.[a-zA-Z]+)\);\n$/u.exec(line);
      return match ? [['GET /supplierapi' + match[1], match[2]]] : [];
    });
  }));
  expect(receiptActions).toStrictEqual({ 'GET /supplierapi/order/print/:id': 'SupplierReceipt.submit' });
  const issuedActions = Object.fromEntries(issued.source.inverseEdits.flatMap(edit => {
    expect(edit.before).toStrictEqual([]);
    return edit.after.flatMap(line => {
      const match = /^supplierapiRoutes\.get\('([^']+)', (SupplierWaybillRead\.issuedLabel)\);\n$/u.exec(line);
      return match ? [['GET /supplierapi' + match[1], match[2]]] : [];
    });
  }));
  expect(issuedActions).toStrictEqual({ 'GET /supplierapi/order/order_dump/:order_id': 'SupplierWaybillRead.issuedLabel' });
  const fulfillmentActions = Object.fromEntries(fulfillment.source.inverseEdits.flatMap(edit => {
    expect(edit.before).toStrictEqual([]);
    return edit.after.flatMap(line => {
      const match = /^supplierapiRoutes\.(get|put)\('([^']+)', (Supplier(?:CategoryQuickEdit|Delivery|WaybillRead)\.[a-zA-Z]+)\);\n$/u.exec(line);
      return match ? [[match[1].toUpperCase() + ' /supplierapi' + match[2], match[3]]] : [];
    });
  }));
  expect(fulfillmentActions).toStrictEqual({
    'GET /supplierapi/order/delivery/list': 'SupplierDelivery.list',
    'GET /supplierapi/order/expr/temp': 'SupplierWaybillRead.exprTemplates',
    'PUT /supplierapi/product/category/set_category/:id': 'SupplierCategoryQuickEdit.update',
  });
  expect(refusal.source.current).toStrictEqual(copyright.source.predecessor);
  const branding = Object.fromEntries(copyright.source.inverseEdits.flatMap(edit => {
    expect(edit.before).toStrictEqual([]);
    return edit.after.flatMap(line => {
      const match = /^supplierapiRoutes\.get\('([^']+)', (SupplierCopyright\.[a-zA-Z]+)\);\n$/u.exec(line);
      return match ? [['GET /supplierapi' + match[1], match[2]]] : [];
    });
  }));
  expect(branding).toStrictEqual({ 'GET /supplierapi/copyright': 'SupplierCopyright.read' });
  expect(waybill.source.current).toStrictEqual(refusal.source.predecessor);
  const refusalActions = Object.fromEntries(refusal.source.inverseEdits.flatMap(edit => {
    expect(edit.before).toStrictEqual([]);
    return edit.after.flatMap(line => {
      const match = /^supplierapiRoutes\.(get|put)\('([^']+)', (SupplierOrderRefusal\.[a-zA-Z]+)\);\n$/u.exec(line);
      return match ? [[match[1].toUpperCase() + ' /supplierapi' + match[2], match[3]]] : [];
    });
  }));
  expect(refusalActions).toStrictEqual({
    'GET /supplierapi/order/no_refund/:id': 'SupplierOrderRefusal.form',
    'PUT /supplierapi/order/no_refund/:id': 'SupplierOrderRefusal.save',
  });
  expect(waybill.source.predecessor).toStrictEqual(invoice.source.current);
  const waybillReads = Object.fromEntries(waybill.source.inverseEdits.flatMap(edit => {
    expect(edit.before).toStrictEqual([]);
    return edit.after.flatMap(line => {
      const match = /^supplierapiRoutes\.get\('([^']+)', (SupplierWaybillRead\.[a-zA-Z]+)\);\n$/u.exec(line);
      return match ? [['GET /supplierapi' + match[1], match[2]]] : [];
    });
  }));
  expect(waybillReads).toStrictEqual({
    'GET /supplierapi/order/sheet_info': 'SupplierWaybillRead.sheetInfo',
    'GET /supplierapi/order/express/temp': 'SupplierWaybillRead.templates',
  });
  const invoiceReads = Object.fromEntries(invoice.source.inverseEdits.flatMap(edit => {
    expect(edit.before).toStrictEqual([]);
    return edit.after.flatMap(line => {
      const match = /^supplierapiRoutes\.get\('([^']+)', (SupplierInvoiceRead\.[a-zA-Z]+)\);\n$/u.exec(line);
      return match ? [['GET /supplierapi' + match[1], match[2]]] : [];
    });
  }));
  expect(invoiceReads).toStrictEqual({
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
  // The browser scanner removes '?' as a query separator. Pin its exact
  // spelling as well as the Hono optional parameter and the PHP original.
  const diySave = 'POST /adminapi/diy/save/[:id]';
  const scannedSave = 'POST /adminapi/diy/save/:id';
  expect(additions[scannedSave]).toBe('AdminLegacyDiySave.save');
  expect(Object.hasOwn(additions, diySave)).toBe(false);
  additions[diySave] = additions[scannedSave];
  delete additions[scannedSave];
  const helpers = {
    'GET /adminapi/work/welcome/context': 'AdminWelcomeRead.context',
    'GET /adminapi/work/welcome/reservation': 'AdminWelcomeRead.reservation',
  };
  expect(snapshot.adminSupportingReads).toStrictEqual(helpers);
  const uploads = { 'POST /adminapi/product/product/import_card/file': 'AdminCardFile.upload' };
  expect(snapshot.adminSupportingUploads).toStrictEqual(uploads);
  for (const [key, name] of Object.entries({ ...helpers, ...uploads })) {
    expect(additions[key]).toBe(name);
    expect(routes.admin.some(row => row.method + ' ' + row.path === key)).toBe(false);
    delete additions[key];
  }
  const supportPosts = ['/api/cancel/user/prepare','/api/store/manager/order/login'];
  for (const path of supportPosts) {
    expect(routes.api.some(row=>row.method==='POST' && row.path===path)).toBe(false);
    expect(consumerActions).not.toHaveProperty('POST '+path);
  }
  for (const [name, surface] of Object.entries(snapshot.surfaces)) {
    const { before, after, addedExecutable, retired, unavailable, actionableRemaining } = surface;
    const inserted = Object.keys(addedExecutable);
    expect(addedExecutable).toStrictEqual(name === 'admin' ? additions : name === 'supplier' ? { ...invoiceReads, ...waybillReads, ...refusalActions, ...branding, ...fulfillmentActions, ...receiptActions, ...issuedActions, ...customerActions, ...invoiceProcessing, ...referralActions, ...manualActions, ...pointActions, ...archiveActions, ...loginActions, ['GET ' + visitPath]: 'SupplierCustomerRead.visits', ['GET ' + videoKeys]: 'SupplierVideo.tempKeys' } : name === 'api' ? consumerActions : {});
    expect(after).toEqual({ ...before, ts: before.ts + inserted.length + (name === 'admin' ? 3 : name === 'api' ? supportPosts.length : 0), matched: before.matched + inserted.length,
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
  expect(snapshot.confirmedEmptyActions).toEqual(['GET /adminapi/index', ...empty]);
  const groups = snapshot.surfaces.admin.openContractSubsetByDocument['admin-legacy-sign-day-contract.md'];
  for (const action of empty) expect(groups).toContain(action);
  for (const stage of ['before', 'after'] as const) {
    for (const key of Object.keys(snapshot[stage]) as (keyof Counts)[])
      expect(Object.values(snapshot.surfaces).reduce((n, s) => n + s[stage][key], 0)).toBe(snapshot[stage][key]);
  }
});

it('checks the original action labels against the archived Admin source as well as the path inventory', () => {
  const file = JSON.parse(decoder.decode(read('audit/bargain-records-source-binding-20261027.json')))
    .PHP_sources.find((entry: { file: string }) => entry.file === 'route/admin.php');
  expect(sha(Buffer.from(file.raw_utf8))).toBe('8350eca9e328ed615cea117089589274d7e262324b979af588a714415f522652');
  const lines = file.raw_utf8.split('\n');
  for (const [line, method, suffix, action, label, handler] of [
    [2023,'PUT','set_up/:id','outSetUpSave','设置推送接口','save'],
    [2025,'POST','text_out_url','textOutUrl','测试获取token接口','probe'],
  ] as const) {
    const path = '/adminapi/setting/system_out/' + suffix, target = 'v1.out.SystemOut/' + action;
    expect(lines[line-1]).toContain(`Route::${method.toLowerCase()}('system_out/${suffix}', '${target}')`);
    expect(lines[line-1]).toContain(`'real_name' => '${label}'`);
    expect(routes.admin.find(row=>row.method===method && row.path===path)).toMatchObject({line,target});
    expect(snapshot.surfaces.admin.addedExecutable[method+' '+path]).toBe('AdminOutPush.'+handler);
  }
  for (const [line, method, suffix, action, label, handler] of [
    [1860,'GET','save_type/:type','uploadType','选择存储方式','restore'],
    [1866,'GET','form/:type','getConfigForm','获取云存储配置表单','form'],
    [1870,'POST','config','saveConfig','保存云存储配置','save'],
    [1864,'GET','create/:type','create','获取云存储创建表单','form'],
    [1872,'PUT','synch/:type','synch','同步云存储列表','sync'],
    [1878,'POST',':type','save','保存云存储数据','save'],
  ] as const) {
    const path = '/adminapi/setting/config/storage/' + suffix, target = 'v1.system.config.SystemStorage/' + action;
    expect(lines[line-1]).toContain(`Route::${method.toLowerCase()}('config/storage/${suffix}', '${target}')`);
    expect(lines[line-1]).toContain(`'real_name' => '${label}'`);
    expect(routes.admin.find(row=>row.method===method && row.path===path)).toMatchObject({line,target});
    const controller=line===1872?'AdminStorageInventory.':line===1860?'AdminDirectStorage.':line===1866 || line===1870?'AdminStorageProfile.':'AdminStorageCreation.';
    expect(snapshot.surfaces.admin.addedExecutable[method+' '+path]).toBe(controller+handler);
  }
  for (const [line, prefix, target, handler] of [
    [1386, '', 'v1.order.StoreOrder/pay_offline', 'confirm'],
    [2507, 'supplier/', 'v1.supplier.StoreOrder/pay_offline', 'confirmSupplier'],
  ] as const) {
    const path = '/adminapi/' + prefix + 'order/pay_offline/:id';
    expect(lines[line-1].trim()).toBe(`Route::post('pay_offline/:id', '${target}')->name('StoreOrderorPayOffline')->option(['real_name' => '线下支付']);`);
    expect(routes.admin.find(row=>row.method==='POST' && row.path===path)).toMatchObject({line,target});
    expect(snapshot.surfaces.admin.addedExecutable['POST '+path]).toBe('AdminLegacyOfflinePayment.'+handler);
  }
  for (const [line, path, target, label] of [
    [425, 'routine', 'v1.wechat.RoutineTemplate', '删除小程序订阅消息'],
    [435, 'wechat/template', 'v1.wechat.WechatTemplate', '删除公众号模版消息'],
  ] as const) {
    const url = '/adminapi/app/' + path + '/:id';
    expect(routes.admin.find(row => row.method === 'DELETE' && row.path === url)).toMatchObject({ line, target });
    expect(lines[line - 1]).toContain("Route::resource('" + path + "', '" + target + "')");
    expect(lines[line + 6].trim()).toBe("'delete' => '" + label + "'");
    expect(snapshot.surfaces.admin.addedExecutable).toHaveProperty('DELETE ' + url);
  }
  for (const [line, path, target, label] of [
    [1295,'sms/is_login','v1.notification.sms.SmsConfig/is_login','查看短信账号是否登录'],
    [1303,'sms/temp','v1.notification.sms.SmsTemplateApply/index','短信模板列表'],
    [1309,'sms/public_temp','v1.notification.sms.SmsPublicTemp/index','公共短信模板列表'],
    [1711,'sms/temps','v1.serve.Sms/temps','一号通获取短信模板'],
    [1715,'sms/apply_record','v1.serve.Sms/applyRecord','一号通获取申请记录'],
  ] as const) {
    expect(lines[line - 1].trim()).toEqual(`Route::get('${path}', '${target}')->option(['real_name' => '${label}']);`);
    const url = '/adminapi/' + (line < 1400 ? 'notify/' : 'serve/') + path;
    expect(routes.admin.find(row => row.method === 'GET' && row.path === url)).toMatchObject({line, target});
  }
  expect(lines[2135].trim()).toBe("Route::get('backup/file_list', 'v1.system.SystemDatabackup/fileList')->option(['real_name' => '数据库备份记录']);");
  expect(routes.admin.find(row => row.method === 'GET' && row.path === '/adminapi/system/backup/file_list'))
    .toMatchObject({line:2136, target:'v1.system.SystemDatabackup/fileList'});
  const service = JSON.parse(decoder.decode(read('audit/admin-profile-source-binding-20261025.json')))
    .PHP_sources.find((entry: { file: string }) => entry.file === 'app/services/system/admin/SystemAdminServices.php');
  expect(sha(Buffer.from(service.raw_utf8))).toBe('968cde386e8c74721de5ab32bf860dbadd16c60d0ed5a87652fb7f12322c9998');
  expect(service.raw_utf8.split('\n')[71]).toContain('phoneByAdmin($account, $adminType)');
  expect(service.raw_utf8.split('\n').slice(443,450).join('\n')).toContain('$adminInfo->pwd = $this->passwordHash($newPwd)');
  for(const [line,path,target,label,handler] of [
    [34,'mobile_login','mobileLogin','短信登录','login'],[36,'reset_pwd','resetPwd','短信重置密码','reset'],
  ] as const) {
    expect(lines[line-1].trim()).toBe(`Route::post('${path}', 'Login/${target}')->name('${target}')->option(['real_name' => '${label}']);`);
    expect(snapshot.surfaces.admin.addedExecutable['POST /adminapi/'+path]).toBe('AdminPhoneAccess.'+handler);
  }
  const secure = service.raw_utf8.split('\n').slice(111,124).join('\n');
  expect(secure).toContain('verifyLogin($account, $password, false, 1, true)');
  expect(secure).toContain("compact('phone', 'secure_key')");
  for (const [line,path,target,label,handler] of [
    [40,'login/secure','secure','登录安全验证','loginSecure'],[42,'verify','verify','获取短信验证码','loginVerify'],
  ] as const) {
    expect(lines[line-1].trim()).toBe(`Route::post('${path}', 'Login/${target}')->option(['real_name' => '${label}']);`);
    expect(snapshot.surfaces.admin.addedExecutable['POST /adminapi/'+path]).toBe('AdminController.'+handler);
  }
  expect(lines[628].trim()).toBe("Route::get('memberCard/:id', 'v1.other.export.ExportExcel/memberCard')->option(['real_name' => '会员卡导出']);");
  expect(routes.admin.filter(row=>row.path==='/adminapi/export/memberCard/:id' && row.method==='GET'))
    .toMatchObject([{line:629,target:'v1.other.export.ExportExcel/memberCard'}]);
  expect(snapshot.surfaces.admin.addedExecutable['GET /adminapi/export/memberCard/:id']).toBe('AdminLegacyMembership.exportCards');
  expect(lines[47].trim()).toBe("Route::get('captcha_pro', 'Login/captcha')->name('')->option(['real_name' => '获取验证码']);");
  expect(routes.admin.filter(row=>row.path==='/adminapi/captcha_pro' && row.method==='GET')).toMatchObject([{line:48,target:'Login/captcha'}]);
  expect(snapshot.surfaces.admin.addedExecutable['GET /adminapi/captcha_pro']).toBe('AdminLoginCaptcha.imageCode');
  expect(lines[25].trim()).toBe("Route::get('ajcaptcha', 'Login/ajcaptcha')->name('ajcaptcha');");
  expect(lines[27].trim()).toBe("Route::post('ajcheck', 'Login/ajcheck')->name('ajcheck');");
  expect(lines[29].trim()).toBe("Route::post('is_captcha', 'Login/getAjCaptcha')->name('getAjCaptcha');");
  for (const [channel,line,controller] of [['routine',348,'RoutineTemplate'],['wechat',350,'WechatTemplate']] as const) {
    const path = '/adminapi/app/'+channel+'/syncSubscribe';
    expect(lines[line-1]).toContain("Route::get('"+channel+"/syncSubscribe', 'v1.wechat."+controller+"/syncSubscribe')");
    expect(routes.admin.filter(row=>row.method==='GET' && row.path===path))
      .toMatchObject([{line,target:'v1.wechat.'+controller+'/syncSubscribe'}]);
    expect(snapshot.surfaces.admin.addedExecutable['GET '+path]).toBe('AdminWechatTemplateSync.'+channel);
  }
  expect(lines[420].trim()).toBe("Route::get('routine/info', 'v1.wechat.RoutineTemplate/getDownloadInfo')->option(['real_name' => '下载小程序页面数据']);");
  expect(lines[422].trim()).toBe("Route::post('routine/download', 'v1.wechat.RoutineTemplate/downloadTemp')->option(['real_name' => '下载小程序模版']);");
  expect(routes.admin.find(row => row.method === 'GET' && row.path === '/adminapi/app/routine/info'))
    .toMatchObject({line:421, target:'v1.wechat.RoutineTemplate/getDownloadInfo'});
  expect(routes.admin.find(row => row.method === 'POST' && row.path === '/adminapi/app/routine/download'))
    .toMatchObject({line:423, target:'v1.wechat.RoutineTemplate/downloadTemp'});
  expect(lines[62].trim()).toBe("Route::get('backup/download', 'v1.system.SystemDatabackup/downloadFile')->option(['real_name' => '下载表备份记录']);");
  expect(routes.admin.find(row => row.method === 'GET' && row.path === '/adminapi/backup/download'))
    .toMatchObject({line:63,target:'v1.system.SystemDatabackup/downloadFile'});
  expect(snapshot.surfaces.admin.addedExecutable['GET /adminapi/backup/download']).toBe('AdminDatabaseCatalog.download');
  for (const [line,action,method,handler] of [[808,'audit','audit','audit'],[810,'resestAudit','resetAudit','withdraw']] as const) {
    const target = 'v1.marketing.live.LiveGoods/'+method, path = '/adminapi/live/goods/'+action+'/:id';
    expect(lines[line-1]).toContain("Route::get('goods/"+action+"/:id', '"+target+"')");
    expect(routes.admin.filter(row=>row.method==='GET' && row.path===path)).toMatchObject([{line,target}]);
    expect(snapshot.surfaces.admin.addedExecutable['GET '+path]).toBe('AdminLiveGoodsReview.'+handler);
  }
  for (const [line,verb,suffix,method,handler] of [
    [804,'POST','goods/add','LiveGoods/add','save'],
    [802,'POST','goods/create','LiveGoods/create','create'],
    [812,'DELETE','goods/del/:id','LiveGoods/delete','remove'],
    [820,'POST','room/add','LiveRoom/add','createRoom'],
    [824,'POST','room/add_goods','LiveRoom/addGoods','importGoods'],
  ] as const) {
    const target = 'v1.marketing.live.'+method, path = '/adminapi/live/'+suffix;
    expect(lines[line-1]).toContain("Route::"+verb.toLowerCase()+"('"+suffix+"', '"+target+"')");
    expect(routes.admin.filter(row=>row.method===verb && row.path===path)).toMatchObject([{line,target}]);
    expect(snapshot.surfaces.admin.addedExecutable[verb+' '+path]).toBe('AdminLiveCatalog.'+handler);
  }
  expect(lines[1881]).toContain("Route::put('config/storage/status/:id', 'v1.system.config.SystemStorage/status')");
  expect(routes.admin.filter(row=>row.method==='PUT' && row.path==='/adminapi/setting/config/storage/status/:id'))
    .toMatchObject([{line:1882,target:'v1.system.config.SystemStorage/status'}]);
  expect(lines[166].trim()).toBe("Route::post('group_template/sendMessage', 'GroupTemplate/sendMessage')->option(['real_name' => '提醒发送']);");
  expect(routes.admin.filter(row=>row.method==='POST' && row.path==='/adminapi/work/group_template/sendMessage'))
    .toMatchObject([{line:167,target:'GroupTemplate/sendMessage'}]);
  expect(snapshot.surfaces.admin.addedExecutable['POST /adminapi/work/group_template/sendMessage']).toBe('AdminWorkTemplateHistory.remind');
  expect(lines[198].trim()).toBe("Route::resource('group_template_chat', 'GroupTemplate')->except(['create', 'edit', 'update'])->option([");
  expect(routes.admin.filter(row=>row.method==='POST' && row.path==='/adminapi/work/group_template_chat'))
    .toMatchObject([{line:199,target:'GroupTemplate',kind:'resource'}]);
  expect(snapshot.surfaces.admin.addedExecutable['POST /adminapi/work/group_template_chat']).toBe('AdminLegacyWorkDirectory.createTemplate');
  expect(routes.admin.find(row=>row.method==='DELETE' && row.path==='/adminapi/work/group_template_chat/:id'))
    .toMatchObject({line:199,target:'GroupTemplate'});
  expect(snapshot.surfaces.admin.addedExecutable['DELETE /adminapi/work/group_template_chat/:id']).toBe('AdminWorkTemplateHistory.remove');
  for (const [method,op,handler,line] of [['PUT','backup','backup',2134],['POST','import','restore',2140]] as const) {
    const path='/adminapi/system/backup/'+op;
    expect(lines[line-1]).toContain(`Route::${method.toLowerCase()}('backup/${op}', 'v1.system.SystemDatabackup/${op}')`);
    expect(routes.admin.filter(row=>row.method===method && row.path===path))
      .toMatchObject([{line,target:'v1.system.SystemDatabackup/'+op}]);
    expect(snapshot.surfaces.admin.addedExecutable[method+' '+path]).toBe('AdminDatabaseCatalog.'+handler);
  }
  for (const [index,op] of ['optimize','repair'].entries()) {
    const line=2130+index*2,path='/adminapi/system/backup/'+op;
    expect(lines[line-1]).toContain(`Route::put('backup/${op}', 'v1.system.SystemDatabackup/${op}')`);
    expect(routes.admin.filter(row=>row.method==='PUT' && row.path===path))
      .toMatchObject([{line,target:'v1.system.SystemDatabackup/'+op}]);
    expect(snapshot.surfaces.admin.addedExecutable['PUT '+path]).toBe('AdminDatabaseCatalog.'+op);
  }
  expect(lines[2137].trim()).toBe("Route::delete('backup/del_file', 'v1.system.SystemDatabackup/delFile')->option(['real_name' => '删除数据库备份记录']);");
  expect(routes.admin.find(row => row.method === 'DELETE' && row.path === '/adminapi/system/backup/del_file'))
    .toMatchObject({line:2138,target:'v1.system.SystemDatabackup/delFile'});
  expect(snapshot.surfaces.admin.addedExecutable['DELETE /adminapi/system/backup/del_file']).toBe('AdminDatabaseCatalog.erase');
  expect(lines[2147].trim()).toBe("Route::post('replace_site_url', 'v1.system.SystemClearData/replaceSiteUrl')->option(['real_name' => '域名替换']);");
  const caller = JSON.parse(decoder.decode(read('audit/config-class-author-source-binding-20261025.json'))) as {
    PHP_sources:{file:string;raw_utf8:string;sha256:string}[]};
  const clients = caller.PHP_sources.filter(x=>x.file==='view/admin/src/api/system.js');
  expect(clients).toHaveLength(1);
  const script = clients[0].raw_utf8;
  expect(sha(Buffer.from(script))).toBe('4e46fe5beffb82ac8d44923e4d9b545b03834fed13fe438ba67b922bc2b4ff5a');
  expect(script.split('\n').slice(603,611).map(line=>line.trim())).toEqual([
    '* @description 清除数据-预热营销商品库存','*/','export function hotProductStock() {','return request({',
    'url: `system/hot_product_stock`,',"method: 'post'",'});','}']);
  for(const [line,suffix,action,call] of [[2163,'save','save',654],[2165,'update/:id','update',668]] as const){
    const path='/adminapi/system/timer/'+suffix;
    expect(lines[line-1]).toContain("Route::post('timer/"+suffix+"', 'v1.system.SystemTimer/"+action+"')");
    expect(routes.admin.filter(row=>row.method==='POST' && row.path===path))
      .toMatchObject([{line,target:'v1.system.SystemTimer/'+action}]);
    expect(script.split('\n').slice(call-1,call+2).map(line=>line.trim())).toEqual([
      'url: `system/timer/'+suffix.replace(':id','${id}')+'`,',"method: 'post',",'data']);
    expect(snapshot.surfaces.admin.addedExecutable['POST '+path]).toBe('AdminShelfSchedule.'+action);
  }
  const shelfPath='/adminapi/system/timer/set_show/:id/:is_show';
  expect(lines[2158]).toContain("Route::get('timer/set_show/:id/:is_show', 'v1.system.SystemTimer/set_show')");
  expect(script.split('\n').slice(629,634).map(line=>line.trim())).toEqual([
    'export function showTimer(id, is_open) {','return request({','url: `system/timer/set_show/${id}/${is_open}`','});','}']);
  expect(routes.admin.filter(row=>row.method==='GET' && row.path===shelfPath))
    .toMatchObject([{line:2159,target:'v1.system.SystemTimer/set_show'}]);
  expect(snapshot.surfaces.admin.addedExecutable['GET '+shelfPath]).toBe('AdminShelfTimer.setOpen');
  const warmPath='/adminapi/system/hot_product_stock';
  expect(lines[2149]).toContain("Route::post('hot_product_stock', 'v1.system.SystemClearData/hotProductStock')");
  expect(routes.admin.filter(row=>row.method==='POST' && row.path===warmPath))
    .toMatchObject([{line:2150,target:'v1.system.SystemClearData/hotProductStock'}]);
  expect(snapshot.surfaces.admin.addedExecutable['POST '+warmPath]).toBe('AdminMarketingStock.warm');
  const originPath='/adminapi/system/replace_site_url';
  expect(routes.admin.filter(row=>row.method==='POST' && row.path===originPath))
    .toMatchObject([{line:2148,target:'v1.system.SystemClearData/replaceSiteUrl'}]);
  expect(snapshot.surfaces.admin.addedExecutable['POST '+originPath]).toBe('AdminUploadOrigin.replace');
  expect(lines[2145].trim()).toBe("Route::get('refresh_cache/log', 'v1.system.log.Clear/delete_log')->option(['real_name' => '清除系统日志']);");
  const importPath='/adminapi/product/import_erp_product';
  expect(routes.admin.filter(row=>row.method==='POST' && row.path===importPath))
    .toMatchObject([{line:1499,target:'v1.product.StoreProduct/import_erp_product'}]);
  expect(snapshot.surfaces.admin.addedExecutable['POST '+importPath]).toBe('AdminErpProductImport.importSheet');
  const clearPath='/adminapi/system/clear/:type';
  expect(lines[2141].trim()).toBe("Route::get('clear/:type', 'v1.system.SystemClearData/index')->option(['real_name' => '清除用户数据']);");
  expect(routes.admin.filter(row=>row.method==='GET' && row.path===clearPath))
    .toMatchObject([{line:2142,target:'v1.system.SystemClearData/index'}]);
  expect(snapshot.surfaces.admin.addedExecutable['GET '+clearPath]).toBe('AdminRecycleClear.clear');
  const logPath='/adminapi/system/refresh_cache/log';
  expect(routes.admin.filter(row=>row.method==='GET' && row.path===logPath))
    .toMatchObject([{line:2146,target:'v1.system.log.Clear/delete_log'}]);
  expect(snapshot.surfaces.admin.addedExecutable['GET '+logPath]).toBe('AdminSystemLogArchive.clear');
  expect(lines[2143].trim()).toBe("Route::get('refresh_cache/cache', 'v1.system.log.Clear/refresh_cache')->option(['real_name' => '清除系统缓存']);");
  expect(routes.admin.find(row => row.method === 'GET' && row.path === '/adminapi/setting/city/clean_cache'))
    .toMatchObject({line:1806, target:'v1.other.CityArea/clean_cache'});
  expect(snapshot.surfaces.admin.addedExecutable['GET /adminapi/setting/city/clean_cache']).toBe('AdminSystemCache.clearCity');
  expect(routes.admin.find(row => row.method === 'GET' && row.path === '/adminapi/system/refresh_cache/cache'))
    .toMatchObject({line:2144, target:'v1.system.log.Clear/refresh_cache'});
  expect(lines[1544].trim()).toBe("Route::post('crawl', 'v1.product.CopyTaobao/get_request_contents')->option(['real_name' => '获取采集商品数据']);");
  expect(routes.admin.find(row => row.method === 'GET' && row.path === '/adminapi/user/user/syncUsers'))
    .toMatchObject({line:2199,target:'v1.user.user/syncWechatUsers'});
  expect(snapshot.surfaces.admin.addedExecutable['GET /adminapi/user/user/syncUsers']).toBe('AdminWechatFollowerSync.sync');
  expect(routes.admin.find(row => row.method === 'POST' && row.path === '/adminapi/product/crawl'))
    .toMatchObject({line:1545, target:'v1.product.CopyTaobao/get_request_contents'});
  expect(snapshot.surfaces.admin.addedExecutable['POST /adminapi/product/crawl']).toBe('AdminLegacyProductCopyConfig.crawl');
  expect(lines[1548].trim()).toBe("Route::post('crawl/save', 'v1.product.CopyTaobao/save_product')->option(['real_name' => '保存采集商品数据']);");
  expect(routes.admin.find(row => row.method === 'POST' && row.path === '/adminapi/product/crawl/save'))
    .toMatchObject({line:1549, target:'v1.product.CopyTaobao/save_product'});
  expect(lines[1546].trim()).toBe("Route::post('copy', 'v1.product.CopyTaobao/copyProduct')->option(['real_name' => '复制其他平台商品']);");
  expect(routes.admin.find(row => row.method === 'POST' && row.path === '/adminapi/product/copy'))
    .toMatchObject({line:1547, target:'v1.product.CopyTaobao/copyProduct'});
  const welcome = '/adminapi/work/welcome/:id';
  expect(routes.admin.find(row => row.method === 'GET' && row.path === welcome)).toMatchObject({ line: 179, target: 'Welcome' });
  expect(lines[178]).toContain("Route::resource('welcome', 'Welcome')->except(['create', 'edit'])");
  expect(lines[181].trim()).toBe("'read' => '获取创建欢迎语',");
  expect(snapshot.surfaces.admin.addedExecutable['GET ' + welcome]).toBe('AdminWelcomeRead.detail');
  const productGroup = '/adminapi/product/label_cate/:id';
  expect(routes.admin.find(row => row.method === 'GET' && row.path === productGroup))
    .toMatchObject({ line: 1610, target: 'v1.product.label.StoreProductLabelCate' });
  expect(lines[1609]).toContain("Route::resource('label_cate', 'v1.product.label.StoreProductLabelCate')");
  expect(lines[1611].trim()).toBe("'read' => '获取商品标签分类详情',");
  expect(snapshot.surfaces.admin.addedExecutable['GET ' + productGroup]).toBe('AdminProductLabels.categoryDetail');
  const sortProduct = '/adminapi/product/product/set_product/:id';
  expect(routes.admin.find(row => row.method === 'PUT' && row.path === sortProduct)).toMatchObject({ line: 1519, target: 'v1.product.StoreProduct/set_product' });
  expect(lines[1518]).toContain("Route::put('product/set_product/:id', 'v1.product.StoreProduct/set_product')");
  expect(lines[1518]).toContain("'real_name' => '商品快速编辑'");
  expect(snapshot.surfaces.admin.addedExecutable['PUT ' + sortProduct]).toBe('AdminLegacyProductQuick.sort');
  for (const [line, prefix, action, handler] of [
    [1352, 'order', 'delivery', 'whole'],
    [1356, 'order', 'split_delivery', 'split'],
    [2481, 'supplier/order', 'delivery', 'supplierWhole'],
    [2473, 'supplier/order', 'split_delivery', 'supplierSplit'],
  ] as const) {
    const url = '/adminapi/' + prefix + '/' + action + '/:id';
    const target = (prefix === 'order' ? 'v1.order.' : 'v1.supplier.') + 'StoreOrder/' +
      (action === 'delivery' ? 'update_delivery' : action);
    expect(routes.admin.find(row => row.method === 'PUT' && row.path === url)).toMatchObject({ line, target });
    expect(lines[line - 1]).toContain("Route::put('" + action + "/:id', '" + target + "')");
    expect(snapshot.surfaces.admin.addedExecutable['PUT ' + url]).toBe('AdminLegacyDispatch.' + handler);
  }
  for (const [prefix, target, line, handler] of [
    ['', 'v1.order.StoreOrder', 1436, 'platform'], ['supplier/', 'v1.supplier.StoreOrder', 2501, 'supplier'],
  ] as const) {
    const url = '/adminapi/' + prefix + 'order/hand/batch_delivery';
    expect(routes.admin.find(row => row.method === 'GET' && row.path === url))
      .toMatchObject({ line, target: target + '/hand_batch_delivery' });
    expect(lines[line - 1]).toContain("Route::get('hand/batch_delivery', '" + target + "/hand_batch_delivery')");
    expect(snapshot.surfaces.admin.addedExecutable['GET ' + url]).toBe('AdminManualBatchDispatch.' + handler);
  }
  const batchDelivery = '/adminapi/order/other/batch_delivery';
  expect(routes.admin.find(row => row.method === 'POST' && row.path === batchDelivery))
    .toMatchObject({ line: 1438, target: 'v1.order.StoreOrder/other_batch_delivery' });
  expect(lines[1437]).toContain("Route::post('other/batch_delivery', 'v1.order.StoreOrder/other_batch_delivery')");
  expect(snapshot.surfaces.admin.addedExecutable['POST ' + batchDelivery]).toBe('AdminLegacyDispatch.batch');
  for (const [method, target, line, handler] of [
    ['GET', 'writeOrderFrom', 1360, 'form'], ['POST', 'writeoffFrom', 1362, 'submit'],
  ] as const) {
    const url = '/adminapi/order/write/form/:id';
    expect(routes.admin.find(row => row.method === method && row.path === url)).toMatchObject({ line, target: 'v1.order.StoreOrder/' + target });
    expect(lines[line - 1]).toContain("Route::" + method.toLowerCase() + "('write/form/:id', 'v1.order.StoreOrder/" + target + "')");
    expect(snapshot.surfaces.admin.addedExecutable[method + ' ' + url]).toBe('AdminLegacyCardWriteoff.' + handler);
  }
  for (const [prefix, target, line, handler] of [
    ['', 'v1.order.StoreOrder/wirteoff', 1344, 'self'],
    ['supplier/', 'v1.supplier.StoreOrder/write_update', 2529, 'managed'],
  ] as const) {
    const url = '/adminapi/' + prefix + 'order/write_update/:order_id';
    expect(routes.admin.find(row => row.method === 'PUT' && row.path === url)).toMatchObject({ line, target });
    expect(lines[line - 1]).toContain("Route::put('write_update/:order_id', '" + target + "')");
    expect(snapshot.surfaces.admin.addedExecutable['PUT ' + url]).toBe('AdminLegacyOrderVerification.' + handler);
  }
  for (const [prefix, target, line, handler] of [
    ['', 'v1.order.StoreOrder/write_order', 1340, 'scan'],
    ['supplier/', 'v1.supplier.StoreOrder/write_order', 2527, 'supplierScan'],
  ] as const) {
    const url = '/adminapi/' + prefix + 'order/write';
    expect(routes.admin.find(row => row.method === 'POST' && row.path === url)).toMatchObject({ line, target });
    expect(lines[line - 1]).toContain("Route::post('write', '" + target + "')");
    expect(snapshot.surfaces.admin.addedExecutable['POST ' + url]).toBe('AdminLegacyOrderVerification.' + handler);
  }
  for (const [prefix, target, line, handler] of [
    ['', 'v1.order.RefundOrder/agreeRefund', 2356, 'platform'],
    ['supplier/', 'v1.supplier.RefundOrder/agreeRefund', 2558, 'supplier'],
  ] as const) {
    const url = '/adminapi/' + prefix + 'refund/agree/:order_id';
    expect(routes.admin.find(row => row.method === 'GET' && row.path === url)).toMatchObject({ line, target });
    expect(lines[line - 1]).toContain("Route::get('agree/:order_id', '" + target + "')");
    expect(lines[line - 1]).toContain('商家同意退款，等待用户退货');
    expect(snapshot.surfaces.admin.addedExecutable['GET ' + url]).toBe('AdminLegacyReturnApproval.' + handler);
  }
  for (const [prefix, target, line, handler] of [
    ['', 'v1.order.StoreOrder/update_refund', 1368, 'platformSubmit'],
    ['supplier/', 'v1.supplier.StoreOrder/update_refund', 2497, 'supplierSubmit'],
  ] as const) {
    const url = '/adminapi/' + prefix + 'order/refund/:id';
    expect(routes.admin.find(row => row.method === 'PUT' && row.path === url)).toMatchObject({ line, target });
    expect(lines[line - 1]).toContain("Route::put('refund/:id', '" + target + "')");
    expect(snapshot.surfaces.admin.addedExecutable['PUT ' + url]).toBe('AdminLegacyRefundForm.' + handler);
  }
  for (const [line, method, suffix, target, handler] of [
    [56, 'POST', 'scan/upload', 'PublicController/scanUpload', 'upload'],
    [679, 'GET', 'scan/qrcode', 'v1.system.attachment.SystemAttachment/scanUploadQrcode', 'issue'],
    [681, 'GET', 'remove/qrcode', 'v1.system.attachment.SystemAttachment/removeUploadQrcode', 'revoke'],
    [683, 'GET', 'scan/image/list/:scan_token', 'v1.system.attachment.SystemAttachment/scanUploadImage', 'list'],
  ] as const) {
    const path = '/adminapi/file/' + suffix;
    expect(routes.admin.find(row => row.method === method && row.path === path)).toMatchObject({ line, target });
    expect(lines[line - 1]).toContain("Route::" + method.toLowerCase() + "('" + (line === 56 ? 'file/' : '') + suffix + "', '" + target + "')");
    expect(snapshot.surfaces.admin.addedExecutable[method + ' ' + path]).toBe('AdminScan.' + handler);
  }
  for (const [prefix, method, line, handler] of [
    ['', 'GET', 1388, 'form'], ['', 'PUT', 1390, 'save'],
    ['supplier/', 'GET', 2509, 'supplierForm'], ['supplier/', 'PUT', 2511, 'supplierSave'],
  ] as const) {
    const path = '/adminapi/' + prefix + 'order/refund_integral/:id';
    const target = 'v1.' + (prefix ? 'supplier' : 'order') + '.StoreOrder/' + (method === 'GET' ? '' : 'update_') + 'refund_integral';
    expect(routes.admin.find(row => row.method === method && row.path === path)).toMatchObject({ line, target });
    expect(lines[line - 1]).toContain("Route::" + method.toLowerCase() + "('refund_integral/:id', '" + target + "')");
    expect(snapshot.surfaces.admin.addedExecutable[method + ' ' + path]).toBe('AdminOrderIntegral.' + handler);
  }
  for (const [method, line, action, handler] of [['GET', 1231, 'resetAdminForm', 'form'], ['POST', 1233, 'resetAdmin', 'reset']] as const) {
    const path = '/adminapi/store/store/reset_admin/:id', target = 'v1.store.SystemStore/' + action;
    expect(routes.admin.find(row => row.method === method && row.path === path)).toMatchObject({ line, target });
    expect(lines[line - 1]).toContain("Route::" + method.toLowerCase() + "('store/reset_admin/:id', '" + target + "')");
    expect(snapshot.surfaces.admin.addedExecutable[method + ' ' + path]).toBe('AdminStoreAccount.' + handler);
  }
  const grant = '/adminapi/product/product/get_temp_keys';
  expect(routes.admin.find(row => row.method === 'GET' && row.path === grant))
    .toMatchObject({ line: 1567, target: 'v1.product.StoreProduct/getTempKeys' });
  expect(lines[1566]).toContain("Route::get('product/get_temp_keys', 'v1.product.StoreProduct/getTempKeys')");
  expect(snapshot.surfaces.admin.addedExecutable['GET ' + grant]).toBe('AdminProductVideo.tempKeys');
  const cardFile = '/adminapi/product/product/import_card';
  expect(routes.admin.find(row => row.method === 'GET' && row.path === cardFile))
    .toMatchObject({ line: 1571, target: 'v1.product.StoreProduct/import_card' });
  expect(lines[1570]).toContain("Route::get('product/import_card', 'v1.product.StoreProduct/import_card')");
  expect(snapshot.surfaces.admin.addedExecutable['GET ' + cardFile]).toBe('AdminCardFile.read');
  const shops = '/adminapi/store/erp/shop';
  expect(routes.admin.find(row => row.method === 'GET' && row.path === shops))
    .toMatchObject({ line: 1223, target: 'v1.store.SystemStore/getErpShop' });
  expect(lines[1222]).toContain("Route::get('erp/shop', 'v1.store.SystemStore/getErpShop')");
  expect(snapshot.surfaces.admin.addedExecutable['GET ' + shops]).toBe('AdminErpShops.list');
  const channelCode = '/adminapi/work/channel/code/:id';
  expect(routes.admin.filter(row=>row.method==='POST' && row.path==='/adminapi/work/channel/code'))
    .toMatchObject([{line:212,target:'ChannelCode',kind:'resource'}]);
  expect(snapshot.surfaces.admin.addedExecutable['POST /adminapi/work/channel/code']).toBe('AdminLegacyWorkDirectory.createChannel');
  expect(lines[211].trim()).toBe("Route::resource('channel/code', 'ChannelCode')->except(['create', 'edit'])->option([");
  for (const [method, target] of [['PUT', 'rename'], ['DELETE', 'archive']]) {
    expect(routes.admin.find(row => row.method === method && row.path === channelCode)).toMatchObject({ line: 212, target: 'ChannelCode' });
    expect(snapshot.surfaces.admin.addedExecutable[method + ' ' + channelCode]).toBe('AdminWorkHistory.' + target);
  }
  const configRemoval = '/adminapi/setting/config/:id';
  expect(routes.admin.find(row => row.method === 'DELETE' && row.path === configRemoval))
    .toMatchObject({ line: 1964, target: 'v1.system.config.SystemConfig' });
  expect(lines[1963].trim()).toBe("Route::resource('config', 'v1.system.config.SystemConfig')->option(['real_name' => [");
  expect(snapshot.surfaces.admin.addedExecutable['DELETE ' + configRemoval]).toBe('AdminLegacyConfigDefinition.remove');
  const online = '/adminapi/file/online/upload';
  expect(routes.admin.find(row => row.method === 'POST' && row.path === online))
    .toMatchObject({ line: 685, target: 'v1.system.attachment.SystemAttachment/onlineUpload' });
  expect(lines[684].trim()).toBe("Route::post('online/upload', 'v1.system.attachment.SystemAttachment/onlineUpload')->option(['real_name' => '网络图片上传']);");
  expect(snapshot.surfaces.admin.addedExecutable['POST ' + online]).toBe('AdminOnlineImage.upload');
  const smsRecord = '/adminapi/notify/sms/record';
  expect(routes.admin.find(row => row.method === 'GET' && row.path === smsRecord))
    .toMatchObject({ line: 1291, target: 'v1.notification.sms.SmsConfig/record' });
  expect(lines[1290].trim()).toBe("Route::get('sms/record', 'v1.notification.sms.SmsConfig/record')->option(['real_name' => '短信发送记录']);");
  expect(snapshot.surfaces.admin.addedExecutable['GET ' + smsRecord]).toBe('AdminLegacyNotification.smsRecords');
  const diyCode = '/adminapi/diy/get_routine_code/:id';
  expect(routes.admin.find(row => row.method === 'GET' && row.path === diyCode))
    .toMatchObject({ line: 560, target: 'v1.diy.Diy/getRoutineCode' });
  expect(lines[559].trim()).toBe("Route::get('get_routine_code/:id', 'v1.diy.Diy/getRoutineCode')->option(['real_name' => 'diy小程序预览码']);");
  expect(snapshot.surfaces.admin.addedExecutable['GET ' + diyCode]).toBe('AdminLegacyDiyCode.preview');
  const editField = '/adminapi/user/user_level/set_value/:id';
  expect(routes.admin.find(row => row.method === 'PUT' && row.path === editField))
    .toMatchObject({ line: 2238, target: 'v1.user.UserLevel/set_value' });
  expect(lines[2237].trim()).toBe("Route::put('user_level/set_value/:id', 'v1.user.UserLevel/set_value')->option(['real_name' => '用户等级列表快速编辑']);");
  expect(snapshot.surfaces.admin.addedExecutable['PUT ' + editField]).toBe('AdminLegacyLevelField.save');
  const clearLevel = '/adminapi/user/del_level/:id';
  expect(routes.admin.find(row => row.method === 'DELETE' && row.path === clearLevel))
    .toMatchObject({ line: 2211, target: 'v1.user.user/del_level' });
  expect(lines[2210]).toContain("Route::delete('del_level/:id', 'v1.user.user/del_level')");
  expect(snapshot.surfaces.admin.addedExecutable['DELETE ' + clearLevel]).toBe('AdminLegacyUserLevelGrant.remove');
  const quick = '/adminapi/product/category/set_category/:id';
  expect(routes.admin.find(row => row.method === 'PUT' && row.path === quick)).toMatchObject({ line: 1493, target: 'v1.product.StoreProductCategory/set_category' });
  expect(lines[1492]).toContain("Route::put('category/set_category/:id', 'v1.product.StoreProductCategory/set_category')");
  expect(lines[1492]).toContain("'real_name' => '商品分类快捷编辑'");
  expect(snapshot.surfaces.admin.addedExecutable['PUT ' + quick]).toBe('AdminProductCategories.quickEdit');
  for (const [line, path, action, label, handler] of [
    [548, 'recovery', 'Recovery', '还原Diy默认数据', 'recover'],
    [550, 'set_default_data', 'setDefaultData', '设置Diy默认数据', 'setDefault'],
  ] as const) {
    const url = '/adminapi/diy/' + path + '/:id', target = 'v1.diy.Diy/' + action;
    expect(routes.admin.find(row => row.method === 'GET' && row.path === url)).toMatchObject({ line, target });
    expect(lines[line - 1].trim()).toBe("Route::get('" + path + "/:id', '" + target + "')->option(['real_name' => '" + label + "']);");
    expect(snapshot.surfaces.admin.addedExecutable['GET ' + url]).toBe('AdminLegacyDiyDefaults.' + handler);
  }
  for (const [method, path, action, line, label] of [
    ['DELETE', 'order/del/:id', 'remove', 1396, '删除订单单个'],
    ['POST', 'order/dels', 'batch', 1398, '批量删除订单'],
    ['POST', 'order/batch/del_orders', 'batch', 1440, '订单批量删除'],
    ['DELETE', 'supplier/order/del/:id', 'removeSupplier', 2515, '删除订单单个'],
    ['POST', 'supplier/order/dels', 'supplierBatch', 2517, '批量删除订单'],
  ] as const) {
    const url = '/adminapi/' + path;
    const target = (path.startsWith('supplier/') ? 'v1.supplier' : 'v1.order') + '.StoreOrder/'
      + (method === 'DELETE' ? 'del' : 'del_orders');
    expect(routes.admin.find(row => row.method === method && row.path === url)).toMatchObject({ line, target });
    expect(lines[line - 1]).toContain("Route::" + method.toLowerCase() + "('" + path.split('order/')[1] + "', '" + target + "')");
    expect(lines[line - 1]).toContain("'real_name' => '" + label + "'");
    expect(snapshot.surfaces.admin.addedExecutable[method + ' ' + url]).toBe('AdminLegacyOrderDeletion.' + action);
  }
  for (const [path, action, line, target] of [
    ['order', 'take', 1350, 'v1.order.StoreOrder/take_delivery'],
    ['supplier/order', 'takeSupplier', 2485, 'v1.supplier.StoreOrder/take_delivery'],
  ] as const) {
    const url = '/adminapi/' + path + '/take/:id';
    expect(routes.admin.find(row => row.method === 'PUT' && row.path === url)).toMatchObject({ line, target });
    expect(lines[line - 1].trim()).toBe("Route::put('take/:id', '" + target + "')->name('StoreOrderTakeDelivery')->option(['real_name' => '确认收货']);");
    expect(snapshot.surfaces.admin.addedExecutable['PUT ' + url]).toBe('AdminLegacyOrderReceipt.' + action);
  }
  for (const [line, method, name, target, label, handler] of [
    [1328, 'GET', 'kuaidi_coms', 'getKuaidiComs', '获取快递信息', 'catalog'],
    [1330, 'POST', 'shipment_cancel_order/:id', 'shipmentCancelOrder', '取消商家寄件', 'cancel'],
    [1332, 'POST', 'price', 'getPrice', '获取商家寄件金额', 'price'],
  ] as const) {
    const url = '/adminapi/order/' + name, action = 'v1.order.StoreOrder/' + target;
    expect(routes.admin.find(row => row.method === method && row.path === url)).toMatchObject({ line, target: action });
    expect(lines[line - 1]).toContain("Route::" + method.toLowerCase() + "('" + name + "', '" + action + "')");
    expect(lines[line - 1]).toContain("'real_name' => '" + label + "'");
    expect(snapshot.surfaces.admin.addedExecutable[method + ' ' + url]).toBe('AdminLegacyMerchantShipment.' + handler);
  }
  for (const [suffix, line, action, handler] of [
    ['record/:id', 417, 'chat_user', 'records'], ['chat_list', 419, 'chat_list', 'dialogue'],
  ] as const) {
    const path = '/adminapi/app/wechat/kefu/' + suffix;
    const target = 'v1.message.service.StoreService/' + action;
    expect(routes.admin.find(row => row.method === 'GET' && row.path === path)).toMatchObject({ line, target });
    expect(lines[line - 1]).toContain("Route::get('wechat/kefu/" + suffix + "', '" + target + "')");
    expect(snapshot.surfaces.admin.addedExecutable['GET ' + path]).toBe('AdminServiceConversation.' + handler);
  }
  for (const [method, suffix, line, action, handler] of [
    ['GET', '', 1118, 'pointRecord', 'list'], ['POST', '/remark/:id', 1119, 'pointRecordRemark', 'remark'],
  ] as const) {
    const path = '/adminapi/marketing/point_record' + suffix;
    const target = 'v1.marketing.integral.UserPoint/' + action;
    expect(routes.admin.find(row => row.method === method && row.path === path)).toMatchObject({ line, target });
    expect(lines[line - 1]).toContain("Route::" + method.toLowerCase() + "('point_record" + suffix + "', '" + target + "')");
    expect(snapshot.surfaces.admin.addedExecutable[method + ' ' + path]).toBe('AdminPointRecord.' + handler);
  }
  const itemRefund = '/adminapi/order/open/refund/:id';
  expect(routes.admin.find(row => row.method === 'POST' && row.path === itemRefund))
    .toMatchObject({ line: 1358, target: 'v1.order.StoreOrder/open_order_refund' });
  expect(lines[1357].trim()).toBe("Route::post('open/refund/:id', 'v1.order.StoreOrder/open_order_refund')->name('StoreOrderUpdateRefund')->option(['real_name' => '后台拆单退款']);");
  expect(snapshot.surfaces.admin.addedExecutable['POST ' + itemRefund]).toBe('AdminLegacyRefundForm.selected');
  const promoterMode='/adminapi/agent/promoter/mode/:type';
  expect(routes.admin.find(row=>row.method==='GET' && row.path===promoterMode)).toMatchObject({line:334,target:'v1.agent.AgentManage/promoterMode'});
  expect(lines[333].trim()).toBe("Route::get('promoter/mode/:type', 'v1.agent.AgentManage/promoterMode')->name('promoterMode')->option(['real_name' => '分销推广方式']);");
  expect(snapshot.surfaces.admin.addedExecutable['GET '+promoterMode]).toBe('AdminPromotionMode.read');
  expect(routes.admin.find(row=>row.method==='GET' && row.path==='/adminapi/download')).toMatchObject({line:44,target:'PublicController/download'});
  expect(lines[43].trim()).toBe("Route::get('download', 'PublicController/download')->option(['real_name' => '下载文件']);");
  expect(snapshot.surfaces.admin.addedExecutable['GET /adminapi/download']).toBe('AdminAttachmentDownload.download');
  expect(routes.admin.find(row=>row.method==='GET' && row.path==='/adminapi/r')).toMatchObject({line:53,target:'Test/rule'});
  expect(lines[52].trim()).toBe("Route::get('r', 'Test/rule')->option(['real_name' => '查看路由地址']);");
  expect(snapshot.surfaces.admin.addedExecutable['GET /adminapi/r']).toBe('AdminRouteDirectory.list');
  const stopQueue='/adminapi/queue/stop/wrong_queue/:id';
  expect(routes.admin.find(row=>row.method==='GET' && row.path===stopQueue)).toMatchObject({line:1677,target:'v1.other.queue.Queue/stop_wrong_queue'});
  expect(lines[1676].trim()).toBe("Route::get('stop/wrong_queue/:id', 'v1.other.queue.Queue/stop_wrong_queue')->option(['real_name' => '停止队列任务']);");
  expect(snapshot.surfaces.admin.addedExecutable['GET '+stopQueue]).toBe('AdminManualQueueRetry.stop');
  const retryQueue='/adminapi/queue/again/do_queue/:id/:type';
  expect(routes.admin.find(row=>row.method==='GET' && row.path===retryQueue)).toMatchObject({line:1673,target:'v1.other.queue.Queue/again_do_queue'});
  expect(lines[1672].trim()).toBe("Route::get('again/do_queue/:id/:type', 'v1.other.queue.Queue/again_do_queue')->option(['real_name' => '再次执行批量队列任务']);");
  expect(snapshot.surfaces.admin.addedExecutable['GET '+retryQueue]).toBe('AdminManualQueueRetry.retry');
  const queueService=JSON.parse(decoder.decode(read('audit/bargain-records-source-binding-20261027.json')))
    .PHP_sources.find((entry:{file:string})=>entry.file==='app/services/order/StoreOrderServices.php').raw_utf8;
  expect(sha(Buffer.from(queueService))).toBe('6a6b960eecccdfbd6007248f14b4e83cedf4388df8c1018e0420abbe7b7e8c5c');
  expect(queueService.split('\n')[2307]).toContain("'status' => [0, 2]");
  expect(queueService.split('\n')[2313]).toContain('BatchHandleJob::dispatch');
  const clearQueue = '/adminapi/queue/del/wrong_queue/:id/:type';
  expect(routes.admin.find(row => row.method === 'GET' && row.path === clearQueue)).toMatchObject({ line:1675, target:'v1.other.queue.Queue/del_wrong_queue' });
  expect(lines[1674].trim()).toBe("Route::get('del/wrong_queue/:id/:type', 'v1.other.queue.Queue/del_wrong_queue')->option(['real_name' => '清除异常任务队列']);");
  expect(snapshot.surfaces.admin.addedExecutable['GET ' + clearQueue]).toBe('AdminLegacyQueueClear.clear');
  const deleteTimer = '/adminapi/system/timer/del/:id';
  expect(routes.admin.find(row => row.method === 'GET' && row.path === deleteTimer)).toMatchObject({ line:2157, target:'v1.system.SystemTimer/delete' });
  expect(lines[2156].trim()).toBe("Route::get('timer/del/:id', 'v1.system.SystemTimer/delete')->option(['real_name' => '定时任务删除']);");
  expect(snapshot.surfaces.admin.addedExecutable['GET ' + deleteTimer]).toBe('AdminLegacyTimerDeletion.remove');
  const storeLoginPath = '/adminapi/store/store/login/:id';
  expect(routes.admin.find(row=>row.method==='GET' && row.path===storeLoginPath)).toMatchObject({
    line:1229,target:'v1.store.SystemStore/storeLogin'});
  expect(lines[1228]).toContain("Route::get('store/login/:id', 'v1.store.SystemStore/storeLogin')");
  expect(snapshot.surfaces.admin.addedExecutable['GET '+storeLoginPath]).toBe('PrimaryStoreLogin.entry');
  const supplierLoginPath = '/adminapi/supplier/supplier/login/:id';
  expect(routes.admin.find(row => row.method === 'GET' && row.path === supplierLoginPath)).toMatchObject({
    line:2407,target:'v1.supplier.SystemSupplier/supplierLogin'});
  expect(lines[2406]).toContain("Route::get('supplier/login/:id', 'v1.supplier.SystemSupplier/supplierLogin')");
  expect(snapshot.surfaces.admin.addedExecutable['GET '+supplierLoginPath]).toBe('AdminSupplierLogin.entry');
  const kefuLoginPath = '/adminapi/app/wechat/kefu/login/:id';
  expect(routes.admin.find(row => row.method === 'GET' && row.path === kefuLoginPath)).toMatchObject({
    line:401,target:'v1.message.service.StoreService/keufLogin'});
  expect(lines[400]).toContain("Route::get('wechat/kefu/login/:id', 'v1.message.service.StoreService/keufLogin')");
  expect(snapshot.surfaces.admin.addedExecutable['GET '+kefuLoginPath]).toBe('AdminKefuLogin.entry');
  const removalPath = '/adminapi/user/user/:id';
  expect(routes.admin.find(row => row.method === 'DELETE' && row.path === removalPath)).toMatchObject({line:2324,target:'v1.user.user'});
  expect(lines[2323]).toContain("Route::resource('user', 'v1.user.user')");
  expect(snapshot.surfaces.admin.addedExecutable['DELETE '+removalPath]).toBe('AdminUserRemoval.remove');
  const purge = '/adminapi/product/product/thorough/:id';
  expect(routes.admin.find(row => row.method === 'DELETE' && row.path === purge)).toMatchObject({line:1513,target:'v1.product.StoreProduct/thoroughDelete'});
  expect(lines[1512]).toContain("Route::delete('product/thorough/:id', 'v1.product.StoreProduct/thoroughDelete')");
  expect(snapshot.surfaces.admin.addedExecutable['DELETE '+purge]).toBe('AdminProductPurge.thorough');
  const cancelForm = '/adminapi/order/delivery_order/cancelForm/:id';
  expect(routes.admin.find(row => row.method === 'GET' && row.path === cancelForm)).toMatchObject({ line:1450, target:'v1.order.StoreDeliveryOrder/cancelForm' });
  expect(lines[1449].trim()).toBe("Route::get('delivery_order/cancelForm/:id', 'v1.order.StoreDeliveryOrder/cancelForm')->name('StoreDeliveryOrderCancelForm')->option(['real_name' => '配送订单取消表单']);");
  expect(snapshot.surfaces.admin.addedExecutable['GET ' + cancelForm]).toBe('AdminCityCancelForm.form');
  const cancellation = '/adminapi/order/delivery_order/cancel/:id';
  expect(routes.admin.find(row=>row.method==='POST' && row.path===cancellation)).toMatchObject({line:1451,target:'v1.order.StoreDeliveryOrder/cancel'});
  expect(lines[1450]).toContain("Route::post('delivery_order/cancel/:id', 'v1.order.StoreDeliveryOrder/cancel')");
  expect(snapshot.surfaces.admin.addedExecutable['POST '+cancellation]).toBe('AdminCityCancelForm.cancel');
  const deliveryRemoval = '/adminapi/order/delivery_order/:id';
  expect(routes.admin.find(row => row.method === 'DELETE' && row.path === deliveryRemoval)).toMatchObject({ line:1452, target:'v1.order.StoreDeliveryOrder/delete' });
  expect(lines[1451].trim()).toBe("Route::delete('delivery_order/:id', 'v1.order.StoreDeliveryOrder/delete')->name('StoreDeliveryOrderDelete')->option(['real_name' => '配送订单删除']);");
  expect(snapshot.surfaces.admin.addedExecutable['DELETE ' + deliveryRemoval]).toBe('AdminCityDeliveryRemoval.remove');
  const saveDiy = '/adminapi/diy/save/[:id]';
  expect(routes.admin.find(row => row.method === 'POST' && row.path === saveDiy)).toMatchObject({ line: 538, target: 'v1.diy.Diy/saveData' });
  expect(lines[537].trim()).toBe("Route::post('save/[:id]', 'v1.diy.Diy/saveData')->option(['real_name' => '添加DIY模板']);");
  expect(snapshot.surfaces.admin.addedExecutable['POST ' + saveDiy]).toBe('AdminLegacyDiySave.save');
  const deleteDiy = '/adminapi/diy/del/:id';
  expect(routes.admin.find(row => row.method === 'DELETE' && row.path === deleteDiy)).toMatchObject({ line: 532, target: 'v1.diy.Diy/del' });
  expect(lines[531].trim()).toBe("Route::delete('del/:id', 'v1.diy.Diy/del')->option(['real_name' => '删除DIY模板']);");
  expect(snapshot.surfaces.admin.addedExecutable['DELETE ' + deleteDiy]).toBe('AdminLegacyDiyDelete.remove');
  const home = '/adminapi/diy/set_status/:id';
  expect(routes.admin.find(row => row.method === 'PUT' && row.path === home)).toMatchObject({ line: 534, target: 'v1.diy.Diy/setStatus' });
  expect(lines[533]).toContain("Route::put('set_status/:id', 'v1.diy.Diy/setStatus')");
  expect(lines[533]).toContain("'real_name' => '使用DIY模板'");
  expect(snapshot.surfaces.admin.addedExecutable['PUT ' + home]).toBe('AdminLegacyDiyHome.activate');
  const registration = routes.admin.find(row => row.method === 'POST' && row.path === '/adminapi/user/user/save');
  expect(registration).toMatchObject({ line: 2197, target: 'v1.user.user/save_info' });
  expect(lines[2196]).toContain("Route::post('user/save', 'v1.user.user/save_info')");
  expect(lines[2196]).toContain("'real_name' => '添加用户'");
  expect(snapshot.surfaces.admin.addedExecutable['POST /adminapi/user/user/save']).toBe('AdminLegacyUserCreate.saveInfo');
  for (const [line, path, label] of [
    [554, 'diy/groom_list/:type', '获取推荐不同类型商品'],
    [615, 'export/wechatUser', '微信用户导出'],
    [627, 'export/storeMerchant', '提货点导出'],
    [664, 'file/file/move', '移动图片分类表单'],
    [1788, 'setting/get_version', '获取版权信息'],
    [2230, 'user/user_level/read/:id', '用户等级详情'],
    [2360, 'refund/refund/:id', '售后订单退款表单'],
    [2467, 'supplier/order/delivery/list', '订单列表获取配送员'],
    [2562, 'supplier/refund/refund/:id', '售后订单退款表单'],
  ] as const) {
    const url = '/adminapi/' + path;
    const route = routes.admin.find(row => row.method === 'GET' && row.path === url);
    expect(route).toMatchObject({ line });
    expect(lines[line - 1]).toContain("Route::get('");
    expect(lines[line - 1]).toContain("'" + route!.target + "'");
    expect(lines[line - 1]).toContain("'real_name' => '" + label + "'");
    expect(snapshot.surfaces.admin.addedExecutable).toHaveProperty('GET ' + url);
  }
});

it('binds merchant shipment inquiries to the shipping SDK and the desktop order client', () => {
  function source(name: string, file: string, digest: string) {
    const proof = JSON.parse(decoder.decode(read('audit/' + name + '-author-source-binding-20261026.json'))) as {
      PHP_sources: { file: string; raw_utf8: string; bytes: number; sha256: string }[];
    };
    const sources = proof.PHP_sources.filter(source => source.file === file);
    expect(sources).toHaveLength(1);
    const [row] = sources;
    expect(row.sha256).toBe(digest);
    expect(Buffer.byteLength(row.raw_utf8)).toBe(row.bytes);
    expect(sha(Buffer.from(row.raw_utf8))).toBe(digest);
    return row.raw_utf8.split('\n').map(line => line.trim());
  }
  const storeController = source('store', 'app/controller/admin/v1/store/SystemStore.php',
    '40d0511d884d30acb6c1e1f3930c48b8eba96db406610eed362415bb0e858274');
  expect(storeController[118]).toBe('public function resetAdminForm($id)');
  expect(storeController[135]).toBe('public function resetAdmin(SystemStoreStaffServices $staffServices, $id)');
  expect(storeController[165]).toContain("getOne(['account' => $data['account'], 'is_del' => 0])");
  expect(storeController[336]).toBe('public function getErpShop()');
  expect(storeController[338]).toBe('return $this->success($this->services->erpShopList());');
  const storeService = source('store', 'app/services/store/SystemStoreServices.php',
    'd35fcfed2f46dc8b30f53ea0a49222dcee57bf3c67ee08b842f70b51841b00c1');
  expect(storeService[218]).toBe('public function storeAdminAccountForm(int $id)');
  expect(storeService[223]).toContain("['store_id' => $storeInfo['id'], 'level' => 0, 'is_admin' => 1, 'is_manager' => 1, 'is_del' => 0]");
  expect(storeService.slice(224, 228).map(line => line.split("'")[1])).toEqual(['staff_id', 'account', 'password', 'true_password']);
  expect(storeService[228]).toContain("create_form('门店重置账号密码', $field, $this->url('/store/store/reset_admin/' . $id))");
  expect(storeService[236]).toBe('public function erpShopList()');
  expect(storeService[238]).toBe('[$page, $limit] = $this->getPageValue();');
  expect(storeService.slice(239, 241)).toEqual(["if (!sys_config('erp_open')) {", 'return [];']);
  expect(storeService[246]).toBe("return $erpService->serviceDriver('Comment')->getShopList($page, $limit);");
  expect(storeService[256]).toBe("return $res['data']['datas'] ?? [];");
  const levels = source('level', 'app/services/user/level/UserLevelServices.php',
    '9c5f506d662d0e0e07ed4cbdfb2c0fb7da3a4a3eacfadee7f84bd3285b47115b');
  expect(levels[74]).toBe('public function delUserLevel($uids)');
  expect(levels.slice(75,92)).toContain("$re = $this->dao->update($uids, ['is_del' => 1, 'status' => 0], 'uid');");
  expect(levels.slice(75,92)).toContain("$where[] = ['category', 'IN', ['exp']];");
  expect(levels.slice(75,92)).toContain("$userbillServices->update($where, ['status' => -1]);");
  const client = source('delivery', 'view/admin/src/api/order.js', '840da69ab157925b165b2f184eee632bf5376a254c3e0745ba538121037b38b3');
  expect(client.slice(492,494)).toEqual(['url: `queue/again/do_queue/${id}/${type}`,',"method: 'get'"]);
  expect(client[545]).toBe('export function stopWrongQueue(id) {');
  expect(client.slice(547,549)).toEqual(['url: `queue/stop/wrong_queue/${id}`,',"method: 'get'"]);
  expect(client[501]).toBe('export function queueDel(id, type) {');
  expect(client.slice(503,505)).toEqual(['url: `queue/del/wrong_queue/${id}/${type}`,',"method: 'get'"]);
  const installation = source('product-unit', 'public/install/crmeb.sql', '0096d86464b81935106311e4bb4092b647ab3acaf2bab0febe5695f8f66c593a');
  expect(installation[521]).toContain('CREATE TABLE IF NOT EXISTS `eb_queue_list`');
  expect(installation[529]).toContain('3:执行失败,4: 删除的异常队列');
  expect(installation[537]).toContain('PRIMARY KEY (`id`,`type`,`status`)');
  for (const [start, name, path] of [[178, 'putDelivery', 'delivery'], [191, 'splitDelivery', 'split_delivery']] as const) {
    expect(client[start - 3]).toContain('data.id {Number}');
    expect(client.slice(start, start + 5)).toEqual(['export function ' + name + '(data) {', 'return request({',
      'url: `/order/' + path + '/${data.id}`,', "method: 'put',", 'data: data.datas']);
  }
  expect(client.slice(442, 447)).toEqual(['export function handBatchDelivery(data) {', 'return request({',
    "url: 'order/hand/batch_delivery',", "method: 'get',", 'params: data']);
  expect(client.slice(454, 459)).toEqual(['export function otherBatchDelivery(data) {', 'return request({',
    "url: 'order/other/batch_delivery',", "method: 'post',", 'data']);
  expect(client[645]).toContain('卡项核销');
  expect(client.slice(647, 651)).toEqual(['export function orderWriteForm(id) {', 'return request({',
    'url: `/order/write/form/${id}`,', "method: 'get'"]);
  expect(client.slice(270, 274)).toEqual(['export function writeUpdate(id) {', 'return request({',
    'url: `/order/write_update/${id}`,', "method: 'put'"]);
  expect(client.slice(657, 662)).toEqual(['export function putWriteUpdate(id, data) {', 'return request({',
    'url: `order/write_update/${id}`,', "method: 'put',", 'data']);
  expect(client.slice(248, 253)).toEqual(['export function putWrite(data) {', 'return request({',
    "url: '/order/write',", "method: 'post',", 'data: data']);
  expect(client.slice(682, 686)).toEqual(['export function orderBusinessApi() {', 'return request({', 'url: `/order/kuaidi_coms`,', "method: 'get'"]);
  expect(client.slice(694, 699)).toEqual(['export function orderPriceApi(data) {', 'return request({', 'url: `/order/price`,', "method: 'post',", 'data']);
  const sdk = source('express', 'crmeb/services/express/storage/Express.php', 'e3c1ecf0273b3363a92c2b1f6585256fddd65701e12275930ffad4faea8a13a9');
  const settings = source('express','view/admin/src/api/setting.js','e1f1fe9d8889821e5b9b3ae95dd843168d142620a3fd783868f980474cb011f3');
  const sms = source('express','app/services/serve/ServeServices.php','e05ca254adfa2aef96ff6383240c40c36f20b82508f1726bf08acfe3543cc27e');
  expect(settings.slice(497,501)).toEqual(['export function isLoginApi() {','return request({',
    'url: `notify/sms/is_login`,','method: "GET",']);
  expect(sms.slice(44,46)).toEqual(["'access_key' => sys_config('sms_account'),","'secret_key' => sys_config('sms_token')"]);
  const tokenService = source('express','crmeb/services/AccessTokenServeService.php','d8d4a96667a2868d6afa106095495e3088849022ffe0df0b9d265f78c2794e49');
  expect(tokenService[109]).toBe('if (!$this->account || !$this->secret) {');
  expect(tokenService[112]).toBe('$response = $this->postRequest($this->get(self::USER_LOGIN), $params);');
  expect(sms[118]).toBe('$list = $this->sms()->temps($page, $limit, $type);');
  expect(sms[120]).toBe("$item['templateid'] = $item['temp_id'];");
  expect(sms[128]).toBe('case 30:');
  expect(settings.slice(217,221)).toEqual(['export function smsNumberApi() {','return request({',
    'url: "notify/sms/number",','method: "get",']);
  for (const [path,line,target] of [
    ['notify/sms/logout',1297,'v1.notification.sms.SmsConfig/logout'],
    ['notify/sms/public_temp',1309,'v1.notification.sms.SmsPublicTemp/index'],
    ['notify/sms/price',1313,'v1.notification.sms.SmsPay/price'],
    ['notify/sms/data',1293,'v1.notification.sms.SmsConfig/data'],
    ['notify/sms/number',1311,'v1.notification.sms.SmsPay/number'],
    ['serve/sms/temps',1711,'v1.serve.Sms/temps'],
    ['serve/sms/apply_record',1715,'v1.serve.Sms/applyRecord'],
    ['serve/sms/open',1705,'v1.serve.Sms/openServe'],
    ['finance/extract/:id/edit',726,'v1.finance.UserExtract/edit'],
    ['serve/open',1707,'v1.serve.Serve/openServe'],
    ['serve/meal_list',1701,'v1.serve.Serve/mealList'],
    ['serve/info',1699,'v1.serve.Serve/getUserInfo'],
    ['serve/dump_open',1719,'v1.serve.Export/dumpIsOpen'],
    ['serve/record',1717,'v1.serve.Serve/getRecord'],
  ] as const) expect(routes.admin.find(row => row.method === 'GET' && row.path === '/adminapi/' + path))
    .toMatchObject({line,target});
  for (const [path,line,target] of [
    ['notify/sms/register',1301,'v1.notification.sms.SmsAdmin/save'],
    ['notify/sms/config',1289,'v1.notification.sms.SmsConfig/save_basics'],
    ['notify/sms/temp',1307,'v1.notification.sms.SmsTemplateApply/save'],
    ['serve/register',1695,'v1.serve.Login/register'],
    ['app/wechat/push',397,'v1.wechat.WechatNewsCategory/push'],
    ['serve/modify',1725,'v1.serve.Serve/modify'],
    ['serve/update_phone',1727,'v1.serve.Serve/updatePhone'],
    ['serve/login',1689,'v1.serve.Login/login'],
    ['serve/captcha',1691,'v1.serve.Login/captcha'],
    ['serve/checkCode',1693,'v1.serve.Login/checkCode'],
    ['notify/sms/captcha',1299,'v1.notification.sms.SmsAdmin/captcha'],
    ['notify/sms/pay_code',1315,'v1.notification.sms.SmsPay/pay'],
    ['serve/pay_meal',1703,'v1.serve.Serve/payMeal'],
    ['serve/opn_express',1697,'v1.serve.Serve/openExpress'],
    ['serve/sms/apply',1713,'v1.serve.Sms/apply'],
  ] as const) expect(routes.admin.find(row => row.method === 'POST' && row.path === '/adminapi/' + path))
    .toMatchObject({line,target});
  expect(routes.admin.find(row => row.method === 'PUT' && row.path === '/adminapi/finance/extract/:id'))
    .toMatchObject({line:728,target:'v1.finance.UserExtract/update'});
  expect(sdk[25]).toBe("const EXPRESS_OPEN = 'v2/expr/open';");
  expect(sdk[180]).toBe('public function open()');
  expect(sdk[182]).toBe('return $this->accessToken->httpRequest(self::EXPRESS_OPEN, []);');
  expect(routes.admin.find(row => row.method === 'PUT' && row.path === '/adminapi/serve/sms/sign'))
    .toMatchObject({line:1709,target:'v1.serve.Sms/editSign'});
  expect(settings.slice(84,89)).toEqual(['export function serveSmsOpenApi(params) {','return request({',
    'url: "serve/sms/open",','method: "get",','params,']);
  expect(settings.slice(769,774)).toEqual(['export function serveSign(data) {','return request({',
    'url: "serve/sms/sign",','method: "PUT",','data,']);
  expect(settings.slice(118,123)).toEqual(['export function checkCaptchaApi(data) {','return request({',
    'url: "serve/checkCode",','method: "post",','data,']);
  expect(settings.slice(194,199)).toEqual(['export function captchaApi(data) {','return request({',
    'url: "serve/captcha",','method: "post",','data,']);
  expect(tokenService[135]).toBe('if ($isHeader) {');
  expect(tokenService[152]).toBe("return $result['data'] ?? [];");
  expect(settings.slice(95,100)).toEqual(['export function serveOpnExpressApi(data) {','return request({',
    'url: "serve/opn_express",','method: "post",','data,']);
  for (const [index,key] of ['id','temp_id','to_name','to_tel','to_address','siid'].entries())
    expect(installation[8117+index]).toContain(`0, 'config_export_${key}', 'text', 'input', 66,`);
  expect(installation[8130]).toContain("0, 'config_export_open', 'radio', '', 66,");
  expect(installation.some(line => line.includes("'config_export_com'"))).toBe(false);
  expect(settings.slice(106,111)).toEqual(['export function serveOpnOtherApi(params) {','return request({',
    'url: "serve/open",','method: "get",','params,']);
  expect(settings.slice(820,824)).toEqual(['export function serveOpen() {','return request({','url: `serve/open`,','method: "get",']);
  expect(settings.slice(239,244)).toEqual(['export function payCodeApi(data) {','return request({',
    'url: "serve/pay_meal",','method: "post",','data,']);
  expect(settings.slice(227,232)).toEqual(['export function smsPriceApi(params) {','return request({',
    'url: "serve/meal_list",','method: "get",','params,']);
  expect(settings.slice(74,78)).toEqual(['export function serveInfoApi() {','return request({','url: "serve/info",','method: "get",']);
  expect(settings.slice(830,834)).toEqual(['export function serveDumpOpen() {','return request({','url: `serve/dump_open`,','method: "get",']);
  expect(settings[148]).toContain('2= 电子面单，3 = 物流查询');
  expect(settings.slice(150,155)).toEqual(['export function serveRecordListApi(params) {','return request({',
    'url: "serve/record",','method: "get",','params,']);
  expect(settings.slice(161,166)).toEqual(['export function exportTempApi(params) {','return request({',
    'url: "serve/export_temp",','method: "get",','params,']);
  expect(settings.slice(172,177)).toEqual(['export function exportAllApi() {','return request({',
    'url: "serve/export_all",','method: "get",','});']);
  for (const [path,line,action] of [['export_all',1721,'getExportAll'],['export_temp',1723,'getExportTemp']] as const)
    expect(routes.admin.find(row => row.method === 'GET' && row.path === '/adminapi/serve/' + path))
      .toMatchObject({line,target:'v1.serve.Export/'+action});
  expect(sdk[27]).toBe("const EXPRESS_TEMP = 'v2/expr_dump/temp';");
  expect(sdk[29]).toBe("const EXPRESS_LIST = 'v2/expr/express';");
  expect(sdk[192]).toBe('public function temp(string $com)');
  expect(sdk[195]).toBe("'com' => $com");
  expect(sdk[198]).toBe("if (!sys_config('config_export_siid')) {");
  expect(sdk[201]).toContain("httpRequest(self::EXPRESS_TEMP, $param, 'GET'");
  expect(sdk[218]).toBe('$param = [];');
  expect(sdk[221]).toContain("httpRequest(self::EXPRESS_LIST, $param,'GET')");
  expect(sdk[35]).toBe("const SHIPMENT_KUAIDI_NUMS = 'v2/shipment/get_kuaidi_coms';");
  expect(sdk[43]).toBe("const SHIPMENT_PRICE = 'v2/shipment/price';");
  expect(sdk[64]).toBe("$list = $this->accessToken->httpRequest(self::SHIPMENT_KUAIDI_NUMS, [], 'GET');");
  expect(sdk.slice(65, 74)).toContain("$value['title'] = $item['label'] . '模版' . $num;");
  expect(sdk.slice(164, 173).flatMap(row => /^'([^']+)' =>/u.exec(row)?.[1] ?? [])).toEqual([
    'kuaidicom', 'send_address', 'address', 'weight', 'service_type',
  ]);
  expect(sdk[173]).toBe('return $this->accessToken->httpRequest(self::SHIPMENT_PRICE, $param);');
});

it('binds the reply code download to the archived GET caller and exact content handler', () => {
  const binding = JSON.parse(decoder.decode(read('audit/wechat-menu-author-source-binding-20261027.json'))) as {
    PHP_sources: {file:string;raw_utf8:string;bytes:number;sha256:string}[];
  };
  const entries = binding.PHP_sources.filter(row => row.file === 'view/admin/src/api/app.js');
  expect(entries).toHaveLength(1);
  const [app] = entries;
  expect(app.sha256).toBe('4920b8753ee5d840462a9187a846fd48131064a8bec504c91ea9773c3e0bd4ba');
  expect(sha(Buffer.from(app.raw_utf8))).toBe(app.sha256);
  expect(Buffer.byteLength(app.raw_utf8)).toBe(app.bytes);
  expect(app.raw_utf8.split('\n').slice(369,373).map(line => line.trim())).toStrictEqual([
    'export function downloadReplyCode (id) {','return request({','url: `app/wechat/code_reply/${id}`,',"method: 'GET'",
  ]);
  const path = '/adminapi/app/wechat/code_reply/:id';
  expect(routes.admin.find(row => row.method === 'GET' && row.path === path))
    .toMatchObject({line:377,target:'v1.wechat.Reply/code_reply'});
  expect(snapshot.surfaces.admin.addedExecutable['GET '+path]).toBe('AdminLegacyWechatContent.replyCode');
});

it('keeps the refund form separate from submission and from approved unpaid order deletion',()=>{
  for(const [method,suffix,line,action,handler] of [
    ['GET','/refund_edit',744,'refund_edit','form'],['PUT','',746,'refund_update','submit'],
  ] as const){
    const path='/adminapi/finance/recharge/:id'+suffix;
    expect(routes.admin.find(row=>row.method===method&&row.path===path)).toMatchObject({line,target:'v1.finance.UserRecharge/'+action});
    expect(snapshot.surfaces.admin.addedExecutable[method+' '+path]).toBe('AdminLegacyRechargeRefund.'+handler);
  }
  const path='/adminapi/finance/recharge/:id';
  expect(routes.admin.filter(row=>row.method==='DELETE'&&row.path===path)).toMatchObject([{line:740,target:'v1.finance.UserRecharge/delete'}]);
  expect(snapshot.surfaces.admin.addedExecutable['DELETE '+path]).toBe('AdminRechargeDeletion.remove');
});

it('maps all seven ordinary level task handlers to their original user routes', () => {
  for (const [method,suffix,line,action,handler] of [
    ['GET','task/:level_id',2240,'get_task_list','list'],
    ['PUT','set_task/:id',2242,'set_task_value','field'],
    ['PUT','set_task_show/:id/:is_show',2244,'set_task_show','show'],
    ['PUT','set_task_must/:id/:is_must',2246,'set_task_must','must'],
    ['GET','create_task',2248,'create_task','form'],
    ['POST','save_task',2250,'save_task','save'],
    ['DELETE','delete_task/:id',2252,'delete_task','remove'],
  ] as const) {
    const path = '/adminapi/user/user_level/' + suffix;
    expect(routes.admin.find(row => row.method === method && row.path === path))
      .toMatchObject({line,target:'v1.user.UserLevel/' + action});
    expect(snapshot.surfaces.admin.addedExecutable[method + ' ' + path]).toBe('AdminLevelTask.' + handler);
  }
});

it('limits both SMS settings routes to the legacy reminder category and the supported platform marks', () => {
  for (const [method,name,line,handler] of [['GET','edit_basics',1729,'form'],['POST','save_basics',1731,'save']] as const) {
    const path='/adminapi/serve/sms_config/'+name;
    expect(routes.admin.find(row=>row.method===method && row.path===path))
      .toMatchObject({line,target:'v1.system.config.SystemConfig/'+name});
    expect(snapshot.surfaces.admin.addedExecutable[method+' '+path]).toBe('AdminSmsReminder.'+handler);
  }
  const bound=JSON.parse(decoder.decode(read('audit/wechat-open-author-source-binding-20261027.json'))) as {
    PHP_sources: {file:string;raw_utf8:string}[];
  };
  const source=(suffix:string,expected:string)=>{
    const files=bound.PHP_sources.filter(row=>row.file.endsWith(suffix));
    expect(files).toHaveLength(1);
    expect(sha(Buffer.from(files[0].raw_utf8))).toBe(expected);
    return files[0].raw_utf8.split('\n');
  };
  const service=source('/SystemConfigServices.php','f4aeb9e68365b18a36ba6bcefacc29955ee487db822c2e8b4a1239dac7281efc');
  expect(service[63]).toContain('/serve/sms_config/save_basics');
  expect(service[64]).toContain("['short_letter_switch']");
  const schema=source('/crmeb.sql','0096d86464b81935106311e4bb4092b647ab3acaf2bab0febe5695f8f66c593a');
  expect(schema[8374]).toContain("'system_sms'");
  expect(schema[10909]).toContain('0：不存在，1：开启，2：关闭');
  for(const [line,mark] of [[10936,'order_pay_success'],[10938,'price_revision'],[10953,'order_deliver_success'],
    [10954,'order_postage_success']] as const) expect(schema[line-1]).toContain("'"+mark+"'");
});

it('distinguishes pre-login Test routes from the actual image challenges in both archived route groups', () => {
  const sources = JSON.parse(decoder.decode(read('audit/product-rule-author-source-binding-20261026.json')))
    .PHP_sources as {file:string; raw_utf8:string}[];
  for (const [name, digest, groupLine, group, end, captchaLine, captcha, handler, tests] of [
    ['admin','8350eca9e328ed615cea117089589274d7e262324b979af588a714415f522652',
      22,'* 无需授权的接口',57,48,'captcha_pro','AdminLoginCaptcha.imageCode',[[51,'index','测试地址']]],
    ['supplier','2566fd8dd6b2150e072312eb941a315960e15cf044a9596a482f8d3b0452c4ed',
      18,'* 不需要登录不验证权限',34,31,'captcha_store','SupplierLoginCaptcha.imageCode',[[27,'code','测试验证码'],[28,'index','测试主页']]],
  ] as const) {
    const files = sources.filter(row => row.file === 'route/' + name + '.php');
    expect(files).toHaveLength(1);
    const raw = files[0].raw_utf8;
    expect(sha(Buffer.from(raw))).toBe(digest);
    const lines = raw.split('\n').map(line => line.trim());
    expect(lines[groupLine-1]).toBe(group);
    expect(lines[groupLine+1]).toBe('Route::group(function () {');
    expect(lines[end-1]).toMatch(/^\}\)/u);
    const prefix = '/' + name + 'api/';
    expect(lines[captchaLine-1]).toContain("Route::get('" + captcha + "', 'Login/captcha')");
    expect(snapshot.surfaces[name].addedExecutable['GET ' + prefix + captcha]).toBe(handler);
    for (const [line, suffix, label] of tests) {
      const target = 'Test/' + suffix, path = prefix + suffix;
      expect(line).toBeGreaterThan(groupLine + 2);
      expect(line).toBeLessThan(end);
      expect(lines[line-1]).toContain("Route::get('" + suffix + "', '" + target + "')");
      expect(lines[line-1]).toContain("'real_name' => '" + label + "'");
      expect(routes[name].find(row => row.method === 'GET' && row.path === path)).toMatchObject({ line, target });
      expect(snapshot.surfaces[name].actionableRemaining).toContain('GET ' + path);
      if (name === 'admin') expect(snapshot.confirmedEmptyActions).toContain('GET ' + path);
      else expect(snapshot.confirmedEmptyActions).not.toContain('GET ' + path);
    }
  }
});

it('binds both platform cashier actions to the original admin controller, never the supplier login surface', () => {
  const archived = JSON.parse(decoder.decode(read('audit/product-rule-author-source-binding-20261026.json')))
    .PHP_sources.find((row:{file:string})=>row.file === 'route/admin.php');
  expect(sha(Buffer.from(archived.raw_utf8))).toBe('8350eca9e328ed615cea117089589274d7e262324b979af588a714415f522652');
  const source = (archived.raw_utf8 as string).split('\n').map(line=>line.trim());
  expect(source[2394]).toContain("Route::group('supplier'");
  expect(source[2462]).toContain("Route::group('order'");
  expect(source.slice(2568,2574)).toEqual(['})->middleware([',
    '\\app\\http\\middleware\\AllowOriginMiddleware::class,',
    '\\app\\http\\middleware\\admin\\AdminAuthTokenMiddleware::class,',
    '\\app\\http\\middleware\\admin\\AdminCkeckRoleMiddleware::class,',
    '\\app\\http\\middleware\\admin\\AdminLogMiddleware::class',']);']);
  for (const [suffix,original,line,handler] of [['offline_scan',1402,2534,'platformScan'],['scan_list',1404,2536,'platformList']] as const) {
    expect(source[line-1]).toBe(source[original-1]);
    const target = 'v1.order.OtherOrder/'+suffix;
    for (const [prefix,n] of [['',original],['supplier/',line]] as const) {
      const path = '/adminapi/'+prefix+'order/'+suffix;
      expect(routes.admin.find(row=>row.path===path && row.method==='GET')).toMatchObject({line:n,target});
    }
    expect(snapshot.surfaces.admin.addedExecutable['GET /adminapi/supplier/order/'+suffix]).toBe('AdminOfflineOrder.'+handler);
    expect(snapshot.surfaces.supplier.actionableRemaining).toContain('GET /supplierapi/order/'+suffix);
  }
});

it('separates missing supplier files, unresolved method lookup and reviewed Admin declarations', () => {
  const { absentSupplierFiles, undeclaredOnCommon, adminMethodSha256 } = snapshot.controllerReview;
  expect(absentSupplierFiles).toEqual({
    'app/controller/supplier/Test.php': ['code','index'],
    'app/controller/supplier/v1/order/OtherOrder.php': ['offline_scan','scan_list'],
  });
  expect(undeclaredOnCommon).toEqual(['crmeb_login','crmeb_order','crmeb_order_info','crmeb_pay','crmeb_product','crmeb_verify']);
  expect(adminMethodSha256['Test/index']).toBe('bdd20c043d704dbe50c5659f4ce8646cc5004fe4ccb81de2089b7c23ea9e6931');
  expect(new Set(Object.values(adminMethodSha256)).size).toBe(7);
  for (const hash of Object.values(adminMethodSha256)) expect(hash).toMatch(/^[0-9a-f]{64}$/u);
  const targets = (name: string) => routes[name]
    .filter(row => snapshot.surfaces[name].actionableRemaining.includes(row.method + ' ' + row.path))
    .map(row => row.target).sort();
  const missing = Object.entries(absentSupplierFiles).flatMap(([file,actions]) =>
    actions.map(action => file.slice('app/controller/supplier/'.length,-4).replaceAll('/','.') + '/' + action));
  expect(missing.sort()).toEqual(targets('supplier'));
  const admin = [...Object.keys(adminMethodSha256), ...undeclaredOnCommon.map(name => 'Common/' + name)];
  const save = 'POST /adminapi/app/wechat/card';
  expect(snapshot.surfaces.admin.addedExecutable[save]).toBe('AdminWechatCardSave.save');
  const card = routes.admin.find(row => row.method + ' ' + row.path === save);
  expect(card).toMatchObject({ line: 477, target: 'v1.wechat.WechatCard/save' });
  expect(admin.sort()).toEqual([...targets('admin').filter(target => target !== 'v1.system.config.SystemGroupData'), card?.target].sort());
});

it('binds both legacy scan menu seeds only to the platform admin scope', () => {
  const install = JSON.parse(decoder.decode(read('audit/product-unit-author-source-binding-20261026.json')))
    .PHP_sources.find((row: { file: string }) => row.file === 'public/install/crmeb.sql');
  expect(sha(Buffer.from(install.raw_utf8))).toBe('0096d86464b81935106311e4bb4092b647ab3acaf2bab0febe5695f8f66c593a');
  const rows = (install.raw_utf8 as string).split('\n').filter(line => /order\/(?:scan_list|offline_scan)/u.test(line));
  expect(rows).toHaveLength(2);
  for (const [id, suffix] of [[761, 'scan_list'], [801, 'offline_scan']] as const) {
    const row = rows.find(line => line.startsWith('(' + id + ', 760, 1, '));
    expect(row).toContain("'admin', '', '', 'order/" + suffix + "', 'GET'");
    expect(snapshot.surfaces.supplier.actionableRemaining).toContain('GET /supplierapi/order/' + suffix);
  }
});

it('keeps the six unresolved Common methods separate from empty actions and the declared copyright action', () => {
  const archive = JSON.parse(decoder.decode(read('audit/rule-20261014/php-sources.json')));
  expect(archive.files['route/admin.php']).toBe('8350eca9e328ed615cea117089589274d7e262324b979af588a714415f522652');
  expect(archive.files['app/controller/admin/AuthController.php']).toBe('31a7650cf8155ea6e43aa6d707407ae473708006eb95684e075cd124426e96da');
  expect(archive.files['crmeb/basic/BaseController.php']).toBe('5ed43da87f0263f42b899a22125acde87bc26c90c2e853660e43c733c6897474');
  expect(archive.opaqueBaseController).toContain('Swoole Loader encoded content');
  expect(archive.runtimeProof).toBe(false);
  const mapping = [
    [83,'GET','verify','verify'], [85,'POST','login','login'], [87,'POST','order','order'],
    [89,'GET','order/:orderId','order_info'], [91,'POST','pay','pay'], [93,'GET','product','product'],
  ] as const;
  expect(mapping.map(([, , , action])=>'crmeb_'+action).sort()).toEqual(snapshot.controllerReview.undeclaredOnCommon);
  for (const [line, method, suffix, action] of mapping) {
    const path = '/adminapi/crmeb_' + suffix;
    const key = method + ' ' + path;
    expect(routes.admin.filter(row => row.path === path && row.method === method))
      .toMatchObject([{ line, target: 'Common/crmeb_' + action }]);
    expect(snapshot.surfaces.admin.actionableRemaining).toContain(key);
    expect(snapshot.confirmedEmptyActions).not.toContain(key);
    expect(snapshot.surfaces.admin.addedExecutable).not.toHaveProperty(key);
  }
});
