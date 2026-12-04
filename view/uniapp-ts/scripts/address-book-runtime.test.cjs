const test=require('node:test');const assert=require('node:assert/strict');
const {runtime,tick,deferred}=require('./uni-store-runtime.cjs');
const fixture=require('../../common/test/addressBookFixture.cjs');
const defaultReply=c=>({data:c.url==='/api/address/edit'?{id:c.data.id??92}:c.method==='POST'?null:c.url==='/api/address/list'?[fixture.row()]:c.url.includes('/address/detail/')?fixture.detail():fixture.tree[c.data.pid]??[]});
function mount(override=()=>undefined,modal=true,options={}){return runtime({component:'pages/user/address.vue',modal,send:c=>override(c)??defaultReply(c),...options});}
const posts=r=>r.calls.filter(c=>['/api/address/edit','/api/address/default/set','/api/address/del'].includes(c.url));
test('H5 actual address page reads authoritative city API with deepest street id and default',async()=>{
  const r=mount();try{await r.start();const v=r.checkout;assert.equal(v.state.addresses[0].street,'测试街道');
    await v.openEdit();fixture.fill(v);v.changeDefault({detail:{value:true}});await v.pick(0,100);await v.pick(1,200);await v.pick(2,300);
    await v.save();assert.equal(posts(r).length,0);await v.pick(3,400);await v.save();
    assert.deepEqual(posts(r)[0].data,fixture.payload({is_default:1}));assert.equal(v.state.message,'地址已保存');
    assert.deepEqual(r.calls.filter(c=>c.url==='/api/city').map(c=>c.data.pid),[0,100,200,300]);
  }finally{r.stop();}
});
test('H5 edits hydrated street; can switch to a terminal district and removes stale location metadata',async()=>{
  const r=mount();try{await r.start();const v=r.checkout;await v.openEdit(91);assert.equal(v.regionComplete(),true);
    assert.deepEqual(v.state.selected.map(n=>n.id),[100,200,300,400]);v.state.form.real_name='测试编辑';await v.save();
    assert.deepEqual(posts(r)[0].data,fixture.payload({id:91,real_name:'测试编辑',post_code:123456}));
    await v.openEdit(91);await v.pick(2,301);await v.save();assert.deepEqual(posts(r)[1].data,fixture.payload({id:91,district:'测试县',street:'',city_id:301}));
  }finally{r.stop();}
});
test('H5 default/delete use owned API, cancel native dialog and reject stale confirmation',async()=>{
  let answer;const r=mount(()=>undefined,opts=>answer=opts);try{await r.start();const v=r.checkout;
    await v.setDefault(91);assert.equal(posts(r)[0].url,'/api/address/default/set');
    let pending=v.remove(91);answer.success({confirm:false});await pending;assert.equal(posts(r).length,1);
    pending=v.remove(91);await v.load();answer.success({confirm:true});await pending;assert.equal(posts(r).length,1);
    pending=v.remove(91);answer.success({confirm:true});await pending;assert.deepEqual(posts(r)[1],{url:'/api/address/del',data:{id:91}});
  }finally{r.stop();}
});
test('H5 stale list, detail and branch responses cannot restore an old identity or form',async()=>{
  for(const ending of ['form','auth','hide']){
    let waiting=false;const wait=deferred(),r=mount(c=>waiting&&(ending==='form'?c.url.includes('/address/detail/'):c.url==='/api/address/list')?wait.promise:undefined);
    try{await r.start();const v=r.checkout;waiting=true;const pending=ending==='form'?v.openEdit(91):v.load();await tick();
      if(ending==='form')await v.openEdit();else if(ending==='auth')r.auth.setLogin('replacement',22);else r.hooks.onHide();
      wait.resolve({data:ending==='form'?fixture.detail():[fixture.row()]});await pending;await tick();
      if(ending==='form'){assert.equal(v.state.form.id,undefined);assert.equal(v.state.form.real_name,'');}
      else {assert.equal(v.state.form,null);assert.equal(v.state.addresses.length,0);}
    }finally{wait.resolve({data:[]});r.stop();}
  }
  const wait=deferred(),r=mount(c=>c.url==='/api/city'&&c.data.pid===100?wait.promise:undefined);
  try{await r.start();const v=r.checkout;await v.openEdit();const stale=v.pick(0,100);await v.pick(0,101);await v.pick(1,201);await v.pick(2,302);
    wait.resolve({data:fixture.tree[100]});await stale;assert.deepEqual(v.state.selected.map(n=>n.id),[101,201,302]);assert.equal(v.regionComplete(),true);
  }finally{wait.resolve({data:[]});r.stop();}
});
test('H5 unknown response and pending hide keep one write and require later readback acknowledgement',async()=>{
  for(const hide of [false,true]){
    const wait=deferred(),r=mount(c=>c.method==='POST'?wait.promise:undefined);try{await r.start();const v=r.checkout;
      await v.openEdit();fixture.fill(v);await fixture.choose(v);const first=v.save(),second=v.save();await tick();assert.equal(posts(r).length,1);
      if(hide)r.hooks.onHide();wait.resolve({transport:'unknown'});await Promise.all([first,second]);
      if(hide){r.hooks.onShow();await tick();}
      assert.equal(v.state.blocked,true);assert.equal(v.state.form,null);assert.equal(v.state.inspected,true);await v.openEdit();await v.save();assert.equal(posts(r).length,1);
      await v.load();assert.equal(v.state.blocked,true);v.acknowledge();assert.equal(v.state.blocked,false);
    }finally{wait.resolve({transport:'unknown'});r.stop();}
  }
});
test('H5 foreign rows, malformed hierarchy, and anonymous sessions do not write',async()=>{
  let fail=false;const r=mount(c=>c.url==='/api/address/list'&&fail?{data:[fixture.row({uid:22})]}:c.url==='/api/city'&&c.data.pid===100?{data:[fixture.region(200,101,2,'错误父级')]}:undefined);
  try{await r.start();const v=r.checkout;await v.openEdit();fixture.fill(v);await v.pick(0,100);assert.ok(v.state.regionError);await v.save();assert.equal(posts(r).length,0);
    fail=true;await v.load();assert.equal(v.state.addresses.length,0);assert.ok(v.state.error);
  }finally{r.stop();}
  const anon=mount(()=>undefined,true,{authenticated:false});try{await anon.start();assert.equal(anon.calls.length,0);await anon.checkout.openEdit();assert.equal(anon.checkout.state.form,null);anon.checkout.login();assert.deepEqual(anon.navigations,['/pages/auth/login']);}finally{anon.stop();}
});
test('H5 hash navigation immediately clears the old form and ignores late write success',async()=>{
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,'window'),handlers=new Map();
  Object.defineProperty(globalThis,'window',{configurable:true,value:{location:{hash:'#/pages/user/address'},addEventListener:(name,fn)=>handlers.set(name,fn),removeEventListener:name=>handlers.delete(name)}});
  const wait=deferred(),r=mount(c=>c.method==='POST'?wait.promise:undefined);try{
    await r.start();const v=r.checkout;await v.openEdit();fixture.fill(v);await fixture.choose(v);const pending=v.save();await tick();
    window.location.hash='#/pages/user/index';handlers.get('hashchange')();assert.equal(v.state.addresses.length,0);assert.equal(v.state.form,null);
    wait.resolve({data:{id:99}});await pending;assert.equal(posts(r).length,1);assert.notEqual(v.state.message,'地址已保存');
  }finally{wait.resolve({data:{id:99}});r.stop();assert.equal(handlers.size,0);if(descriptor)Object.defineProperty(globalThis,'window',descriptor);else delete globalThis.window;}
});
test('H5 cannot accept a create receipt that names an existing address',async()=>{
  const r=mount(c=>c.method==='POST'?{data:{id:91}}:undefined);
  try{await r.start();const v=r.checkout;await v.openEdit();fixture.fill(v);await fixture.choose(v);await v.save();assert.equal(v.state.blocked,true);assert.equal(posts(r).length,1);}
  finally{r.stop();}
});
test('H5 historical district-only address with street children must select a real fourth-level option',async()=>{
  const row=fixture.row({street:'',city_id:300}),r=mount(c=>c.url.includes('/address/detail/')?{data:row}:c.url==='/api/address/list'?{data:[row]}:undefined);
  try{await r.start();const v=r.checkout;await v.openEdit(91);
    assert.equal(v.regionComplete(),false);assert.deepEqual(v.state.options[3].map(n=>n.id),[400,401]);await v.save();assert.equal(posts(r).length,0);
    await v.pick(3,401);await v.save();assert.deepEqual(posts(r)[0].data,fixture.payload({id:91,street:'其他街道',city_id:401}));
  }finally{r.stop();}
});
