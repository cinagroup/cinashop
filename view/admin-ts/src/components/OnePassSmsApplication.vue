<template>
  <details v-if="route" class="application">
    <summary>申请短信模板</summary>
    <form @submit.prevent="submit">
      <fieldset :disabled="busy || !!requestId">
        <label>模板名称<input v-model="draft.title" required maxlength="64" placeholder="订单支付成功" /></label>
        <label>模板类型<select v-model.number="draft.type">
          <option :value="1">验证码</option>
          <option :value="2">通知</option>
          <option :value="3">推广</option>
        </select></label>
        <label>模板内容<textarea v-model="draft.content" rows="3" required maxlength="500"
          placeholder="请使用变量代替个人信息，例如订单号{$order_id}" /></label>
        <label><input v-model="confirmed" type="checkbox" /> 确认提交给一号通审核。本次申请不会发送短信。</label>
      </fieldset>
      <p role="status">{{ message }}</p>
      <p v-if="requestId">申请编号 {{ requestId }}</p>
      <el-button native-type="submit" :loading="busy" :disabled="!valid" type="primary">
        {{ requestId ? "使用原编号重试" : "提交申请" }}
      </el-button>
    </form>
    <section aria-label="短信模板申请记录">
      <el-button :disabled="busy" :loading="reading" @click="review()">查询申请记录</el-button>
      <p role="status">{{ reviewMessage }}</p>
      <ol v-if="history">
        <li v-for="entry in history.data" :key="entry.id">
          <strong>{{ entry.title }}</strong> · {{ entry.add_time }} · 状态码 {{ entry.status }}
          <p>{{ entry.content }}</p>
          <p v-if="entry.mark">{{ entry.mark }}</p>
        </li>
      </ol>
      <template v-if="history && history.count > history.limit">
        <el-button :disabled="reading || busy || history.page === 1" @click="review(history.page - 1)">上一页</el-button>
        <el-button :disabled="reading || busy || history.page * history.limit >= history.count || history.page * history.limit > 100000"
          @click="review(history.page + 1)">下一页</el-button>
      </template>
    </section>
  </details>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { applySmsTemplate, type SmsApplication } from "@/api/smsApplication";
import { smsApplications } from "@/api/onePassSms";
import { useAuthStore } from "@/stores/auth";
import { getToken } from "@/utils/auth";

const auth = useAuthStore();
const route = computed(() => {
  if (!auth.token || auth.token !== getToken() || !auth.userInfo) return;
  if (auth.userInfo.level === 0) return "notification";
  if (!["notification.manage", "sms_application_form.view", "sms_applications.view"]
    .every(key => auth.uniqueAuth.includes(key))) return;
  if (auth.uniqueAuth.includes("sms_template_apply.manage")) return "notification";
  if (auth.uniqueAuth.includes("serve_sms_apply.manage")) return "service";
});
const empty = (): SmsApplication => ({ title: "", content: "", type: 1 });
const draft = ref(empty());
const busy = ref(false);
const confirmed = ref(false);
const requestId = ref("");
const message = ref("");
const valid = computed(() => confirmed.value && [draft.value.title, draft.value.content].every(text =>
  text.trim() && text.trim() === text && !/[\p{Cc}\p{Cf}\p{Cs}<>]/u.test(text)) &&
  draft.value.title.length <= 64 && draft.value.content.length <= 500 && [1, 2, 3].includes(draft.value.type));
const history = ref<Awaited<ReturnType<typeof smsApplications>>>();
const reading = ref(false);
const reviewMessage = ref("");
let lookup: AbortController | undefined;
function resetHistory() {
  lookup?.abort();
  lookup = undefined;
  history.value = undefined;
  reading.value = false;
  reviewMessage.value = "";
}
async function review(page = 1) {
  if (!route.value || busy.value || reading.value || auth.token !== getToken()) return;
  const request = new AbortController();
  lookup = request;
  reading.value = true;
  reviewMessage.value = "正在查询申请记录…";
  try {
    const result = await smsApplications({ page, limit: 10 }, request.signal);
    if (lookup !== request) return;
    history.value = result;
    reviewMessage.value = result.count ? `共 ${result.count} 条，第 ${result.page} 页` : "暂无申请记录";
  } catch {
    if (lookup === request) {
      history.value = undefined;
      reviewMessage.value = "读取失败，请稍后重试。";
    }
  } finally {
    if (lookup === request) { lookup = undefined; reading.value = false; }
  }
}
let active: AbortController | undefined;
function clear() {
  resetHistory();
  active?.abort();
  active = undefined;
  busy.value = confirmed.value = false;
  draft.value = empty();
  requestId.value = message.value = "";
}
watch([route, () => auth.token, () => auth.userInfo?.id], clear, { flush: "sync" });
onBeforeUnmount(clear);

async function submit() {
  if (!route.value || !valid.value || busy.value || auth.token !== getToken()) return;
  resetHistory();
  requestId.value ||= crypto.randomUUID();
  const id = requestId.value;
  const request = new AbortController();
  active = request;
  busy.value = true;
  message.value = "正在提交申请…";
  try {
    await applySmsTemplate(route.value, { ...draft.value }, id, request.signal);
    if (active !== request) return;
    clear();
    message.value = "已提交审核，请查看申请记录。申请编号 " + id;
  } catch {
    if (active === request) message.value = "未确认申请结果，请先核对申请记录。原请求未送达时，重试会提交申请。";
  } finally {
    if (active === request) { active = undefined; busy.value = false; }
  }
}
</script>

<style scoped>
.application { margin:16px 0; }
section { margin-top:16px; overflow-wrap:anywhere; }
summary { cursor:pointer; font-weight:600; }
fieldset { display:grid; gap:12px; max-width:580px; border:0; padding:16px 0 0; }
input:not([type="checkbox"]), textarea, select {
  display:block; box-sizing:border-box; width:100%; margin-top:5px; padding:8px; font:inherit;
  color:inherit; background:var(--el-bg-color); border:1px solid var(--el-border-color); border-radius:4px;
}
p { font-size:13px; overflow-wrap:anywhere; }
</style>
