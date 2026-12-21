<template>
  <template v-if="allowed">
    <el-button size="small" @click="open">更正收款资料</el-button>
    <el-dialog v-model="visible" title="更正待审核提现的收款资料" width="min(520px, 94vw)" append-to-body
      :close-on-click-modal="false" @close="close">
      <template v-if="form">
        <p>申请 #{{ form.id }} · 净额 ¥{{ form.net }} · {{ channel }}</p>
        <div v-for="(item, index) in [form.current, proposal?.proposed]" :key="index">
          <section v-if="item">
            <strong>{{ index ? '申请人确认的新资料' : '当前资料' }}</strong>
            <p>{{ item.real_name }} · {{ item.extract_number }}</p>
            <p v-if="form.extract_type === 'bank'">{{ item.bank_name }} · {{ item.bank_address }}</p>
            <p v-else-if="index">收款码已核验归属，保存后请在提现明细中核对图片。</p>
          </section>
        </div>
        <label>申请人提供的更正确认码
          <el-input v-model="code" type="textarea" :disabled="busy" maxlength="3500" autocomplete="off"
            placeholder="请申请人在提现回执页生成确认码" />
        </label>
        <el-checkbox v-if="proposal" v-model="confirmed" :disabled="busy">已核对新资料，本次只更正收款信息</el-checkbox>
      </template>
      <p role="status">{{ message }}</p>
      <template #footer>
        <el-button @click="close">关闭</el-button>
        <el-button v-if="form && !proposal" :disabled="!code || busy" @click="review">核对更正</el-button>
        <el-button v-if="proposal" type="primary" :disabled="!confirmed || busy" @click="save">保存更正</el-button>
      </template>
    </el-dialog>
  </template>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { correctionForm, correct, type Form, type Proposal } from '@/api/withdrawalCorrection';
import { useAuthStore } from '@/stores/auth';
import { getToken } from '@/utils/auth';

const props = defineProps<{ id: number }>();
const emit = defineEmits<{ saved: [] }>();
const auth = useAuthStore(), route = useRoute();
const allowed = computed(() => !!auth.token && auth.token === getToken() && !!auth.userInfo &&
  (auth.userInfo.level === 0 || ['extract.manage','extract_correction.manage'].every(key => auth.uniqueAuth.includes(key))));
const form = ref<Form>(), proposal = ref<Proposal>(), visible = ref(false), busy = ref(false);
const code = ref(''), confirmed = ref(false), message = ref('');
const channel = computed(() => form.value?.extract_type === 'bank' ? '银行卡' : form.value?.extract_type === 'alipay' ? '支付宝' : '微信');
let active: AbortController | undefined;
function discard() {
  active?.abort();
  active = undefined;
  busy.value = confirmed.value = false;
  proposal.value = undefined;
  message.value = '';
}
function close() {
  discard();
  visible.value = false;
  code.value = '';
  form.value = undefined;
}
watch(code, discard, { flush: 'sync' });
watch(() => [props.id, auth.token, auth.userInfo, auth.uniqueAuth, route.fullPath], close, { flush: 'sync', deep: true });
onBeforeUnmount(close);
async function run(mode: 'open' | 'review' | 'save') {
  if (!allowed.value || busy.value || auth.token !== getToken()) return;
  if (mode !== 'open' && (!visible.value || !form.value || !code.value)) return;
  if (mode === 'save' && (!confirmed.value || !proposal.value)) return;
  if (mode === 'open') { close(); visible.value = true; }
  const controller = active = new AbortController();
  busy.value = true;
  message.value = '';
  try {
    if (mode === 'open') {
      const draft = await correctionForm(props.id, controller.signal);
      if (!controller.signal.aborted) form.value = draft;
    } else if (form.value) {
      const approved = mode === 'save' ? proposal.value : undefined;
      confirmed.value = false;
      const result = await correct(form.value, code.value, approved?.request_id ?? crypto.randomUUID(), controller.signal, approved);
      if (controller.signal.aborted) return;
      if ('proposed' in result) proposal.value = result;
      else { close(); emit('saved'); }
    }
  } catch {
    if (!controller.signal.aborted) message.value = mode === 'save'
      ? '保存结果未确认。请先刷新明细核对，或使用原确认码重试。' : '请核对申请状态、资料及确认码有效期。';
  } finally {
    if (active === controller) { active = undefined; busy.value = false; }
  }
}
const open = () => run('open');
const review = () => run('review');
const save = () => run('save');
</script>
<style scoped>
section { padding: 12px; margin-bottom: 12px; background: var(--el-fill-color-light); overflow-wrap: anywhere; }
section p { margin: 6px 0; }
</style>
