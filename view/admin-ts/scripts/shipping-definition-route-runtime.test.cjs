const test = require('node:test');
const assert = require('node:assert/strict');
const { createRuntime, session, menu, all } = require('./helpers/exception-page-runtime.cjs');
const old = '/admin/setting/freight/shipping_templates/list', canonical = '/shipping';
function scenario(title, run) {
  test(title, { concurrency: false }, async t => {
    const make = async options => { const r=await createRuntime(options); t.after(()=>r.finish()); return r; };
    await run(make);
  });
}
const visible = r => all(r.tree,n=>n.tag==='main'&&n.props['data-unrelated-page']).map(n=>n.props['data-unrelated-page']);
function quiet(r){assert.deepEqual(r.events.io,[]);assert.deepEqual(r.events.storageWrites,[]);assert.deepEqual(r.events.routerErrors,[]);assert.deepEqual(r.events.appErrors,[]);}
scenario('actual Admin router maps the exact old shipping template list to the existing canonical definition list', async make => {
  const r=await make({path:old,token:'actor-A',session:session([menu(canonical)])});
  const alias=r.router.currentRoute.value,modern=r.router.resolve(canonical);
  assert.equal(alias.name,'shipping');assert.equal(alias.path,old);assert.equal(alias.matched.at(-1).aliasOf,modern.matched.at(-1));
  assert.deepEqual(alias.meta,modern.meta);assert.equal(r.document.title,'运费模板 - CinaShop 管理后台');assert.deepEqual(visible(r),['@/pages/shipping/ShippingTemplates.vue']);
  await r.go(canonical);assert.equal(r.router.currentRoute.value.name,'shipping');assert.deepEqual(visible(r),['@/pages/shipping/ShippingTemplates.vue']);quiet(r);
});
scenario('actual Admin guest guard still requires login for both exact shipping list paths',async make=>{
  const r=await make({path:old});assert.equal(r.router.currentRoute.value.name,'login');
  for(const path of [old,canonical]){await r.go(path);assert.equal(r.router.currentRoute.value.name,'login');}quiet(r);
});
scenario('the old shipping list does not register any edit, write, city, quote or arbitrary descendant route',async make=>{
  const r=await make({path:canonical,token:'actor-A'});
  for(const path of ['/admin/setting/freight/shipping_templates','/admin/setting/freight/shipping_templates/edit/1','/admin/setting/freight/shipping_templates/1/edit',old+'/1',old+'/create',old+'/save/1',old+'/del/1',old+'/city_list',old+'/quote']) assert.equal(r.router.resolve(path).name,'not-found',path);
  assert.equal(r.router.getRoutes().filter(row=>row.name==='shipping').length,2);quiet(r);
});
