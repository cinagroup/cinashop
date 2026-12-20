const {test}=require('node:test');
const assert=require('node:assert/strict');
const {runtime,tick,buttons,click,all,deferred,envelope}=require('./helpers/store-author-runtime.cjs');

const actor={userInfo:{id:7,level:1,division_id:0},uniqueAuth:['store.manage','store_login.manage']};
const code='1.'+'c'.repeat(32);
const result=()=>envelope({code,store_id:1,expires_at:Math.floor(Date.now()/1000)+90});
const inputs=r=>all(r.tree,node=>node.props?.['aria-label']==='门店一次性登录码');

test('store management alone never offers primary login',async()=>{
  const r=runtime({actor:{...actor,uniqueAuth:['store.manage']}});
  try {await tick();assert.equal(buttons(r,'主管理员登录').length,0);}
  finally {await r.finish();}
});

test('confirms only a live store, keeps the code in memory and clears it across sessions',async()=>{
  const calls=[];
  const r=runtime({actor,storeLogin(call){calls.push(call);return result();}});
  try {
    await tick();
    assert.equal(buttons(r,'主管理员登录').length,1);
    await click(r,'主管理员登录');
    assert.equal(calls.length,0);
    await click(r,'确认申请登录码');
    assert.equal(calls.length,1);
    assert.equal(calls[0].url,'/store/store/login/1');
    assert.equal(calls[0].headers['X-Admin-Confirmed'],'store-login:1');
    assert.equal(inputs(r)[0].props.value,code);
    assert.equal(JSON.stringify([...r.storage]).includes(code),false);
    r.sync({token:'replacement'});
    await tick();
    assert.equal(inputs(r).length,0);
  } finally {await r.finish();}
});

test('a late code cannot reappear after leaving the store tab',async()=>{
  const task=deferred(),r=runtime({actor,storeLogin:()=>task.promise});
  try {
    await tick();await click(r,'主管理员登录');await click(r,'确认申请登录码');
    r.props.active=false;await tick();task.resolve(result());await tick();
    r.props.active=true;await tick();assert.equal(inputs(r).length,0);
  } finally {await r.finish();}
});
