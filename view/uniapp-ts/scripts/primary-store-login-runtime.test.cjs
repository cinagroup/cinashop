const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createRenderer,h}=require('vue');
const R=require('./merchant-orders-runtime.cjs');

async function start(send){
  const r=R.runtime({component:'pages/merchant/statistics.vue',stores:[3,5],send});
  await r.start({store_id:'3'});
  const manager=r.page.manager;
  const component=r.page.PrimaryStoreLogin;
  assert.ok(component?.setup);
  let form;
  const renderer=createRenderer({
    createElement:()=>({}),insert(){},remove(){},patchProp(){},setElementText(){},
    createText:()=>({}),createComment:()=>({}),parentNode:()=>null,nextSibling:()=>null,
  });
  const app=renderer.createApp({setup(){
    form=component.setup({manager},{expose(){}});
    return ()=>h('view');
  }});
  app.mount({});
  form.toggle();
  form.code.value='5.'+'c'.repeat(32);
  form.password.value='synthetic-password';
  return {r,manager,form,close(){app.unmount();r.stop();}};
}
test('verifies the staff ID then reloads the actual selected store context and statistics',async()=>{
  const calls=[];
  const {r,manager,form,close}=await start((call,path)=>{
    if(path==='/store/manager/order/login'){
      calls.push(call);
      return {data:{actor_uid:11,store_id:5,staff_id:35}};
    }
  });
  try {
    await form.submit();
    assert.equal(calls.length,1);
    assert.equal(calls[0].method,'POST');
    assert.equal(calls[0].header['Authori-zation'],'Bearer synthetic-local-token');
    assert.deepEqual(calls[0].data,{password:'synthetic-password',code:'5.'+'c'.repeat(32)});
    assert.equal(form.password.value,'');assert.equal(form.code.value,'');
    assert.equal(manager.context.value.data.selected_store_id,5);
    assert.ok(r.calls.some(call=>call.url.endsWith('/order/statistics')&&call.data.store_id===5));
    assert.equal(r.navigations.length,0);
  } finally {close();}
});
test('drops late verification after switching the signed-in user',async()=>{
  const pending=R.deferred();
  const {r,manager,form,close}=await start((call,path)=>path.endsWith('/order/login')?pending.promise:undefined);
  try {
    const request=form.submit();await R.tick();
    r.auth.setLogin('replacement',22);
    pending.resolve({data:{actor_uid:11,store_id:5,staff_id:35}});
    await request;await R.tick();
    assert.equal(form.password.value,'');
    assert.notEqual(manager.selectedStore.value,5);
    assert.equal(r.calls.some(call=>call.url.endsWith('/order/statistics')&&call.data.store_id===5),false);
  } finally {close();}
});
