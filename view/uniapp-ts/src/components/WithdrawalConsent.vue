<template>
  <view class="correction">
    <button v-if="!opened" size="mini" @tap="open">更正收款资料</button>
    <template v-else>
      <view class="title">更正申请 #{{ id }} 的收款资料</view>
      <view>仅限本人收款。原金额和提现方式不变，不会再次扣款。</view>
      <template v-if="enabled && !code">
        <input v-model="details.real_name" :disabled="busy" placeholder="本人姓名" maxlength="64" />
        <input v-model="details.extract_number" :disabled="busy" maxlength="64"
          :placeholder="bank ? '银行卡号' : channel === 'weixin' ? '微信号' : '支付宝账号'" />
        <template v-if="bank">
          <picker :range="banks" :disabled="busy" @change="chooseBank">
            <view class="picker">{{ details.bank_name || '请选择银行' }}</view>
          </picker>
          <input v-model="details.bank_address" :disabled="busy" placeholder="开户支行" maxlength="256" />
        </template>
        <template v-else>
          <button size="mini" :disabled="busy" @tap="upload">上传本人收款码</button>
          <image v-if="image" class="preview" :src="image" mode="aspectFit" />
        </template>
        <button :disabled="busy || !ready" @tap="issue">确认资料并生成更正码</button>
      </template>
      <template v-else-if="code">
        <view>请在 10 分钟内将更正码交给本商城提现审核人员。审核人员保存后才会生效，请勿公开此码。</view>
        <text selectable class="code">{{ code }}</text>
        <button size="mini" @tap="copy">复制更正码</button>
      </template>
      <view v-if="message" class="error">{{ message }}</view>
      <button size="mini" :disabled="busy" @tap="reset">关闭</button>
    </template>
  </view>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useAuthStore } from '@/stores/auth';
import { createWithdrawalApplicationRequests, withdrawalPreview, withdrawalRequestKey,
  type WithdrawalApplicationRequests } from '@/api/withdrawalApplication';

const props = defineProps<{ id: number; requestId: string; channel: string }>();
const auth = useAuthStore();
const empty = () => ({ real_name: '', extract_number: '', bank_name: '', bank_address: '', qrcode_url: '' });
const details = ref(empty()), banks = ref<string[]>([]), image = ref(''), message = ref(''), code = ref('');
const enabled = ref(false), opened = ref(false), busy = ref(false), bank = computed(() => props.channel === 'bank');
let scope: WithdrawalApplicationRequests | undefined, timer: ReturnType<typeof setTimeout> | undefined;
const ready = computed(() => enabled.value && details.value.real_name.trim() && details.value.extract_number.trim() &&
  (bank.value ? !!details.value.bank_address.trim() && banks.value.includes(details.value.bank_name) :
    !!details.value.qrcode_url && !!image.value));
function current() {
  try {
    return !!auth.token && auth.token === uni.getStorageSync('uni_token') && auth.uid > 0 &&
      Number(uni.getStorageSync('uni_uid')) === auth.uid && withdrawalRequestKey(props.requestId);
  } catch { return false; }
}
function reset() {
  clearTimeout(timer);
  scope?.abort();
  scope = undefined;
  enabled.value = opened.value = busy.value = false;
  details.value = empty();
  banks.value = [];
  code.value = image.value = message.value = '';
}
watch(() => [props.id, props.requestId, props.channel, auth.uid, auth.sessionVersion, auth.token], reset, { flush: 'sync' });
onBeforeUnmount(reset);
async function open() {
  if (!current() || busy.value || opened.value) return;
  opened.value = busy.value = true;
  const active = scope = createWithdrawalApplicationRequests(current);
  try {
    const config = await active.configuration();
    if (!active.active()) return;
    if (!config.channels.some(channel => channel === props.channel) ||
        (props.channel === 'weixin' && config.wechat_mode !== 'manual')) throw Error();
    banks.value = config.banks;
    enabled.value = true;
  } catch {
    if (active.active()) { message.value = '当前渠道暂不可更正，请联系商城核对。'; active.abort(); }
  } finally { if (active === scope) busy.value = false; }
}
function chooseBank(event: { detail: { value: number | string } }) {
  if (!busy.value) details.value.bank_name = banks.value[Number(event.detail.value)] ?? '';
}
async function upload() {
  const active = scope;
  if (!active?.active() || busy.value || bank.value) return;
  busy.value = true;
  message.value = image.value = details.value.qrcode_url = '';
  try {
    const path = await new Promise<string>((resolve, reject) => uni.chooseImage({
      count: 1, sizeType: ['compressed'], sourceType: ['album','camera'],
      success: result => {
        if (!Array.isArray(result.tempFiles) || result.tempFiles.length !== 1 || !Array.isArray(result.tempFilePaths) ||
            result.tempFilePaths.length !== 1 || !result.tempFilePaths[0] || !(result.tempFiles[0]!.size > 0 &&
            result.tempFiles[0]!.size <= 10 * 1024 * 1024)) return reject(Error());
        resolve(result.tempFilePaths[0]);
      }, fail: reject,
    }));
    if (!active.active()) return;
    const reference = await active.upload(path);
    if (!active.active()) return;
    const media = await active.media(reference);
    if (!active.active()) return;
    image.value = withdrawalPreview(reference, media.preview);
    if (!image.value) throw Error();
    details.value.qrcode_url = reference;
  } catch { if (active.active()) message.value = '请重新选择 10 MiB 内的本人收款码。'; }
  finally { if (active === scope) busy.value = false; }
}
async function issue() {
  const active = scope;
  if (!active?.active() || !ready.value || busy.value || code.value) return;
  busy.value = true;
  message.value = '';
  const draft = { ...details.value };
  try {
    const ok = await new Promise<boolean>(resolve => uni.showModal({ title: '确认更正本人收款资料',
      content: '申请 #' + props.id + '\n' + draft.real_name + '\n' + draft.extract_number +
        (bank.value ? '\n' + draft.bank_name + ' ' + draft.bank_address : '\n使用本次上传的收款码'),
      confirmText: '确认更正', success: res => resolve(res.confirm), fail: () => resolve(false) }));
    if (!ok || !active.active() || JSON.stringify(draft) !== JSON.stringify(details.value)) return;
    const response = await active.request<{ id: number; owner_uid: number; expires: number; confirmation: string }>(
      'extract/cash?view=withdrawal_correction','POST',
      { id: props.id, request_id: props.requestId, confirmed: true, details: draft }, true);
    if (!active.active()) return;
    if (response?.id !== props.id || response.owner_uid !== auth.uid || !Number.isInteger(response.expires) ||
        typeof response.confirmation !== 'string' || !/^[a-zA-Z0-9_-]{40,3500}$/u.test(response.confirmation)) throw Error();
    code.value = response.confirmation;
    details.value = empty();
    image.value = '';
    timer = setTimeout(reset, Math.min(600000, Math.max(0, response.expires * 1000 - Date.now())));
  } catch { if (active.active()) message.value = '未生成更正码，请重新核对资料及申请状态。'; }
  finally { if (active === scope) busy.value = false; }
}
function copy() {
  if (scope?.active() && code.value) uni.setClipboardData({ data: code.value });
}
</script>
<style scoped>
.correction { text-align: left; margin: 32rpx 0; font-size: 26rpx; line-height: 1.6; }
.title { font-size: 30rpx; font-weight: bold; }
input, .picker { border-bottom: 1px solid #ddd; padding: 18rpx 0; }
button { margin: 16rpx 12rpx 0 0; }
.preview { display: block; width: 260rpx; height: 260rpx; }
.code { display: block; word-break: break-all; max-height: 180rpx; overflow-y: auto; font-size: 22rpx; }
.error { color: #b34428; }
</style>
