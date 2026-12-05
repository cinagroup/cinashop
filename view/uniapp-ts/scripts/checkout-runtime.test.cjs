const invoiceFixture = require('../../common/test/buyerInvoiceFixture.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const { runtime, tick, deferred } = require('./uni-store-runtime.cjs');
const item = { id: 1, productId: 70, unique: 'realSku', cartNum: 2, type: 0, isNew: 1, isValid: true,
  productInfo: { price: '999.99', storeName: 'local', image: '', stock: 5, otPrice: '', suk: 'red', systemFormId: 0, productType: 0 }, sumPrice: '1999.98' };
function server(overrides = {}) {
  return async call => {
    if (overrides[call.url]) return overrides[call.url](call);
    if (call.url === '/api/invoice') return { data: invoiceFixture.page({ kind: 'titles', cursor: call.data.cursor ?? null, limit: call.data.limit ?? 20 }) };
    if (call.url === '/api/cart/list') return { data: [item] };
    if (call.url === '/api/address/list') return { data: [{ id: 11, real_name: 'local', phone: '00000000000', is_default: 1 }] };
    if (call.url === '/api/store/list') return { data: [{ id: 1, name: 'local' }] };
    if (call.url.startsWith('/api/coupons/order/')) return { data: [], headers: {} };
    if (call.url === '/api/order/confirm' || call.url.startsWith('/api/order/computed/')) return { data: {
      ...(call.data.invoiceId === undefined ? {} : { invoiceSelection: { id: call.data.invoiceId, revision: call.data.invoiceRevision } }),
      orderKey: 'checkout_key1', quoteToken: 'a'.repeat(32), addressInfo: { id: call.data.addressId },
      cartInfo: [{ ...item, truePrice: '9.00', sumPrice: '20.00', productInfo: { ...item.productInfo, price: '10.00' } }],
      priceGroup: { sumPrice: '20.00', totalPrice: '18.00', pay_price: call.data.shippingType === 2 ? '18.00' : '21.00',
        total_postage: '6.00', storePostageDiscount: '3.00', pay_postage: '3.00', vipPrice: '2.00', levelPrice: '0.00', memberPrice: '2.00',
        couponPrice: '0.00', deduction_price: '0.00', firstOrderPrice: '0.00', usedIntegral: 0, SurplusIntegral: 100, pay_integral: 0 },
    } };
    throw new Error(`No fixture: ${call.url}`);
  };
}
const key = 'cinashop_checkout_pending_v1_11';

function integralServer(type = 6, overrides = {}, quote = value => value) {
  const base = server({ '/api/cart/list': () => ({ data: [{ ...item, type }] }), ...overrides });
  return async call => {
    const result = await base(call);
    if (call.url === '/api/order/confirm' || call.url.startsWith('/api/order/computed/')) {
      result.data.cartInfo = result.data.cartInfo.map(row => ({ ...row, type }));
      Object.assign(result.data.priceGroup, { pay_price: call.data.useIntegral ? '20.50' : '21.00',
        deduction_price: call.data.useIntegral ? '0.50' : '0.00', usedIntegral: call.data.useIntegral ? 50 : 0 });
      return quote(result, call);
    }
    return result;
  };
}

for (const type of [0, 1, 3, 4, 5, 6]) test(`UniApp points eligibility and transmitted flag agree for type ${type}`, async () => {
  const r = runtime({ send: integralServer(type) });
  try {
    await r.start(); const eligible = type === 0 || type === 6;
    assert.equal(r.checkout.integralEligible.value, eligible);
    r.checkout.useIntegral.value = true; await tick();
    assert.equal(r.checkout.quote.value.result.prices.usedIntegral, eligible ? 50 : 0);
    const requests = r.calls.filter(c => c.url === '/api/order/confirm' || c.url.includes('/computed/'));
    assert.equal(requests.at(-1).data.useIntegral, eligible);
    if (type !== 0) { assert.equal(requests.at(-1).data.couponId, 0); assert.equal(r.calls.some(c => c.url.includes('/coupons/')), false); }
  } finally { r.stop(); }
});

test('points eligibility fails closed for empty, mixed and unsupported selections', () => {
  const r = runtime({ send: server() });
  try {
    const { checkoutSupportsIntegral } = r.load(path.join(root, '../common/checkoutSelection.ts'));
    for (const types of [[], [0, 6], [6, 4], [2], [99]]) assert.equal(checkoutSupportsIntegral(types.map(type => ({ type }))), false);
    for (const types of [[0], [0, 0], [6]]) assert.equal(checkoutSupportsIntegral(types.map(type => ({ type }))), true);
  } finally { r.stop(); }
});

test('UniApp presale toggle blocks submit until current quote and ignores delayed older points response', async () => {
  const wait = deferred(); let slow = true;
  const r = runtime({ send: integralServer(6, {}, async (value, call) => { if (slow && call.data.useIntegral) await wait.promise; return value; }) });
  try {
    await r.start(); r.checkout.useIntegral.value = true; assert.equal(r.checkout.canSubmit.value, false); await tick();
    await r.checkout.submit(); assert.equal(r.calls.some(c => c.url.includes('/create/')), false);
    r.checkout.useIntegral.value = false; await tick(); assert.equal(r.checkout.canSubmit.value, true);
    wait.resolve(); await tick(); assert.equal(r.checkout.quote.value.result.prices.usedIntegral, 0);
    slow = false; r.checkout.useIntegral.value = true; await tick(); assert.equal(r.checkout.quote.value.result.prices.payable, '20.50');
    r.auth.setLogin('new-points-owner', 22); await tick(); assert.equal(r.checkout.useIntegral.value, false); assert.equal(r.checkout.canSubmit.value, false);
  } finally { wait.resolve(); r.stop(); }
});

test('UniApp presale reconfirmation keeps choice and new receipt; uncertain retry restores exact original points payload', async () => {
  let attempts = 0;
  const send = integralServer(6, { '/api/order/create/checkout_key1': () => ++attempts === 1
    ? { status: 400, msg: '积分已变化', data: { errorCode: 'ORDER_QUOTE_RECONFIRM_REQUIRED', orderKey: 'checkout_key1' } }
    : { transport: 'timeout' } }, value => { value.data.quoteToken = (attempts ? 'b' : 'a').repeat(32); return value; });
  const r = runtime({ send }); let saved;
  try {
    await r.start(); r.checkout.useIntegral.value = true; await tick(); await r.checkout.submit();
    assert.equal(r.checkout.pending.value, null); assert.equal(r.checkout.useIntegral.value, true);
    assert.equal(r.checkout.quote.value.result.quoteToken, 'b'.repeat(32));
    await r.checkout.submit(); const writes = r.calls.filter(c => c.url.includes('/create/'));
    assert.equal(writes[0].data.quoteToken, 'a'.repeat(32)); assert.equal(writes[1].data.quoteToken, 'b'.repeat(32));
    saved = writes[1]; assert.equal(saved.data.useIntegral, true); assert.equal(saved.data.couponId, 0);
    assert.equal(r.checkout.locked.value, true);
  } finally { r.stop(); }
  const restored = runtime({ send, storage: r.storage });
  try {
    await restored.start(); assert.equal(restored.calls.length, 0);
    restored.checkout.useIntegral.value = false; await restored.checkout.submit();
    assert.deepEqual(restored.calls, [saved]); assert.equal(restored.navigations.length, 0);
  } finally { restored.stop(); }
});

test('shared delivery eligibility retains physical, mixed, second-card and unknown requirements',()=>{
  const r=runtime({send:server()});
  try{const {checkoutRequiresAddress}=r.load(path.join(root,'../common/checkoutSelection.ts'));
    const typed=productType=>({...item,productInfo:{...item.productInfo,productType}});
    for(const rows of [[],[{productInfo:null}],[typed(0)],[typed(4)],[typed(99)],[typed(2),typed(0)]])assert.equal(checkoutRequiresAddress(rows),true);
    assert.equal(checkoutRequiresAddress([typed(1),typed(2),typed(3)]),false);
  }finally{r.stop();}
});

for (const productType of [1,2,3]) test(`ordinary non-logistics type ${productType} quotes and creates without an address`, async () => {
  const selected = {...item,productInfo:{...item.productInfo,productType}};
  const base = server({
    '/api/cart/list': () => ({data:[selected]}),
    '/api/address/list': () => ({transport:'address unavailable'}),
    '/api/order/create/checkout_key1': () => ({data:{key:'checkout_key1',orderId:'local_virtual'}}),
  });
  const r=runtime({send:async call=>{
    const result=await base(call);
    if(call.url==='/api/order/confirm'||call.url.startsWith('/api/order/computed/')){
      result.data.cartInfo=result.data.cartInfo.map(row=>({...row,productInfo:{...row.productInfo,productType}}));
      result.data.addressInfo=null;
    }
    return result;
  }});
  try {await r.start();assert.equal(r.checkout.requiresAddress.value,false);assert.equal(r.checkout.ready.value,true);
    await r.checkout.submit();const created=r.calls.find(c=>c.url.includes('/create/'));
    assert.equal(created.data.addressId,0);assert.equal(created.data.shippingType,1);
    assert.deepEqual(r.navigations,['/pages/order/detail?orderId=local_virtual']);
  } finally {r.stop();}
});
test('ordinary physical checkout still refuses unavailable addresses before quoting',async()=>{
  const r=runtime({send:server({'/api/address/list':()=>({transport:'address unavailable'})})});
  try{await r.start();assert.equal(r.checkout.requiresAddress.value,true);assert.equal(r.checkout.ready.value,false);assert.equal(r.calls.some(c=>c.url==='/api/order/confirm'),false);}finally{r.stop();}
});
test('actual checkout gates on server quote, requotes delivery and blocks while uploading', async () => {
  const r = runtime({ send: server() }); await r.start();
  assert.equal(r.checkout.ready.value, true); assert.equal(r.checkout.quote.value.result.prices.payable, '21.00');
  assert.equal(r.checkout.displayItems.value[0].sumPrice, '18.00');
  assert.equal(r.checkout.quote.value.result.prices.subtotal, '20.00');
  assert.deepEqual(r.calls.find(c => c.url === '/api/cart/list').data, { scope: 'buy', ids: '1' });
  r.checkout.uploads.value = 1; assert.equal(r.checkout.canSubmit.value, false);
  r.hooks.onHide(); assert.equal(r.checkout.formLocked.value, false); assert.equal(r.checkout.canSubmit.value, false);
  r.hooks.onShow(); await tick(); assert.equal(r.checkout.uploads.value, 1);
  r.checkout.uploads.value = 0; r.checkout.setShipping(2); assert.equal(r.checkout.canSubmit.value, false); await tick();
  assert.equal(r.checkout.quote.value.result.prices.payable, '18.00'); assert.equal(r.checkout.canSubmit.value, true); r.stop();
});
test('partial activity quote uses exact line subtotal and activity savings across confirmation', async () => {
  const selected = { ...item, cartNum: 3, sumPrice: '30.00', productInfo: { ...item.productInfo, price: '10.00' } };
  const activity = { key: 1, productId: 70, quantity: 3, unitPriceCents: null, totalPriceCents: 2900,
    promotionSavingsCents: 100, segments: [
      { quantity: 1, unitPriceCents: 900, totalPriceCents: 900, promotionIds: [41] },
      { quantity: 2, unitPriceCents: 1000, totalPriceCents: 2000, promotionIds: [] },
    ] };
  const base = server();
  const r = runtime({ send: async call => {
    if (call.url === '/api/cart/list') return { data: [selected] };
    const result = await base(call);
    if (call.url === '/api/order/confirm' || call.url.startsWith('/api/order/computed/')) {
      result.data.cartInfo = [{ ...selected, truePrice: '9.66', totalPriceCents: 2900, promotion: activity }];
      Object.assign(result.data.priceGroup, { sumPrice: '30.00', totalPrice: '29.00', pay_price: '32.00',
        vipPrice: '0.00', memberPrice: '0.00', promotionSavingsCents: 100 });
    }
    return result;
  } });
  try {
    await r.start(); const quote = r.checkout.quote.value.result;
    assert.equal(r.checkout.ready.value, true);
    assert.equal(quote.items[0].quotedUnitPrice, '9.66');
    assert.equal(quote.items[0].quotedTotalPrice, '29.00');
    assert.equal(r.checkout.displayItems.value[0].sumPrice, '29.00');
    assert.equal(quote.prices.promotionDiscount, '1.00');
    assert.equal(quote.prices.goodsPayable, '29.00');
  } finally { r.stop(); }
});
test('unknown result survives reload with identical key/body and does not load another cart or pay', async () => {
  const storage = new Map(); const send = server({ '/api/order/create/checkout_key1': () => ({ transport: 'timeout' }) });
  const first = runtime({ storage, send }); await first.start(); first.checkout.mark.value = 'frozen'; await first.checkout.submit();
  const captured = first.calls.find(c => c.url.includes('/create/'));
  assert.equal(first.checkout.pending.value.key, 'checkout_key1'); assert.equal(first.checkout.locked.value, true); first.stop();
  const second = runtime({ storage, send }); await second.start({ mode: 'buy', cartId: '999' });
  assert.equal(second.calls.length, 0); await second.checkout.submit();
  assert.deepEqual(second.calls, [captured]); assert.equal(JSON.parse(storage.get(key)).payload.mark, 'frozen');
  assert.equal(second.navigations.length, 0); second.stop();
});

test('the actual confirm page reviews own orders without releasing or replaying an uncertain intent', async () => {
  const storage = new Map();
  const send = server({ '/api/order/create/checkout_key1': () => ({ transport: 'timeout' }) });
  const r = runtime({ component: 'pages/order/confirm.vue', storage, send });
  try {
    await r.start();
    await r.checkout.submit();
    const firstCreate = r.calls.find(call => call.url === '/api/order/create/checkout_key1');
    assert.ok(firstCreate);
    const saved = storage.get(key);
    assert.ok(saved);
    const requestCount = r.calls.length;

    r.checkout.reviewOrders();
    assert.deepEqual(r.navigations, ['/pages/order/list']);
    assert.equal(r.calls.length, requestCount);
    assert.equal(storage.get(key), saved);

    r.hooks.onHide(); r.hooks.onShow(); await tick();
    assert.equal(r.checkout.pending.value.key, 'checkout_key1');
    assert.equal(r.calls.length, requestCount);
    await r.checkout.submit();
    assert.deepEqual(r.calls.filter(call => call.url === '/api/order/create/checkout_key1'), [firstCreate, firstCreate]);
    assert.equal(storage.get(key), saved);
    assert.equal(r.calls.some(call => /\/pay(?:\/|$)/.test(call.url)), false);

    r.auth.setLogin('another-account', 22); await tick();
    assert.equal(r.checkout.pending.value, null);
    r.checkout.reviewOrders();
    assert.deepEqual(r.navigations, ['/pages/order/list']);
    assert.equal(storage.get(key), saved);
  } finally { r.stop(); }
});

test('the actual confirm page retains the uncertain intent when order-list navigation fails', async () => {
  const r = runtime({ component: 'pages/order/confirm.vue', navigationFails: true,
    send: server({ '/api/order/create/checkout_key1': () => ({ transport: 'timeout' }) }) });
  try {
    await r.start(); await r.checkout.submit();
    const saved = r.storage.get(key);
    const requests = r.calls.length;
    r.checkout.reviewOrders();
    assert.equal(r.checkout.submissionError.value, '订单列表暂无法打开；原下单记录已保留，请稍后重试。');
    assert.equal(r.storage.get(key), saved);
    assert.equal(r.calls.length, requests);
    assert.equal(r.checkout.pending.value.key, 'checkout_key1');
  } finally { r.stop(); }
});

test('delayed order-list failure cannot write into a new account and duplicate taps issue one navigation', async () => {
  const r = runtime({ component: 'pages/order/confirm.vue',
    send: server({ '/api/order/create/checkout_key1': () => ({ transport: 'timeout' }) }) });
  try {
    await r.start(); await r.checkout.submit();
    const saved = r.storage.get(key), priorError = r.checkout.submissionError.value;
    const navigations = [];
    r.uni.navigateTo = options => { navigations.push(options); };
    const requests = r.calls.length;
    r.checkout.reviewOrders(); r.checkout.reviewOrders();
    assert.equal(navigations.length, 1);
    assert.equal(navigations[0].url, '/pages/order/list');
    assert.equal(r.checkout.reviewingOrders.value, true);
    assert.equal(r.calls.length, requests);

    r.auth.setLogin('another-account', 22);
    navigations[0].fail(new Error('late navigation failure'));
    await tick();
    assert.equal(r.checkout.submissionError.value, priorError);
    assert.equal(r.checkout.reviewingOrders.value, false);
    assert.equal(r.checkout.pending.value, null);
    assert.equal(r.storage.get(key), saved);
    r.checkout.reviewOrders();
    assert.equal(navigations.length, 1);
  } finally { r.stop(); }
});

test('delayed order-list failure cannot write across a same-UID session change', async () => {
  const r = runtime({ component: 'pages/order/confirm.vue',
    send: server({ '/api/order/create/checkout_key1': () => ({ transport: 'timeout' }) }) });
  try {
    await r.start(); await r.checkout.submit();
    const saved = r.storage.get(key), priorError = r.checkout.submissionError.value;
    let navigation;
    r.uni.navigateTo = options => { navigation = options; };
    r.checkout.reviewOrders();
    assert.ok(navigation);
    r.auth.setLogin('renewed-session', 11);
    navigation.fail(new Error('late navigation failure'));
    assert.equal(r.checkout.submissionError.value, priorError);
    assert.equal(r.storage.get(key), saved);
    await tick();
    assert.equal(r.checkout.pending.value, null);
  } finally { r.stop(); }
});

test('delayed order-list failures after hide and reload leave the original intent untouched', async () => {
  const storage = new Map();
  const send = server({ '/api/order/create/checkout_key1': () => ({ transport: 'timeout' }) });
  const first = runtime({ component: 'pages/order/confirm.vue', storage, send });
  let stopped = false;
  try {
    await first.start(); await first.checkout.submit();
    const saved = storage.get(key), priorError = first.checkout.submissionError.value;
    const navigations = [];
    first.uni.navigateTo = options => { navigations.push(options); };
    first.checkout.reviewOrders();
    assert.equal(first.checkout.reviewingOrders.value, true);
    first.hooks.onHide();
    navigations[0].fail(new Error('late failure after hide'));
    assert.equal(first.checkout.submissionError.value, priorError);
    assert.equal(first.checkout.reviewingOrders.value, false);
    assert.equal(storage.get(key), saved);

    first.hooks.onShow(); await tick();
    assert.equal(first.checkout.pending.value.key, 'checkout_key1');
    const currentError = first.checkout.submissionError.value;
    first.checkout.reviewOrders();
    assert.equal(navigations.length, 2);
    navigations[0].fail(new Error('stale failure after returning'));
    assert.equal(first.checkout.reviewingOrders.value, true);
    assert.equal(first.checkout.submissionError.value, currentError);
    first.stop(); stopped = true;

    const restored = runtime({ component: 'pages/order/confirm.vue', storage, send });
    try {
      await restored.start();
      const restoredError = restored.checkout.submissionError.value;
      navigations[1].fail(new Error('late failure after reload'));
      assert.equal(restored.checkout.submissionError.value, restoredError);
      assert.equal(storage.get(key), saved);
      assert.equal(restored.checkout.pending.value.key, 'checkout_key1');
    } finally { restored.stop(); }
  } finally { if (!stopped) first.stop(); }
});
test('a known result navigates without payment and clears only after successful navigation', async () => {
  const send = server({ '/api/order/create/checkout_key1': () => ({ data: { key: 'checkout_key1', orderId: 'order_local_1' } }) });
  const r = runtime({ send, navigationFails: true }); await r.start(); await r.checkout.submit();
  assert.equal(r.checkout.pending.value.orderId, 'order_local_1'); await r.checkout.submit();
  assert.equal(r.calls.filter(c => c.url.includes('/create/')).length, 1); assert.ok(r.storage.has(key)); r.stop();
  const restored = runtime({ send, storage: r.storage }); await restored.start(); await restored.checkout.submit();
  assert.equal(restored.calls.length, 0); assert.deepEqual(restored.navigations, ['/pages/order/detail?orderId=order_local_1']);
  assert.equal(restored.storage.has(key), false); restored.stop();
});
test('first-attempt definitive form rejection unlocks; same error after uncertainty never clears', async () => {
  const rejection = { status: 400, msg: 'form required', data: { errorCode: 'ORDER_FORM_REJECTED', orderKey: 'checkout_key1' } };
  let uncertain = false;
  const r = runtime({ send: server({ '/api/order/create/checkout_key1': () => uncertain ? { transport: 'timeout' } : rejection }) });
  await r.start(); await r.checkout.submit(); assert.equal(r.checkout.pending.value, null); assert.equal(r.storage.has(key), false);
  uncertain = true; await r.checkout.submit(); uncertain = false; await r.checkout.submit();
  assert.ok(r.checkout.pending.value); assert.ok(r.storage.has(key)); r.stop();
});
test('quote rejection refreshes its receipt, while a later rejection cannot resolve a prior timeout', async () => {
  let currentToken = 'a'.repeat(32), uncertain = false;
  const base = server({ '/api/order/create/checkout_key1': () => {
    currentToken = 'b'.repeat(32);
    return uncertain ? { transport: 'timeout' } : { status: 400, msg: '请重新确认报价', data: { errorCode: 'ORDER_QUOTE_RECONFIRM_REQUIRED', orderKey: 'checkout_key1' } };
  } });
  const r = runtime({ send: async call => { const result = await base(call);
    if (call.url === '/api/order/confirm' || call.url.startsWith('/api/order/computed/')) result.data.quoteToken = currentToken;
    return result;
  } });
  try {
    await r.start(); await r.checkout.submit();
    assert.equal(r.checkout.pending.value, null); assert.equal(r.storage.has(key), false);
    assert.equal(r.checkout.quote.value.result.quoteToken, 'b'.repeat(32));
    uncertain = true; await r.checkout.submit(); uncertain = false; await r.checkout.submit();
    assert.ok(r.checkout.pending.value); assert.ok(r.storage.has(key));
    const submissions = r.calls.filter(c => c.url.includes('/create/'));
    assert.equal(submissions[0].data.quoteToken, 'a'.repeat(32));
    assert.equal(submissions[1].data.quoteToken, 'b'.repeat(32));
    assert.deepEqual(submissions[1].data, submissions[2].data);
    assert.equal(r.calls.some(c => c.url.includes('/pay/')), false);
  } finally { r.stop(); }
});
test('account switch or page hide while submission is pending does not publish a late old result', async () => {
  const pending = deferred(); const r = runtime({ send: server({ '/api/order/create/checkout_key1': () => pending.promise }) });
  await r.start(); const submission = r.checkout.submit(); await tick(); r.auth.setLogin('other-token', 22); await tick();
  pending.resolve({ data: { key: 'checkout_key1', orderId: 'old_order' } }); await submission;
  assert.equal(r.checkout.pending.value, null); assert.equal(r.checkout.canSubmit.value, false);
  assert.deepEqual(r.checkout.contact.value, { realName: '', userPhone: '' }); assert.equal(r.checkout.mark.value, '');
  assert.ok(r.storage.has(key)); assert.equal(r.navigations.length, 0); r.stop();
});
test('double click produces one network call; hide/show resumes original pending intent', async () => {
  const pending = deferred(); const r = runtime({ send: server({ '/api/order/create/checkout_key1': () => pending.promise }) });
  await r.start(); const submission = r.checkout.submit(); await r.checkout.submit(); await tick();
  assert.equal(r.calls.filter(c => c.url.includes('/create/')).length, 1);
  r.hooks.onHide(); r.hooks.onShow(); pending.resolve({ transport: 'timeout' }); await submission; await tick();
  assert.equal(r.checkout.pending.value.key, 'checkout_key1'); assert.equal(r.checkout.canSubmit.value, true); r.stop();
});
test('write/read-back failure sends nothing and recovers a saved intent instead of creating another', async () => {
  const r = runtime({ send: server() }); await r.start(); const original = r.uni.setStorageSync;
  r.uni.setStorageSync = (k, v) => { original(k, v); throw new Error('storage uncertain'); };
  await r.checkout.submit(); assert.equal(r.calls.filter(c => c.url.includes('/create/')).length, 0);
  assert.equal(r.checkout.pending.value.key, 'checkout_key1'); assert.equal(r.checkout.locked.value, true); r.stop();
});
test('corrupt saved intent blocks fresh checkout and exact selection never silently falls back', async () => {
  const r = runtime({ send: server(), storage: new Map([[key, '{broken']]) }); await r.start();
  assert.match(r.checkout.error.value, /待确认/); assert.equal(r.calls.length, 0); assert.equal(r.checkout.canSubmit.value, false); r.stop();
  const invalid = runtime({ send: server() }); await invalid.start({ mode: 'buy', cartId: '1,x' });
  assert.equal(invalid.calls.length, 0); assert.match(invalid.checkout.error.value, /参数无效/); invalid.stop();
});
test('journal snapshots payload, rejects foreign identity/prices/result keys, and guards overwrites', () => {
  const r = runtime({ send: server() }); const { CheckoutIntentJournal, decodeCheckoutIntent } = r.load(path.join(root, '../common/checkoutIntent.ts'));
  const journal = new CheckoutIntentJournal({ get: k => r.storage.get(k), set: (k, v) => r.storage.set(k, v), remove: k => r.storage.delete(k) });
  const payload = { cartIds: [1], addressId: 11, shippingType: 1, storeId: 0, couponId: 0, useIntegral: false, type: 0, mark: '', customForm: [] };
  const intent = journal.begin(11, 'checkout_key1', payload); payload.cartIds.push(2); assert.deepEqual(intent.payload.cartIds, [1]);
  assert.throws(() => journal.begin(11, 'checkout_key2', payload)); assert.throws(() => journal.settled(intent, { key: 'other_key', orderId: 'order1' }));
  assert.throws(() => decodeCheckoutIntent(r.storage.get(key), 22));
  assert.throws(() => decodeCheckoutIntent(JSON.stringify({ ...intent, payload: { ...intent.payload, payType: 'yue' } }), 11)); r.stop();
});
test('mobile product normalization preserves real SKU and rejects missing/duplicate/fabricated selection data', () => {
  const r = runtime({ send: server() }); const { normalizeMobileGoods } = r.load(path.join(root, 'src/api/productDetail.ts'));
  const raw = { id: 70, stock: 3, price: '10.00', storeName: 'real', skus: [{ unique: 'actual001', suk: 'red', price: '8.00', stock: 3 }] };
  assert.equal(normalizeMobileGoods(raw).skus[0].unique, 'actual001'); assert.equal(normalizeMobileGoods(raw).store_name, 'real');
  assert.deepEqual(normalizeMobileGoods({ ...raw, skus: [] }).skus, []);
  assert.throws(() => normalizeMobileGoods({ ...raw, skus: [raw.skus[0], raw.skus[0]] }));
  assert.throws(() => normalizeMobileGoods({ ...raw, skus: [{ ...raw.skus[0], unique: '' }] })); r.stop();
});
test('required system form prevents submission, and load errors are not treated as an optional empty form', async () => {
  const formItem = { ...item, productInfo: { ...item.productInfo, systemFormId: 9 } };
  let fail = false;
  const r = runtime({ send: server({ '/api/cart/list': () => ({ data: [formItem] }), '/api/order/system_form/9': () => fail
    ? { transport: 'form unavailable' } : { data: { name: 'local form', value: [{ id: 1, name: 'texts', titleShow: { val: 1 }, titleConfig: { value: '联系人' }, value: '' }] } } }) });
  await r.start(); assert.equal(r.checkout.canSubmit.value, false); assert.match(r.checkout.formValidation.value, /联系人/);
  r.checkout.customForm.value[0].value = 'local'; assert.equal(r.checkout.canSubmit.value, true);
  fail = true; await r.checkout.load(); assert.equal(r.checkout.canSubmit.value, false); assert.equal(r.checkout.ready.value, false);
  assert.match(r.checkout.formValidation.value, /form unavailable/); r.stop();
});

const bargainItem={...item,type:2};
const pickup={id:1,name:'所属门店',introduction:'',phone:'',address:'隔离',detailed_address:'',image:'',latitude:'',longitude:'',valid_time:'',day_time:''};
const shipping=(types=[1,2],requiresAddress=true)=>({kind:'bargain',cartIds:[1],activityId:40,methods:types,shippingTypes:types,requiresAddress,stores:types.includes(2)?[pickup]:[]});
const bargainServer=(select,overrides={},productType=0)=>{
 const selected={...bargainItem,productInfo:{...bargainItem.productInfo,productType}};
 const send=server({'/api/cart/list':()=>({data:[selected]}),'/api/order/check_shipping':async()=>({data:await select()}),...overrides});
 return async call=>{const result=await send(call);
  if(call.url==='/api/order/confirm'||call.url.startsWith('/api/order/computed/')){
   result.data.cartInfo=result.data.cartInfo.map(row=>({...row,type:2,productInfo:{...row.productInfo,productType}}));
   if(!call.data.addressId)result.data.addressInfo=null;
  }
  return result;
 };
};
test('UniApp actual checkout uses scoped pickup, blocks unsupported choices and keeps original mode on rule refresh',async()=>{
 let types=[2];const r=runtime({send:bargainServer(()=>shipping(types))});await r.start();
 assert.equal(r.checkout.shippingType.value,2);assert.equal(r.checkout.ready.value,true);assert.equal(r.calls.some(c=>c.url==='/api/store/list'),false);
 r.checkout.setShipping(1);assert.equal(r.checkout.shippingType.value,2);
 types=[1];await r.checkout.refreshQuote(true);assert.equal(r.checkout.shippingType.value,2);assert.equal(r.checkout.ready.value,false);assert.match(r.checkout.deliveryError.value,/重新选择/);
 r.checkout.setShipping(1);await tick();assert.equal(r.checkout.ready.value,true);r.stop();
});
test('UniApp malformed/empty shipping blocks quote and explicit refresh can recover',async()=>{
 let data={type:0};const r=runtime({send:bargainServer(()=>data)});await r.start();assert.equal(r.checkout.ready.value,false);assert.match(r.checkout.deliveryError.value,/响应无效/);
 data=shipping([]);await r.checkout.refreshQuote(true);assert.match(r.checkout.deliveryError.value,/没有可用/);
 data=shipping([1]);await r.checkout.refreshQuote(true);assert.equal(r.checkout.ready.value,true);r.stop();
});
test('UniApp non-logistics checkout does not need an address and native upload return rereads shipping without losing form',async()=>{
 const r=runtime({send:bargainServer(()=>shipping([1],false),{'/api/address/list':()=>({transport:'address unavailable'})},3)});await r.start();
 assert.equal(r.checkout.ready.value,true);assert.equal(r.calls.find(c=>c.url==='/api/order/confirm').data.addressId,0);
 r.checkout.customForm.value=[{id:1,name:'texts',value:'未保存表单'}];r.checkout.uploads.value=1;r.hooks.onHide();r.hooks.onShow();await tick();
 assert.equal(r.checkout.customForm.value[0].value,'未保存表单');assert.equal(r.calls.filter(c=>c.url==='/api/order/check_shipping').length,2);assert.equal(r.checkout.shippingLoading.value,false);r.stop();
});
for(const change of ['account','hide','newer'])test(`UniApp late shipping response does not replace state after ${change}`,async()=>{
 const wait=deferred();let requests=0;const r=runtime({send:bargainServer(()=>++requests===2?wait.promise:shipping(requests===1?[1]:[2]))});await r.start();
 const reading=r.checkout.refreshQuote(true);await tick();if(change==='account')r.auth.setLogin('other-owner',22);else if(change==='hide')r.hooks.onHide();else await r.checkout.refreshQuote(true);
 wait.resolve(shipping([1]));await reading;await tick();
 if(change==='newer')assert.deepEqual(r.checkout.allowedShippingTypes.value,[2]);else assert.equal(r.checkout.canSubmit.value,false);r.stop();
});

for (const special of [false, true]) test(`UniApp actual checkout freezes only invoice id/revision (special=${special})`, async () => {
  const title = invoiceFixture.title(special ? { headerType: 2, type: 2, name: '本机公司', dutyNumber: 'A'.repeat(18), bank: '本机银行', cardNumber: '000123456789', address: '本机地址', tell: '010-00000000' } : {});
  const r = runtime({ send: server({ '/api/invoice': call => ({ data: invoiceFixture.page({ kind:'titles',cursor:call.data.cursor??null,limit:call.data.limit??20 },{ items:[title] }) }), '/api/order/create/checkout_key1': () => ({ transport:'owned unknown result' }) }) });
  try { await r.start(); r.checkout.invoiceFlow.select(r.checkout.invoiceFlow.titles()[0]); await tick(); assert.equal(r.checkout.canSubmit.value,true); assert.equal(r.checkout.invoiceState.selected.cardNumber,title.cardNumber);
    await r.checkout.submit(); const body=r.calls.find(c=>c.url.includes('/create/')).data; assert.equal(body.invoiceId,71); assert.equal(body.invoiceRevision,invoiceFixture.revision); assert.equal(r.checkout.invoiceState.selected,null);
    const saved=r.storage.get(key); for (const text of ['本机公司','本机买家','000123456789','13800000000','buyer@example.invalid']) assert.equal(saved.includes(text),false);
  } finally { r.stop(); }
});
test('UniApp invoice refresh and stale row callbacks require an explicit new choice',async()=>{
  const r=runtime({send:server()});try{await r.start();const old=r.checkout.invoiceFlow.titles()[0];r.checkout.invoiceFlow.select(old);await tick();await r.checkout.invoiceFlow.load();await tick();assert.equal(r.checkout.canSubmit.value,false);r.checkout.invoiceFlow.select(old);assert.equal(r.checkout.canSubmit.value,false);r.checkout.invoiceFlow.select(null);await tick();assert.equal(r.checkout.canSubmit.value,true);}finally{r.stop();}
});
test('UniApp uncertain invoice retry restores exactly the original intent without loading private titles',async()=>{
  const storage=new Map(),first=runtime({storage,send:server({'/api/order/create/checkout_key1':()=>({transport:'owned unknown'})})});let saved;
  try{await first.start();first.checkout.invoiceFlow.select(first.checkout.invoiceFlow.titles()[0]);await tick();await first.checkout.submit();saved=first.calls.find(c=>c.url.includes('/create/')).data;}finally{first.stop();}
  const second=runtime({storage,send:server({'/api/order/create/checkout_key1':()=>({transport:'owned unknown'})})});try{await second.start();assert.equal(second.calls.length,0);assert.equal(second.checkout.invoiceState.page,null);await second.checkout.submit();assert.deepEqual(second.calls[0].data,saved);}finally{second.stop();}
});
test('UniApp mismatched invoice quote cannot enable checkout',async()=>{
 const base=server(),r=runtime({send:async call=>{const result=await base(call);if(call.data.invoiceId&&call.url.includes('/computed/'))result.data.invoiceSelection.id=72;return result;}});
 try{await r.start();r.checkout.invoiceFlow.select(r.checkout.invoiceFlow.titles()[0]);await tick();assert.equal(r.checkout.canSubmit.value,false);assert.match(r.checkout.quote.value.error,/发票/);await r.checkout.submit();assert.equal(r.calls.some(c=>c.url.includes('/create/')),false);}finally{r.stop();}
});
for(const ending of ['onHide','onUnload','identity'])test(`UniApp late invoice title read cannot restore private data after ${ending}`,async()=>{
 const wait=deferred(),r=runtime({send:server({'/api/invoice':()=>wait.promise})});try{await r.start();if(ending==='identity')r.auth.setLogin('new-invoice-owner',22);else r.hooks[ending]();wait.resolve({data:invoiceFixture.page()});await tick();assert.equal(r.checkout.invoiceState.page,null);assert.equal(r.checkout.invoiceState.selected,null);}finally{wait.resolve({data:invoiceFixture.page()});r.stop();}
});

// Optional location discovery is exercised against the actual registered checkout under this mandatory runtime gate.
require('./checkout-pickup-discovery-runtime.test.cjs');
