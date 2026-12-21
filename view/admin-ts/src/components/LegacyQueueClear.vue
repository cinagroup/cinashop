<template>
  <el-dialog :model-value="true" title="清除异常任务" width="min(460px, 92vw)" @close="emit('close')">
    <p>#{{ row.id }} {{ row.type_cn }} · 类型 {{ row.type }}</p>
    <p>任务将从失败列表移至已删除列表，保留逐项明细。此操作不会重新执行或停止任何工作。</p>
    <p v-if="review">共 {{ review.total_num }} 项，剩余 {{ review.surplus_num }} 项。</p>
    <label v-if="review">输入任务编号 {{ review.id }} 确认
      <el-input v-model="typed" :disabled="busy" maxlength="50" autocomplete="off" />
    </label>
    <p v-if="error" role="alert">{{ error }}</p>
    <template #footer>
      <el-button @click="emit('close')">关闭</el-button>
      <el-button v-if="!review" :loading="busy" @click="submit">核对任务</el-button>
      <el-button v-else type="danger" :loading="busy" :disabled="typed !== String(review.id)" @click="submit">确认清除</el-button>
    </template>
  </el-dialog>
</template>
<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';
import { clearLegacyQueue, type QueueReview } from '@/api/legacyQueueClear';
import type { LegacyQueueItem } from '@/api/legacyRuntime';
const props=defineProps<{row:LegacyQueueItem}>();
const emit=defineEmits<{cleared:[];close:[]}>();
const controller=new AbortController(), key=crypto.randomUUID();
const review=ref<QueueReview>(), busy=ref(false), typed=ref(''), error=ref('');
onBeforeUnmount(()=>controller.abort());
async function submit() {
  if (busy.value || (review.value && typed.value!==String(review.value.id))) return;
  busy.value=true;
  error.value='';
  try {
    const result=await clearLegacyQueue(props.row,key,controller.signal,review.value);
    if (controller.signal.aborted) return;
    if (result.preview) review.value=result;
    else emit('cleared');
  } catch {
    if (!controller.signal.aborted) error.value=review.value
      ? '暂未确认清除结果。可重试原请求，或刷新列表核对。'
      : '无法核实旧任务，请刷新列表并确认权限。';
  } finally {busy.value=false;}
}
</script>
