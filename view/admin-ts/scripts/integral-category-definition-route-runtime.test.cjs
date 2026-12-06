const test = require('node:test');
const assert = require('node:assert/strict');
const { createRuntime, session, menu, all } = require('./helpers/exception-page-runtime.cjs');
const old = '/admin/marketing/integral/classify', canonical = '/marketing/integral-categories';
function scenario(title, run) {
  test(title, { concurrency: false }, async t => {
    const make = async options => { const r=await createRuntime(options); t.after(()=>r.finish()); return r; };
    await run(make);
  });
}
const visible = r => all(r.tree,n=>n.tag==='main'&&n.props['data-unrelated-page']).map(n=>n.props['data-unrelated-page']);
function quiet(r){assert.deepEqual(r.events.io,[]);assert.deepEqual(r.events.storageWrites,[]);assert.deepEqual(r.events.routerErrors,[]);assert.deepEqual(r.events.appErrors,[]);}
scenario('actual Admin router maps the exact old integral category list to its independent canonical definition page', async make => {
  const r=await make({path:old,token:'actor-A',session:session([menu(canonical)])});
  const alias=r.router.currentRoute.value,modern=r.router.resolve(canonical);
  assert.equal(alias.name,'integral-categories');assert.equal(alias.path,old);assert.equal(alias.matched.at(-1).aliasOf,modern.matched.at(-1));
  assert.deepEqual(alias.meta,modern.meta);assert.equal(r.document.title,'积分分类 - CinaShop 管理后台');assert.deepEqual(visible(r),['@/pages/marketing/IntegralCategories.vue']);
  await r.go(canonical);assert.equal(r.router.currentRoute.value.name,'integral-categories');assert.deepEqual(visible(r),['@/pages/marketing/IntegralCategories.vue']);quiet(r);
});
scenario('actual Admin guest guard still requires login for old and canonical integral category list paths',async make=>{
  const r=await make({path:old});assert.equal(r.router.currentRoute.value.name,'login');
  for(const path of [old,canonical]){await r.go(path);assert.equal(r.router.currentRoute.value.name,'login');}quiet(r);
});
scenario('the exact integral category list alias registers no old dynamic form, write, or discount multi-tab route',async make=>{
  const r=await make({path:canonical,token:'actor-A'});
  for(const path of [old+'/1',old+'/create',old+'/edit/1',old+'/save/1',old+'/set_show/1/0',old+'/del/1','/admin/marketing/store_discounts/index','/admin/marketing/store_discounts/create']) assert.equal(r.router.resolve(path).name,'not-found',path);
  assert.equal(r.router.getRoutes().filter(row=>row.name==='integral-categories').length,2);quiet(r);
});
