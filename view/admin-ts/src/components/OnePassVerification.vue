<template>
  <details v-if="channels.length">
    <summary>一号通账号验证码</summary>
    <p>只可向已配置的手机号发送。两种用途共用发送间隔。平台验证码可在这里校验，短信账号验证码请在对应业务中使用。</p>
    <fieldset :disabled="busy">
      <label>用途
        <select v-model="channel">
          <option v-for="key in channels" :key="key" :value="key">{{ key === 'serve' ? '一号通平台' : '短信账号' }}</option>
        </select>
      </label>
      <label>手机号 <input v-model="phone" type="tel" inputmode="numeric" maxlength="11" autocomplete="off" /></label>
      <button type="button" :disabled="!validPhone || cooldown > 0" @click="submit(false)">
        {{ cooldown ? cooldown + ' 秒后可重发' : '确认发送验证码' }}
      </button>
      <template v-if="canCheck && challenge">
        <label>平台验证码 <input v-model="code" type="password" inputmode="numeric" maxlength="8" autocomplete="one-time-code" /></label>
        <button type="button" :disabled="!validCode" @click="submit(true)">校验验证码</button>
      </template>
    </fieldset>
    <p role="status">{{ message }}</p>
  </details>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { getToken } from '@/utils/auth';
import { onePassCode, type Channel } from '@/api/onePassVerification';

const auth = useAuthStore(), route = useRoute();
const allowed = (kind: Channel, check = false) => !!auth.userInfo && !!auth.token && auth.token === getToken() &&
  (auth.userInfo.level === 0 || ['notification.manage','sms_account.view',kind + '_captcha.manage',
    ...(check ? ['serve_code_check.manage'] : [])].every(key => auth.uniqueAuth.includes(key)));
const channels = computed(() => (['serve','sms'] as const).filter(key => allowed(key)));
const channel = ref<Channel>(channels.value[0] ?? 'serve');
const phone = ref(''), code = ref(''), challenge = ref(''), message = ref('');
const busy = ref(false), cooldown = ref(0);
const validPhone = computed(() => /^1[3-9]\d{9}$/u.test(phone.value));
const validCode = computed(() => /^\d{4,8}$/u.test(code.value));
const canCheck = computed(() => channel.value === 'serve' && allowed('serve',true));
let active: AbortController | undefined, timer: ReturnType<typeof setInterval> | undefined;

function forget() {
  active?.abort();
  active = undefined;
  busy.value = false;
  code.value = challenge.value = message.value = '';
}
function reset() {
  forget();
  clearInterval(timer);
  cooldown.value = 0;
  phone.value = '';
  channel.value = channels.value[0] ?? 'serve';
}
watch([channel,phone],forget,{flush:'sync'});
watch(() => [auth.token,auth.userInfo,auth.uniqueAuth,route.fullPath],reset,{deep:true,flush:'sync'});
onBeforeUnmount(reset);

function startCooldown() {
  const until = Date.now() + 60000;
  cooldown.value = 60;
  clearInterval(timer);
  timer = setInterval(() => {
    cooldown.value = Math.max(0, Math.ceil((until-Date.now())/1000));
    if (!cooldown.value) clearInterval(timer);
  },1000);
}
async function submit(check: boolean) {
  const kind = channel.value;
  if (busy.value || !channels.value.includes(kind) || !allowed(kind,check) || !validPhone.value ||
    (check ? !canCheck.value || !challenge.value || !validCode.value : cooldown.value)) return;
  const action = check ? { kind:'check' as const, challenge:challenge.value, code:code.value } : { kind };
  const id = crypto.randomUUID(), request = active = new AbortController();
  code.value = '';
  busy.value = true;
  if (!check) {
    challenge.value = '';
    startCooldown();
  }
  message.value = check ? '正在校验…' : '正在发送…';
  try {
    await onePassCode(phone.value,action,id,request.signal);
    if (request.signal.aborted) return;
    if (check) {
      phone.value = '';
      message.value = '平台验证码校验成功。';
    } else {
      if (canCheck.value) challenge.value = id;
      message.value = challenge.value ? '已发送，请在五分钟内校验。' : '已提交发送。';
    }
  } catch {
    if (!request.signal.aborted) message.value = check ? '校验未通过，请核对验证码及有效期。' : '未确认发送结果，请核对手机号并稍后再试。';
  } finally {
    if (active === request) { active = undefined; busy.value = false; }
  }
}
</script>
<style scoped>
details { margin:12px 0; }
summary,button { cursor:pointer; }
fieldset { display:flex; flex-wrap:wrap; gap:12px; align-items:center; padding:12px; }
input,select,button { padding:6px; }
</style>
