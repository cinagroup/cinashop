const test = require('node:test');
const assert = require('node:assert/strict');
const { createRuntime, session, menu, all } = require('./helpers/exception-page-runtime.cjs');

const canonical = '/config/forms';
const legacy = '/admin/setting/system_form';
const pagePort = '@/pages/config/SystemForms.vue';

function scenario(title, run) {
  test(title, { concurrency: false }, async t => {
    const runtime = async options => {
      const r = await createRuntime(options);
      t.after(() => r.finish());
      return r;
    };
    await run(runtime);
  });
}

function noSideEffects(r) {
  assert.deepEqual(r.events.io, []);
  assert.deepEqual(r.events.storageWrites, []);
  assert.deepEqual(r.events.appErrors, []);
  assert.deepEqual(r.events.routerErrors, []);
}

const visiblePage = r => all(r.tree, n => n.tag === 'main' && n.props['data-unrelated-page'])
  .map(n => n.props['data-unrelated-page']);

scenario('the actual Admin router maps the legacy system form definition path to the same canonical lazy page', async make => {
  const r = await make({ path: legacy + '?page=2#list', token: 'actor-A', session: session([menu('/config')]) });
  const alias = r.router.currentRoute.value;
  const modern = r.router.resolve(canonical);
  assert.equal(alias.name, 'config-forms');
  assert.equal(alias.fullPath, legacy + '?page=2#list');
  assert.deepEqual(alias.query, { page: '2' });
  assert.equal(alias.hash, '#list');
  assert.equal(alias.matched.at(-1).aliasOf, modern.matched.at(-1));
  assert.deepEqual(alias.meta, modern.meta);
  assert.equal(alias.meta.title, '系统表单');
  assert.equal(r.document.title, '系统表单 - CinaShop 管理后台');
  assert.deepEqual(visiblePage(r), [pagePort]);
  await r.go(canonical);
  assert.equal(r.router.currentRoute.value.name, alias.name);
  assert.deepEqual(visiblePage(r), [pagePort]);
  noSideEffects(r);
});

scenario('guests at either definition page still follow the existing Admin login guard', async make => {
  const r = await make({ path: legacy });
  assert.equal(r.router.currentRoute.value.name, 'login');
  await r.go(canonical);
  assert.equal(r.router.currentRoute.value.name, 'login');
  noSideEffects(r);
});

scenario('the legacy form alias does not register data, CRUD or arbitrary descendant pages', async make => {
  const r = await make({ path: canonical, token: 'actor-A' });
  const names = [
    legacy + '/data', legacy + '/index', legacy + '/info/1', legacy + '/save',
    legacy + '/set_show/1', legacy + '/delete/1', legacy + '/other',
  ];
  for (const p of names) {
    assert.equal(r.router.resolve(p).name, 'not-found', p);
  }
  assert.equal(r.router.getRoutes().filter(x => x.name === 'config-forms').length, 2);
  noSideEffects(r);
});
