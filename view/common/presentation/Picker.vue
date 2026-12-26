<template>
  <span class="shop-preferences" :class="{ compact }">
    <span class="choice" :title="controls[state.language].language">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/></svg>
      <select :aria-label="controls[state.language].language" :value="state.language"
        @change="set(languageOf(($event.target as HTMLSelectElement).value), state.mode)">
        <option lang="zh-CN" value="zh-CN">简体中文</option>
        <option lang="zh-TW" value="zh-TW">繁體中文</option>
        <option lang="en" value="en">English</option>
      </select>
    </span>
    <span class="choice" :title="controls[state.language][state.mode]">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path v-if="state.mode === 'dark'" d="M20.8 14A9 9 0 0 1 10 3.2 9 9 0 1 0 20.8 14Z"/>
        <g v-else-if="state.mode === 'light'"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></g>
        <g v-else><rect x="2" y="4" width="20" height="14" rx="2"/><path d="M8 21h8m-4-3v3"/></g>
      </svg>
      <select :aria-label="controls[state.language].mode" :value="state.mode"
        @change="set(state.language, modeOf(($event.target as HTMLSelectElement).value))">
        <option v-for="mode in modes" :key="mode" :value="mode">{{ controls[state.language][mode] }}</option>
      </select>
    </span>
  </span>
</template>

<script setup lang="ts">
import { preferences } from '@/presentation';
import { controls, languageOf, modeOf, modes } from './preferences';
defineProps<{ compact?: boolean }>();
const { state, set } = preferences;
</script>

<style scoped>
.shop-preferences, .choice { display:inline-flex; align-items:center; flex:none; gap:4px; }
.shop-preferences { font: 13px/1.2 system-ui,sans-serif; gap:12px; color:inherit; }
.choice { position:relative; min-height:32px; border-radius:4px; }
.choice:focus-within { outline:2px solid currentColor; outline-offset:2px; }
.choice:hover { background-color:color-mix(in srgb,currentColor 9%,transparent); }
.choice svg { width:17px; height:17px; fill:none; stroke:currentColor; stroke-width:1.65; stroke-linecap:round; stroke-linejoin:round; }
.choice select { color:inherit; background:transparent; border:none; outline:none; padding:0; height:32px; cursor:pointer; font:inherit; }
.choice option { color:CanvasText; background:Canvas; }
.shop-preferences.compact { gap:2px; }
.compact .choice { width:32px; justify-content:center; }
.compact select { position:absolute; inset:0; width:100%; opacity:0; }
@media(max-width:760px) {
  .shop-header .shop-preferences {gap:2px}
  .shop-header .choice {width:30px; justify-content:center}
  .shop-header select {position:absolute; inset:0; width:100%; opacity:0}
}
</style>
