const test = require('node:test');
const assert = require('node:assert/strict');
const { createRuntime, session, menu, all } = require('./helpers/exception-page-runtime.cjs');

const modern = '/content/article';
const legacy = '/admin/content/article/index';
const page = '@/pages/content/ArticleList.vue';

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

scenario('the actual Admin router maps the no-ID legacy CMS article list to the same existing ArticleList route record', async make => {
  const r = await make({ path: legacy, token: 'actor-A', session: session([menu(modern)]) });
  const alias = r.router.currentRoute.value;
  const canonical = r.router.resolve(modern);
  assert.equal(alias.name, 'content-article');
  assert.equal(alias.path, legacy);
  assert.equal(alias.matched.at(-1).aliasOf, canonical.matched.at(-1));
  assert.deepEqual(alias.meta, canonical.meta);
  assert.equal(r.document.title, 'CMS 文章 - CinaShop 管理后台');
  assert.deepEqual(visible(r), [page]);
  await r.go(modern);
  assert.equal(r.router.currentRoute.value.name, alias.name);
  assert.deepEqual(visible(r), [page]);
  quiet(r);
});

scenario('the actual guest guard still requires login for legacy and canonical CMS article paths', async make => {
  const r = await make({ path: legacy });
  assert.equal(r.router.currentRoute.value.name, 'login');
  await r.go(modern);
  assert.equal(r.router.currentRoute.value.name, 'login');
  quiet(r);
});

scenario('the CMS article list alias does not register category, editor, detail or arbitrary descendant pages', async make => {
  const r = await make({ path: modern, token: 'actor-A' });
  for (const path of [
    '/admin/content/article_category/index',
    '/admin/content/article_category',
    legacy + '/1', legacy + '/edit', legacy + '/create',
    '/admin/content/article/edit/1',
    '/admin/content/article/add',
    '/admin/content/article/detail/1',
  ]) {
    assert.equal(r.router.resolve(path).name, 'not-found', path);
  }
  assert.equal(r.router.getRoutes().filter(row => row.name === 'content-article').length, 2);
  quiet(r);
});
