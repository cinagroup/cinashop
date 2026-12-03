const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { runtime, tick } = require('./uni-store-runtime.cjs');
const root = 'https://storefront.example';
const legacy = '/pages/goods/lottery/grids/index';
const canonical = '/pages/activity/lottery';
const query = 'type=5&spread=23&spid=23';
const expected = canonical + '?factor=5&spread=23&spid=23';
const src = name => path.resolve(__dirname, '../src', name);
const handler = path.resolve(__dirname, '../functions', legacy.slice(1), 'index.ts');
const setup = (authenticated = true, send = () => ({ data: [] })) => runtime({ component: 'pages/activity/lottery.vue', platform: 'H5', send, authenticated });
const fallback = () => new Response('normal H5 fallback');

test('old PHP news URL redirects the Pages handler to the registered H5 invitation factor', async () => {
  const r = setup(); try {
    const { onRequest } = r.load(handler);
    for (const suffix of ['', '/']) for (const method of ['GET','HEAD']) {
      const response = await onRequest({ request: new Request(root + legacy + suffix + '?' + query, { method }), next: fallback });
      assert.equal(response.status, 302);
      assert.equal(response.headers.get('Location'), '/#' + expected);
      assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
      assert.equal(response.headers.get('Referrer-Policy'), 'no-referrer');
      assert.equal(await response.text(), '');
    }
    const post = await onRequest({ request: new Request(root + legacy + '?' + query, { method: 'POST' }), next: fallback });
    assert.equal(post.status, 405);
    assert.equal(post.headers.get('Allow'), 'GET, HEAD');
    assert.equal(post.headers.get('Location'), null);
    assert.ok(r.load(src('pages.json')).default.pages.some(row => '/' + row.path === canonical));
    assert.equal(r.load(src('manifest.json')).default.h5.router.mode, 'hash');
  } finally { r.stop(); }
});

test('type-5 entry rejects ambiguity and never accepts URL or login control', async () => {
  const r = setup(); try {
    const { onRequest } = r.load(handler);
    const bad = [
      'type=5&type=1', 'type=5&%74ype=5', query + '&spid=23', 'type=5&spread=23&spid=24',
      'type=5&spid=01', 'type=5&spread=2147483648', 'type=5&spid=0',
      'type=5&spid=%', 'type=5&spread=%0a23', query + '&uid=23', query + '&token=evil',
      query + '&redirect=https%3A%2F%2Fevil.example', query + '&next=%2F%2Fevil.example', query + '&factor=1',
    ];
    for (const search of bad) {
      const response = await onRequest({ request: new Request(root + legacy + '?' + search), next: fallback });
      assert.equal(response.status, 400, search);
      assert.equal(response.headers.get('Location'), null, search);
    }
    const encoded = await onRequest({ request: new Request(root + legacy + '?%74ype=%35&spread=%32%33&spid=23'), next: fallback });
    assert.equal(encoded.headers.get('Location'), '/#' + expected);
  } finally { r.stop(); }
});

test('only matching grid invitation entry changes; canonical and other types retain existing behavior', async () => {
  const r = setup(); try {
    const { onRequest } = r.load(handler);
    for (const url of [root + '/', root + '/#' + expected, root + canonical + '?factor=5', root + legacy + '?type=4', root + legacy, root + '/pages/goods/lottery/wheel/index?' + query, root + legacy + '/other?' + query]) {
      const response = await onRequest({ request: new Request(url), next: fallback });
      assert.equal(await response.text(), 'normal H5 fallback', url);
    }
    const { resolveRegisteredPageRoute } = r.load(src('config/navigation.ts'));
    assert.equal(resolveRegisteredPageRoute(legacy, query), expected);
    assert.equal(resolveRegisteredPageRoute(legacy, query + '&uid=100'), '');
    assert.equal(resolveRegisteredPageRoute(legacy, 'type=4'), canonical + '?type=4');
    assert.equal(resolveRegisteredPageRoute(canonical, 'factor=4'), canonical + '?factor=4');
    assert.equal(resolveRegisteredPageRoute('/pages/goods/lottery/wheel/index', 'type=2'), canonical + '?type=2');

    const { prepareLotteryEntry } = r.load(src('utils/lotteryEntry.ts'));
    const changes = [];
    const host = { location: { pathname: '/', search: '', hash: '#' + legacy + '?' + query },
      history: { replaceState(_state, _title, url) { changes.push(url); } } };
    prepareLotteryEntry(host);
    assert.deepEqual(changes, ['/#' + expected]);
    for (const hash of ['#' + expected, '#' + legacy + '?type=1', '#' + legacy + '?' + query + '&uid=23', '#/pages/index/index']) {
      host.location.hash = hash; prepareLotteryEntry(host);
    }
    host.location.hash = '#' + legacy + '?' + query; host.location.search = '?work_oauth=1'; prepareLotteryEntry(host);
    assert.equal(changes.length, 1);
  } finally { r.stop(); }
});

test('actual H5 page sends only the invitation factor under the authenticated account, ignoring legacy UID metadata', async () => {
  const sent = [], r = setup(true, call => { sent.push(call); return { data: [] }; });
  try {
    await r.start(Object.fromEntries(new URLSearchParams(expected.split('?')[1])));
    assert.equal(r.checkout.factor.value, 5);
    assert.deepEqual(r.calls, [{ url: '/api/v2/lottery/info/5', data: {} }]);
    assert.equal(sent[0].header['Authori-zation'], 'Bearer synthetic-local-token');
    assert.equal(r.auth.uid, 11);
    assert.deepEqual(r.navigations, []);
    r.hooks.onShow(); await tick(); assert.equal(r.calls.length, 1);
    r.checkout.switchFactor(2); await tick();
    assert.equal(r.calls.at(-1).url, '/api/v2/lottery/info/2');
  } finally { r.stop(); }
});

test('guest invitation cannot use URL IDs to authenticate; genuine login return reloads the same factor', async () => {
  const sent = [], r = setup(false, call => { sent.push(call); return call.header['Authori-zation'] ? { data: [] } : { status: 410000, msg: '请登录' }; });
  try {
    await r.start({factor:'5', spread:'23', spid:'23'});
    assert.equal(r.auth.uid, 0);
    assert.equal(sent[0].header['Authori-zation'], undefined);
    assert.deepEqual(r.navigations, ['/pages/auth/login']);
    r.hooks.onShow(); await tick(); assert.equal(sent.length, 1);
    r.auth.setLogin('genuine-other-account-token', 33);
    r.hooks.onShow(); await tick();
    assert.equal(r.auth.uid, 33);
    assert.equal(r.checkout.factor.value, 5);
    assert.deepEqual(r.calls, Array.from({length:2}, () => ({url:'/api/v2/lottery/info/5', data:{}})));
    assert.equal(sent[1].header['Authori-zation'], 'Bearer genuine-other-account-token');
  } finally { r.stop(); }
});

test('ordinary lottery defaults and all canonical factors continue to select their own endpoint', async () => {
  for (const value of [undefined, '1', '2', '3', '4', '5']) {
    const r = setup(); try {
      await r.start(value === undefined ? {} : {factor: value});
      assert.equal(r.calls[0].url, '/api/v2/lottery/info/' + (value ?? '1'));
    } finally { r.stop(); }
  }
});

test('draw sends the invitation factor, handles the follow reply and clears it on member change', async () => {
  const sent = [];
  const url = 'https://mp.weixin.qq.com/cgi-bin/showqrcode?ticket=synthetic-image';
  const r = setup(true, call => {
    sent.push(call);
    return { data: call.method === 'POST' ? {code:'subscribe', url} : {id:8, type:1, factor:5, lottery_num:2, prize:[]} };
  });
  const original = global.window;
  global.window = { navigator: { userAgent: 'MicroMessenger/fixture' } };
  try {
    await r.start({factor:'5', uid:'95'});
    await r.checkout.startDraw();
    assert.deepEqual(r.calls[1], {url:'/api/v2/lottery', data:{id:8, type:5}});
    assert.equal(sent[1].header['Form-type'], 'wechat');
    assert.equal(sent[1].header['Authori-zation'], 'Bearer synthetic-local-token');
    assert.equal(r.checkout.followUrl.value, url);
    assert.equal(r.checkout.info.value.lottery_num, 2);
    assert.equal(r.checkout.result.value, null);
    assert.equal(r.checkout.drawing.value, false);
    r.auth.setLogin('other-fixture',95);
    assert.equal(r.checkout.followUrl.value, '');
    assert.equal(r.checkout.info.value, null);
  } finally { if (original === undefined) delete global.window; else global.window = original; r.stop(); }
});

test('ordinary H5 draws with a non-geometry factor and decrements once only after receiving a prize', async () => {
  const sent = [], r = setup(true, call => {
    sent.push(call);
    return { data: call.method === 'POST' ? {id:6, type:2, name:'奖品', lottery_record_id:55} :
      {id:18, type:1, factor:2, lottery_num:3, prize:[{id:6}]} };
  });
  try {
    await r.start({factor:'2'});
    await Promise.all([r.checkout.startDraw(),r.checkout.startDraw()]);
    assert.deepEqual(r.calls[1], {url:'/api/v2/lottery', data:{id:18, type:2}});
    assert.equal(sent.length, 2);
    assert.equal(sent[1].header['Form-type'], 'h5');
    assert.equal(r.checkout.info.value.lottery_num, 2);
    assert.equal(r.checkout.result.value.lottery_record_id, 55);
    assert.equal(r.checkout.followUrl.value, '');
  } finally { r.stop(); }
});

test('unavailable or invalid follow QR leaves chances and prize state intact', async () => {
  for (const response of [
    {httpStatus:503,status:503,msg:'请先关注公众号，邀请抽奖关注码暂不可用'},
    {data:{code:'subscribe',url:'https://elsewhere.example/showqrcode?ticket=x'}},
  ]) {
    const r = setup(true, call => call.method === 'POST' ? response : {data:{id:3,type:1,factor:5,lottery_num:1,prize:[]}});
    try {
      await r.start({factor:'5'});
      await r.checkout.startDraw();
      assert.equal(r.checkout.info.value.lottery_num,1);
      assert.equal(r.checkout.followUrl.value,'');
      assert.equal(r.checkout.result.value,null);
      assert.equal(r.checkout.drawing.value,false);
      assert.equal(r.toasts.length,1);
    } finally { r.stop(); }
  }
});

test('late follow reply after leaving the page is discarded and retry requests a fresh result', async () => {
  const { deferred } = require('./uni-store-runtime.cjs');
  const pending = deferred();
  const r = setup(true, call => call.method === 'POST' ? pending.promise : {data:{id:8,type:1,factor:5,lottery_num:1,prize:[]}});
  try {
    await r.start({factor:'5'});
    const draw = r.checkout.startDraw();
    r.hooks.onHide();
    pending.resolve({data:{code:'subscribe',url:'https://mp.weixin.qq.com/cgi-bin/showqrcode?ticket=old'}});
    await draw;
    r.hooks.onShow();
    await tick();
    assert.equal(r.checkout.followUrl.value,'');
    assert.equal(r.checkout.info.value.lottery_num,1);
    assert.deepEqual(r.calls.map(c => c.url),['/api/v2/lottery/info/5','/api/v2/lottery','/api/v2/lottery/info/5']);
  } finally { r.stop(); }
});
