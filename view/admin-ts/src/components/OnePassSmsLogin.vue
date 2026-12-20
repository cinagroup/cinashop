<template>
  <section v-if="allowed" class="sms-login" aria-label="一号通短信账号">
    <div>
      <strong>一号通短信账号</strong>
      <p role="status">{{ loading ? "正在验证账号…" : message }}</p>
    </div>
    <el-button :loading="loading" @click="check">验证登录状态</el-button>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { smsLoginStatus } from "@/api/onePassSms";
import { useAuthStore } from "@/stores/auth";
import { getToken } from "@/utils/auth";

const auth = useAuthStore();
const allowed = computed(() => !!auth.token && auth.token === getToken() && !!auth.userInfo &&
  (auth.userInfo.level === 0 || (auth.uniqueAuth.includes("sms_login.view") &&
    (auth.uniqueAuth.includes("notification.view") || auth.uniqueAuth.includes("notification.manage")))));
const initial = "仅验证平台账号连接，不发送短信。";
const loading = ref(false);
const message = ref(initial);
let active: AbortController | undefined;

function clear() {
  active?.abort();
  active = undefined;
  loading.value = false;
  message.value = initial;
}
watch([allowed, () => auth.token], clear, { flush: "sync" });
onBeforeUnmount(clear);

async function check() {
  if (loading.value || !allowed.value || auth.token !== getToken()) return;
  const request = new AbortController();
  active = request;
  loading.value = true;
  try {
    const connected = await smsLoginStatus(request.signal);
    if (!request.signal.aborted) message.value = connected
      ? "账号验证成功。短信发送还需有效的签名、模板和余量。"
      : "未配置一号通短信账号或已退出登录。";
  } catch {
    if (!request.signal.aborted) message.value = "无法确认登录状态，请稍后重试。";
  } finally {
    if (active === request) {
      active = undefined;
      loading.value = false;
    }
  }
}
</script>

<style scoped>
.sms-login { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:12px; margin:16px 0; }
.sms-login p { margin:6px 0 0; font-size:13px; color:var(--el-text-color-secondary); }
</style>
