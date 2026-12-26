import { watchEffect } from "vue";
import { preferences, translate } from "./presentation";
import ShopPreferences from "../../common/presentation/Picker.vue";
import "../../common/presentation/web.css";
import { createPinia } from "pinia";
import { createApp } from "vue";
import App from "@/App.vue";
import router from "@/router";
import "@/styles/main.css";

const app = createApp(App);
app.use(createPinia()).use(router);
app.component("ShopPreferences", ShopPreferences);
const stop = preferences.listen();
const stopTitle = watchEffect(() => {
  const path = router.currentRoute.value.path;
  const name = path === "/login" || path === "/service-login" ? "登录" : path === "/messages" ? "系统提醒" : "会话";
  document.title = translate(name) + " - " + translate("CinaShop 客服");
});
if (import.meta.hot) import.meta.hot.dispose(() => { stop(); stopTitle(); });
app.mount("#app");
