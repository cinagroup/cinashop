const {test} = require('node:test');
const assert = require('node:assert/strict');
const {runtime,root,tick,text,buttons,click,deferred,envelope} = require('./helpers/express-page-runtime.cjs');

const quota = { num: 100, surp: 95, open: 1 };
const info = { account: '138****5678', phone: '139****6789', consume: '6.40', query:quota, copy:quota, dump:quota,
  sms:{...quota, sign:'商城通知'} };
const actor = {userInfo:{id:7,level:1},uniqueAuth:['express.manage','waybill.manage','serve_account.view',
  'serve_dump.view','sms_account.view','notification.view']};
const account = '查看平台账号与用量', dump = '核对面单开通状态';
function accountRuntime(respond, user = actor) {
  const r = runtime({actor:user}), client = r.load(root+'/utils/request.ts').default;
  const metadata = client.defaults.adapter;
  r.lookups = [];
  client.defaults.adapter = async config => {
    if (config.url === '/serve/pay_meal') {
      assert.equal(config.method, 'post');
      r.lookups.push(config);
      const result = await respond(config);
      return {status:200,statusText:'ok',headers:{},config,data:{status:200,msg:'ok',data:result.data}};
    }
    if (!['/serve/info','/serve/dump_open','/serve/meal_list','/serve/open'].includes(config.url)) return metadata(config);
    assert.equal(config.method, 'get');
    if (config.url === '/serve/meal_list' || config.url === '/serve/open') assert.deepEqual(Object.keys(config.params), ['type']);
    else assert.equal(config.params, undefined);
    assert.equal(config.data, undefined);
    r.lookups.push(config);
    const result = await respond(config);
    return { status:200, statusText:'ok', headers:{}, config, data:{status:200,msg:'ok',data:result.data} };
  };
  return r;
}

test('queries the selected account projection only on demand and clears it on loss of permission', async () => {
  const r = accountRuntime(call => {
    if (call.url === '/serve/info') return envelope(info);
    if (call.url === '/serve/dump_open') return envelope({isOpen:false});
  });
  try {
    await tick();
    assert.deepEqual(r.lookups, []);
    await click(r,account);
    assert.match(text(r.tree), /138\*{4}5678/);
    assert.match(text(r.tree), /商城通知/);
    assert.match(text(r.tree), /商品复制已开通10095/);
    await click(r,dump);
    assert.doesNotMatch(text(r.tree), /138\*{4}|商城通知/);
    assert.match(text(r.tree), /电子面单未开通/);
    assert.deepEqual(r.lookups.map(c=>c.url), ['/serve/info','/serve/dump_open']);
    r.sync({uniqueAuth:['express.manage','waybill.manage','serve_records.view']});
    await tick();
    assert.doesNotMatch(text(r.tree), /电子面单未开通/);
    assert.equal(buttons(r,account).length + buttons(r,dump).length, 0);
  } finally { await r.finish(); }
});

test('aborts stale queries and refuses unmasked or incorrectly typed responses', async () => {
  const pending = deferred();
  let first = true;
  const r = accountRuntime(call => {
    if (call.url === '/serve/info') {
      if (first) { first = false; return pending.promise; }
      return envelope({...info, phone:'13912346789'});
    }
    if (call.url === '/serve/dump_open') return envelope({isOpen:'0'});
  });
  try {
    await tick();
    await click(r,account);
    r.sync({token:'next-session'});
    await tick();
    assert.equal(r.lookups[0].signal.aborted,true);
    pending.resolve(envelope(info));
    await tick();
    assert.doesNotMatch(text(r.tree), /商城通知/);
    await click(r,account);
    assert.match(text(r.tree), /查询失败/);
    assert.doesNotMatch(text(r.tree), /商城通知|13912346789/);
    await click(r,dump);
    assert.match(text(r.tree), /查询失败/);
    assert.doesNotMatch(text(r.tree), /电子面单已开通/);
    await click(r,'收起');
    assert.doesNotMatch(text(r.tree), /查询失败/);
  } finally { await r.finish(); }
});

const mealActor = {userInfo:{id:17,level:1},uniqueAuth:['express.manage','waybill.manage','serve_meals.view']};
const plan = {id:19,title:'基础服务包',price:'68.50',num:500};
test('queries prices without account details or opening services, including the distinct dump selector', async () => {
  const r = accountRuntime(call => envelope({count:1,data:[{...plan,type:call.params.type}]}), mealActor);
  try {
    await tick();
    assert.equal(buttons(r,account).length + buttons(r,dump).length, 0);
    assert.deepEqual(r.lookups, []);
    for (const [label,type] of [['短信','sms'],['物流查询','expr_query'],['电子面单','dump'],['商品复制','copy']]) {
      await click(r,label+'套餐');
      assert.match(text(r.tree), /基础服务包50068\.50/);
      assert.equal(r.lookups.at(-1).url, '/serve/meal_list');
      assert.equal(r.lookups.at(-1).params.type,type);
    }
    assert.equal(r.lookups.length,4);
    await click(r,'收起');
    assert.doesNotMatch(text(r.tree), /基础服务包/);
  } finally { await r.finish(); }
});

test('rejects mismatched quotes and ignores a late result following revocation', async () => {
  const pending = deferred();
  const r = accountRuntime(call => call.params.type === 'sms' ? envelope({count:1,data:[{...plan,type:'dump'}]})
    : pending.promise,mealActor);
  try {
    await tick();
    await click(r,'短信套餐');
    assert.match(text(r.tree), /查询失败/);
    assert.doesNotMatch(text(r.tree), /基础服务包/);
    await click(r,'电子面单套餐');
    r.sync({uniqueAuth:actor.uniqueAuth});
    await tick();
    assert.equal(r.lookups.at(-1).signal.aborted,true);
    pending.resolve(envelope({count:1,data:[{...plan,type:'dump'}]}));
    await tick();
    assert.doesNotMatch(text(r.tree), /基础服务包|查询失败|短信套餐/);
  } finally { await r.finish(); }
});

const openActor = {userInfo:{id:57,level:1},uniqueAuth:['express.manage','waybill.manage','serve_open.manage']};
test('demands product authority and explicit confirmation, retaining the same ID after an uncertain activation', async () => {
  let accepted = false;
  const r = accountRuntime(config => envelope({request_id:accepted ? config.headers['Idempotency-Key'] : 'wrong',
    type:config.params.type,isOpen:true}),openActor);
  try {
    await tick();
    assert.equal(buttons(r,'开通商品复制').length,0);
    await click(r,'开通物流查询');
    await click(r,'取消开通');
    assert.deepEqual(r.lookups,[]);
    await click(r,'开通物流查询');
    await click(r,'确认开通物流查询');
    assert.match(text(r.tree), /未确认开通结果/);
    const first = r.lookups[0];
    assert.equal(first.url,'/serve/open');
    assert.equal(first.params.type,0);
    assert.equal(first.headers['X-Admin-Confirmed'],'onepass-open-query');
    assert.match(first.headers['Idempotency-Key'],/^[a-f0-9-]{36}$/);
    accepted = true;
    await click(r,'使用原编号核对并重试');
    assert.equal(r.lookups[1].headers['Idempotency-Key'],first.headers['Idempotency-Key']);
    assert.match(text(r.tree), /物流查询已开通/);
    r.sync({uniqueAuth:[...openActor.uniqueAuth,'product.manage','product_collect.manage']});
    await tick();
    await click(r,'开通商品复制');
    await click(r,'确认开通商品复制');
    assert.equal(r.lookups[2].params.type,1);
    assert.equal(r.lookups[2].headers['X-Admin-Confirmed'],'onepass-open-copy');
    assert.notEqual(r.lookups[2].headers['Idempotency-Key'],first.headers['Idempotency-Key']);
    assert.match(text(r.tree), /商品复制已开通/);
  } finally { await r.finish(); }
});

test('aborts an outstanding activation on account change without displaying its late receipt', async () => {
  const pending = deferred();
  const r = accountRuntime(() => pending.promise,openActor);
  try {
    await tick();
    await click(r,'开通物流查询');
    await click(r,'确认开通物流查询');
    const call = r.lookups[0];
    r.sync({token:'another-session'});
    await tick();
    assert.equal(call.signal.aborted,true);
    pending.resolve(envelope({request_id:call.headers['Idempotency-Key'],type:0,isOpen:true}));
    await tick();
    assert.doesNotMatch(text(r.tree), /物流查询已开通|请求编号|未确认开通结果/);
  } finally { await r.finish(); }
});

const buyer = {userInfo:{id:18,level:1,division_id:0},uniqueAuth:[...mealActor.uniqueAuth,'serve_account.view',
  'serve_meal_code.manage','notification.manage','sms_account.view']};
const menu = envelope({count:1,data:[{...plan,type:'sms'}]});
test('requests a code only on explicit confirmation, binds the exact selected quote and clears it on revocation', async () => {
  const r = accountRuntime(c => c.method==='get' ? menu : envelope({request_id:c.headers['Idempotency-Key'],
    code_url:'https://sms.crmeb.net/qr/test.png',display_until:Math.floor(Date.now()/1000)+180}),buyer);
  try {
    await tick();
    await click(r,'短信套餐');
    await click(r,'申请支付码');
    await click(r,'取消申请');
    await click(r,'申请支付码');
    assert.equal(r.lookups.length,1);
    await click(r,'确认申请微信支付码');
    assert.equal(r.lookups.length,2);
    const call = r.lookups[1];
    assert.deepEqual(JSON.parse(call.data),{type:'sms',meal_id:19,num:500,price:'68.50',pay_type:'weixin'});
    assert.equal(call.headers['X-Admin-Confirmed'],'onepass-meal:sms:19:500:68.50:weixin:'+call.headers['Idempotency-Key']);
    assert.match(text(r.tree),/支付码展示至/);
    r.sync({uniqueAuth:mealActor.uniqueAuth});
    await tick();
    assert.doesNotMatch(text(r.tree),/支付码展示至/);
    await click(r,'短信套餐');
    assert.equal(buttons(r,'申请支付码').length,0);
  } finally { await r.finish(); }
});
test('refuses an unrelated QR host and never automatically resubmits', async () => {
  const r = accountRuntime(c => c.method==='get' ? menu : envelope({request_id:c.headers['Idempotency-Key'],
    code_url:'https://other.example.test/qr',display_until:Math.floor(Date.now()/1000)+180}),buyer);
  try {
    await tick();
    await click(r,'短信套餐');
    await click(r,'申请支付码');
    await click(r,'确认申请微信支付码');
    assert.match(text(r.tree),/勿重复提交/);
    assert.equal(r.lookups.length,2);
  } finally { await r.finish(); }
});

test('binds the explicitly selected Alipay channel to the request and receipt display', async () => {
  const r = accountRuntime(c => c.method==='get' ? menu : envelope({request_id:c.headers['Idempotency-Key'],
    code_url:'https://sms.crmeb.net/qr/second.png',display_until:Math.floor(Date.now()/1000)+120}),buyer);
  try {
    await tick();
    await click(r,'短信套餐');
    await click(r,'申请支付码');
    await click(r,'确认申请支付宝支付码');
    const call = r.lookups[1];
    assert.equal(JSON.parse(call.data).pay_type,'alipay');
    assert.equal(call.headers['X-Admin-Confirmed'],'onepass-meal:sms:19:500:68.50:alipay:'+call.headers['Idempotency-Key']);
    assert.match(text(r.tree),/请核对支付宝中的收款方/);
    assert.equal(buttons(r,'确认申请微信支付码').length,0);
  } finally { await r.finish(); }
});
