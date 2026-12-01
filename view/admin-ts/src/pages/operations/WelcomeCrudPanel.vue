<template>
  <section class="welcome-panel" aria-labelledby="welcome-panel-title">
    <h3 id="welcome-panel-title">欢迎语管理</h3>
    <p>从上方列表选择记录后读取完整详情；预览内容不能作为编辑依据。</p>
    <p v-if="!liveMode" role="status">当前不能进行欢迎语写入。</p>
    <div class="actions">
      <button type="button" :disabled="!liveMode || connectBlocked" @click="connect">连接当前管理上下文</button>
      <button type="button" :disabled="!canRecover" @click="recover">只读核实待确认写入</button>
      <button type="button" :disabled="!canRecover || state.phase !== 'uncertain'" @click="voidPending">作废未执行的待处理写入</button>
      <button type="button" :disabled="!canRecover" @click="loadHistory">查看本机已确认回执</button>
      <button type="button" :disabled="!canStart || !validSelected" @click="loadSelected">读取选中详情</button>
      <button type="button" :disabled="!canStart" @click="newWelcome">新建</button>
      <button type="button" :disabled="!canEditSelected" @click="editSelected">编辑已读取详情</button>
      <button type="button" :disabled="!canEditSelected" @click="prepareDelete">准备删除</button>
    </div>

    <section v-if="confirmedHistory.length" aria-label="本机已确认回执">
      <p>最多显示本机最近 20 条、已向服务端核实的当前账户和企业回执；时间顺序取决于本机时钟，不表示发送或素材可用。</p>
      <p v-for="entry in confirmedHistory" :key="entry.requestId">{{ entry.requestId }} · 记录 #{{ entry.receipt.welcomeId }} · 版本 {{ entry.receipt.revision }}</p>
    </section>
    <p v-if="message" role="status" aria-live="polite">{{ message }}</p>
    <details v-if="visibleDetail">
      <summary>已读取记录 #{{ visibleDetail.welcomeId }}，版本 {{ visibleDetail.revision }}（读取时状态）</summary>
      <pre>{{ JSON.stringify(visibleDetail.data, null, 2) }}</pre>
    </details>

    <form v-if="mode" class="welcome-form" @submit.prevent="previewForm">
      <p>{{ mode === 'create' ? '新建欢迎语' : '编辑记录 #' + state.detail?.welcomeId }}</p>
      <p>各字段按 JSON 编辑。历史 null 或无法写入的附件值会原样显示；必须明确替换后才能提交。</p>
      <label :for="`${uid}-type`">类型（JSON 整数或字符串）</label>
      <input :id="`${uid}-type`" v-model="form.type" :disabled="!editable" spellcheck="false" />
      <label :for="`${uid}-content`">内容（JSON 字符串）</label>
      <textarea :id="`${uid}-content`" v-model="form.content" :disabled="!editable" rows="4" spellcheck="false" />
      <label :for="`${uid}-attachments`">附件（JSON 数组或对象）</label>
      <textarea :id="`${uid}-attachments`" v-model="form.attachments" :disabled="!editable" rows="7" spellcheck="false" />
      <label :for="`${uid}-userids`">成员（JSON 字符串、字符串数组或字符串值对象；数组保留重复项）</label>
      <textarea :id="`${uid}-userids`" v-model="form.userids" :disabled="!editable" rows="4" spellcheck="false" />
      <label :for="`${uid}-sort`">排序（JSON 整数或字符串）</label>
      <input :id="`${uid}-sort`" v-model="form.sort" :disabled="!editable" spellcheck="false" />
      <button type="submit" :disabled="!editable">解析并预览</button>
    </form>

    <section v-if="preview && !state.pending" aria-label="待准备内容预览">
      <p>解析结果可能改变 JSON 的书写形式；请核对全部字段。服务端仍可能按其规则处理。</p>
      <pre>{{ preview }}</pre>
      <label><input v-model="reviewed" type="checkbox" /> 我已核对解析后的全部字段</label>
      <button type="button" :disabled="!reviewed || !editable" @click="prepareWrite">准备写入</button>
    </section>

    <p v-if="state.phase === 'uncertain' && !state.pending" role="alert">存在待核实写入，当前不能新建写入。请使用只读核实；未查到回执不代表写入未发生。</p>
    <section v-if="state.pending" class="pending" aria-label="待处理写入">
      <p>待处理：{{ operationText(state.pending.operation) }}，记录 #{{ state.pending.welcomeId || '新建' }}，原版本 {{ state.pending.expectedRevision }}。</p>
      <pre v-if="preparedPreview">{{ preparedPreview }}</pre>
      <p v-else-if="state.pending.operation === 'delete'">删除不携带正文，请核对记录编号和原版本。</p>
      <p v-else>该意图在当前页面打开前已准备，详情不会从表单重新构造。</p>
      <button v-if="state.phase === 'prepared'" type="button" @click="submit">确认写入</button>
      <button v-if="state.phase === 'prepared'" type="button" @click="discard">放弃尚未发送的意图</button>
      <p v-if="state.phase === 'submitting'">正在处理，请勿重复提交。</p>
      <template v-if="state.phase === 'uncertain'">
        <p role="alert">结果尚未确认。原窗口可手动重发同一请求；刷新或其他标签只能只读对账。</p>
        <button type="button" :disabled="!canRetry" @click="retry">重试原意图</button>
      </template>
    </section>

    <section v-if="state.receipt" aria-label="写入回执">
      <p v-if="state.phase === 'uncertain'" role="status">已确认以下原请求；另有待核实写入，请再次只读核实后再新建。</p>
      <p>已收到{{ state.receipt.kind === 'replayed' ? '历史回执' : '写入回执' }}：记录 #{{ state.receipt.welcomeId }}，版本 {{ state.receipt.revision }}。</p>
      <p>这是存储回执，不表示素材可用或欢迎语已发送。查看当前内容请重新读取。</p>
      <button v-if="state.phase === 'awaiting-ack'" type="button" :disabled="!liveMode" @click="acknowledge">确认已核对存储回执</button>
      <button type="button" :disabled="locked || !liveMode" @click="readReceipt">重新读取当前详情</button>
    </section>
  </section>
</template>

<script setup lang="ts">
import { computed, reactive, ref, shallowRef, useId, watch } from 'vue';
import { useWelcomeCrud } from '@/api/useWelcomeCrud';
import type { ConfirmedWelcomeHistory } from '@/utils/welcomePendingStore';
import { emptyWelcomeForm, formFromDetail, parseWelcomeForm, sameSelectedDetail, selectionBusy, type WelcomeEditableBody } from './welcomePanelModel';

const props = defineProps<{ liveMode: boolean; selectedId: number | null; selectedScope?: string | null }>();
const emit = defineEmits<{ (event: 'busy', value: boolean): void; (event: 'refresh'): void }>();
const uid = useId();
const ui = useWelcomeCrud({ realMode: props.liveMode });
const { state, canStart, canRetry, canRecover } = ui;
const mode = ref<'create' | 'edit' | null>(null);
const form = reactive(emptyWelcomeForm());
const parsed = shallowRef<WelcomeEditableBody | null>(null);
const preview = ref(''), preparedPreview = ref(''), message = ref('');
const readbackId = ref<number | null>(null);
const confirmedHistory = shallowRef<readonly ConfirmedWelcomeHistory[]>([]);
const selectionEpoch = ref(0), verifiedSelectionEpoch = ref<number | null>(null);
const reviewed = ref(false);
const locked = computed(() => selectionBusy(state.value));
const connectBlocked = computed(() => ['loading', 'prepared', 'submitting', 'uncertain', 'awaiting-ack'].includes(state.value.phase) || state.value.pending !== null);
const validSelected = computed(() => props.selectedId !== null && Number.isSafeInteger(props.selectedId) && props.selectedId > 0 && props.selectedId <= 2147483647);
const canEditSelected = computed(() => canStart.value && verifiedSelectionEpoch.value === selectionEpoch.value && sameSelectedDetail(props.selectedId, state.value.detail));
const visibleDetail = computed(() => state.value.detail && (canEditSelected.value || state.value.detail.welcomeId === readbackId.value) ? state.value.detail : null);
const editable = computed(() => canStart.value && (mode.value === 'create' || mode.value === 'edit' && canEditSelected.value));
const operationText = (op: string) => op === 'create' ? '新建' : op === 'update' ? '更新' : '删除';

function clearForm() {
  Object.assign(form, emptyWelcomeForm()); mode.value = null; parsed.value = null;
  preview.value = ''; reviewed.value = false;
}
watch(form, () => { parsed.value = null; preview.value = ''; reviewed.value = false; }, { deep: true, flush: 'sync' });
watch(() => props.liveMode, value => { ui.updateMode(value); if (!value) { clearForm(); preparedPreview.value = ''; confirmedHistory.value = []; } }, { flush: 'sync' });
watch(() => [props.selectedId, props.selectedScope], () => { selectionEpoch.value++; verifiedSelectionEpoch.value = null; clearForm(); readbackId.value = null; message.value = ''; }, { flush: 'sync' });
watch(() => state.value.phase, phase => {
  if (phase === 'invalidated') { confirmedHistory.value = []; verifiedSelectionEpoch.value = null; clearForm(); preparedPreview.value = ''; readbackId.value = null; message.value = '管理会话或范围已变化；如曾发送写入，请另行核实结果。'; }
  if (phase === 'committed' || phase === 'awaiting-ack') { verifiedSelectionEpoch.value = null; clearForm(); preparedPreview.value = ''; }
}, { flush: 'sync', immediate: true });
watch(locked, value => emit('busy', value), { immediate: true });

async function connect() {
  message.value = '';
  try { await ui.loadContext(); message.value = state.value.phase === 'uncertain' ? '检测到本机待核实写入，请先只读核实。' : '已读取当前管理上下文。'; }
  catch { message.value = '当前上下文不可用；若存在未确认写入，请先核实。'; }
}
async function recover() {
  message.value = '';
  try { const result = await ui.recover(); message.value = result ? state.value.phase === 'uncertain' ? '已确认原请求；另有待核实写入，不能新建写入。' : '已确认原请求的存储回执。' : '尚未观测到匹配回执；结果仍未确认。'; if (result) emit('refresh'); }
  catch { message.value = '无法核实；请确认当前账户及企业后重试。未确认结果不会自动重发。'; }
}
async function acknowledge() {
  try { await ui.acknowledgeReceipt(); message.value = state.value.phase === 'uncertain' ? '已确认回执；另有待核实写入。' : '已确认存储回执。'; }
  catch { message.value = '无法确认回执；写入仍保持待处理，请再次核实。'; }
}
async function voidPending() {
  if (!window.confirm('确定作废这条尚未执行的写入？已执行的写入不能通过此操作作废。')) return;
  try { await ui.voidReservation(); message.value = state.value.phase === 'uncertain' ? '该写入已作废；另有待核实写入。' : '该写入已作废，不会执行。'; }
  catch { message.value = '无法确认作废；写入结果仍需核实。'; }
}
async function loadHistory() {
  confirmedHistory.value = []; message.value = '';
  try { confirmedHistory.value = await ui.history(); message.value = confirmedHistory.value.length ? '已读取当前身份的本机已确认回执。' : '当前身份没有本机已确认回执。'; }
  catch { message.value = '当前身份的本机回执不可用。'; }
}
async function readDetail(id: number, requireSelected: boolean) {
  const startedAt = selectionEpoch.value;
  verifiedSelectionEpoch.value = null; message.value = ''; clearForm();
  try {
    if (requireSelected && !props.selectedScope) throw new Error("welcome_scope_required");
    const detail = requireSelected ? await ui.loadDetail(id, props.selectedScope!) : await ui.readReceiptDetail();
    if (startedAt !== selectionEpoch.value || requireSelected && props.selectedId !== id) { message.value = '选择已变化，请重新读取详情。'; return; }
    if (requireSelected) verifiedSelectionEpoch.value = startedAt;
    readbackId.value = requireSelected ? null : id;
    Object.assign(form, formFromDetail(detail));
    message.value = requireSelected ? '已读取当前详情；可核对后编辑。' : '已读取当前详情；编辑前请读取选中详情。';
  } catch { message.value = '未能读取完整详情，不能据列表预览写入。'; }
}
function loadSelected() { if (validSelected.value && props.selectedId !== null) void readDetail(props.selectedId, true); }
function readReceipt() { if (state.value.receipt) void readDetail(state.value.receipt.welcomeId, false); }
function newWelcome() { if (canStart.value) { clearForm(); mode.value = 'create'; message.value = ''; } }
function editSelected() {
  if (!canEditSelected.value || !state.value.detail) return;
  Object.assign(form, formFromDetail(state.value.detail)); mode.value = 'edit'; message.value = '';
}
function previewForm() {
  if (!editable.value) return;
  try { parsed.value = parseWelcomeForm(form); preview.value = JSON.stringify(parsed.value, null, 2); reviewed.value = false; message.value = ''; }
  catch (error) { parsed.value = null; preview.value = ''; message.value = error instanceof Error ? error.message : '字段无效'; }
}
function prepareWrite() {
  if (!editable.value || !reviewed.value || !parsed.value) return;
  const shown = preview.value;
  try {
    if (mode.value === 'create') ui.prepareCreate(parsed.value);
    else if (mode.value === 'edit' && canEditSelected.value) ui.prepareUpdate(parsed.value);
    else return;
    preparedPreview.value = shown; message.value = '写入尚未发送，请核对后确认。';
  } catch { message.value = '无法准备写入；请检查字段、版本和当前会话。'; }
}
function prepareDelete() {
  if (!canEditSelected.value) return;
  try { ui.prepareDelete(); preparedPreview.value = ''; message.value = '删除尚未发送，请核对记录与版本后确认。'; }
  catch { message.value = '无法准备删除；请重新读取当前详情。'; }
}
async function submit() {
  try { await ui.submit(); message.value = '收到存储回执。'; emit('refresh'); }
  catch { message.value = state.value.phase === 'invalidated' ? '会话或范围已变化；结果需要另行核实。' : '写入结果未知；原窗口可手动重发同一请求；刷新或其他标签只能只读对账。'; }
}
async function retry() {
  try { await ui.retry(); message.value = '收到存储回执。'; emit('refresh'); }
  catch { message.value = state.value.phase === 'invalidated' ? '会话或范围已变化；结果需要另行核实。' : '写入结果仍未知；请勿新建意图替代。'; }
}
function discard() {
  try { ui.discardPrepared(); preparedPreview.value = ''; message.value = '已放弃尚未发送的意图。'; }
  catch { message.value = '已发送或结果未知的意图不能在此放弃。'; }
}
</script>

<style scoped>
.welcome-panel { margin-top: 1rem; padding: 1rem; border: 1px solid #e4e7ed; border-radius: 6px; }
.actions { display: flex; flex-wrap: wrap; gap: .5rem; }
.welcome-form { display: grid; gap: .4rem; max-width: 54rem; margin-top: 1rem; }
.welcome-form textarea, .welcome-form input { font: inherit; width: 100%; box-sizing: border-box; }
button { cursor: pointer; }
button:disabled { cursor: not-allowed; }
pre { white-space: pre-wrap; overflow-wrap: anywhere; }
.pending { border-left: 3px solid #e6a23c; margin-top: 1rem; padding-left: .75rem; }
</style>
