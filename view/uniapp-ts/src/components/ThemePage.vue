<template>
  <view class="theme-page" :class="{ 'shop-dark': dark }" :style="theme.style"><slot /></view>
</template>
<script setup lang="ts">
import { computed, onMounted, watch } from 'vue';
import { onShow } from '@dcloudio/uni-app';
import { useThemeStore } from '@/stores/theme';
import { preferences, syncNavigation } from '@/presentation';
import { isDark } from '../../../common/presentation/preferences';
const props = defineProps<{ customTitle?: boolean }>();
const theme = useThemeStore();
const dark = computed(() => isDark(preferences.state));
function sync() {
  theme.syncPlatform();
  syncNavigation(true, props.customTitle);
}
watch(() => props.customTitle, custom => {
  if (custom) syncNavigation(false, true);
});
onMounted(sync);
onShow(sync);
</script>
<style scoped>
.theme-page { min-width:0; min-height:100%; width:100%; }
.shop-dark {
  --shop-ink:#edf0f4;
  --shop-muted:#b5bfcd;
  --shop-line:#39424d;
  --shop-link:#ff9588;
  --shop-soft:#14191f;
  --shop-surface:#20262f;
  --shop-tint:#303642;
  color:var(--shop-ink);
  background:var(--shop-soft);
  min-height:100vh;
}
</style>
