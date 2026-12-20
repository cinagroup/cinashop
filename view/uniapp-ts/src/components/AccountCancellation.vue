<template>
  <view class="cancellation">
    <button v-if="!open" class="link" @tap="open = true">账号与隐私</button>
    <view v-else>
      <text class="title">永久注销当前账号</text>
      <text>注销后将清除手机号、昵称等个人资料，保留注销回执。所有设备都将退出登录，原账号无法恢复。仅限无资产、无业务记录且未关联其他身份的手机密码账号。</text>
      <template v-if="!review">
        <input :value="password" @input="readPassword" password :maxlength="128" :disabled="busy" placeholder="当前账号密码" />
        <button :disabled="busy || !password" @tap="prepare">验证密码并查看注销协议</button>
      </template>
      <template v-else>
        <text class="title">手机尾号 {{ review.tail }} · 注销协议</text>
        <text class="terms">{{ review.agreement }}</text>
        <checkbox-group @change="accept">
          <label><checkbox value="agree" :checked="accepted" :disabled="busy" />我已阅读协议并同意永久注销</label>
        </checkbox-group>
        <input :value="typed" @input="readConfirmation" :disabled="busy" placeholder="请输入“注销”确认" />
        <button class="danger" :disabled="busy || !accepted || typed !== '注销'" @tap="submit">
          {{ unknown ? '用原确认再次提交并核对结果' : '确认永久注销' }}
        </button>
      </template>
      <text v-if="error" role="alert" class="error">{{ error }}</text>
      <button :disabled="busy" @tap="reset">关闭</button>
    </view>
  </view>
</template>
<script setup lang="ts">
import { onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { reviewCancellation } from '@/api/accountCancellation';
import { useAuthStore } from '@/stores/auth';

const auth = useAuthStore();
const review = shallowRef<Awaited<ReturnType<typeof reviewCancellation>>>();
const password = ref(''), typed = ref(''), error = ref('');
const open = ref(false), busy = ref(false), accepted = ref(false), unknown = ref(false);
let generation = 0;
function reset() {
  generation++;
  open.value = busy.value = accepted.value = unknown.value = false;
  password.value = typed.value = error.value = '';
  review.value = undefined;
}
watch(() => auth.sessionVersion, reset, { flush: 'sync' });
onBeforeUnmount(reset);
type FieldInput = Event | { detail: { value: string } };
function inputValue(event: FieldInput) {
  if ('detail' in event && typeof event.detail?.value === 'string') return event.detail.value;
  return 'target' in event ? (event.target as HTMLInputElement | null)?.value ?? '' : '';
}
function readPassword(event: FieldInput) {
  if (open.value && !busy.value && !review.value) password.value = inputValue(event);
}
function readConfirmation(event: FieldInput) {
  if (open.value && !busy.value && review.value) typed.value = inputValue(event);
}
function accept(event: { detail: { value: string[] } }) {
  accepted.value = event.detail.value.includes('agree');
}
async function prepare() {
  if (!open.value || busy.value || review.value || !password.value) return;
  const id = generation;
  busy.value = true;
  error.value = '';
  const pending = reviewCancellation(password.value);
  password.value = '';
  try {
    const result = await pending;
    if (id === generation) review.value = result;
  } catch {
    if (id === generation) error.value = '无法验证。请核对密码、登录状态及账号是否符合注销条件。';
  } finally { if (id === generation) busy.value = false; }
}
async function submit() {
  if (!open.value || busy.value || !review.value || !accepted.value || typed.value !== '注销') return;
  if (!unknown.value && review.value.expires * 1000 <= Date.now()) {
    reset();
    open.value = true;
    error.value = '确认已过期，请重新验证密码。';
    return;
  }
  const id = generation;
  busy.value = true;
  error.value = '';
  try {
    await review.value.confirm(accepted.value, typed.value);
    uni.showToast({ title: '账号已注销', icon: 'none' });
  } catch {
    if (id === generation) {
      unknown.value = true;
      error.value = '未收到注销回执。再次提交可能完成注销。若仍无回执，请核对登录状态或联系客服。';
    }
  } finally { if (id === generation) busy.value = false; }
}
</script>
<style scoped>
.cancellation{margin:30rpx 0;background:#fff;padding:24rpx;border-radius:20rpx;font-size:28rpx;line-height:1.6}
.title,.terms,.error{display:block;margin-bottom:20rpx;overflow-wrap:anywhere;white-space:pre-wrap}
.title{font-size:32rpx;font-weight:600}
input{margin:24rpx 0;padding:18rpx;background:#f5f5f5;border-radius:10rpx}
button{font-size:28rpx;margin-top:14rpx}
.link,.error{color:#a72823}
.link{background:#fff;margin:0}
.danger:not([disabled]){background:#a72823;color:#fff}
</style>
