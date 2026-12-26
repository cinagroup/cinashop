<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { apiRequest } from '@/api/client';
import type { LoginResult } from '@/types/kefu';
import { useAuthStore } from '@/stores/auth';
import { captureKefuSession, isCurrentKefuSession } from '@/services/session';

const route = useRoute(), router = useRouter(), auth = useAuthStore();
const session = captureKefuSession(), stop = new AbortController();
const match = /^#(([1-9]\d{0,9})\.([1-9]\d{9})\.[a-f0-9]{64})$/u.exec(route.hash);
const target = match?.[1], id = Number(match?.[2]), expires = Number(match?.[3]);
const account = ref(''), password = ref(''), pending = ref(false), error = ref('');
function eligible() {
  return !!target && id <= 2147483647 && !Object.keys(route.query).length && route.hash === '#'+target
    && expires > Date.now()/1000 && !stop.signal.aborted && !session.token && isCurrentKefuSession(session);
}
const ready = ref(eligible());
async function submit() {
  if (pending.value) return;
  if (!eligible()) { ready.value = false; password.value = ''; return; }
  pending.value = true;
  error.value = '';
  try {
    const data = await apiRequest<LoginResult>('/kefuapi/login', {
      method:'POST', signal:stop.signal, cache:'no-store', referrerPolicy:'no-referrer',
      body: JSON.stringify({ account:account.value, password:password.value, service_target:target }),
    });
    if (!eligible() || data?.kefuInfo?.id !== id || !data.token || !(data.exp_time > Date.now()/1000)) {
      ready.value = false;
      return;
    }
    auth.applyLogin(data);
    await router.replace('/workbench');
  } catch {
    ready.value = eligible();
    error.value = '无法登录，请核对客服账号和密码，或从管理端重新打开入口。';
  } finally {
    pending.value = false;
    password.value = '';
  }
}
onBeforeUnmount(()=>{stop.abort();password.value='';});
</script>

<template>
  <main class="login-panel">
    <section class="login-card">
          <ShopPreferences />
      <h1>平台客服登录</h1>
      <p v-if="session.token" role="alert">当前窗口已有客服会话，请在工作台退出后重新打开入口。</p>
      <p v-else-if="!ready" role="alert">登录入口无效或已过期，请从管理端重新选择客服。</p>
      <form v-else @submit.prevent="submit">
        <p>请使用客服 #{{ id }} 的账号登录独立工作台。</p>
        <label>客服账号<input v-model="account" autocomplete="username" required maxlength="64" :disabled="pending"></label>
        <label>密码<input v-model="password" autocomplete="current-password" type="password" required maxlength="128" :disabled="pending"></label>
        <p v-if="error" role="alert">{{ error }}</p>
        <button type="submit" :disabled="pending">{{ pending ? '正在验证…' : '登录工作台' }}</button>
      </form>
    </section>
  </main>
</template>

<style scoped>
.login-panel { display: grid; place-items: center; min-height: 100dvh; padding: 1rem; }
.login-card { background: white; width: min(100%, 26rem); padding: 2rem; border-radius: 1rem; }
h1 { font-size: 1.5rem; }
form, label { display: grid; gap: .75rem; }
input, button { padding: .8rem; border-radius: .5rem; border: 1px solid var(--line); }
button { background: var(--accent-dark); color: white; }
[role=alert] { color: var(--accent-dark); }
</style>
