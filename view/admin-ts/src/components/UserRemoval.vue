<template>
  <el-button link type="danger" :loading="loading" @click="open">撤销建档</el-button>
  <el-dialog v-model="visible" append-to-body title="撤销未使用的用户档案" width="min(450px, 94vw)"
    :close-on-click-modal="false" :close-on-press-escape="!loading" :show-close="!loading" @closed="clear">
    <template v-if="review">
      <strong>{{ review.nickname }}（UID {{ review.uid }}）</strong>
      <p>手机号尾号 {{ review.phone_tail }}</p>
      <p>将停用该账号和社区身份并解除手机号占用。此操作无法撤回。</p>
      <label>输入用户 UID {{ review.uid }} 确认撤销
        <el-input v-model="typed" :disabled="loading" autocomplete="off" inputmode="numeric" />
      </label>
      <p v-if="uncertain" role="alert">撤销结果尚未确认。可重试原请求，或关闭并刷新用户列表核对。</p>
    </template>
    <template #footer>
      <el-button :disabled="loading" @click="visible=false">关闭</el-button>
      <el-button type="danger" :disabled="!review || typed!==String(review.uid)" :loading="loading" @click="submit">
        {{ uncertain ? '重试原请求' : '确认撤销建档' }}
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ref, shallowRef, onBeforeUnmount, watch } from 'vue';
import { ElMessage } from 'element-plus';
import { reviewUserRemoval } from '@/api/userRemoval';
import type { AdminUser } from '@/types/admin';
const props=defineProps<{row:AdminUser;contextKey:string}>();
const emit=defineEmits<{saved:[]}>();
const visible=ref(false), loading=ref(false), typed=ref(''), uncertain=ref(false);
const review=shallowRef<Awaited<ReturnType<typeof reviewUserRemoval>>>();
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
    const data=await reviewUserRemoval(props.row,task.signal);
    if (!task.signal.aborted) {review.value=data; visible.value=true;}
  } catch {
    if (!task.signal.aborted) ElMessage.error('只能撤销后台建立且尚未使用的账号，请核对建档状态和业务关联。');
  } finally {if (!task.signal.aborted) loading.value=false;}
}
async function submit(){
  const task=current, value=review.value;
  if (!task || loading.value || !visible.value || !value || typed.value!==String(value.uid)) return;
  loading.value=true;
  try {
    await value.confirm(typed.value);
    if (!task.signal.aborted) {clear(); ElMessage.success('已撤销用户建档'); emit('saved');}
  } catch {
    if (!task.signal.aborted) uncertain.value=true;
  } finally {if (!task.signal.aborted) loading.value=false;}
}
watch([()=>props.row,()=>props.contextKey],clear,{flush:'sync'});
onBeforeUnmount(clear);
</script>
