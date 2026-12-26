import { reactive, watch } from 'vue';
import {
  browserPreferences, isDark, languageKey, languageOf, modeKey, modeOf, translator,
  type Language, type Mode, type Settings, type Messages,
} from '../../common/presentation/preferences';

function nativePreferences() {
  function read(key: string) {
    try { return uni.getStorageSync(key); } catch { return null; }
  }
  const state = reactive<Settings>({
    language: languageOf(read(languageKey)), mode: modeOf(read(modeKey)), systemDark: false,
  });
  function set(language: Language, mode: Mode) {
    state.language = languageOf(language);
    state.mode = modeOf(mode);
    try {
      uni.setStorageSync(languageKey, state.language);
      uni.setStorageSync(modeKey, state.mode);
    } catch { /* Keep the selection for this session. */ }
  }
  function listen() {
    refreshSystemTheme();
    const platform = uni as typeof uni & { onThemeChange?: (fn: (event: {theme: string}) => void) => void };
    platform.onThemeChange?.(({ theme }) => { state.systemDark = theme === 'dark'; });
  }
  return { state, set, listen };
}

function createPreferences() {
  // #ifdef H5
  if (typeof window !== 'undefined') return browserPreferences(reactive);
  // #endif
  return nativePreferences();
}

export const preferences = createPreferences();
const { state } = preferences;
export let translate = translator(state);

export function refreshSystemTheme() {
  // #ifndef H5
  const info = uni.getSystemInfoSync?.() as { osTheme?: string; theme?: string } | undefined;
  state.systemDark = (info?.osTheme ?? info?.theme) === 'dark';
  // #endif
}

// Keep page titles and tab order aligned with the native manifest.
type Manifest = typeof import('./pages.json');
const titles = new Map<string, string>();
let tabBar: Manifest['tabBar'] | undefined;
// These pages set a context-specific title in onLoad / onShow.
const customTitles = new Set(['pages/user/legalContent', 'pages/user/distributionLedgers', 'pages/user/vipOpen']);
const visited = new WeakMap<object, Language>();
const customPages = new WeakSet<object>();
const ignoreUnavailable = () => { /* Some calls only work on an active tab. */ };
export function syncNavigation(updateTitle = true, customTitle = false) {
  const stack = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
  const page = stack[stack.length - 1];
  const route = page?.route;
  if (!route) return;
  const title = titles.get(route);
  // Avoid resetting a loaded article or DIY title on subsequent visits.
  if (customTitle) customPages.add(page);
  const preserve = customPages.has(page);
  if (title && updateTitle && !customTitles.has(route) && !preserve && visited.get(page) !== state.language) {
    visited.set(page, state.language);
    uni.setNavigationBarTitle({ title: translate(title), fail: ignoreUnavailable });
  }
  if (route === 'pages/user/vipOpen') return;
  const dark = isDark(state);
  const backgroundColor = dark ? '#20262f' : '#ffffff';
  uni.setNavigationBarColor?.({ backgroundColor, frontColor: dark ? '#ffffff' : '#000000', fail: ignoreUnavailable });
  if (tabBar?.list.some(item => item.pagePath === route)) {
    uni.setTabBarStyle?.({
      backgroundColor, borderStyle: dark ? 'white' : 'black',
      color: dark ? '#edf0f4' : tabBar.color, fail: ignoreUnavailable,
    });
    tabBar.list.forEach(({ text }, index) =>
      uni.setTabBarItem?.({ index, text: translate(text), fail: ignoreUnavailable }));
  }
}

// Load the app-wide resources once at launch. Standalone page mounts can
// render the source language without importing the full app manifest.
export function startPreferences(manifest: Manifest, ...sources: Messages[]) {
  translate = translator(state, ...sources);
  for (const page of manifest.pages) titles.set(page.path, page.style.navigationBarTitleText);
  tabBar = manifest.tabBar;
  preferences.listen();
  // #ifdef H5
  watch(() => state.language, language => {
    const locale = { 'zh-CN': 'zh-Hans', 'zh-TW': 'zh-Hant', en: 'en' }[language];
    try { uni.setLocale?.(locale); } catch { /* Private browsing may block storage. */ }
  }, { immediate: true });
  // #endif
  watch(() => state.language, () => syncNavigation());
  watch(() => isDark(state), () => syncNavigation(false));
}
