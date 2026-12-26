import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createPresentationPlugin, shopColors } from './plugin.mjs';
import { browserPreferences, languageKey, modeKey, messageKey, translator } from './preferences.ts';

const view = fileURLToPath(new URL('../../', import.meta.url));
const read = path => readFileSync(resolve(view, path), 'utf8');
const messages = name => JSON.parse(read('common/presentation/messages/' + name + '.json'));
const common = messages('common');
const hainei = JSON.parse(read('pc-ts/public/hainei/translations.js').split(' = ').slice(1).join(' = ').trim().replace(/;$/, ''));
const pc = resolve(view, 'pc-ts');
const load = createRequire(resolve(pc, 'package.json'));

test('preference changes, media and other tabs stay in sync without forcing system mode', t => {
  const data = new Map([[languageKey, 'invalid'], [modeKey, 'unknown']]);
  const media = Object.assign(new EventTarget(), { matches: true });
  const root = { dataset: {}, style: {}, classList: { toggle: (key, value) => { root[key] = value; } } };
  const win = Object.assign(new EventTarget(), { matchMedia: () => media });
  const storage = { getItem: key => data.get(key), setItem: (key, value) => data.set(key, value) };
  Object.assign(globalThis, { window: win, document: { documentElement: root } });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  t.after(() => { delete globalThis.localStorage; delete globalThis.window; delete globalThis.document; });
  const prefs = browserPreferences(x => x);
  const stop = prefs.listen();
  assert.deepEqual(prefs.state, { language: 'zh-CN', mode: 'system', systemDark: true });
  assert.equal(root.dark, true);
  media.matches = false;
  media.dispatchEvent(new Event('change'));
  assert.equal(root.dataset.theme, 'light');
  prefs.set('en', 'light');
  media.matches = true;
  media.dispatchEvent(new Event('change'));
  assert.equal(root.lang, 'en');
  assert.equal(root.dark, false);
  assert.deepEqual(browserPreferences(x => x).state, prefs.state);
  data.set(languageKey, 'zh-TW');
  data.set(modeKey, 'dark');
  win.dispatchEvent(Object.assign(new Event('storage'), { key: null }));
  assert.equal(root.lang, 'zh-TW');
  assert.equal(root.style.colorScheme, 'dark');
  storage.setItem = () => { throw new Error('disabled'); };
  prefs.set('zh-CN', 'system');
  stop();
  media.matches = false;
  media.dispatchEvent(new Event('change'));
  assert.equal(root.dark, true);
});

test('keys fall back verbatim and interpolation keeps values opaque', () => {
  const state = { language: 'en' };
  const t = translator(state, { '订单 {0}': ['Order {0}', '訂單 {0}'] }, common);
  assert.equal(t('订单 {0}', '登录'), 'Order 登录');
  assert.equal(t('登录'), 'Sign in');
  assert.equal(t('  登录 '), '  Sign in ');
  assert.equal(t('toString'), 'toString');
  assert.equal(t('自定义店名'), '自定义店名');
  assert.equal(t(null), null);
  state.language = 'zh-TW';
  assert.equal(t('订单 {0}', '#01'), '訂單 #01');
  state.language = 'zh-CN';
  assert.equal(t('订单 {0}', 0), '订单 0');
});

test('only display text is transformed, leaving data, model bindings and comparisons intact', () => {
  const plugin = createPresentationPlugin(pc);
  const input = `<template>
    <el-radio label="登录" v-model="word">登录</el-radio>
    <input placeholder="邮箱" :value="'邮箱'" @click="send('登录')" />
    <button :value="tab.value">{{ tab.name }}</button>{{ item.name }}
    <p v-html="html"></p>{{ user.name }}{{ word === '登录' ? '确定' : '取消' }}
  </template>
  <script setup lang="ts">
    const word = ref("登录"); api({ title: "标题" });
    ElMessage.success(\`订单 \${id}\`);
  </script>`;
  const { code } = plugin.transform(input, pc + '/src/test.vue');
  assert.ok(code.includes('label="登录" v-model="word">{{ shopText("登录") }}'));
  assert.ok(code.includes(':placeholder="shopText(&quot;邮箱&quot;)"'));
  assert.ok(code.includes(`:value="'邮箱'" @click="send('登录')"`));
  assert.ok(code.includes('<button :value="tab.value">{{ shopText(tab.name) }}</button>{{ item.name }}'));
  assert.ok(code.includes(`<p v-html="html"></p>{{ user.name }}{{ word === '登录' ? shopText("确定") : shopText("取消") }}`));
  assert.ok(code.includes('const word = ref("登录"); api({ title: "标题" });'));
  assert.ok(code.includes('ElMessage.success(shopText("订单 {0}", id))'));
  assert.equal(plugin.transform(input, pc + '/other/test.vue'), undefined);
});

test('neutral color fallbacks preserve the light palette, brand colors and backgrounds', async () => {
  const css = '.test{color:#333;background:#fff;border:1px solid #eee}.logo{color:#e93323;background:url("/logo.png") #fff}';
  const result = await load('postcss')([shopColors()]).process(css, { from: pc + '/src/test.css' });
  assert.ok(result.css.includes('color:var(--shop-ink, #333);background:var(--shop-surface, #fff);border:1px solid var(--shop-line, #eee)'));
  assert.ok(result.css.includes('.logo{color:#e93323;background:url("/logo.png") #fff}'));
});

const apps = ['admin', 'supplier', 'kefu', 'pc', 'uniapp'];
test('offline catalog covers product specifications, service descriptions and category names', () => {
  const source = read('pc-ts/public/hainei/entries.js');
  const catalog = JSON.parse(source.slice(source.indexOf('=') + 1).trim().replace(/;$/, ''));
  const missing = new Set();
  function check(value) {
    if (value && typeof value === 'object') Object.values(value).forEach(check);
    else if (typeof value === 'string' && /\p{Script=Han}/u.test(value) && !Object.hasOwn(hainei, messageKey(value))) {
      missing.add(value);
    }
  }
  check(catalog);
  assert.deepEqual([...missing], []);
});

test('translations keep every placeholder and contain non-empty English text', () => {
  const slots = value => (value.match(/\{\w+\}/g) ?? []).sort();
  for (const dict of [common, hainei, ...apps.map(messages)]) {
    for (const [key, row] of Object.entries(dict)) {
      assert.ok(row[0]?.trim() && !/\p{Script=Han}/u.test(row[0]), key);
      for (const value of row) assert.deepEqual(slots(value), slots(key), key);
    }
  }
});

for (const app of apps) {
  test(app + ' contains the static UI strings emitted by the compiler', () => {
    const dict = { ...common, ...messages(app), ...app === 'pc' ? hainei : {} };
    const root = resolve(view, app + '-ts');
    const plugin = createPresentationPlugin(root);
    const missing = new Set();
    function check(key) {
      if (!Object.hasOwn(dict, messageKey(key))) missing.add(key);
    }
    if (app === 'uniapp') {
      const manifest = JSON.parse(read('uniapp-ts/src/pages.json'));
      manifest.pages.forEach(page => { if (page.style.navigationBarTitleText) check(page.style.navigationBarTitleText); });
      manifest.tabBar.list.forEach(item => check(item.text));
    }
    const src = resolve(root, 'src');
    for (const file of readdirSync(src, { recursive: true })) {
      if (!/\.(vue|ts)$/.test(file)) continue;
      const id = resolve(src, file);
      const transformed = plugin.transform(read(id), id);
      if (!transformed) continue;
      const code = transformed.code.replaceAll('&quot;', '"');
      for (const [, literal] of code.matchAll(/shopText\(("(?:[^"\\]|\\.)*")/gu)) check(JSON.parse(literal));
    }
    assert.deepEqual([...missing], []);
  });
}
