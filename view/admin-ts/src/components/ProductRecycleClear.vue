<template>
  <el-button type="danger" plain :loading="loading" @click="open">清空自营商品回收站</el-button>
  <el-dialog v-model="visible" append-to-body title="清空自营商品回收站" width="min(560px, 94vw)"
    :close-on-click-modal="false" :close-on-press-escape="!loading" :show-close="!loading" @closed="clear">
    <template v-if="review">
      <p v-if="!review.list.length">没有已回收的平台自营商品。</p>
      <template v-else>
        <p>本次将永久删除以下全部 {{ review.list.length }} 件商品及其基础规格、详情和配置，无法恢复。列表筛选和分页不会缩小范围。</p>
        <ul>
          <li v-for="item in review.list" :key="item.id">
            ID {{ item.id }} · {{ item.store_name }} · 编码 {{ item.spu || '未填写' }} · {{ item.sku_count }} 个规格
          </li>
        </ul>
        <label>输入全部商品 ID 确认删除（{{ review.confirmation }}）
          <el-input v-model="typed" :disabled="loading || uncertain" autocomplete="off" />
        </label>
        <p v-if="uncertain" role="alert">删除结果未确认，可重试原请求或关闭后刷新核对。</p>
      </template>
    </template>
    <template #footer>
      <el-button :disabled="loading" @click="visible=false">关闭</el-button>
      <el-button v-if="review?.list.length" type="danger" :disabled="typed!==review.confirmation" :loading="loading" @click="submit">
        {{ uncertain ? '重试原请求' : '确认永久删除' }}
      </el-button>
    </template>
  </el-dialog>
</template>
<script setup lang="ts">
import { ref, shallowRef, onBeforeUnmount, watch } from 'vue';
import { ElMessage } from 'element-plus';
import { reviewRecycleBin } from '@/api/productRecycleClear';

const props=defineProps<{contextKey:string}>();
const emit=defineEmits<{saved:[]}>();
const visible=ref(false), loading=ref(false), typed=ref(''), uncertain=ref(false);
const review=shallowRef<Awaited<ReturnType<typeof reviewRecycleBin>>>();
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
    const data=await reviewRecycleBin(task.signal);
    if (!task.signal.aborted) {review.value=data; visible.value=true;}
  } catch {
    if (!task.signal.aborted) ElMessage.error('无法清空。请确认自营回收商品不超过 10 件，均为无库存、无业务关联的普通商品。');
  } finally {if (!task.signal.aborted) loading.value=false;}
}
async function submit(){
  const task=current, value=review.value;
  if (!task || loading.value || !visible.value || !value?.list.length || typed.value!==value.confirmation) return;
  loading.value=true;
  try {
    await value.confirm(typed.value);
    if (!task.signal.aborted) {clear(); ElMessage.success('已清理确认的自营商品'); emit('saved');}
  } catch {
    if (!task.signal.aborted) uncertain.value=true;
  } finally {if (!task.signal.aborted) loading.value=false;}
}
watch(()=>props.contextKey,clear,{flush:'sync'});
onBeforeUnmount(clear);
</script>
<style scoped>
ul { max-height: 35vh; overflow: auto; padding-left: 22px; overflow-wrap: anywhere; }
li { margin-bottom: 6px; }
</style>
