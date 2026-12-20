<template>
  <section aria-label="取消配送原因">
    <el-button :loading="loading" @click="load">{{ choices ? '重新读取原因表单' : '查看取消原因表单' }}</el-button>
    <p v-if="message" role="status">{{ message }}</p>
    <template v-if="choices">
      <p>仅供整理原因，尚未查询取消费用。复制内容不会取消配送。</p>
      <el-form label-position="top">
        <el-form-item v-if="choices.length" label="达达取消原因" required>
          <el-select v-model="selected" placeholder="请选择取消原因">
            <el-option v-for="row in choices" :key="row.id" :value="row.id" :label="row.reason" />
          </el-select>
        </el-form-item>
        <el-form-item :label="choices.length ? '补充说明（选择其他时请填写）' : 'UU 取消原因'" :required="needsText">
          <el-input v-model="note" type="textarea" maxlength="255" show-word-limit />
        </el-form-item>
        <el-button :disabled="!draft" @click="copy">复制原因</el-button>
      </el-form>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { cityCancelReasons, mayReadCityReasons, type Reason } from '@/api/cityCancelForm';
import type { CityDeliveryRecord } from '@/api/cityDeliveryRecords';
const props=defineProps<{record:CityDeliveryRecord}>();
const choices=ref<Reason[]|null>(null), selected=ref<number>(), note=ref(''), loading=ref(false), message=ref('');
const choice=computed(()=>choices.value?.find(row=>row.id===selected.value));
const needsText=computed(()=>!choices.value?.length || /其他|其它/.test(choice.value?.reason ?? ''));
const draft=computed(()=>{
  const text=note.value.trim(), row=choice.value;
  if (!choices.value || (choices.value.length && !row) || (needsText.value && !text)) return '';
  return [row && `${row.id} · ${row.reason}`,text].filter(Boolean).join('\n');
});
let controller:AbortController|undefined;
async function load() {
  controller?.abort();
  const task=controller=new AbortController();
  loading.value=true; choices.value=null; selected.value=undefined; message.value='';
  try {
    const data=await cityCancelReasons(props.record,task.signal);
    if (!task.signal.aborted) choices.value=data;
  } catch {
    if (!task.signal.aborted) message.value='无法确认当前配送记录或读取原因，请刷新详情后重试。';
  } finally { if (!task.signal.aborted) loading.value=false; }
}
async function copy() {
  if (!draft.value || !mayReadCityReasons()) return;
  try { await navigator.clipboard.writeText(draft.value); message.value='原因已复制，配送状态未改变。'; }
  catch { message.value='无法访问剪贴板，请手动复制。'; }
}
onBeforeUnmount(()=>controller?.abort());
</script>

<style scoped>
section { margin-top: 16px; }
p { line-height: 1.6; color: var(--el-text-color-regular); }
</style>
