import { watchEffect } from "vue";
import { preferences, translate } from "./presentation";
import ShopPreferences from "../../common/presentation/Picker.vue";
import "../../common/presentation/web.css";
import { createApp } from "vue";
import { createPinia } from "pinia";
import ElementPlus from "element-plus";
import "element-plus/dist/index.css";
import "element-plus/theme-chalk/dark/css-vars.css";
import * as ElementPlusIconsVue from "@element-plus/icons-vue";
import App from "./App.vue";
import router from "./router";
import { apiPublicBranding, applyFavicon } from "@/api/publicBranding";
import { loadStatisticsScript } from '../../common/statisticsScript';
import { useAuthStore } from '@/stores/auth';
import request from '@/utils/request';
import { installBrowserLog } from '@/utils/browserLog';

const app = createApp(App);

// 注册所有 Element Plus 图标
for (const [key, component] of Object.entries(ElementPlusIconsVue)) {
  app.component(key, component);
}

app.use(createPinia());
installBrowserLog(app, router, useAuthStore(), request);
app.use(router);
app.use(ElementPlus);
app.component("ShopPreferences", ShopPreferences);
const stop = preferences.listen();
const stopTitle = watchEffect(() => {
  const title = router.currentRoute.value.meta.title;
  document.title = (title ? translate(String(title)) + " - " : "") + translate("CinaShop 管理后台");
});
if (import.meta.hot) import.meta.hot.dispose(() => { stop(); stopTitle(); });
app.mount("#app");
loadStatisticsScript('/adminapi');

void apiPublicBranding()
  .then((branding) => applyFavicon(branding.ico_path))
  .catch(() => undefined);
