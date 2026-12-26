export const languages = ['zh-CN', 'zh-TW', 'en'] as const;
export const modes = ['system', 'light', 'dark'] as const;
export type Language = typeof languages[number];
export type Mode = typeof modes[number];
export type Messages = Record<string, readonly string[]>;
export type Settings = { language: Language; mode: Mode; systemDark: boolean };
export const languageKey = 'cinashop.language';
export const modeKey = 'cinashop.appearance';

export function languageOf(value: unknown): Language {
  return value === 'en' || value === 'zh-TW' ? value : 'zh-CN';
}

export function modeOf(value: unknown): Mode {
  return value === 'dark' || value === 'light' ? value : 'system';
}

export function isDark(state: Settings): boolean {
  return state.mode === 'system' ? state.systemDark : state.mode === 'dark';
}

export const messageKey = (source: string) => source.trim().replace(/\s+/g, ' ');

export function translator(state: Settings, ...sources: Messages[]) {
  // Keep interpolation values opaque, even when a customer typed a message key.
  function translate<T>(source: T, ...args: unknown[]): T extends string ? string : T;
  function translate(source: unknown, ...args: unknown[]) {
    if (typeof source !== 'string') return source;
    let result = source;
    const language = state.language;
    if (language !== 'zh-CN') {
      const key = messageKey(source);
      for (const messages of sources) {
        if (!Object.prototype.hasOwnProperty.call(messages, key)) continue;
        const text = messages[key][language === 'en' ? 0 : 1];
        if (text) result = key === source ? text : source.replace(/\S[\s\S]*\S|\S/u, () => text);
        break;
      }
    }
    return args.length ? result.replace(/\{(\d+)\}/g, (slot, i) => i < args.length ? String(args[i]) : slot) : result;
  }
  return translate;
}

export function browserPreferences(reactive: (state: Settings) => Settings) {
  const media = typeof window !== 'undefined' ? window.matchMedia?.('(prefers-color-scheme: dark)') : undefined;
  function read(key: string) {
    try { return localStorage.getItem(key); } catch { return null; }
  }
  const state = reactive({
    language: languageOf(read(languageKey)), mode: modeOf(read(modeKey)), systemDark: !!media?.matches,
  });
  function apply() {
    const html = document.documentElement;
    const dark = isDark(state);
    html.lang = state.language;
    html.classList.toggle('dark', dark);
    html.dataset.theme = dark ? 'dark' : 'light';
    html.style.colorScheme = html.dataset.theme;
  }
  function set(language: Language, mode: Mode) {
    if (language !== state.language) {
      state.language = languageOf(language);
      try { localStorage.setItem(languageKey, state.language); } catch { /* session only */ }
    }
    if (mode !== state.mode) {
      state.mode = modeOf(mode);
      try { localStorage.setItem(modeKey, state.mode); } catch { /* session only */ }
    }
    apply();
  }
  function listen() {
    apply();
    const sync = () => {
      state.systemDark = !!media?.matches;
      apply();
    };
    const storage = (event: StorageEvent) => {
      if (event.key === null || event.key === languageKey) state.language = languageOf(read(languageKey));
      if (event.key === null || event.key === modeKey) state.mode = modeOf(read(modeKey));
      sync();
    };
    media?.addEventListener?.('change', sync);
    window.addEventListener('storage', storage);
    return () => {
      window.removeEventListener('storage', storage);
      media?.removeEventListener?.('change', sync);
    };
  }
  return { state, set, listen };
}

export const controls = {
  'zh-CN': { language: '语言', mode: '外观', system: '跟随系统', light: '浅色', dark: '深色' },
  'zh-TW': { language: '語言', mode: '外觀', system: '跟隨系統', light: '淺色', dark: '深色' },
  en: { language: 'Language', mode: 'Appearance', system: 'System', light: 'Light', dark: 'Dark' },
};
