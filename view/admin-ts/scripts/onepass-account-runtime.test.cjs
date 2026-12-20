const {test} = require('node:test');
const assert = require('node:assert/strict');
const {runtime,root,tick,text,buttons,click,deferred,envelope} = require('./helpers/express-page-runtime.cjs');

const quota = { num: 100, surp: 95, open: 1 };
const info = { account: '138****5678', phone: '139****6789', consume: '6.40', query:quota, copy:quota, dump:quota,
  sms:{...quota, sign:'商城通知'} };
const actor = {userInfo:{id:7,level:1},uniqueAuth:['express.manage','waybill.manage','serve_account.view',
  'serve_dump.view','sms_account.view','notification.view']};
const account = '查看平台账号与用量', dump = '核对面单开通状态';
function accountRuntime(respond) {
  const r = runtime({actor}), client = r.load(root+'/utils/request.ts').default;
  const metadata = client.defaults.adapter;
  r.lookups = [];
  client.defaults.adapter = async config => {
    if (!['/serve/info','/serve/dump_open'].includes(config.url)) return metadata(config);
    assert.equal(config.method, 'get');
    assert.equal(config.params, undefined);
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
