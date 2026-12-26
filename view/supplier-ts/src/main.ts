import { watchEffect } from "vue";
import { preferences, translate } from "./presentation";
import ShopPreferences from "../../common/presentation/Picker.vue";
import "../../common/presentation/web.css";
import { createApp } from "vue";
import { createPinia } from "pinia";
import ElementPlus from "element-plus";
import "element-plus/dist/index.css";
import "element-plus/theme-chalk/dark/css-vars.css";
import App from "./App.vue";
import router from "./router";
import "./styles.css";
import { loadStatisticsScript } from '../../common/statisticsScript';

const app = createApp(App);
app.use(createPinia()).use(router).use(ElementPlus);
app.component("ShopPreferences", ShopPreferences);
const stop = preferences.listen();
const stopTitle = watchEffect(() => {
  document.title = translate("CinaShop 供应商中心");
});
if (import.meta.hot) import.meta.hot.dispose(() => { stop(); stopTitle(); });
app.mount("#app");
loadStatisticsScript(import.meta.env.VITE_API_BASE_URL ?? '/supplierapi');
