'use strict';
const $ = selector => document.querySelector(selector);
const { products, services } = window.haineiCatalog;
const categories = [...new Set(products.map(item => item.category))];
const featured = [
  ['linen', '从日常洗浴到卧室铺陈，按用途挑选织物。'],
  ['home', '从边桌到藤篮，按空间尺寸搭配家具与摆件。'],
  ['sewing', '从衣领到袖口，细看纽扣、花边与配饰。'],
  ['coffee', '从晨间咖啡到夜间照明，按习惯选择电器。'],
];
const query = $('#query');
const more = $('#more');
const params = new URLSearchParams(location.search);
const productKey = params.get('product');
const offline = location.protocol === 'file:';
const home = offline ? './index.html' : './';
const customerService = offline ? 'https://shop.cinaseek.si/service' : '/service';
if (offline) {
  for (const link of document.querySelectorAll('.shop-header a[href^="/"]')) {
    link.href = 'https://shop.cinaseek.si' + link.getAttribute('href');
  }
}
$('.search-form').onsubmit = event => {
  event.preventDefault();
  if (productKey !== null) location.href = '?q=' + encodeURIComponent(query.value);
  else render();
};
$('#sort').onchange = render;
let serviceMode = false;
let current = categories[0];

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function updateHero(searching) {
  const category = searching ? '' : current;
  const index = categories.indexOf(category);
  const slide = !serviceMode && featured[index];
  const [image, intro] = serviceMode
    ? ['studio', '比较项目范围、交付成果与合作周期。']
    : slide || ['linen', '按用途查找产品，查看规格与选型要点。'];
  const compact = !serviceMode && !slide;
  $('.hero').classList.toggle('compact', compact);
  if (!compact) $('#scene').src = 'assets/' + image + '.webp';
  $('h1').textContent = serviceMode ? '工程服务' : category || (searching ? '搜索结果' : '全部产品');
  $('#intro').textContent = intro;
  $('#slides').hidden = serviceMode || compact;
  $('#counter').textContent = slide ? '0' + (index + 1) + ' / 04' : '精选系列';
}

function photo(item) {
  const image = element('img');
  image.src = 'assets/products/' + item.slug + '.webp';
  image.alt = item.name;
  image.loading = 'lazy';
  return image;
}

function productPicture(item) {
  const frame = element('picture', '', 'hainei-media');
  frame.append(photo(item));
  return frame;
}

function productCard(item) {
  const row = element('article');
  const link = element('a', '', 'itemLink');
  link.href = '?product=' + item.slug;
  link.append(productPicture(item), element('span', item.name, 'name'), element('span', item.usage, 'purpose'),
    element('span', '查看规格　›', 'more'));
  row.append(link);
  return row;
}

const serviceTabs = $('#serviceTabs');
const serviceIcons = {
  audit: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0ZM16 16l5 5M7 11l2 2 5-5',
  sprint: 'M8 6l-6 6 6 6m8-12 6 6-6 6M14 3l-4 18',
  ongoing: 'M3 10a9 9 0 0 1 15-5l3 3m0-5v5h-5M21 14a9 9 0 0 1-15 5l-3-3m0 5v-5h5',
};

function selectService(tab, navigate) {
  for (const button of serviceTabs.children) {
    const active = button === tab;
    button.setAttribute('aria-selected', String(active));
    button.tabIndex = active ? 0 : -1;
    document.getElementById(button.getAttribute('aria-controls')).hidden = !active;
  }
  document.title = tab.getAttribute('aria-label') + ' · 海内服务项目 | CinaShop';
  if (navigate) {
    tab.focus();
    if (!offline) history.replaceState(null, '', '#services/' + tab.dataset.service);
  }
}

function renderServices(items) {
  for (const item of items) {
    const tab = $('#serviceTab').content.firstElementChild.cloneNode(true);
    const panel = $('#servicePanel').content.firstElementChild.cloneNode(true);
    tab.id = 'tab-' + item.id;
    panel.id = 'detail-' + item.id;
    tab.dataset.service = item.id;
    tab.setAttribute('aria-label', item.name);
    tab.setAttribute('aria-controls', panel.id);
    panel.setAttribute('aria-labelledby', tab.id);
    tab.querySelector('path').setAttribute('d', serviceIcons[item.id]);
    tab.querySelector('.tabName').textContent = item.name;
    tab.querySelector('.tabWindow').textContent = item.typicalWindow;
    tab.onclick = () => selectService(tab, true);
    panel.querySelector('h2').textContent = item.name;
    panel.querySelector('.mobileWindow').textContent = item.typicalWindow;
    panel.querySelector('.description').textContent = item.description;
    panel.querySelector('ul').append(...item.deliverables.map(text => element('li', text)));
    panel.querySelector('.prepare').textContent = item.prepare;
    panel.querySelector('.exclusions').textContent = item.exclusions;
    panel.querySelector('.quoteMethod').textContent = item.quote;
    panel.querySelector('.consult').href = customerService;
    serviceTabs.append(tab);
    $('#items').append(panel);
  }
  const selected = Array.from(serviceTabs.children).find(tab => location.hash === '#services/' + tab.dataset.service);
  selectService(selected || serviceTabs.firstElementChild, false);
}

serviceTabs.onkeydown = event => {
  const tabs = Array.from(serviceTabs.children);
  const i = tabs.indexOf(event.target);
  const next = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: tabs.length - 1 }[event.key];
  if (i < 0 || !Number.isInteger(next) || event.altKey || event.ctrlKey || event.metaKey) return;
  event.preventDefault();
  selectService(tabs[(next + tabs.length) % tabs.length], true);
};

function render() {
  const term = query.value.trim().toLowerCase();
  updateHero(Boolean(term));
  const data = serviceMode ? services : products;
  const filtered = data.filter(item => {
    if (!serviceMode && current && !term && current !== item.category) return false;
    return ['海内' + item.name, item.category, item.usage, item.description, item.prepare,
      item.typicalWindow, item.exclusions, item.quote, ...(item.selection || item.deliverables),
      ...(item.aliases || []), ...(item.specFields || [])].join(' ').toLowerCase().includes(term);
  });
  for (const tab of $('#primary').children) {
    tab.setAttribute('aria-pressed', String(tab.value === (term ? '' : current)));
  }
  more.value = !term && categories.indexOf(current) >= featured.length ? current : '';
  more.classList.toggle('active', Boolean(more.value));
  $('#results').replaceChildren();
  if (term) {
    $('#results').append(element('span', filtered.length ? '找到 ' + filtered.length + ' 项' : '未找到相关内容，请换个关键词。'));
    const reset = element('button', '清除搜索');
    reset.onclick = () => { query.value = ''; render(); query.focus(); };
    $('#results').append(reset);
  }
  if (!term) $('#results').append(element('span', '共 ' + filtered.length + ' 项'));
  if (!serviceMode) {
    if ($('#sort').value === 'name') filtered.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
  }
  $('.filterBar').hidden = serviceMode && !term;
  serviceTabs.hidden = !serviceMode || !filtered.length;
  serviceTabs.replaceChildren();
  $('#sort').hidden = serviceMode || !filtered.length;
  if (serviceMode) {
    $('#items').replaceChildren();
    if (filtered.length) renderServices(filtered);
    else document.title = '搜索服务 · 海内服务项目 | CinaShop';
    return;
  }
  $('#items').replaceChildren(...filtered.map(productCard));
  if (!offline) {
    const url = new URL(location.href);
    url.search = '';
    if (current) url.searchParams.set('category', current);
    else url.searchParams.set('all', '1');
    if (term) url.searchParams.set('q', query.value);
    if ($('#sort').value === 'name') url.searchParams.set('sort', 'name');
    if (url.href !== location.href) history.replaceState(null, '', url);
  }
}

function choose(category) {
  current = category;
  query.value = '';
  render();
}

function highlightSection() {
  const nav = $('.nav');
  for (const link of nav.querySelectorAll('a')) {
    if (link.hash === (serviceMode ? '#services' : '#goods')) {
      link.setAttribute('aria-current', 'page');
      // Keep the active link visible in the horizontal menu without scrolling the document.
      const rect = link.getBoundingClientRect(), bounds = nav.getBoundingClientRect();
      if (rect.right > bounds.right) nav.scrollLeft += rect.right - bounds.right + 12;
      if (rect.left < bounds.left) nav.scrollLeft += rect.left - bounds.left - 12;
    } else link.removeAttribute('aria-current');
  }
}

function switchMode() {
  serviceMode = location.hash === '#services' || location.hash.startsWith('#services/');
  if (!serviceMode) document.title = '海内 · 产品目录与服务项目 | CinaShop';
  highlightSection();
  $('#categories').hidden = serviceMode;
  $('#items').classList.toggle('services', serviceMode);
  query.placeholder = serviceMode ? '搜索服务' : '搜索产品';
  query.setAttribute('aria-label', query.placeholder);
  $('#note').textContent = serviceMode
    ? '具体范围、周期和费用以书面方案为准。'
    : '本目录提供品类选型参考。具体型号、供货与定制条件另行确认。';
  if (serviceMode) {
    const source = element('a', '查看集团官网服务说明 ↗');
    source.href = 'https://cinagroup.com/zh/pricing/';
    $('#note').append(source);
  }
  const filters = new URLSearchParams(location.search);
  current = categories.includes(filters.get('category')) ? filters.get('category') : filters.has('all') ? '' : categories[0];
  query.value = serviceMode ? '' : filters.get('q') || '';
  $('#sort').value = filters.get('sort') === 'name' ? 'name' : 'default';
  render();
}

for (const category of ['', ...categories.slice(0, featured.length)]) {
  const tab = element('button', category || '全部产品');
  tab.value = category;
  tab.onclick = () => choose(category);
  $('#primary').append(tab);
}
for (const category of categories.slice(featured.length)) more.add(new Option(category, category));
more.onchange = () => choose(more.value);
function cycle(step) {
  const i = categories.indexOf(current);
  const next = featured[i] ? i + step : step > 0 ? 0 : -1;
  choose(categories[(next + featured.length) % featured.length]);
}
$('#prev').onclick = () => cycle(-1);
$('#next').onclick = () => cycle(1);
window.addEventListener('resize', highlightSection);
if (document.fonts) document.fonts.ready.then(highlightSection);
$('#topLink').onclick = event => {
  event.preventDefault();
  $('.logo').focus();
  window.scrollTo(0, 0);
};
if (productKey !== null) {
  showProduct(products.find(item => item.slug === productKey));
  highlightSection();
} else {
  query.addEventListener('input', render);
  window.addEventListener('hashchange', switchMode);
  switchMode();
}

function showProduct(item) {
  const section = $('#product');
  section.hidden = false;
  $('.hero').hidden = true;
  $('#categories').parentElement.hidden = true;
  for (const link of document.querySelectorAll('nav a[href^="#"]')) link.href = home + link.hash;
  const back = element('a', item?.category || '产品目录', 'back');
  back.href = item ? '?category=' + encodeURIComponent(item.category) : home;
  const title = element('h1', item?.name || '未找到该产品');
  title.id = 'productTitle';
  document.title = title.textContent + ' · 海内产品目录 | CinaShop';
  const crumbs = element('div', '', 'breadcrumbs');
  const all = element('a', '全部产品');
  all.href = '?all=1';
  crumbs.append(all, '　/　', back);
  if (item) crumbs.append('　/　', item.name);
  section.append(crumbs);
  if (!item) {
    section.append(title);
    return;
  }
  $('meta[name=description]').content = item.usage + item.selection.join('，') + '。';
  const canonical = element('link');
  canonical.rel = 'canonical';
  canonical.href = 'https://shop.cinaseek.si/hainei/?product=' + item.slug;
  document.head.append(canonical);

  const overview = element('div', '', 'overview');
  const gallery = element('div', '', 'gallery');
  const large = element('button', '', 'large hainei-media');
  large.setAttribute('aria-label', '查看大图');
  large.onclick = () => {
    $('#zoom div').replaceChildren(large.firstElementChild.cloneNode(true));
    $('#zoom').showModal();
  };
  const photos = [photo(item)];
  const scenes = { 'coffee-makers': 'coffee', furniture: 'home', 'rattan-storage': 'home',
    cushions: 'home', thread: 'sewing', buttons: 'sewing', lace: 'sewing', towels: 'linen' };
  if (scenes[item.slug]) {
    const scene = element('img');
    scene.src = 'assets/' + scenes[item.slug] + '.webp';
    scene.alt = item.name + '系列';
    photos.push(scene);
  }
  if (item.slug === 'towels') photos.push($('#example .pack img').cloneNode(true));
  const thumbs = element('div', '', 'thumbs');
  photos.forEach((image, index) => {
    const thumb = element('button', '', 'hainei-media');
    thumb.append(image.cloneNode(true));
    thumb.setAttribute('aria-label', '查看图片 ' + (index + 1));
    thumb.onclick = () => {
      large.replaceChildren(image);
      for (const button of thumbs.children) button.setAttribute('aria-pressed', String(button === thumb));
    };
    thumbs.append(thumb);
  });
  thumbs.firstElementChild.click();
  thumbs.hidden = photos.length === 1;
  gallery.append(large, thumbs);
  const info = element('div', '', 'info');
  info.append(title, element('p', item.usage, 'summary'), element('p', '供货与报价　请咨询客服确认型号及定制条件', 'quote'));
  overview.append(gallery, info);
  section.append(overview);
  const guide = element('div', '', 'guide');
  const list = element('ul');
  for (const tip of item.selection) list.append(element('li', tip));
  guide.append(element('h2', '选型要点'), list);
  if (item.slug === 'towels') {
    const sample = element('button', '查看运动毛巾示例 ↗', 'sampleLink');
    sample.onclick = () => $('#example').showModal();
    guide.append(sample);
  }
  const form = element('div', '', 'specs');
  form.append(element('h2', '规格清单'));
  const fields = item.specFields.map(text => {
    const label = element('label', text);
    const input = element('input');
    input.placeholder = '填写需求（选填）';
    input.maxLength = 120;
    label.append(input);
    form.append(label);
    return input;
  });
  const copy = element('button', '复制清单');
  const feedback = element('p', '仅供整理需求，内容不会自动发送。');
  feedback.setAttribute('role', 'status');
  const fallback = element('textarea');
  fallback.readOnly = true;
  fallback.hidden = true;
  fallback.setAttribute('aria-label', '手动复制规格清单');
  const consult = element('a', '咨询客服');
  consult.href = customerService;
  consult.target = '_blank';
  consult.rel = 'noopener';
  form.append(copy, consult, feedback, fallback);
  form.oninput = () => {
    feedback.textContent = '仅供整理需求，内容不会自动发送。';
    fallback.hidden = true;
  };
  copy.onclick = async () => {
    const lines = fields.map((input, i) => item.specFields[i] + '　' + (input.value.trim() || '待确认'));
    const content = ['海内 · ' + item.name, item.usage, ...lines, canonical.href].join('\n');
    try {
      await navigator.clipboard.writeText(content);
      feedback.textContent = '已复制规格和产品链接。';
      fallback.hidden = true;
    } catch {
      feedback.textContent = '请手动复制以下清单。';
      fallback.value = content;
      fallback.hidden = false;
      fallback.select();
    }
  };
  info.append(form);
  const others = products.filter(p => p.category === item.category && p !== item);
  const rail = element('aside');
  rail.append(element('h2', '看了又看'));
  for (const other of others.slice(0, 3)) {
    const link = element('a');
    link.href = '?product=' + other.slug;
    link.append(productPicture(other), other.name);
    rail.append(link);
  }
  overview.append(rail);
  const related = element('div', '', 'related');
  related.append(...others.map(productCard));
  section.append(guide, element('h2', '同类产品'), related, element('p', '具体型号、供货与定制条件另行确认。', 'disclaimer'));
}
