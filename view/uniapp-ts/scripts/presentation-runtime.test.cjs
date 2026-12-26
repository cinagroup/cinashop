const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { effectScope, nextTick } = require('vue');
const { runtime } = require('./uni-store-runtime.cjs');

for (const platform of ['MP-WEIXIN', 'APP-PLUS']) {
  test(platform + ' restores preferences, responds to theme changes and localizes native navigation', async t => {
    const storage = new Map([['cinashop.language', 'en'], ['cinashop.appearance', 'system']]);
    const app = runtime({ storage, platform, authenticated: false });
    const scope = effectScope();
    const home = { route: 'pages/index/index' };
    globalThis.getCurrentPages = () => [home];
    t.after(() => {
      scope.stop();
      app.stop();
      delete globalThis.getCurrentPages;
    });
    const tabs = [];
    let changeTheme, background;
    app.uni.getSystemInfoSync = () => platform === 'MP-WEIXIN' ? { theme: 'dark' } : { osTheme: 'dark' };
    app.uni.onThemeChange = callback => { changeTheme = callback; };
    app.uni.setTabBarItem = ({ index, text }) => { tabs[index] = text; };
    app.uni.setNavigationBarColor = ({ backgroundColor }) => { background = backgroundColor; };
    const ui = app.load(path.resolve(__dirname, '../src/presentation.ts'));
    scope.run(() => ui.startPreferences(
      require('../src/pages.json'),
      require('../../common/presentation/messages/uniapp.json'),
      require('../../common/presentation/messages/common.json'),
    ));
    ui.syncNavigation();
    assert.equal(app.titles.at(-1), 'Home');
    assert.deepEqual(tabs, ['Home', 'Categories', 'Discover', 'Cart', 'Account']);
    assert.equal(background, '#20262f');
    changeTheme({ theme: 'light' });
    await nextTick();
    assert.equal(background, '#ffffff');
    ui.preferences.set('zh-TW', 'dark');
    await nextTick();
    assert.equal(background, '#20262f');
    assert.equal(tabs[3], '購物車');
    assert.equal(app.titles.at(-1), '首頁');
    assert.equal(storage.get('cinashop.language'), 'zh-TW');
    assert.equal(storage.get('cinashop.appearance'), 'dark');
    ui.syncNavigation(false, true);
    app.uni.setNavigationBarTitle({ title: 'Custom storefront' });
    ui.preferences.set('zh-CN', 'light');
    changeTheme({ theme: 'dark' });
    await nextTick();
    assert.equal(app.titles.at(-1), 'Custom storefront');
    assert.equal(tabs[3], '购物车');
    assert.equal(background, '#ffffff');
    assert.deepEqual(app.calls, []);
  });
}
