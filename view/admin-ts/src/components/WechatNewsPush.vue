<template>
  <details v-if="allowed" class="news-push">
    <summary>向指定会员推送首篇图文</summary>
    <fieldset :disabled="busy">
      <template v-if="!checking">
        <label>图文组 ID <input v-model="group" inputmode="numeric" maxlength="10" /></label>
        <label>会员 UID（最多 100 人，英文逗号分隔）
          <textarea v-model="members" rows="2" maxlength="1099" placeholder="例如 12,35" />
        </label>
        <el-button :disabled="busy || !valid" @click="preview">预览并核对名单</el-button>
        <div v-if="review">
          <h4>{{ review.article.title }}</h4>
          <p>{{ review.article.description }}</p>
          <p>封面 {{ review.article.image }}</p>
          <p>详情 {{ review.article.url }}</p>
          <p>仅推送以上首篇。按会员编号升序发送，遇到失败即停止。请在 10 分钟内完成。</p>
          <label><input v-model="confirmed" type="checkbox" />已核对图文及 {{ review.recipients }} 位会员，同意发送</label>
          <el-button type="primary" :disabled="busy || !confirmed" @click="submit">确认推送</el-button>
        </div>
      </template>
      <label v-else>原请求号 <input v-model="id" size="38" maxlength="36" /></label>
      <el-button v-if="checking" :disabled="busy || !validId" @click="check">只查回执</el-button>
      <el-button :disabled="busy" @click="select(!checking)">{{ checking ? '新建推送' : '查询已有回执' }}</el-button>
    </fieldset>
    <p v-if="id" class="reference">请求号 {{ id }}，请保留以便核对。</p>
    <p role="status">{{ message }}</p>
  </details>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { getToken } from '@/utils/auth';
import { newsPush, type Preview, type Receipt } from '@/api/wechatNewsPush';

const auth = useAuthStore(), route = useRoute();
const allowed = computed(() => !!auth.token && auth.token === getToken() && !!auth.userInfo &&
  (auth.userInfo.level === 0 || ['wechat_push.manage', 'wechat_content.manage', 'user.manage']
    .every(key => auth.uniqueAuth.includes(key))));
const id = ref(''), group = ref(''), members = ref(''), message = ref('');
const checking = ref(false), busy = ref(false), confirmed = ref(false), review = ref<Preview>();
const validId = computed(() => /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(id.value));
const valid = computed(() => {
  const ids = members.value.split(',');
  return ids.length <= 100 && new Set(ids).size === ids.length &&
    [group.value, ...ids].every(value => /^[1-9]\d{0,9}$/u.test(value) && Number(value) <= 2147483647);
});
let active: AbortController | undefined;
function clear() {
  active?.abort();
  active = undefined;
  busy.value = confirmed.value = false;
  review.value = undefined;
  message.value = '';
}
function select(check: boolean) {
  clear();
  checking.value = check;
  group.value = members.value = id.value = '';
}
watch([group, members, id], clear, { flush: 'sync' });
watch(() => [auth.token, auth.userInfo, auth.uniqueAuth, route.fullPath], () => select(false), { flush: 'sync', deep: true });
onBeforeUnmount(clear);

function describe(receipt: Receipt) {
  const status = { pending: '等待核对，请勿重发', accepted: receipt.accepted === receipt.total ? '已全部受理' : '其余尚未受理', rejected: '下一位被拒收，已停止',
    unknown: '下一位结果不明，请勿重发' };
  message.value = '微信已受理 ' + receipt.accepted + ' / ' + receipt.total + '。' + status[receipt.state];
}
async function run(mode: 'preview' | 'send' | 'check') {
  if (busy.value || !allowed.value || getToken() !== auth.token || checking.value !== (mode === 'check')) return;
  if (checking.value ? !validId.value : !valid.value) return;
  const plan = review.value;
  if (mode === 'send' && (!confirmed.value || !plan || plan.request_id !== id.value)) return;
  if (mode === 'preview') id.value = crypto.randomUUID();
  const controller = active = new AbortController(), signal = controller.signal;
  const body = { id: group.value, user_ids: members.value };
  busy.value = true;
  message.value = '';
  confirmed.value = false;
  review.value = undefined;
  try {
    if (mode === 'send' && plan) {
      checking.value = true;
      for (let index = 0; index < plan.recipients; index++) {
        const receipt = await newsPush(id.value, signal, { mode, body: { ...body, plan: plan.plan, index } });
        if (signal.aborted || !('state' in receipt)) return;
        describe(receipt);
      }
    } else if (mode === 'check') {
      const receipt = await newsPush(id.value, signal, { mode, body: {} });
      if (!signal.aborted && 'state' in receipt) describe(receipt);
    } else {
      const result = await newsPush(id.value, signal, { mode: 'preview', body });
      if (!signal.aborted && 'plan' in result) review.value = result;
    }
  } catch {
    if (!signal.aborted) message.value = checking.value
      ? '未确认完整结果，请保留原请求号核对回执，勿重复发送。' : '预览失败，请核对图文组、封面及会员关注状态。';
  } finally {
    if (active === controller) { active = undefined; busy.value = false; }
  }
}
const preview = () => run('preview');
const submit = () => run('send');
const check = () => run('check');
</script>
<style scoped>
.news-push { margin: 16px 0; overflow-wrap: anywhere; }
summary { color: var(--el-color-primary); cursor: pointer; }
fieldset { border: 0; padding: 0; min-width: 0; }
label { display: block; margin: 12px 0; }
textarea { display: block; width: min(100%, 32rem); }
.reference { color: var(--el-text-color-secondary); }
</style>
