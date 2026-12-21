<template>
  <section class="review" aria-labelledby="review-heading">
    <header>
      <div>
        <h2 id="review-heading">客服接待记录</h2>
        <p>仅供审阅。查看记录不会更新已读状态，也不会发送消息。</p>
      </div>
      <el-button :loading="busy" @click="loadAgents(agentPage)">刷新</el-button>
    </header>
    <el-alert v-if="error" :title="error" type="warning" :closable="false" />
    <div class="columns" :aria-busy="busy">
      <div class="column">
        <h3>平台客服 · {{ agentCount }}</h3>
        <button v-for="a in agents" :key="a.id" :aria-pressed="a.id === agent?.id" @click="loadRecords(a, 1)">
          <strong>{{ a.nickname || '客服' }} #{{ a.id }}</strong>
          <span>{{ a.online ? '在线' : '离线' }}</span>
        </button>
        <p v-if="!agents.length && !busy">暂无可查看的客服</p>
        <el-pagination v-if="agentCount > 20" layout="prev, next" :total="agentCount" :page-size="20"
          :current-page="agentPage" @current-change="loadAgents" />
      </div>
      <div class="column">
        <h3>接待记录 · {{ recordCount }}</h3>
        <ServiceLogin v-if="agent" :key="agent.id" :id="agent.id" />
        <el-checkbox v-model="unread" :disabled="!agent" @change="agent && loadRecords(agent, 1)">仅看有未读消息的记录</el-checkbox>
        <button v-for="r in records" :key="r.id" :aria-pressed="r.id === selected?.id" :disabled="!canRead"
          @click="loadMessages(r, 1)">
          <strong>会话 #{{ r.id }}</strong>
          <span>{{ time(r.update_time) }} · 未读 {{ r.mssage_num }}</span>
        </button>
        <p v-if="!agent">请选择客服</p>
        <p v-else-if="!records.length && !busy">暂无符合条件的接待记录</p>
        <el-pagination v-if="agent && recordCount > 20" layout="prev, next" :total="recordCount" :page-size="20"
          :current-page="recordPage" @current-change="agent && loadRecords(agent, $event)" />
      </div>
      <div class="column">
        <h3>{{ selected ? '会话 #' + selected.id : '对话详情' }}</h3>
        <p v-if="!canRead">查看消息需单独的对话审阅权限</p>
        <p v-else-if="!selected">请选择接待记录</p>
        <template v-else>
          <p>最新消息在前。转接前的消息也可能显示为客服发出。</p>
          <article v-for="m in messages" :key="m.id">
            <small>{{ m.direction === 'customer' ? '顾客' : '客服' }} · {{ time(m.add_time) }} · {{ m.type ? '已读' : '未读' }}</small>
            <div>{{ m.redacted ? '［' + (kinds[m.msn_type] || '消息') + '内容已隐藏］' : m.msn }}</div>
          </article>
          <p v-if="!messages.length && !busy">暂无对话消息</p>
          <el-pagination v-if="messageCount > 20" layout="prev, next" :total="messageCount" :page-size="20"
            :current-page="messagePage" @current-change="selected && loadMessages(selected, $event)" />
        </template>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import ServiceLogin from '@/components/ServiceLogin.vue';
import { mayReviewService, reviewAgents, serviceRecords, serviceDialogue,
  type ReviewAgent, type ServiceDialogue, type ServiceRecord } from '@/api/serviceConversation';

const agents = ref<ReviewAgent[]>([]), records = ref<ServiceRecord[]>([]), messages = ref<ServiceDialogue[]>([]);
const agent = ref<ReviewAgent>(), selected = ref<ServiceRecord>();
const agentPage = ref(1), recordPage = ref(1), messagePage = ref(1);
const agentCount = ref(0), recordCount = ref(0), messageCount = ref(0);
const canRead = ref(mayReviewService(true)), busy = ref(false), error = ref(''), unread = ref(false);
const kinds = ['', '文字', '表情', '图片', '语音', '商品', '订单', '退款'];
const time = (stamp: number) => stamp > 0 ? new Date(stamp * 1000).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' }) : '时间未知';
let pending: AbortController | undefined;

function clearMessages() {
  messages.value = [];
  messageCount.value = 0;
  selected.value = undefined;
}
function clearRecords() {
  clearMessages();
  records.value = [];
  recordCount.value = 0;
  agent.value = undefined;
}
function reset() {
  pending?.abort();
  pending = undefined;
  busy.value = false;
  clearRecords();
  agents.value = [];
  agentCount.value = 0;
  canRead.value = false;
}
async function fetchPage<T>(load: (signal: AbortSignal) => Promise<T>, display: (result: T) => void) {
  pending?.abort();
  const current = new AbortController();
  pending = current;
  busy.value = true;
  error.value = '';
  try {
    const data = await load(current.signal);
    if (!current.signal.aborted) display(data);
  } catch {
    if (!current.signal.aborted) {
      reset();
      error.value = '无法读取当前接待记录，请刷新并重新选择客服。';
    }
  } finally {
    if (pending === current) busy.value = false;
  }
}
function loadAgents(page: number) {
  clearRecords();
  agents.value = [];
  return fetchPage(signal => reviewAgents(page, signal), data => {
    agents.value = data.list;
    agentCount.value = data.count;
    agentPage.value = data.page;
    canRead.value = mayReviewService(true);
  });
}
function loadRecords(row: ReviewAgent, page: number) {
  clearRecords();
  agent.value = row;
  return fetchPage(signal => serviceRecords(row.id, { page, unread: unread.value ? 1 : undefined }, signal), data => {
    records.value = data.list;
    recordCount.value = data.count;
    recordPage.value = data.page;
  });
}
function loadMessages(row: ServiceRecord, page: number) {
  clearMessages();
  selected.value = row;
  return fetchPage(signal => serviceDialogue(row, { page }, signal), data => {
    messages.value = data.list;
    messageCount.value = data.count;
    messagePage.value = data.page;
  });
}
function changed(event: Event) {
  if (event instanceof StorageEvent && event.key && !['admin_session', 'admin_token'].includes(event.key)) return;
  reset();
  error.value = '登录状态已变化，请刷新。';
}
onMounted(() => {
  window.addEventListener('storage', changed);
  window.addEventListener('admin-session-changed', changed);
  void loadAgents(1);
});
onBeforeUnmount(() => {
  window.removeEventListener('storage', changed);
  window.removeEventListener('admin-session-changed', changed);
  reset();
});
</script>

<style scoped>
header { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
h2, h3 { margin: 0; color: var(--el-text-color-primary); }
h2 { font-size: 18px; }
h3 { font-size: 15px; padding-bottom: 12px; }
p, small, button span { color: var(--el-text-color-secondary); font-size: 13px; }
.columns { display: grid; gap: 14px; grid-template-columns: minmax(160px, 1fr) minmax(220px, 1.2fr) minmax(270px, 2fr); margin-top: 12px; }
.column { background: var(--el-bg-color); border-radius: 8px; padding: 16px; max-height: 68vh; overflow: auto; }
.column button { background: transparent; border: 0; color: inherit; display: grid; gap: 5px; width: 100%; text-align: left; cursor: pointer; padding: 12px; border-radius: 6px; }
.column button:disabled { cursor: default; }
.column button:enabled:hover, .column button[aria-pressed=true] { background: var(--el-color-primary-light-9); color: var(--el-color-primary); }
article { padding: 12px 0; border-top: 1px solid var(--el-border-color-lighter); overflow-wrap: anywhere; line-height: 1.6; }
@media (max-width: 900px) { .columns { grid-template-columns: 1fr; } .column { max-height: 48vh; } }
</style>
