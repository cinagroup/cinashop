'use strict';
const $ = selector => document.querySelector(selector);
const t = window.catalogText;
const { products, services, serviceGuides, ncl } = window.haineiCatalog;
const allClasses = Object.keys(ncl.classes).sort();
const serviceGroups = allClasses.filter(code => Number(code) > 34);
const categoryLabel = code => code + ' ' + t(ncl.classes[code]);
const numberLabel = item => item.basicNumbers.join(' · ');
const isService = item => Number(item.category) > 34;
const featured = [
  ['24', 'linen', '从日常洗浴到卧室铺陈，按用途挑选织物。'],
  ['20', 'home', '从边桌到藤篮，按空间尺寸搭配家具与摆件。'],
  ['26', 'sewing', '从衣领到袖口，细看纽扣、花边与配饰。'],
  ['11', 'coffee', '从晨间咖啡到夜间照明，按习惯选择电器。'],
];
const highlights = featured.map(([code]) => code);
const categories = [...highlights, ...allClasses.filter(code => Number(code) <= 34 && !highlights.includes(code))];
const query = $('#query');
const more = $('#more');
const params = new URLSearchParams(location.search);
let serviceMode = params.has('service');
const detailKey = params.get(serviceMode ? 'service' : 'product');
const serviceNotice = '请先确认服务范围、所需资质、周期和费用。';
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
  if (detailKey !== null) location.href = serviceMode
    ? '?sq=' + encodeURIComponent(query.value) + '#services'
    : '?q=' + encodeURIComponent(query.value);
  else render();
};
$('#sort').onchange = render;

let current = categories[0];

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = t(text);
  if (className) node.className = className;
  return node;
}

function updateHero(searching) {
  const category = searching ? '' : current;
  const index = categories.indexOf(category);
  const slide = !serviceMode && featured[index];
  const [image, intro] = serviceMode
    ? ['studio', '按名称或六位编号查找服务，整理咨询需求。']
    : slide?.slice(1) || ['linen', '按用途查找产品，查看规格与选型要点。'];
  const compact = !serviceMode && !slide;
  $('.hero').classList.toggle('compact', compact);
  if (!compact) $('#scene').src = 'assets/' + image + '.webp';
  $('h1').textContent = category ? categoryLabel(category) : t(searching ? '搜索结果' : serviceMode ? '服务项目' : '全部产品');
  $('#intro').textContent = t(intro);
  $('#slides').hidden = serviceMode || compact;
  $('#counter').textContent = slide ? '0' + (index + 1) + ' / 04' : t('精选系列');
}

function photo(item) {
  const image = element('img');
  image.src = (isService(item) ? 'assets/services/' : 'assets/products/') + item.slug + '.webp';
  image.alt = t(item.name);
  image.loading = 'lazy';
  return image;
}

function guidePicture(item) {
  const frame = element('picture', '', 'hainei-media');
  frame.append(photo(item));
  return frame;
}

function detailLink(item) {
  return (isService(item) ? '?service=' : '?product=') + item.slug;
}

function guideCard(item) {
  const row = element('article');
  const link = element('a', '', 'itemLink');
  link.href = detailLink(item);
  link.append(guidePicture(item));
  if (item.basicNumbers.length) link.append(element('span', numberLabel(item), 'nclCode'));
  link.append(element('span', item.name, 'name'), element('span', item.usage, 'purpose'),
    element('span', item.referenceOnly ? '查看分类　›' : isService(item) ? '查看服务　›' : '查看规格　›', 'more'));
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
  if (location.hash.startsWith('#services/') && !query.value.trim()) document.title = tab.getAttribute('aria-label') + ' · ' + t('海内服务项目') + ' | CinaShop';
  if (navigate) {
    tab.focus();
    if (!offline && !query.value.trim()) history.replaceState(null, '', '?group=42#services/' + tab.dataset.service);
  }
}

function renderServices(items) {
  for (const item of items) {
    const tab = $('#serviceTab').content.firstElementChild.cloneNode(true);
    const panel = $('#servicePanel').content.firstElementChild.cloneNode(true);
    tab.id = 'tab-' + item.id;
    panel.id = 'detail-' + item.id;
    tab.dataset.service = item.id;
    tab.setAttribute('aria-label', t(item.name));
    tab.setAttribute('aria-controls', panel.id);
    panel.setAttribute('aria-labelledby', tab.id);
    tab.querySelector('path').setAttribute('d', serviceIcons[item.id]);
    tab.querySelector('.tabName').textContent = t(item.name);
    tab.querySelector('.tabWindow').textContent = t(item.typicalWindow);
    tab.onclick = () => selectService(tab, true);
    panel.querySelector('h2').textContent = t(item.name);
    if (item.basicNumbers.length) panel.querySelector('h2').before(element('p', numberLabel(item), 'nclCode'));
    panel.querySelector('.mobileWindow').textContent = t(item.typicalWindow);
    panel.querySelector('.description').textContent = t(item.description);
    panel.querySelector('ul').append(...item.deliverables.map(text => element('li', text)));
    panel.querySelector('.prepare').textContent = t(item.prepare);
    panel.querySelector('.exclusions').textContent = t(item.exclusions);
    panel.querySelector('.quoteMethod').textContent = t(item.quote);
    panel.querySelector('.consult').href = customerService;
    serviceTabs.append(tab);
    $('#engineering').append(panel);
  }
  const selected = Array.from(serviceTabs.children).find(tab => location.hash === '#services/' + tab.dataset.service);
  selectService(selected || serviceTabs.firstElementChild, false);
  if (selected && !query.value.trim()) serviceTabs.scrollIntoView({ block: 'start' });
}

serviceTabs.onkeydown = event => {
  const tabs = Array.from(serviceTabs.children);
  const i = tabs.indexOf(event.target);
  const next = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: tabs.length - 1 }[event.key];
  if (i < 0 || !Number.isInteger(next) || event.altKey || event.ctrlKey || event.metaKey) return;
  event.preventDefault();
  selectService(tabs[(next + tabs.length) % tabs.length], true);
};

function matches(item, term) {
  const number = term.match(/^(?:ncl|class|第)?\s*(\d{1,2}|\d{6})\s*[类類]?$/)?.[1];
  if (number) return number.length === 6 ? item.basicNumbers.includes(number) : item.category === number.padStart(2, '0');
  if (/^\d+$/.test(term)) return false;
  const fields = item.id
    ? [item.description, item.prepare, item.typicalWindow, item.exclusions, item.quote, ...item.deliverables]
    : [...item.selection, ...(item.aliases || []), ...item.specFields];
  return ['海内' + item.name, item.name, ncl.classes[item.category], item.usage, ...fields]
    .flatMap(text => [text, ...(window.haineiMessages[text] || [])]).join(' ').toLowerCase().includes(term);
}

function render() {
  const term = query.value.trim().toLowerCase();
  updateHero(Boolean(term));
  const accept = item => term ? matches(item, term) : !current || current === item.category;
  const filtered = (serviceMode ? serviceGuides : products).filter(accept);
  const projects = serviceMode ? services.filter(accept) : [];
  const count = filtered.length + projects.length;
  for (const tab of $(serviceMode ? '#serviceCategories' : '#primary').children) {
    tab.setAttribute('aria-pressed', String(tab.value === (term ? '' : current)));
  }
  more.value = !term && categories.indexOf(current) >= featured.length ? current : '';
  more.classList.toggle('active', Boolean(more.value));
  $('#results').replaceChildren();
  if (term) {
    $('#results').append(element('span', count ? t('找到 {0} 项', count) : '未找到相关内容，请换个关键词。'));
    const reset = element('button', '清除搜索');
    reset.onclick = () => { query.value = ''; render(); query.focus(); };
    $('#results').append(reset);
  }
  if (!term) $('#results').append(element('span', count ? t('共 {0} 项', count) : '该类别暂无收录项目'));
  if ($('#sort').value === 'name') filtered.sort((a, b) => t(a.name).localeCompare(t(b.name), document.documentElement.lang));
  $('#sort').hidden = !filtered.length;
  $('#items').replaceChildren(...filtered.map(guideCard));
  serviceTabs.hidden = $('#engineering').hidden = !projects.length;
  serviceTabs.replaceChildren();
  $('#engineering').replaceChildren();
  document.title = $('h1').textContent + ' · ' + t(serviceMode ? '海内服务项目' : '海内产品目录') + ' | CinaShop';
  if (projects.length) renderServices(projects);
  if (!offline) {
    const url = new URL(location.href);
    url.search = '';
    if (serviceMode) {
      url.hash = '#services';
      if (term) url.searchParams.set('sq', query.value);
      else if (current) {
        url.searchParams.set('group', current);
        if (projects.length && location.hash.startsWith('#services/')) {
          url.hash += '/' + serviceTabs.querySelector('[aria-selected=true]').dataset.service;
        }
      }
    } else {
      if (current) url.searchParams.set('category', current);
      else url.searchParams.set('all', '1');
      if (term) url.searchParams.set('q', query.value);
    }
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

function setSearchLabel() {
  query.placeholder = t(serviceMode ? '服务名称或六位编号' : '产品名称或六位编号');
  query.setAttribute('aria-label', query.placeholder);
}

function switchMode(keepSelection = false) {
  serviceMode = location.hash === '#services' || location.hash.startsWith('#services/');
  highlightSection();
  $('#categories').hidden = serviceMode;
  $('#serviceCategories').hidden = !serviceMode;
  $('#sort').setAttribute('aria-label', t(serviceMode ? '服务排序' : '产品排序'));
  setSearchLabel();
  const filters = new URLSearchParams(location.search);
  if (!keepSelection) {
    if (serviceMode) {
      current = services.some(item => location.hash === '#services/' + item.id)
        ? '42' : serviceGroups.includes(filters.get('group')) ? filters.get('group') : '';
    } else {
      current = categories.includes(filters.get('category')) ? filters.get('category') : filters.has('all') || filters.has('category') ? '' : categories[0];
    }
    query.value = filters.get(serviceMode ? 'sq' : 'q') || '';
    $('#sort').value = filters.get('sort') === 'name' ? 'name' : 'default';
  }
  $('#note').textContent = t(serviceMode
    ? serviceNotice
    : '本目录提供品类选型参考。具体型号、供货与定制条件另行确认。');
  if (serviceMode) {
    const source = element('a', '查看集团官网工程服务说明 ↗');
    source.href = 'https://cinagroup.com/zh/pricing/';
    $('#note').append(source);
  }
  render();
}

function addCategories(target, label, groups) {
  for (const category of ['', ...groups]) {
    const tab = element('button', category ? categoryLabel(category) : label);
    tab.value = category;
    tab.onclick = () => choose(category);
    target.append(tab);
  }
}
function buildCategories() {
  $('#primary').replaceChildren();
  $('#serviceCategories').replaceChildren();
  more.options.length = 1;
  addCategories($('#primary'), '全部产品', categories.slice(0, featured.length));
  addCategories($('#serviceCategories'), '全部服务', serviceGroups);
  for (const category of categories.slice(featured.length)) more.add(new Option(categoryLabel(category), category));
}
buildCategories();
window.addEventListener('catalog-language', () => {
  buildCategories();
  if (detailKey === null) return switchMode(true);
  setSearchLabel();
  const section = $('#product');
  const values = Array.from(section.querySelectorAll('input'), input => input.value);
  const thumbs = Array.from(section.querySelectorAll('.thumbs button'));
  const selected = thumbs.findIndex(button => button.getAttribute('aria-pressed') === 'true');
  section.replaceChildren();
  document.querySelector('link[rel=canonical]')?.remove();
  showGuide((serviceMode ? serviceGuides : products).find(item => item.slug === detailKey));
  section.querySelectorAll('input').forEach((input, i) => { input.value = values[i] ?? ''; });
  section.querySelectorAll('.thumbs button')[selected]?.click();
  highlightSection();
});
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
if (detailKey !== null) {
  setSearchLabel();
  showGuide((serviceMode ? serviceGuides : products).find(item => item.slug === detailKey));
  highlightSection();
} else {
  query.addEventListener('input', render);
  window.addEventListener('hashchange', () => switchMode());
  switchMode();
}

function showGuide(item) {
  const section = $('#product');
  section.hidden = false;
  $('.hero').hidden = true;
  $('#categories').parentElement.hidden = true;
  for (const link of document.querySelectorAll('nav a[href^="#"]')) link.href = home + link.hash;
  const back = element('a', item && ncl.classes[item.category], 'back');
  if (item) back.href = serviceMode ? '?group=' + encodeURIComponent(item.category) + '#services'
    : '?category=' + encodeURIComponent(item.category);
  const title = element('h1', item?.name || (serviceMode ? '未找到该服务' : '未找到该产品'));
  title.id = 'productTitle';
  document.title = title.textContent + ' · ' + t(serviceMode ? '海内服务项目' : '海内产品目录') + ' | CinaShop';
  const crumbs = element('div', '', 'breadcrumbs');
  const all = element('a', serviceMode ? '服务项目' : '全部产品');
  all.href = serviceMode ? home + '#services' : '?all=1';
  crumbs.append(all);
  if (item) crumbs.append('　/　', back, '　/　', t(item.name));
  section.append(crumbs);
  if (!item) {
    section.append(title);
    return;
  }
  $('meta[name=description]').content = t(item.usage) + ' ' + item.selection.map(text => t(text)).join(' · ');
  const canonical = element('link');
  canonical.rel = 'canonical';
  canonical.href = 'https://shop.cinaseek.si/hainei/' + detailLink(item);
  document.head.append(canonical);

  const overview = element('div', '', 'overview');
  const gallery = element('div', '', 'gallery');
  const large = element('button', '', 'large hainei-media');
  large.setAttribute('aria-label', t('查看大图'));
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
    scene.alt = t(item.name) + ' ' + t('系列');
    photos.push(scene);
  }
  if (item.slug === 'towels') photos.push($('#example .pack img').cloneNode(true));
  const thumbs = element('div', '', 'thumbs');
  photos.forEach((image, index) => {
    const thumb = element('button', '', 'hainei-media');
    thumb.append(image.cloneNode(true));
    thumb.setAttribute('aria-label', t('查看图片') + ' ' + (index + 1));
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
  if (item.basicNumbers.length) info.append(element('p', numberLabel(item), 'nclCode'));
  const notice = item.referenceOnly ? '仅供分类查阅，不提供销售、报价或定制。'
    : serviceMode ? serviceNotice : '供货与报价　请咨询客服确认型号及定制条件';
  info.append(title, element('p', item.usage, 'summary'), element('p', notice, 'quote'));
  overview.append(gallery, info);
  section.append(overview);
  const guide = element('div', '', 'guide');
  const list = element('ul');
  for (const tip of item.selection) list.append(element('li', tip));
  guide.append(element('h2', item.referenceOnly ? '分类说明' : serviceMode ? '咨询要点' : '选型要点'), list);
  if (item.slug === 'towels') {
    const sample = element('button', '查看运动毛巾示例 ↗', 'sampleLink');
    sample.onclick = () => $('#example').showModal();
    guide.append(sample);
  }
  if (!item.referenceOnly) info.append(specificationForm(item, canonical.href));
  const others = (serviceMode ? serviceGuides : products).filter(p => p.category === item.category && p !== item);
  const rail = element('aside');
  rail.append(element('h2', '看了又看'));
  for (const other of others.slice(0, 3)) {
    const link = element('a');
    link.href = detailLink(other);
    link.append(guidePicture(other), t(other.name));
    rail.append(link);
  }
  if (others.length) overview.append(rail);
  const related = element('div', '', 'related');
  related.append(...others.map(guideCard));
  section.append(guide);
  if (others.length) section.append(element('h2', serviceMode ? '同类服务' : '同类产品'), related);
  if (!item.referenceOnly) section.append(element('p', serviceMode ? '服务项目仅供咨询，实际受理条件请与客服确认。' : '具体型号、供货与定制条件另行确认。', 'disclaimer'));
}

function specificationForm(item, url) {
  const form = element('div', '', 'specs');
  const checklist = serviceMode ? '需求清单' : '规格清单';
  form.append(element('h2', checklist));
  const fields = item.specFields.map(text => {
    const label = element('label', text);
    const input = element('input');
    input.placeholder = t('填写需求（选填）');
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
  fallback.setAttribute('aria-label', t('手动复制') + ' ' + t(checklist));
  const consult = element('a', '咨询客服');
  consult.href = customerService;
  consult.target = '_blank';
  consult.rel = 'noopener';
  form.append(copy, consult, feedback, fallback);
  form.oninput = () => {
    feedback.textContent = t('仅供整理需求，内容不会自动发送。');
    fallback.hidden = true;
  };
  copy.onclick = async () => {
    const lines = fields.map((input, i) => t(item.specFields[i]) + '　' + (input.value.trim() || t('待确认')));
    if (item.basicNumbers.length) lines.unshift(numberLabel(item));
    const content = [t('海内') + ' · ' + t(item.name), t(item.usage), ...lines, url].join('\n');
    try {
      await navigator.clipboard.writeText(content);
      feedback.textContent = t(serviceMode ? '已复制需求和服务链接。' : '已复制规格和产品链接。');
      fallback.hidden = true;
    } catch {
      feedback.textContent = t('请手动复制以下清单。');
      fallback.value = content;
      fallback.hidden = false;
      fallback.select();
    }
  };
  return form;
}
