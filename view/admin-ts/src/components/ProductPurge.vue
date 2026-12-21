<template>
  <el-button link type="danger" :loading="loading" @click="open">彻底删除</el-button>
  <el-dialog v-model="visible" append-to-body title="彻底删除自营商品" width="min(450px, 94vw)"
    :close-on-click-modal="false" :close-on-press-escape="!loading" :show-close="!loading" @closed="clear">
    <template v-if="review">
      <strong>{{ review.store_name }}（ID {{ review.id }}）</strong>
      <p>商品编码 {{ review.spu || '未填写' }}，共 {{ review.sku_count }} 个规格。</p>
      <p>商品、基础规格、详情和关联配置将永久删除，无法从回收站恢复。</p>
      <label>输入商品 ID {{ review.id }} 确认删除
        <el-input v-model="typed" :disabled="loading" autocomplete="off" inputmode="numeric" />
      </label>
      <p v-if="uncertain" role="alert">删除结果尚未确认。可重试原请求，或关闭并刷新回收站核对。</p>
    </template>
    <template #footer>
      <el-button :disabled="loading" @click="visible=false">关闭</el-button>
      <el-button type="danger" :disabled="!review || typed!==String(review.id)" :loading="loading" @click="submit">
        {{ uncertain ? '重试原请求' : '确认彻底删除' }}
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ref, shallowRef, onBeforeUnmount, watch } from 'vue';
import { ElMessage } from 'element-plus';
import { reviewProductPurge } from '@/api/productPurge';
import type { AdminProductCatalogItem } from '@/api/product';
const props=defineProps<{row:AdminProductCatalogItem;contextKey:string}>();
const emit=defineEmits<{saved:[]}>();
const visible=ref(false), loading=ref(false), typed=ref(''), uncertain=ref(false);
const review=shallowRef<Awaited<ReturnType<typeof reviewProductPurge>>>();
let current:AbortController|undefined;
function clear(){
  current?.abort(); current=undefined; review.value=undefined; typed.value='';
  visible.value=false; loading.value=false; uncertain.value=false;
}
async function open(){
  if (loading.value || visible.value) return;
  clear();
  const task=current=new AbortController();
  loading.value=true;
  try {
    const data=await reviewProductPurge(props.row,task.signal);
    if (!task.signal.aborted) {review.value=data; visible.value=true;}
  } catch {
    if (!task.signal.aborted) ElMessage.error('无法清理，请检查库存、订单、活动等关联或刷新后重试。');
  } finally {if (!task.signal.aborted) loading.value=false;}
}
async function submit(){
  const task=current, value=review.value;
  if (!task || loading.value || !visible.value || !value || typed.value!==String(value.id)) return;
  loading.value=true;
  try {
    await value.confirm(typed.value);
    if (!task.signal.aborted) {clear(); ElMessage.success('商品已彻底删除'); emit('saved');}
  } catch {
    if (!task.signal.aborted) uncertain.value=true;
  } finally {if (!task.signal.aborted) loading.value=false;}
}
watch([()=>props.row,()=>props.contextKey],clear,{flush:'sync'});
onBeforeUnmount(clear);
</script>
