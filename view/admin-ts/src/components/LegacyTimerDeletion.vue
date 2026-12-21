<template>
  <el-dialog :model-value="true" title="删除旧定时任务目录项" width="min(460px, 92vw)" @close="emit('close')">
    <p>#{{ row.id }} {{ row.name }}（{{ row.mark }}）</p>
    <p>仅移除源端已关闭的历史目录项。正在运行的 Worker 和队列不受影响。</p>
    <label v-if="review">输入任务标识 {{ review.mark }} 确认
      <el-input v-model="typed" :disabled="busy" maxlength="50" autocomplete="off" />
    </label>
    <p v-if="error" role="alert">{{ error }}</p>
    <template #footer>
      <el-button @click="emit('close')">关闭</el-button>
      <el-button v-if="!review" :loading="busy" @click="submit">核对目录项</el-button>
      <el-button v-else type="danger" :loading="busy" :disabled="typed !== review.mark" @click="submit">确认删除</el-button>
    </template>
  </el-dialog>
</template>
<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';
import { deleteLegacyTimer, type TimerReview } from '@/api/legacyTimerDeletion';
import type { LegacyTimerItem } from '@/api/legacyRuntime';
const props=defineProps<{row:LegacyTimerItem}>();
const emit=defineEmits<{removed:[];close:[]}>();
const controller=new AbortController(), key=crypto.randomUUID();
const review=ref<TimerReview>(), busy=ref(false), typed=ref(''), error=ref('');
onBeforeUnmount(()=>controller.abort());
async function submit() {
  if (busy.value || (review.value && typed.value!==review.value.mark)) return;
  busy.value=true;
  error.value='';
  try {
    const result=await deleteLegacyTimer(props.row,key,controller.signal,review.value);
    if (controller.signal.aborted) return;
    if (result.preview) review.value=result;
    else emit('removed');
  } catch {
    if (!controller.signal.aborted) error.value=review.value
      ? '暂未确认删除结果。可重试原请求，或刷新目录核对。'
      : '无法核实旧任务，请刷新目录并确认权限。';
  } finally {busy.value=false;}
}
</script>
