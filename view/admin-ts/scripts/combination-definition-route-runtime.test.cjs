const test = require('node:test');
const assert = require('node:assert/strict');
const { createRuntime, session, menu, all } = require('./helpers/exception-page-runtime.cjs');
const old = '/admin/marketing/store_combination/index', canonical = '/activity/combinations';
function scenario(title, run) {test(title,{concurrency:false},async t=>{const make=async options=>{const r=await createRuntime(options);t.after(()=>r.finish());return r;};await run(make);});}
const visible=r=>all(r.tree,n=>n.tag==='main'&&n.props['data-unrelated-page']).map(n=>n.props['data-unrelated-page']);
function quiet(r){assert.deepEqual(r.events.io,[]);assert.deepEqual(r.events.storageWrites,[]);assert.deepEqual(r.events.routerErrors,[]);assert.deepEqual(r.events.appErrors,[]);}
scenario('actual Admin router maps the exact old combination definition list to its independent canonical page',async make=>{
 const r=await make({path:old,token:'actor-A',session:session([menu(canonical)])}),alias=r.router.currentRoute.value,modern=r.router.resolve(canonical);
 assert.equal(alias.name,'combinations');assert.equal(alias.path,old);assert.equal(alias.matched.at(-1).aliasOf,modern.matched.at(-1));assert.deepEqual(alias.meta,modern.meta);assert.equal(r.document.title,'拼团商品 - CinaShop 管理后台');assert.deepEqual(visible(r),['@/pages/activity/Combinations.vue']);
 await r.go(canonical);assert.equal(r.router.currentRoute.value.name,'combinations');assert.deepEqual(visible(r),['@/pages/activity/Combinations.vue']);quiet(r);
});
scenario('actual Admin guest guard still requires login for both combination definition list paths',async make=>{const r=await make({path:old});assert.equal(r.router.currentRoute.value.name,'login');for(const path of [old,canonical]){await r.go(path);assert.equal(r.router.currentRoute.value.name,'login');}quiet(r);});
scenario('the exact old combination list alias adds no old form, group, statistics or write page',async make=>{
 const r=await make({path:canonical,token:'actor-A'});for(const path of [old+'/1',old+'/create',old+'/edit/1',old+'/save/1','/admin/marketing/store_combination/create','/admin/marketing/store_combination/combina_list','/admin/marketing/store_combination/statistics/1'])assert.equal(r.router.resolve(path).name,'not-found',path);assert.equal(r.router.getRoutes().filter(row=>row.name==='combinations').length,2);quiet(r);
});
