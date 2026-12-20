<template>
  <section aria-label="归档同城配送记录">
    <p>归档后，两个后台目录都将隐藏这条记录。配送、回调和费用凭证会保留。</p>
    <el-button v-if="!review" :loading="busy" @click="submit">核对归档条件</el-button>
    <template v-else>
      <p>{{ record.provider_label }} · {{ record.status_label }} · 配送费 {{ review.fee }} 元 · 扣费 {{ review.deduct_fee }} 元</p>
      <label>输入配送订单号 {{ review.order_id }} 确认归档
        <el-input v-model="typed" :disabled="busy" maxlength="32" autocomplete="off" />
      </label>
      <el-button type="danger" :loading="busy" :disabled="typed !== review.order_id" @click="submit">确认归档</el-button>
    </template>
    <p v-if="error" role="alert">{{ error }}</p>
  </section>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';
import { archiveCityRecord, type CityArchiveReview } from '@/api/cityDeliveryRemoval';
import type { CityDeliveryRecord } from '@/api/cityDeliveryRecords';
const props=defineProps<{ record:CityDeliveryRecord }>();
const emit=defineEmits<{removed:[]}>();
const controller=new AbortController(), key=crypto.randomUUID();
const review=ref<CityArchiveReview>(), busy=ref(false), typed=ref(''), error=ref('');
onBeforeUnmount(()=>controller.abort());
async function submit() {
  if (busy.value || (review.value && typed.value!==review.value.order_id)) return;
  busy.value=true;
  error.value='';
  try {
    const result=await archiveCityRecord(props.record,key,controller.signal,review.value);
    if (controller.signal.aborted) return;
    if (result.preview) review.value=result;
    else emit('removed');
  } catch {
    if (!controller.signal.aborted) error.value=review.value
      ? '暂未确认归档结果。可重试原请求，或刷新列表核对。'
      : '无法核实终态或归属，请刷新记录并检查回调处理情况。';
  } finally {busy.value=false;}
}
</script>
