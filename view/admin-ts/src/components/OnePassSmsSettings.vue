<template>
  <details v-if="allowed" class="sms-settings">
    <summary>开通短信服务与修改签名</summary>
    <form @submit.prevent="submit">
      <fieldset :disabled="busy">
        <label>操作
          <select v-model="action">
            <option v-if="canOpen" value="open">开通短信服务</option>
            <option v-if="canSign" value="sign">修改短信签名</option>
          </select>
        </label>
        <label>短信签名<input v-model="sign" maxlength="32" required placeholder="填写企业或品牌名称，不含签名括号" /></label>
        <label><input type="checkbox" v-model="checking" /> 只核对先前的申请</label>
        <label v-if="checking">原请求编号<input v-model="requestId" required maxlength="36" autocomplete="off" /></label>
        <template v-else>
          <template v-if="action === 'sign'">
            <label>短信账号手机号<input v-model="phone" required inputmode="tel" maxlength="11" autocomplete="off" /></label>
            <label>一号通验证码<input v-model="code" type="password" required inputmode="numeric" maxlength="8" autocomplete="one-time-code" /></label>
          </template>
          <label><input v-model="confirmed" type="checkbox" /> 确认为平台账号{{ action === 'open' ? '开通短信服务' : '提交签名变更' }}</label>
        </template>
      </fieldset>
      <p role="status">{{ message }}</p>
      <el-button native-type="submit" type="primary" :loading="busy" :disabled="!valid">
        {{ checking ? '核对状态' : action === 'open' ? '提交开通' : '提交改签' }}
      </el-button>
    </form>
  </details>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { changeSmsSettings, type SmsAction } from '@/api/onePassSmsSettings';
import { useAuthStore } from '@/stores/auth';
import { getToken } from '@/utils/auth';

const auth = useAuthStore();
const can = (grant: string) => !!auth.userInfo && !!auth.token && getToken() === auth.token &&
  (auth.userInfo.level === 0 || [grant, 'notification.manage', 'sms_account.view'].every(key => auth.uniqueAuth.includes(key)));
const canOpen = computed(() => can('serve_sms_open.manage'));
const canSign = computed(() => can('serve_sms_sign.manage'));
const allowed = computed(() => canOpen.value || canSign.value);
const action = ref<SmsAction>(canOpen.value ? 'open' : 'sign');
const checking = ref(false), busy = ref(false), confirmed = ref(false);
const sign = ref(''), phone = ref(''), code = ref(''), requestId = ref(''), message = ref('');
const valid = computed(() => (action.value === 'open' ? canOpen.value : canSign.value) &&
  sign.value === sign.value.trim() && /^[\p{L}\p{N} ()（）·_-]{2,32}$/u.test(sign.value) &&
  /\p{L}/u.test(sign.value) && !/1[3-9]\d{9}/u.test(sign.value) &&
  (checking.value ? /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(requestId.value)
    : confirmed.value && (action.value === 'open' || (/^1[3-9]\d{9}$/u.test(phone.value) && /^\d{4,8}$/u.test(code.value)))));
let current: AbortController | undefined;
function reset() {
  current?.abort();
  current = undefined;
  busy.value = checking.value = confirmed.value = false;
  message.value = requestId.value = sign.value = phone.value = code.value = '';
}
watch(action, reset, { flush: 'sync' });
watch([canOpen, canSign, () => auth.token, () => auth.userInfo?.id], () => {
  reset();
  action.value = canOpen.value ? 'open' : 'sign';
}, { flush: 'sync' });
watch(checking, () => {
  confirmed.value = false;
  phone.value = code.value = requestId.value = message.value = '';
}, { flush: 'sync' });
watch([sign, phone, code, requestId], () => {
  confirmed.value = false;
  message.value = '';
}, { flush: 'sync' });
onBeforeUnmount(reset);

async function submit() {
  if (!valid.value || busy.value || auth.token !== getToken()) return;
  const check = checking.value, id = check ? requestId.value : crypto.randomUUID();
  const proof = !check && action.value === 'sign' ? { phone: phone.value, code: code.value } : undefined;
  const request = new AbortController();
  current = request;
  busy.value = true;
  confirmed.value = false;
  phone.value = code.value = '';
  message.value = '正在核对短信账号…';
  try {
    const status = await changeSmsSettings(action.value, sign.value, id, check, proof, request.signal);
    if (current !== request) return;
    checking.value = true;
    requestId.value = id;
    message.value = status === 1 ? '短信服务正常，签名已审核通过。' : '短信服务正常，签名仍在审核中。';
  } catch {
    if (current !== request) return;
    checking.value = true;
    requestId.value = id;
    message.value = '没有确认变更结果，请核对原编号和签名。核对状态不会重复提交。';
  } finally {
    if (current === request) { current = undefined; busy.value = false; }
  }
}
</script>

<style scoped>
.sms-settings { margin:16px 0; }
summary { cursor:pointer; font-weight:600; }
fieldset { border:0; padding:16px 0 0; display:grid; gap:12px; max-width:540px; }
input:not([type="checkbox"]), select {
  display:block; box-sizing:border-box; width:100%; margin-top:5px; padding:8px; font:inherit;
  color:inherit; background:var(--el-bg-color); border:1px solid var(--el-border-color); border-radius:4px;
}
</style>
