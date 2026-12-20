<template>
  <details v-if="allowed">
    <summary>登录旧一号通平台账号</summary>
    <p>仅用于配置了旧版平台登录密钥的站点。登录会启用平台账号与用量查询，不修改短信、发货或支付设置。</p>
    <fieldset :disabled="busy">
      <label>平台账号 <input v-model="account" maxlength="64" autocomplete="off" /></label>
      <label><input type="checkbox" v-model="confirmed" />确认登录服务端预设账号</label>
      <button type="button" :disabled="!ready" @click="login">登录</button>
    </fieldset>
    <p role="status">{{ message }}</p>
  </details>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { getToken } from '@/utils/auth';
import { loginOnePass } from '@/api/legacyPlatformLogin';

const auth = useAuthStore(), route = useRoute();
const authorized = () => !!auth.token && auth.token===getToken() && !!auth.userInfo && (auth.userInfo.level===0 ||
  ['serve_login.manage','serve_account.view','sms_account.view','notification.manage','express.manage','waybill.manage']
    .every(key=>auth.uniqueAuth.includes(key)));
const allowed = computed(authorized);
const account = ref(''), message = ref(''), confirmed = ref(false), busy = ref(false);
const ready = computed(()=>!busy.value && confirmed.value && /^[a-zA-Z0-9_.@-]{5,64}$/u.test(account.value));
let active:AbortController|undefined;
function forget() {
  active?.abort();
  active=undefined;
  message.value='';
  busy.value=confirmed.value=false;
}
function reset() {
  forget();
  account.value='';
}
watch(account,forget,{flush:'sync'});
watch(()=>[auth.token,auth.userInfo,auth.uniqueAuth,route.fullPath],reset,{deep:true,flush:'sync'});
onBeforeUnmount(reset);
async function login() {
  if (!ready.value || !authorized()) return;
  const controller=active=new AbortController();
  busy.value=true;
  confirmed.value=false;
  message.value='正在核对平台账号…';
  try {
    await loginOnePass(account.value,crypto.randomUUID(),controller.signal);
    if (controller.signal.aborted || !authorized()) return;
    reset();
    message.value='已登录，可查询平台账号与用量。';
  } catch {
    if (!controller.signal.aborted) message.value='未确认登录，请核对平台账号、服务配置与权限。';
  } finally {
    if (active===controller) {active=undefined;busy.value=false;}
  }
}
</script>
<style scoped>
details { margin:12px 0; }
summary,button { cursor:pointer; }
fieldset { display:flex; align-items:center; flex-wrap:wrap; gap:12px; }
input,button { padding:6px; }
</style>
