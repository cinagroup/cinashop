<template>
  <el-dialog :model-value="true" title="商品自动上下架" width="min(480px, 92vw)" @close="emit('close')">
    <p>#{{ row.id }} {{ row.name }} · 每 {{ row.cycle }} 分钟</p>
    <p>首次确认后，此开关控制平台、门店和供应商的商品自动上下架。需要安装专用数据库函数。</p>
    <template v-if="!review">
      <el-button :disabled="busy" @click="prepare(0)">核对暂停</el-button>
      <el-button :disabled="busy" @click="prepare(1)">核对开启</el-button>
    </template>
    <template v-else>
      <p>{{ review.managed ? '当前已绑定，开关' + (review.was_open ? '已开启' : '已暂停') : '当前由 Worker 独立执行' }}</p>
      <p>{{ target ? '开启后按新的调度周期处理到期商品。' : '暂停后，已入队的旧消息也会跳过。' }}</p>
      <label>输入 auto_show 确认{{ target ? '开启' : '暂停' }}
        <el-input v-model="typed" :disabled="busy" maxlength="9" autocomplete="off" />
      </label>
    </template>
    <p v-if="error" role="alert">{{ error }}</p>
    <template #footer>
      <el-button @click="emit('close')">关闭</el-button>
      <el-button v-if="review" type="warning" :loading="busy" :disabled="typed!=='auto_show'" @click="submit">
        确认{{ target ? '开启' : '暂停' }}
      </el-button>
    </template>
  </el-dialog>
</template>
<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';
import { shelfTimerRequest, type ShelfReview } from '@/api/shelfTimer';
import type { LegacyTimerItem } from '@/api/legacyRuntime';
const props=defineProps<{row:LegacyTimerItem}>();
const emit=defineEmits<{changed:[];close:[]}>();
const controller=new AbortController();
const request=shelfTimerRequest(props.row,controller.signal);
const review=ref<ShelfReview>(), target=ref<0|1>(0), busy=ref(false), typed=ref(''), error=ref('');
onBeforeUnmount(()=>controller.abort());
async function prepare(open:0|1) {
  if (busy.value || review.value) return;
  target.value=open;
  await send();
}
async function submit() {
  if (!busy.value && review.value && typed.value==='auto_show') await send();
}
async function send() {
  busy.value=true;
  error.value='';
  try {
    const result=await request(target.value,review.value);
    if (controller.signal.aborted) return;
    if (result.preview) review.value=result;
    else emit('changed');
  } catch {
    if (!controller.signal.aborted) error.value=review.value
      ? '提交结果未确认。请使用原请求重试，或关闭后重新核对。'
      : '无法切换到所选状态，请核对当前开关、任务配置和权限。';
  } finally { busy.value=false; }
}
</script>
