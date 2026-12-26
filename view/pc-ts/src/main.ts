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
import { bindAuthStores } from "./stores/session";

const app = createApp(App);
const pinia = createPinia();
app.use(pinia);
const unbindAuthStores = bindAuthStores(pinia);
if (import.meta.hot) import.meta.hot.dispose(unbindAuthStores);
app.use(router);
app.use(ElementPlus);
app.component("ShopPreferences", ShopPreferences);
const stop = preferences.listen();
let fallbackTitle = document.title;
const stopTitle = watchEffect(() => {
  const title = translate("CinaShop - PC 商城");
  if (document.title === fallbackTitle) document.title = fallbackTitle = title;
});
if (import.meta.hot) import.meta.hot.dispose(() => { stop(); stopTitle(); });
app.mount("#app");
