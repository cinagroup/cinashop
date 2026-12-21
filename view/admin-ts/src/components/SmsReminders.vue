<template>
  <section v-if="allowed" class="sms-reminders">
    <el-button :disabled="busy || locked || !!pending" @click="load">短信提醒开关</el-button>
    <p v-if="message" role="status">{{ message }}</p>
    <div v-if="pending">
      <p>请求编号 {{ pending.key }}。重新核对将使用同一份提交内容和请求编号。</p>
      <button :disabled="busy || locked" @click="submit">重试原请求</button>
      <button :disabled="busy || locked" @click="reread">放弃重试并重新读取</button>
    </div>
    <form v-else-if="form" @submit.prevent="submit">
      <p>只改变后续通知的短信开关，已生成的投递不变。短信可能产生费用。</p>
      <fieldset :disabled="busy || locked">
        <div v-for="item in form.rules" :key="item.field" class="rule">
          <label>{{ item.title }}
            <select v-model="draft[item.field]">
              <option v-if="item.value===null" :value="null">开关不一致，保持原样</option>
              <option :value="0">关闭</option>
              <option :value="1" :disabled="!item.can_enable">开启</option>
            </select>
          </label>
          <span>{{ item.marks.length ? item.marks.map(mark=>labels[mark]).join('、') : '仅旧配置，当前系统不发送此提醒' }}</span>
          <span v-if="!item.can_enable">缺少短信模板，只能关闭</span>
        </div>
        <button type="submit" :disabled="!modified.length">核对并保存</button>
        <button type="button" @click="reset">关闭表单</button>
      </fieldset>
    </form>
  </section>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useAuthStore } from '@/stores/auth';
import { getToken } from '@/utils/auth';
import { reminderForm, saveReminders, type ReminderEdit, type ReminderForm } from '@/api/smsReminders';

const props = defineProps<{locked:boolean}>();
const emit = defineEmits<{ saved:[] }>();
const auth = useAuthStore();
const allowed = computed(() => !!auth.token && auth.token===getToken() && !!auth.userInfo &&
  (auth.userInfo.level===0 || ['notification.manage','sms_reminders.manage'].every(k=>auth.uniqueAuth.includes(k))));
const labels:Record<string,string> = { order_postage_success:'快递发货', order_deliver_success:'平台配送',
  order_pay_success:'订单及付费会员支付', price_revision:'供应商订单改价' };
const busy = ref(false), message = ref(''), form = ref<ReminderForm>(), pending = ref<ReminderEdit>();
const draft = ref<Record<string,0|1|null>>({});
const modified = computed(() => form.value?.rules.filter(r => draft.value[r.field] !== null && draft.value[r.field] !== r.value) ?? []);
let controller:AbortController|undefined;
function reset() {
  controller?.abort();
  controller = undefined;
  busy.value = false;
  form.value = pending.value = undefined;
  draft.value = {};
  message.value = '';
}
watch(() => [auth.userInfo?.id,auth.token,allowed.value],reset,{flush:'sync'});
onBeforeUnmount(reset);
async function run(work:(owner:string,signal:AbortSignal)=>Promise<void>) {
  if (busy.value || !allowed.value || props.locked) return;
  const current = new AbortController();
  controller = current;
  busy.value = true;
  message.value = '';
  try { await work(auth.token,current.signal); }
  catch {
    if (current===controller) message.value = pending.value ? '保存结果未确认。可重试原请求，或重新读取并核对设置。' : '未能读取提醒设置，请检查权限和通知目录。';
  } finally { if (current===controller) busy.value = false; }
}
function load() {
  if (pending.value || busy.value || props.locked) return;
  reset();
  return run(async (owner,signal) => {
    const data = await reminderForm(owner,signal);
    if (signal.aborted) return;
    draft.value = Object.fromEntries(data.rules.map(r=>[r.field,r.value]));
    form.value = data;
  });
}
function reread() {
  if (busy.value || props.locked) return;
  reset();
  return load();
}
function submit() {
  if (busy.value || !allowed.value || props.locked) return;
  if (!pending.value) {
    if (!form.value || !modified.value.length) return;
    const updates:Record<string,0|1> = {};
    const summary:string[] = [];
    for (const r of modified.value) {
      const value = draft.value[r.field];
      if ((value!==0 && value!==1) || (value===1 && !r.can_enable)) return;
      updates[r.field] = value;
      summary.push(r.title + (value ? '开启' : '关闭') + (r.marks.length ? '' : '（仅旧配置）'));
    }
    if (!window.confirm('确认修改短信提醒？\n'+summary.join('\n'))) return;
    pending.value = { revision:form.value.revision, key:crypto.randomUUID(), updates };
  }
  const edit = pending.value;
  return run(async (owner,signal)=>{
    const saved = await saveReminders(owner,signal,edit);
    if (signal.aborted) return;
    form.value = undefined;
    draft.value = {};
    if (saved.cache_status==='pending') message.value = '已保存，缓存清理待重试。';
    else {
      pending.value = undefined;
      message.value = saved.replayed ? '已核对原提交，请重新读取当前设置。' : '已保存短信提醒设置。';
    }
    emit('saved');
  });
}
</script>
<style scoped>
.sms-reminders{margin:12px 0}.rule{display:flex;gap:12px;flex-wrap:wrap;margin-bottom:10px}
.rule span{color:var(--el-text-color-secondary)}select,button{padding:6px;margin-left:8px}
fieldset{border:1px solid var(--el-border-color);min-width:0;padding:14px}
</style>
