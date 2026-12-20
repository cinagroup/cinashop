const {test} = require('node:test');
const assert = require('node:assert/strict');
const {runtime,tick,all,css,text,update,replay,envelope,deferred} = require('./helpers/express-page-runtime.cjs');

const grants = ['express.manage','waybill.manage','serve_records.view'];
const actor = {userInfo:{id:7,level:1},uniqueAuth:grants};
const page = type => envelope({type,page:1,limit:20,count:1,list:[
  {code:'EXAMPLE',number_tail:'4567',add_time:'2026-10-15 10:00:00',status:'成功'},
]});
function submit(r) {
  const form = all(css(r,'usage')[0],node=>node.tag==='form')[0];
  replay(form.props.onSubmit,{preventDefault(){}});
}

test('the express directory alone never opens platform usage history',async () => {
  const r = runtime({actor:{...actor,uniqueAuth:grants.slice(0,2)}});
  try {
    await tick();
    assert.equal(css(r,'usage').length,0);
    assert.equal(r.io.some(c=>c.url==='/serve/record'),false);
  } finally {await r.finish();}
});

test('queries both services on demand and drops late data after filter and account changes',async () => {
  const pending = deferred(), calls = [];
  const r = runtime({actor,usage(call) {
    calls.push(call);
    return calls.length === 2 ? pending.promise : page(calls.length === 1 ? 2 : 3);
  }});
  try {
    await tick();
    assert.equal(calls.length,0);
    submit(r);
    await tick();
    assert.equal(calls.length,1);
    assert.equal(calls[0].method,'GET');
    assert.deepEqual(calls[0].params,{type:2,page:1,limit:20});
    assert.match(text(r.tree),/EXAMPLE4567/);
    await update(r,'服务类型','3');
    assert.doesNotMatch(text(r.tree),/EXAMPLE/);
    await update(r,'快递单号','TEST-1234567');
    submit(r);
    await tick();
    assert.equal(calls.length,2);
    assert.deepEqual(calls[1].params,{type:3,page:1,limit:20,num:'TEST-1234567'});
    await update(r,'开始日期','2026-10-01');
    assert.equal(calls[1].signal.aborted,true);
    pending.resolve(page(3));
    await tick();
    assert.doesNotMatch(text(r.tree),/EXAMPLE/);
    await update(r,'结束日期','2026-10-20');
    submit(r);
    await tick();
    assert.match(text(r.tree),/EXAMPLE4567/);
    assert.deepEqual(calls[2].params,{...calls[1].params,created_at:'2026-10-01 00:00:00|2026-10-20 23:59:59'});
    r.sync({token:'replacement'});
    await tick();
    assert.doesNotMatch(text(r.tree),/EXAMPLE/);
  } finally {await r.finish();}
});
