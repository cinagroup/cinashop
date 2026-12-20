<template>
  <el-dialog :model-value="opened" title="推送接口设置" width="min(460px, 94vw)" :show-close="!busy"
    :close-on-click-modal="false" :close-on-press-escape="!busy" @close="close">
    <p>账户 {{ name }}</p>
    <p>这里只保存配置，暂不投递业务事件。测试会向此账户的预设接口申请一次令牌。</p>
    <p v-if="busy && !editor">正在核对账号与权限…</p>
    <template v-if="editor">
      <p>当前开关为{{ editor.push_open ? '开' : '关' }}。已配置事件为{{ editor.selected.map(key => labels[key]).join('、') || '无' }}。</p>
      <el-checkbox-group v-if="editor.available.length" v-model="selection" :disabled="busy || !!pending">
        <el-checkbox v-for="key in editor.available" :key="key" :value="key">{{ labels[key] }}</el-checkbox>
      </el-checkbox-group>
      <p v-else>该账户没有可用的预设目标，或仍有旧凭据。已开启的配置可以关闭。</p>
      <p v-if="verified">令牌测试成功。开启后仅保留勾选的事件，地址将替换为服务端预设值。</p>
    </template>
    <el-alert v-if="message" :title="message" :closable="false" :type="editor || !saved ? 'warning' : 'success'" />
    <template #footer>
      <el-button :disabled="busy" @click="close">关闭</el-button>
      <template v-if="editor">
        <el-button v-if="pending" :loading="busy" type="primary" @click="submit(pending)">重试原保存</el-button>
        <template v-else>
          <el-button v-if="editor.push_open" :disabled="busy" type="warning" @click="submit([])">关闭推送</el-button>
          <el-button v-if="editor.available.length && !verified" type="primary" :loading="busy" @click="verify">测试令牌</el-button>
          <el-button v-if="verified" type="primary" :loading="busy" :disabled="!selection.length" @click="submit(selection)">保存并开启</el-button>
        </template>
      </template>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';
import { createAdminSessionScope } from '@/utils/adminSessionScope';
import { labels, loadPush, probePush, savePush, type PushEvent } from '@/api/outPush';

const emit = defineEmits<{ saved: [] }>();
const opened = ref(false), busy = ref(false), verified = ref(false), saved = ref(false);
const message = ref(''), name = ref(''), selection = ref<PushEvent[]>([]);
const editor = ref<Awaited<ReturnType<typeof loadPush>> | null>(null);
const pending = ref<PushEvent[] | null>(null);
const session = createAdminSessionScope(close);
onBeforeUnmount(() => session.dispose());
function close() {
  opened.value = verified.value = saved.value = false;
  message.value = name.value = '';
  selection.value = [];
  pending.value = editor.value = null;
}
async function open(row: { id: number; appid: string }) {
  if (busy.value || !session.isCurrent()) return;
  close();
  opened.value = busy.value = true;
  name.value = row.appid;
  try {
    const data = await loadPush(row.id, row.appid, session.signal);
    if (!session.isCurrent()) return;
    editor.value = data;
    selection.value = data.selected.filter(key => data.available.includes(key));
  } catch {
    if (session.isCurrent()) message.value = '无法读取设置，请核对该账户与推送管理权限。';
  } finally { busy.value = false; }
}
async function verify() {
  if (busy.value || pending.value || !editor.value || verified.value || !session.isCurrent()) return;
  busy.value = true;
  try {
    await probePush(editor.value.proof, session.signal);
    if (session.isCurrent()) { verified.value = true; message.value = ''; }
  } catch {
    if (session.isCurrent()) message.value = '测试未确认。已受理的请求不会重复取令牌，重新测试请关闭后再次打开。';
  } finally { busy.value = false; }
}
async function submit(events: PushEvent[]) {
  if (busy.value || !editor.value || !session.isCurrent()) return;
  const names = pending.value ?? events;
  if (names.length ? !verified.value || names.some(key => !editor.value!.available.includes(key)) : !editor.value.push_open) return;
  pending.value = [...names];
  busy.value = true;
  try {
    await savePush(editor.value.proof, pending.value, session.signal);
    if (!session.isCurrent()) return;
    pending.value = editor.value = null;
    saved.value = true;
    message.value = names.length ? '配置已保存，尚未启动事件投递。' : '推送已关闭，原地址保留。';
    emit('saved');
  } catch {
    if (session.isCurrent()) message.value = '未确认保存结果。可重试原提交，或关闭后重新核对。';
  } finally { busy.value = false; }
}
defineExpose({ open });
</script>
