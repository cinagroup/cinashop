<template>
  <el-button v-if="visible" :disabled="disabled" @click="open">等级任务</el-button>
  <el-dialog v-if="opened" :model-value="true" append-to-body width="min(760px, 95vw)"
    :title="(data?.level_name || '普通会员') + ' · 等级任务'" @close="close">
    <p>这里维护历史任务。会员升级和折扣仍按现行等级规则计算。</p>
    <p v-if="data?.frozen">本等级有完成记录，只能调整排序和说明。</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <fieldset :disabled="busy">
      <form v-if="form" @submit.prevent="save">
        <label>任务类型<select v-model="form.values.task_type" :disabled="form.frozen">
          <option v-for="x in form.choices" :key="x.type" :value="x.type">{{ x.label }}</option>
        </select></label>
        <label>限定数量<input v-model.number="form.values.number" type="number" min="1" :max="choice?.max" required :disabled="form.frozen"></label>
        <p>{{ choice?.template.replace('#', String(form.values.number)) }}</p>
        <label>排序<input v-model.number="form.values.sort" type="number" min="0" max="2147483647" required></label>
        <label>说明<input v-model="form.values.illustrate" maxlength="255"></label>
        <label><input v-model="form.values.is_show" type="checkbox" :true-value="1" :false-value="0" :disabled="form.frozen">显示</label>
        <label><input v-model="form.values.is_must" type="checkbox" :true-value="1" :false-value="0" :disabled="form.frozen">务必达成</label>
        <p>可见任务中只要有一项未勾选「务必达成」，历史规则就只要求完成任意一项。</p>
        <button type="submit">保存</button><button type="button" @click="form=null">取消</button>
      </form>
      <template v-else>
        <form @submit.prevent="load(1)">
          <label>名称<input v-model="query.name" maxlength="255"></label>
          <select v-model="query.is_show" aria-label="显示状态"><option value="">全部</option><option value="1">显示</option><option value="0">隐藏</option></select>
          <button>查询</button><button v-if="manage && data && !data.frozen" type="button" @click="edit(0)">新增任务</button>
        </form>
        <template v-if="data">
          <p>共 {{ data.count }} 项 · 本等级历史条件为{{ {any:'完成其一',all:'全部达成',none:'无可见任务'}[data.requirement] }}</p>
          <article v-for="row in data.list" :key="row.id">
            <strong>{{ row.name }}</strong> · {{ row.is_show ? '显示' : '隐藏' }} · {{ row.is_must ? '务必达成' : '完成其一' }}
            <p>{{ row.illustrate }}</p>
            <p>完成人数 {{ row.active }} · 归档人数 {{ row.archived }} · 排序 {{ row.sort }}</p>
            <template v-if="manage">
              <button @click="edit(row.id)">编辑</button>
              <button :disabled="row.sort >= 2147483647" @click="change(row,'sort')">排序加一</button>
              <template v-if="!data.frozen">
                <button @click="change(row,'show')">{{ row.is_show ? '隐藏' : '显示' }}</button>
                <button @click="change(row,'must')">{{ row.is_must ? '改为完成其一' : '改为务必达成' }}</button>
                <button @click="change(row,'remove')">删除</button>
              </template>
            </template>
          </article>
          <button :disabled="page===1" @click="load(page-1)">上一页</button>
          第 {{ page }} 页
          <button :disabled="page*10>=data.count" @click="load(page+1)">下一页</button>
        </template>
      </template>
    </fieldset>
    <p v-if="busy" role="status">处理中…</p>
  </el-dialog>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue';
import { useAuthStore } from '@/stores/auth';
import { getToken } from '@/utils/auth';
import { levelTasks, type Task, type TaskForm, type TaskList } from '@/api/levelTasks';

const props = defineProps<{ level: number; disabled: boolean }>();
const auth = useAuthStore();
const allowed = (key: string) => auth.userInfo?.level === 0 || auth.uniqueAuth.includes(key);
const visible = computed(() => !!auth.token && auth.token === getToken() && !!auth.userInfo && allowed('level_task.view'));
const manage = computed(() => visible.value && allowed('level.manage') && allowed('level_task.manage'));
const opened = ref(false), busy = ref(false), error = ref(''), page = ref(1);
const data = ref<TaskList|null>(null), form = ref<TaskForm|null>(null);
const choice = computed(() => form.value?.choices.find(x => x.type === form.value?.values.task_type));
const query = reactive({ name: '', is_show: '' });
let controller: AbortController | undefined;
function close() {
  controller?.abort();
  controller = undefined;
  opened.value = busy.value = false;
  error.value = query.name = query.is_show = '';
  form.value = data.value = null;
}
watch(() => [auth.token,auth.userInfo?.id,props.level,props.disabled,visible.value,manage.value], close, {flush:'sync'});
onBeforeUnmount(close);
function open() {
  if (!visible.value || props.disabled || opened.value) return;
  controller = new AbortController();
  opened.value = true;
  void load(1);
}
type Client = ReturnType<typeof levelTasks>;
async function run(work: (api: Client) => Promise<void>) {
  const current = controller;
  if (!current || busy.value || !visible.value || props.disabled) return;
  busy.value = true;
  error.value = '';
  try { await work(levelTasks(props.level,current.signal)); }
  catch {
    if (current === controller) {
      form.value = data.value = null;
      error.value = '操作未能确认，请重新查询并核对任务后再操作。';
    }
  } finally { if (current === controller) busy.value = false; }
}
async function refresh(api: Client, target: number) {
  const result = await api.list({ ...query, page: target, limit: 10 });
  data.value = result;
  page.value = target;
  form.value = null;
}
const load = (target: number) => run(api => refresh(api,target));
function edit(id: number) {
  if (!manage.value) return;
  return run(async api => {
    const result = await api.form(id);
    if (result.version !== data.value?.version) throw Error('版本已变化');
    form.value = result;
  });
}
function save() {
  const draft = form.value;
  if (busy.value || !draft || !manage.value || !window.confirm('确认保存本等级的任务设置？')) return;
  return run(async api => { await api.save(draft); await refresh(api,1); });
}
function change(row: Task, action: 'show'|'must'|'sort'|'remove') {
  if (busy.value || form.value || !data.value?.list.includes(row) || (data.value.frozen && action !== 'sort')) return;
  const version = data.value.version;
  const verb = { show: row.is_show ? '隐藏' : '显示', must: '切换达成条件', sort: '排序加一', remove: '删除' }[action];
  if (!manage.value || !version || !window.confirm(`确认${verb}「${row.name}」？`)) return;
  return run(async api => {
    if (action === 'remove') await api.remove(row.id,version);
    else if (action === 'sort') await api.sort(row.id,row.sort+1,version);
    else if (action === 'show') await api.show(row.id,1-row.is_show,version);
    else await api.must(row.id,1-row.is_must,version);
    await refresh(api,1);
  });
}
</script>
<style scoped>
fieldset{border:0;padding:0;margin:0;min-width:0}article{padding:12px 0;border-top:1px solid #ddd;overflow-wrap:anywhere}
button,label,select{margin:4px}button{padding:5px 10px;cursor:pointer}button:disabled{cursor:default}
input,select{max-width:100%;padding:5px}p[role=alert]{color:#b42318}
</style>
