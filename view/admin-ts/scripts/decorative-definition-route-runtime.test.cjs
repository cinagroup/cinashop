const test = require('node:test');
const assert = require('node:assert/strict');
const { createRuntime, session, menu, all } = require('./helpers/exception-page-runtime.cjs');

const families = [
  { old: '/admin/marketing/activity_frame', canonical: '/marketing/activity-frame', name: 'activity-frame',
    page: '@/pages/marketing/ActivityFrameList.vue', title: '活动边框' },
  { old: '/admin/marketing/activity_background', canonical: '/marketing/activity-background', name: 'activity-background',
    page: '@/pages/marketing/ActivityBackgroundList.vue', title: '活动背景' },
];
function scenario(title, run) {
  test(title, { concurrency: false }, async t => {
    const make = async options => {
      const runtime = await createRuntime(options);
      t.after(() => runtime.finish());
      return runtime;
    };
    await run(make);
  });
}
function quiet(runtime) {
  assert.deepEqual(runtime.events.io, []);
  assert.deepEqual(runtime.events.storageWrites, []);
  assert.deepEqual(runtime.events.routerErrors, []);
  assert.deepEqual(runtime.events.appErrors, []);
}
const visible = r => all(r.tree, n => n.tag === 'main' && n.props['data-unrelated-page'])
  .map(n => n.props['data-unrelated-page']);

scenario('actual Admin router maps each independent no-ID legacy decorative list to its own existing canonical list component', async make => {
  const r=await make({ path: families[0].old, token:'actor-A', session:session(families.map(f=>menu(f.canonical))) });
  for(const f of families){
    await r.go(f.old);
    const alias=r.router.currentRoute.value, canonical=r.router.resolve(f.canonical);
    assert.equal(alias.name,f.name);
    assert.equal(alias.path,f.old);
    assert.equal(alias.matched.at(-1).aliasOf,canonical.matched.at(-1));
    assert.deepEqual(alias.meta,canonical.meta);
    assert.equal(r.document.title,f.title+' - CinaShop 管理后台');
    assert.deepEqual(visible(r),[f.page]);
    await r.go(f.canonical);
    assert.equal(r.router.currentRoute.value.name,f.name);
    assert.deepEqual(visible(r),[f.page]);
  }
  assert.notEqual(r.router.resolve(families[0].canonical).matched.at(-1),r.router.resolve(families[1].canonical).matched.at(-1));
  quiet(r);
});

scenario('the actual guest guard requires login for both old and canonical decorative lists', async make => {
  const r=await make({path:families[0].old});
  assert.equal(r.router.currentRoute.value.name,'login');
  for(const f of families)for(const path of [f.old,f.canonical]){
    await r.go(path);assert.equal(r.router.currentRoute.value.name,'login');
  }
  quiet(r);
});

scenario('the two decorative list aliases do not register old editor, status, detail, or arbitrary mutation descendants', async make => {
  const r=await make({path:families[0].canonical,token:'actor-A'});
  for(const f of families){
    for(const suffix of ['/create','/create/1','/edit/1','/info/1','/1','/save/1','/set_status/1/0','/del/1'])
      assert.equal(r.router.resolve(f.old+suffix).name,'not-found',f.old+suffix);
    assert.equal(r.router.getRoutes().filter(row=>row.name===f.name).length,2);
    assert.equal(r.router.resolve(f.canonical+'/create/1').name,f.name+'-form');
  }
  quiet(r);
});
