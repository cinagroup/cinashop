const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vue = require('vue');
const { parse } = require('@vue/compiler-sfc');
const { compile } = require('@vue/compiler-dom');
const { deferred, runtime, tick } = require('./uni-store-runtime.cjs');

const page = 'pages/activity/lottery.vue';
const filename = path.resolve(__dirname, '../src', page);
const descriptor = parse(fs.readFileSync(filename, 'utf8'), {filename}).descriptor;
// Render the real page template with its setup state. Uni tags and the page
// shell are host elements here so their children and tap handlers are inspectable.
const render = new Function('Vue', compile(descriptor.template.content, {
  mode: 'function', prefixIdentifiers: true, isCustomElement: () => true,
}).code)(vue);

function nodes(root) {
  if (Array.isArray(root)) return root.flatMap(nodes);
  if (!vue.isVNode(root)) return [];
  return [root, ...nodes(root.children)];
}
function text(node) {
  if (node.type === vue.Comment) return '';
  if (typeof node.children === 'string') return node.children;
  return Array.isArray(node.children) ? node.children.map(text).join(' ') : '';
}
function setup(send) {
  const r = runtime({component:page, platform:'H5', send});
  const bindings = vue.proxyRefs(r.checkout);
  const tree = () => render(bindings, []);
  const buttons = () => nodes(tree()).filter(node => node.props?.onTap);
  const tap = label => {
    const button = buttons().find(node => text(node) === label);
    assert.ok(button, 'Missing control ' + label);
    button.props.onTap();
  };
  return {...r, text: () => text(tree()), tap};
}
function winner(id, uid, lottery_id, nickname, name) {
  return {id, uid, lottery_id, user:{nickname}, prize:{name}, add_time:'2026-12-03 15:' + id};
}
function activity(overrides = {}) {
  return {id:40, type:1, factor:5, name:'邀请活动', prize:[], lottery_num:2, content:'仅本场规则',
    is_content:1, is_all_record:1, is_personal_record:1,
    all_record:[winner(12,945678,40,'公开昵称','公开奖项甲'),winner(11,944567,40,'第二位','公开奖项乙')],
    user_record:[winner(14,11,40,'本会员','个人奖项甲'),winner(13,11,40,'本会员','个人奖项乙')],
    ...overrides};
}

test('registered H5 template independently gates public winners, member winners and activity rules', async () => {
  let current = activity();
  const r = setup(() => ({data:current}));
  try {
    await r.start({factor:'5'});
    for (const is_all_record of [0,1]) for (const is_personal_record of [0,1]) {
      current = activity({is_all_record,is_personal_record,is_content:0});
      r.hooks.onPullDownRefresh();
      await tick();
      const output = r.text();
      assert.equal(output.includes('最新中奖'), Boolean(is_all_record));
      assert.equal(output.includes('公开昵称'), Boolean(is_all_record));
      assert.equal(output.includes('我的中奖记录'), Boolean(is_personal_record));
      assert.equal(output.includes('个人奖项甲'), Boolean(is_personal_record));
      assert.doesNotMatch(output, /活动规则|仅本场规则|945678|944567/u);
      if (is_all_record) assert.match(output,/公开昵称.*15:12.*公开奖项甲.*第二位.*公开奖项乙/us);
      if (is_personal_record) assert.match(output,/15:14.*个人奖项甲.*15:13.*个人奖项乙/us);
    }
    current = activity({all_record:[], user_record:[]});
    r.hooks.onPullDownRefresh(); await tick();
    assert.doesNotMatch(r.text(), /最新中奖|我的中奖记录|仅本场规则/u);
    r.tap('活动规则'); assert.match(r.text(), /仅本场规则/u);
    current = activity({id:91,is_content:0,content:'禁用的规则'});
    r.hooks.onPullDownRefresh(); await tick();
    assert.doesNotMatch(r.text(), /活动规则|仅本场规则|禁用的规则|个人奖项甲|公开昵称/u);
    current = activity({id:92,content:'新活动规则说明'});
    r.hooks.onPullDownRefresh(); await tick();
    assert.doesNotMatch(r.text(), /新活动规则说明/u);
    r.tap('活动规则'); assert.match(r.text(), /新活动规则说明/u);
    r.tap('我的奖品');
    assert.deepEqual(r.navigations,['/pages/activity/lotteryRecords']);
    assert.ok(r.calls.every(call => call.url === '/api/v2/lottery/info/5'));
  } finally { r.stop(); }
});

test('personal rows match the signed owner and current activity, and previous factor responses cannot replace them', async () => {
  const late = deferred();
  const r = setup(call => {
    if (call.url.endsWith('/2')) return late.promise;
    if (call.url.endsWith('/3')) return {data:activity({id:80, factor:3, name:'支付活动', user_record:[
      winner(18,11,80,'本会员','当前成员奖项'),winner(19,72,80,'不同会员','其他成员奖项'),
      winner(17,11,40,'本会员','其他活动奖项'),
    ]})};
    return {data:activity()};
  });
  try {
    await r.start({factor:'5'});
    r.tap('活动规则');
    r.tap('余额'); await tick();
    r.tap('支付'); await tick();
    late.resolve({data:activity({id:60, factor:2, name:'延迟的余额活动'})}); await tick();
    const output = r.text();
    assert.match(output,/支付活动.*我的中奖记录.*当前成员奖项/us);
    assert.doesNotMatch(output,/公开昵称|其他成员奖项|其他活动奖项|延迟的余额活动|仅本场规则/u);
    assert.deepEqual(r.calls.map(call=>call.url),['/api/v2/lottery/info/5','/api/v2/lottery/info/2','/api/v2/lottery/info/3']);
  } finally { r.stop(); }
});

test('a delayed account or hidden-page read never reveals the prior member’s prizes', async () => {
  const staleOwner = deferred(), stalePage = deferred();
  let count = 0;
  const r = setup(() => {
    count++;
    if (count === 2) return staleOwner.promise;
    if (count === 4) return stalePage.promise;
    const uid = count === 1 ? 11 : 72;
    return {data:activity({is_all_record:0, user_record:[winner(13,uid,40,'会员','当前账号' + uid)]})};
  });
  try {
    await r.start({factor:'5'});
    assert.match(r.text(), /当前账号11/u);
    r.hooks.onPullDownRefresh(); await tick();
    r.auth.setLogin('second-synthetic-token',72);
    assert.doesNotMatch(r.text(), /当前账号11/u);
    r.hooks.onShow(); await tick();
    staleOwner.resolve({data:activity({name:'旧账号活动'})}); await tick();
    assert.match(r.text(), /当前账号72/u);
    assert.doesNotMatch(r.text(), /旧账号活动|当前账号11|个人奖项/u);
    r.hooks.onPullDownRefresh(); await tick();
    r.hooks.onHide();
    stalePage.resolve({data:activity({name:'隐藏时返回的活动'})}); await tick();
    assert.doesNotMatch(r.text(), /隐藏时返回的活动/u);
    r.hooks.onShow(); await tick();
    assert.match(r.text(), /当前账号72/u);
    assert.equal(count,5);
    // Even a settled read is private to the visit. Reopening the page checks
    // the current activity, including when its factor and member did not change.
    r.hooks.onHide();
    assert.doesNotMatch(r.text(), /当前账号72/u);
    r.hooks.onShow(); await tick();
    assert.match(r.text(), /当前账号72/u);
    assert.equal(count,6);
  } finally { r.stop(); }
});
