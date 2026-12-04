import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { parse, compileScript } from '@vue/compiler-sfc';
import { createRenderer, h, nextTick } from 'vue';
import { createRouter, createMemoryHistory, RouterView } from 'vue-router';
const fixture = createRequire(import.meta.url)('../../common/test/addressBookFixture.cjs');
const root = fileURLToPath(new URL('../', import.meta.url)).replace(/\/$/, '');
const source = root + '/src/pages/user/AddressList.vue', virtual = '/src/pages/user/AddressList.test.ts';
let server, api, authUtils, dialog;
const storage = () => { const values = new Map(); return {getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,String(value)),removeItem:key=>values.delete(key)}; };
const descriptors = new Map();
before(async () => {
  for (const [key,value] of Object.entries({sessionStorage:storage(),localStorage:storage(),window:{location:{pathname:'/user/address',search:'',hash:'',replace(){}}}})) {
    descriptors.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{configurable:true,value});
  }
  server=await createServer({configFile:false,root,envFile:false,logLevel:'error',resolve:{alias:{'@':root+'/src'}},server:{middlewareMode:true,hmr:false,watch:null},
    optimizeDeps:{noDiscovery:true,include:[]},plugins:[{name:'mounted-address-book',resolveId(id){if(id===virtual)return root+id;},
      async load(id){if(id==='/@test/address-confirm')return 'export const dialog={action:()=>Promise.resolve()};export const ElMessageBox={confirm:(...args)=>dialog.action(...args)};';
        if(id===root+virtual)return compileScript(parse(await readFile(source,'utf8'),{filename:source}).descriptor,{id:'address-book'}).content;},
      transform(code,id){if(id===root+'/src/composables/useAddressBook.ts')return code.replace(/from (['"])element-plus\1/g,'from "/@test/address-confirm"');}}]});
  authUtils=await server.ssrLoadModule('/src/utils/auth.ts');api=(await server.ssrLoadModule('/src/utils/request.ts')).default;
  dialog=(await server.ssrLoadModule('/@test/address-confirm')).dialog;
});
after(async()=>{await server?.close();for(const [key,desc] of descriptors)if(desc)Object.defineProperty(globalThis,key,desc);else delete globalThis[key];});
beforeEach(()=>{authUtils.setAuth('synthetic-address-session',11);dialog.action=()=>Promise.resolve();});
const renderer=createRenderer({createElement:()=>({children:[]}),createText:text=>({text}),createComment:text=>({text}),insert(n,p){n.parent=p;(p.children??=[]).push(n);},remove(n){if(n.parent)n.parent.children=n.parent.children.filter(c=>c!==n);},parentNode:n=>n.parent,nextSibling:()=>null,patchProp(){},setText(){},setElementText(){}});
const flush=async()=>{for(let i=0;i<30;i++){await Promise.resolve();await nextTick();}};
const gate=()=>{let resolve;return {promise:new Promise(r=>resolve=r),resolve};};
const envelope=data=>({status:200,data});
const defaultReply=c=>c.method==='post'?envelope(c.url==='/address/edit'?{id:JSON.parse(c.data).id??92}:null):c.url==='/address/list'?envelope([fixture.row()]):c.url.includes('/address/detail/')?envelope(fixture.detail()):envelope(fixture.tree[c.url.split('/').at(-1)]??[]);
async function mount(override=()=>undefined){
  const calls=[];api.defaults.adapter=async c=>{calls.push(c);const custom=await override(c);return {data:custom??defaultReply(c),status:200,statusText:'fixture',headers:{},config:c};};
  let view;const component=(await server.ssrLoadModule(virtual)).default;
  const router=createRouter({history:createMemoryHistory(),routes:[{path:'/user/address',component:{setup(p,ctx){view=component.setup(p,ctx);return()=>null;}}},{path:'/away',component:{render:()=>null}}]});
  const app=renderer.createApp({render:()=>h(RouterView)});app.use(router);await router.push('/user/address');app.mount({children:[]});await flush();
  let closed=false;return {get view(){return view;},calls,router,close(){if(!closed){app.unmount();closed=true;}}};
}
const posts=f=>f.calls.filter(c=>c.method==='post');
test('PC actual page creates a four-level address with selected leaf id and default flag',async()=>{
  const f=await mount();try{const v=f.view;assert.equal(v.state.addresses[0].street,'测试街道');
    await v.openEdit();fixture.fill(v);v.state.form.isDefault=true;await v.pick(0,100);await v.pick(1,200);await v.pick(2,300);
    await v.save();assert.equal(posts(f).length,0);await v.pick(3,400);await v.save();
    assert.deepEqual(JSON.parse(posts(f)[0].data),fixture.payload({is_default:1}));
    assert.equal(v.state.form,null);assert.equal(v.state.message,'地址已保存');
    assert.deepEqual(f.calls.filter(c=>c.url.startsWith('/pc/get_city/')).map(c=>c.url),['/pc/get_city/0','/pc/get_city/100','/pc/get_city/200','/pc/get_city/300']);
  }finally{f.close();}
});
test('PC actual page edits hydrated address without replacing the leaf or postal value, and handles a terminal district',async()=>{
  const f=await mount();try{const v=f.view;await v.openEdit(91);assert.equal(v.regionComplete(),true);assert.deepEqual(v.state.selected.map(n=>n.id),[100,200,300,400]);
    v.state.form.real_name='测试编辑';await v.save();assert.deepEqual(JSON.parse(posts(f)[0].data),fixture.payload({id:91,real_name:'测试编辑',post_code:123456}));
    await v.openEdit(91);await v.pick(2,301);await v.save();
    assert.deepEqual(JSON.parse(posts(f)[1].data),fixture.payload({id:91,district:'测试县',street:'',city_id:301}));
  }finally{f.close();}
});
test('PC sets default through owned endpoint; delete is cancelable and stale confirmation cannot write',async()=>{
  const f=await mount();try{const v=f.view;await v.setDefault(91);assert.equal(posts(f)[0].url,'/address/default/set');
    dialog.action=()=>Promise.reject(Error('cancel'));await v.remove(91);assert.equal(posts(f).length,1);
    const wait=gate();dialog.action=()=>wait.promise;const pending=v.remove(91);await v.load();wait.resolve();await pending;assert.equal(posts(f).length,1);
    dialog.action=()=>Promise.resolve();await v.remove(91);assert.equal(posts(f)[1].url,'/address/del');assert.deepEqual(JSON.parse(posts(f)[1].data),{id:91});
  }finally{f.close();}
});
test('PC first region response, edit detail and address list cannot survive replacement form/actor/route',async()=>{
  for(const ending of ['form','auth','route']){
    let waiting=false;const wait=gate(),f=await mount(c=>waiting && (ending==='form'?c.url.includes('/address/detail/'):c.url==='/address/list')?wait.promise:undefined);
    try{const v=f.view;waiting=true;const request=ending==='form'?v.openEdit(91):v.load();await flush();
      if(ending==='form')await v.openEdit();else if(ending==='auth')authUtils.setAuth('another',22);else await f.router.push('/away');
      wait.resolve(envelope(ending==='form'?fixture.detail():[fixture.row()]));await request;await flush();
      if(ending==='form'){assert.equal(v.state.form.id,undefined);assert.equal(v.state.form.real_name,'');}
      else {assert.equal(v.state.form,null);assert.equal(v.state.addresses.length,0);}
    }finally{wait.resolve(envelope([]));f.close();authUtils.setAuth('synthetic-address-session',11);}
  }
});
test('PC out-of-order child responses do not change the newly selected hierarchy',async()=>{
  const wait=gate(),f=await mount(c=>c.url==='/pc/get_city/100'?wait.promise:undefined);try{
    const v=f.view;await v.openEdit();const stale=v.pick(0,100);await v.pick(0,101);await v.pick(1,201);await v.pick(2,302);
    wait.resolve(envelope(fixture.tree[100]));await stale;assert.deepEqual(v.state.selected.map(n=>n.id),[101,201,302]);assert.equal(v.regionComplete(),true);
  }finally{wait.resolve(envelope([]));f.close();}
});
test('PC unknown write outcome readback never auto-retries and requires explicit acknowledgement',async()=>{
  const wait=gate(),f=await mount(c=>c.method==='post'?wait.promise:undefined);try{
    const v=f.view;await v.openEdit();fixture.fill(v);await fixture.choose(v);const first=v.save(),second=v.save();await flush();assert.equal(posts(f).length,1);
    wait.resolve({status:500,msg:'unknown'});await Promise.all([first,second]);assert.equal(v.state.blocked,true);assert.equal(v.state.form,null);assert.equal(v.state.inspected,true);
    await v.openEdit();await v.save();assert.equal(posts(f).length,1);await v.load();assert.equal(v.state.blocked,true);v.acknowledge();assert.equal(v.state.blocked,false);
  }finally{wait.resolve({status:500});f.close();}
});
test('PC foreign records and malformed region responses fail closed without writes',async()=>{
  let fail=false;const f=await mount(c=>c.url==='/address/list'&&fail?envelope([fixture.row({uid:22})]):c.url==='/pc/get_city/100'?envelope([fixture.region(200,101,2,'错误父级')]):undefined);
  try{const v=f.view;await v.openEdit();fixture.fill(v);await v.pick(0,100);assert.ok(v.state.regionError);await v.save();assert.equal(posts(f).length,0);
    fail=true;await v.load();assert.equal(v.state.addresses.length,0);assert.ok(v.state.error);
  }finally{f.close();}
});
test('PC late write success after route or actor replacement does not repopulate the old page',async()=>{
  for(const ending of ['route','auth']){
    const wait=gate(),f=await mount(c=>c.method==='post'?wait.promise:undefined);try{
      const v=f.view;await v.openEdit();fixture.fill(v);await fixture.choose(v);const pending=v.save();await flush();
      if(ending==='route')await f.router.push('/away');else authUtils.setAuth('replacement',22);
      wait.resolve(envelope({id:99}));await pending;await flush();assert.equal(v.state.addresses.length,0);assert.equal(v.state.form,null);
      assert.notEqual(v.state.message,'地址已保存');assert.equal(posts(f).length,1);
    }finally{wait.resolve(envelope({id:99}));f.close();authUtils.setAuth('synthetic-address-session',11);}
  }
});
test('PC cannot accept a create receipt that names an existing address',async()=>{
  const f=await mount(c=>c.method==='post'?envelope({id:91}):undefined);
  try{const v=f.view;await v.openEdit();fixture.fill(v);await fixture.choose(v);await v.save();assert.equal(v.state.blocked,true);assert.equal(posts(f).length,1);}
  finally{f.close();}
});
