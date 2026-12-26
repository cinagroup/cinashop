// This catalog also opens directly from disk, without a module loader or Vue.
(() => {
  const language = document.getElementById('language');
  const appearance = document.getElementById('appearance');
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const root = document.documentElement;
  const labels = {
    'zh-CN': ['语言', '外观', '跟随系统', '浅色', '深色'],
    'zh-TW': ['語言', '外觀', '跟隨系統', '淺色', '深色'],
    en: ['Language', 'Appearance', 'System', 'Light', 'Dark'],
  };
  window.catalogText = (source, count) => {
    if (!source) return source;
    const key = source.trim().replace(/\s+/g, ' ');
    const row = root.lang === 'zh-CN' ? null : window.haineiMessages[key];
    const result = row?.[root.lang === 'en' ? 0 : 1] || source;
    return count === undefined ? result : result.replace('{0}', count);
  };

  // Capture only authored markup, before inserting catalog rows or customer input.
  const bindings = [];
  function bind(node) {
    if (node.nodeType === Node.TEXT_NODE && /\p{Script=Han}/u.test(node.data)) {
      const initial = node.data;
      bindings.push(() => { node.data = window.catalogText(initial); });
    }
    if (node.classList?.contains('catalog-preferences')) return;
    for (const attr of node.attributes || []) {
      if (!['aria-label', 'alt', 'title', 'placeholder'].includes(attr.name)) continue;
      const initial = attr.value;
      bindings.push(() => { attr.value = window.catalogText(initial); });
    }
    (node.content?.childNodes || node.childNodes).forEach(bind);
  }
  bind(document.body);

  function apply() {
    const dark = appearance.value === 'dark' || (appearance.value === 'system' && media.matches);
    root.classList.toggle('dark', dark);
    root.dataset.theme = root.style.colorScheme = dark ? 'dark' : 'light';
    if (root.lang === language.value && language.dataset.ready) return;
    root.lang = language.value;
    language.dataset.ready = 'true';
    const [locale, mode, ...options] = labels[root.lang];
    language.setAttribute('aria-label', locale);
    appearance.setAttribute('aria-label', mode);
    options.forEach((label, i) => { appearance.options[i].textContent = label; });
    bindings.forEach(update => update());
    window.dispatchEvent(new Event('catalog-language'));
  }
  const settings = [[language, 'cinashop.language'], [appearance, 'cinashop.appearance']];
  function restore() {
    for (const [select, key] of settings) {
      try { select.value = localStorage.getItem(key); } catch { /* Local files can disallow storage. */ }
      if (!select.value) select.selectedIndex = 0;
    }
    apply();
  }
  for (const [select, key] of settings) {
    select.onchange = () => {
      try { localStorage.setItem(key, select.value); } catch { /* session only */ }
      apply();
    };
  }
  media.addEventListener?.('change', apply);
  window.addEventListener('storage', event => {
    if (!event.key || settings.some(([, key]) => key === event.key)) restore();
  });
  restore();
})();
