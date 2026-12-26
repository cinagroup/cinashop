<template>
  <view class="choices">
    <!-- #ifdef H5 -->
    <select class="choice" :aria-label="labels.language" :value="state.language"
      @change="selectLanguage">
      <option v-for="(language, i) in languages" :key="language" :value="language">{{ names[i] }}</option>
    </select>
    <select class="choice" :aria-label="labels.mode" :value="state.mode"
      @change="selectMode">
      <option v-for="mode in modes" :key="mode" :value="mode">{{ labels[mode] }}</option>
    </select>
    <!-- #endif -->
    <!-- #ifndef H5 -->
    <picker :range="names" :value="languages.indexOf(state.language)" :aria-label="labels.language" @change="changeLanguage">
      <view class="choice">{{ names[languages.indexOf(state.language)] }} ▾</view>
    </picker>
    <picker :range="appearances" :value="modes.indexOf(state.mode)" :aria-label="labels.mode" @change="changeMode">
      <view class="choice">{{ labels[state.mode] }} ▾</view>
    </picker>
    <!-- #endif -->
  </view>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { controls, languages, modes, languageOf, modeOf } from '../../../common/presentation/preferences';
import { preferences } from '@/presentation';
const { state, set } = preferences;
const names = ['简体中文', '繁體中文', 'English'];
const labels = computed(() => controls[state.language]);
const appearances = computed(() => modes.map(mode => labels.value[mode]));
// #ifdef H5
function selectLanguage(event: Event) { set(languageOf((event.target as HTMLSelectElement).value), state.mode); }
function selectMode(event: Event) { set(state.language, modeOf((event.target as HTMLSelectElement).value)); }
// #endif
type Selection = { detail: { value: number | string } };
function changeLanguage(event: Selection) { set(languages[Number(event.detail.value)], state.mode); }
function changeMode(event: Selection) { set(state.language, modes[Number(event.detail.value)]); }
</script>

<style scoped>
.choices { display:flex; align-items:center; justify-content:flex-end; gap:18rpx; padding:0 20rpx; background:var(--shop-surface,#fff); color:var(--shop-ink,#384454); }
.choice { display:flex; align-items:center; min-height:72rpx; padding:0 12rpx; font-size:26rpx; border:0; background:inherit; color:inherit; }
</style>
