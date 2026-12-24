import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const read = name => readFile(new URL('../public/hainei/' + name, import.meta.url), 'utf8');
const feed = JSON.parse(await read('catalog.json'));
const entries = JSON.parse((await read('entries.js')).replace(/^window\.haineiCatalog = /, '').trim().replace(/;$/, ''));

test('all Hainei search records resolve to the matching public guide, without commerce fields', () => {
  assert.equal(feed.kind, 'selection-guide');
  assert.equal(feed.version, 2);
  assert.equal(feed.count, feed.list.length);
  assert.equal(feed.count, entries.products.length);
  assert.equal(new Set(feed.list.map(r => r.slug)).size, feed.count);
  assert.ok(feed.count > 0);
  for (const [i, row] of feed.list.entries()) {
    const product = entries.products[i];
    assert.match(row.slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert.equal(new Set(product.specFields).size, product.referenceOnly ? 0 : 3);
    assert.deepEqual(row, {
      ...(product.referenceOnly ? { referenceOnly: true } : {}),
      slug: product.slug, brand_name: '海内', store_name: product.name,
      cate_name: 'NCL ' + product.category + ' ' + entries.ncl.classes[product.category],
      category: product.category, basicNumbers: product.basicNumbers, store_info: product.usage, keyword: product.aliases,
      selection: product.selection, spec_fields: product.specFields,
      image: 'https://shop.cinaseek.si/hainei/assets/products/' + product.slug + '.webp',
      image_type: 'ai-illustration',
      url: 'https://shop.cinaseek.si/hainei/?product=' + product.slug,
    });
  }
});

test('the catalog includes the branded sample and the links used in search', () => {
  const towel = feed.list.find(r => r.slug === 'towels');
  assert.equal(towel.store_name, '毛巾');
  assert.ok(towel.keyword.includes('纺织品毛巾'));
  assert.equal(feed.list.find(r => r.slug === 'coffee-makers').store_name, '电动咖啡机');
});

test('all category and product links can use local WebP illustrations', async () => {
  assert.equal(new Set(feed.list.map(row => row.cate_name)).size, 21);
  for (const row of feed.list) {
    const path = new URL('../public/hainei/assets/products/' + row.slug + '.webp', import.meta.url);
    const data = await readFile(path);
    assert.equal(data.toString('ascii', 0, 4), 'RIFF', row.slug);
    assert.equal(data.toString('ascii', 8, 12), 'WEBP', row.slug);
    assert.equal(data.readUInt32LE(4) + 8, data.length, row.slug);
  }
});

test('all guides use the same 45 NCL classes and only compatible basic numbers', async () => {
  const ncl = JSON.parse(await read('../../../common/ncl.json'));
  assert.deepEqual(ncl, entries.ncl);
  assert.equal(ncl.version, '13-2027');
  assert.equal(feed.nclVersion, ncl.version);
  assert.deepEqual(Object.keys(ncl.classes).sort(), Array.from({length:45}, (_, i) => String(i + 1).padStart(2, '0')));
  const items = [...entries.products, ...entries.serviceGuides, ...entries.services];
  assert.equal(items.length, 254);
  for (const item of items) {
    assert.ok(ncl.classes[item.category]);
    assert.equal(Number(item.category) <= 34, entries.products.includes(item));
    assert.ok(!('codes' in item));
    assert.equal(new Set(item.basicNumbers).size, item.basicNumbers.length);
    for (const number of item.basicNumbers) {
      assert.match(number, /^\d{6}$/);
      assert.equal(number.slice(0, 2), item.category);
    }
  }
  const numbers = name => items.find(item => item.name === name).basicNumbers;
  assert.deepEqual(numbers('毛巾'), ['240072']);
  assert.deepEqual(numbers('眼镜'), ['100328']);
  assert.deepEqual(numbers('运载工具保养和修理'), ['370006', '370085']);
  assert.deepEqual(numbers('哈达'), []);
  assert.deepEqual(feed.services, entries.services.map(({id,name,category,basicNumbers,description}) =>
    ({id,name,category,basicNumbers,description})));
});

test('storefront and standalone guides show only basic numbers without a classification notice', async () => {
  const shop = await read('../../src/components/HaineiGuides.vue');
  const script = await read('catalog.js');
  for (const source of [shop, script, await read('index.html'), await read('../../src/layouts/DefaultLayout.vue')]) {
    assert.doesNotMatch(source, /尼斯分类 NCL|nclSource|ncl\.copyright|NCL 编号/);
  }
  for (const source of [shop, script]) {
    assert.match(source, /=> item\.basicNumbers\.join\(' · '\)/);
  }
  assert.match(script, /if \(item\.basicNumbers\.length\) lines\.unshift\(numberLabel\(item\)\)/);
});

test('chemicals and hand tools keep one guide per name and searchable NCL numbers', () => {
  const groups = {
    '01': '010039 010162 010087 010001 010177 010027 010455 010271 010294 010249 010584 010121 010619 010215 010002 010156',
    '08': '080002 080072 080145 080019 080140 080179 080010 080024 080042 080040 080022 080059 080276',
  };
  for (const [category, numbers] of Object.entries(groups)) {
    const items = entries.products.filter(item => item.category === category);
    assert.equal(items.length, category === '01' ? 15 : 13);
    assert.equal(new Set(items.map(item => item.name)).size, items.length);
    assert.deepEqual(items.flatMap(item => item.basicNumbers).sort(), numbers.split(' ').sort());
    for (const item of items) {
      assert.equal(new Set(item.selection).size, 3);
      assert.ok(!item.aliases.some(alias => /^\d{4}$/.test(alias)));
    }
  }
  const codes = name => entries.products.find(p => p.name === name).basicNumbers;
  assert.deepEqual(codes('纸浆'), ['010156']);
  assert.deepEqual(codes('手动的手工具'), ['080072']);
  assert.deepEqual(codes('啤酒澄清剂和防腐剂'), ['010121', '010619']);
  assert.deepEqual(entries.products.filter(p => p.referenceOnly).map(p => p.name).sort(),
    ['核反应堆用燃料', '鱼叉', '除火器外的随身武器'].sort());
});

test('the six populated service classes have searchable illustrated guides', async () => {
  const guides = entries.serviceGuides;
  assert.equal(guides.length, 52);
  assert.equal(new Set(guides.map(row => row.name)).size, 52);
  assert.equal(new Set(guides.map(row => row.slug)).size, 52);
  const groups = new Set();
  for (const [i, item] of guides.entries()) {
    const { slug, name, basicNumbers, category, usage, selection, specFields } = item;
    assert.deepEqual(feed.serviceGuides[i], { slug, name, category, basicNumbers, usage });
    assert.match(slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert.ok(name && category && usage);
    assert.equal(new Set(selection).size, 3);
    assert.equal(new Set(specFields).size, 3);
    groups.add(category);
    const data = await readFile(new URL('../public/hainei/assets/services/' + slug + '.webp', import.meta.url));
    assert.equal(data.toString('ascii', 8, 12), 'WEBP', slug);
    assert.equal(data.readUInt32LE(4) + 8, data.length, slug);
  }
  assert.deepEqual([...groups.values()].sort(), ['37', '40', '42', '43', '44', '45']);
  assert.equal(feed.serviceGuides.length, guides.length);
});

test('public content retains the three official engineering services and omits commerce fields', async () => {
  assert.equal(feed.url, 'https://shop.cinaseek.si/hainei/');
  assert.deepEqual(entries.services.map(service => service.id).sort(), ['audit', 'ongoing', 'sprint']);
  for (const service of entries.services) {
    assert.equal(service.deliverables.length, 3);
    assert.ok(service.name && service.quote && service.exclusions);
  }
  for (const item of entries.products) {
    assert.deepEqual(Object.keys(item).sort(), ['aliases', 'basicNumbers', 'category', 'name',
      ...(item.referenceOnly === true ? ['referenceOnly'] : []), 'selection', 'slug', 'specFields', 'usage']);
  }
  assert.doesNotMatch(await read('entries.js'), /"((?:trademark|supplier)\w*|price|stock|purchasable|publicationState|reviewBrief)"\s*:/i);
  assert.doesNotMatch(await read('catalog.js'), /shop\.cinaseek\.ai/);
});

test('catalog and shop use the same registered mark and omit the old image captions', async () => {
  const style = await read('brand.css');
  assert.match(style, /hainei-songti-horizontal-registered-608\.png/);
  assert.match(style, /width: 27%/);
  assert.match(style, /top: 2\.5%/);
  assert.match(style, /left: 2\.5%/);
  for (const page of ['index.html', '../../index.html']) assert.match(await read(page), /brand\.css/);
  for (const file of ['index.html', 'catalog.js', '../../src/components/HaineiGuides.vue', '../../src/pages/Home.vue']) {
    const source = await read(file);
    assert.doesNotMatch(source, /AI\s*(?:产品|包装|系列|示意)|示意图/);
    if (!file.endsWith('/Home.vue')) assert.match(source, /hainei-media/);
  }
});

test('homepage carousel omits branding while product cards retain the registered mark', async () => {
  const home = await read('../../src/pages/Home.vue');
  const carousel = home.match(/<el-carousel\s[\s\S]*?<\/el-carousel>/)?.[0];
  assert.ok(carousel);
  assert.doesNotMatch(carousel, /\bhainei-media\b|\bbranded\b/);
  assert.match(home, /slug: 'coffee-makers', name: '咖啡机'/);
  assert.match(home, /slug: 'towels', name: '毛巾'/);
  assert.match(home, /<ProductImage [^>]*item\.image[^>]*\bbranded\b/);
});

test('product and service banners never overlay the registered mark', async () => {
  const html = await read('index.html');
  assert.match(html, /<section class="hero" /);
  const updates = (await read('catalog.js')).match(/function updateHero\(searching\) \{[\s\S]*?\n\}/)?.[0];
  assert.ok(updates);
  assert.doesNotMatch(updates, /hainei-media/);
});

test('the standalone header matches the storefront menu and keeps both local sections', async () => {
  const html = await read('index.html');
  const layout = await read('../../src/layouts/DefaultLayout.vue');
  const menu = source => [...source.matchAll(/(?:to|href)="([^"]+)" class="nav-link">([^<]+)/g)]
    .map(([, url, label]) => [url, label]);
  const links = menu(layout);
  assert.ok(links.length > 2);
  assert.deepEqual(menu(html), links.map(([url, label]) => [
    url === '/hainei/' ? '#goods' : url === '/hainei/#services' ? '#services' : url, label,
  ]));
  for (const page of [html, await read('../../index.html')]) assert.match(page, /navigation\.css/);
});

test('square catalog images reserve enough space for the full mark without cropping products', async () => {
  const css = await read('brand.css');
  assert.match(css, /\.hainei-media > img\[src\*="assets\/services\/"\],\s*\.hainei-media > img\[src\*="assets\/products\/"\]/);
  const rule = css.match(/\.hainei-media > img\[src\*="assets\/products\/"\] \{([^}]+)\}/)?.[1];
  assert.ok(rule);
  assert.match(rule, /object-fit: contain/);
  assert.match(rule, /aspect-ratio: 1;/);
  const padding = Number(rule.match(/padding-top: ([\d.]+)%/)?.[1]);
  assert.ok(padding > 2.5 + 27 * 288 / 608);
});

test('service tabs expose a labelled panel, deliverables, terms and a storefront contact link', async () => {
  const html = await read('index.html');
  assert.match(html, /role="tablist" aria-label="服务项目"/);
  assert.match(html, /<button type="button" role="tab">/);
  assert.match(html, /<article role="tabpanel" tabindex="0">/);
  assert.match(html, /class="consult" href="\/service"/);
  const script = await read('catalog.js');
  for (const service of entries.services) {
    assert.ok(service.description && service.typicalWindow && service.prepare);
    assert.match(script, new RegExp('^  ' + service.id + ": 'M", 'm'));
  }
  assert.match(script, /setAttribute\('aria-controls', panel\.id\)/);
  assert.match(script, /setAttribute\('aria-labelledby', tab\.id\)/);
  assert.match(script, /setAttribute\('aria-selected', String\(active\)\)/);
});
