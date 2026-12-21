<template>
  <el-dialog :model-value="true" width="min(620px, 94vw)" :title="(stopping?'停止待签发面单':'重试电子面单')+' #'+row.id"
    :close-on-click-modal="false" :close-on-press-escape="!busy" :show-close="!busy" @close="emit('close')">
    <p v-if="stopping">仅停止本平台已受理、尚未请求承运商的任务。不会取消已签发的面单。停止后未发货的订单会回到失败列表。</p>
    <p v-else>按平台当前默认承运商、发件资料和模板重新申请面单。承运商签发可能产生费用。受理后请在任务列表核对进度。</p>
    <p v-if="message" role="status">{{message}}</p>
    <template v-if="review">
      <p v-if="!stopping">承运商 {{review.carrier}}</p>
      <ul>
        <li v-for="order in review.orders" :key="order.id">
          订单 {{order.order_id}} · {{stopping?'面单任务 #'+order.job_id:order.total_num+' 件'}}
        </li>
      </ul>
    </template>
    <template #footer>
      <el-button :disabled="busy" @click="emit('close')">关闭</el-button>
      <el-button v-if="!review" :loading="busy" type="primary" @click="check">核对待处理订单</el-button>
      <el-button v-else :type="stopping?'danger':'primary'" :loading="busy" @click="submit">
        {{uncertain?'用原请求核对结果':stopping?'确认停止以上面单':'确认加入签发队列'}}
      </el-button>
    </template>
  </el-dialog>
</template>
<script setup lang="ts">
import {onBeforeUnmount,ref,shallowRef} from 'vue';
import type {LegacyQueueItem} from '@/api/legacyRuntime';
import {reviewQueueWaybill} from '@/api/queueWaybill';
const props=defineProps<{row:LegacyQueueItem}>();
const emit=defineEmits<{close:[];completed:[]}>();
const stopping=props.row.status===1;
const busy=ref(false),message=ref(''),uncertain=ref(false);
const review=shallowRef<Awaited<ReturnType<typeof reviewQueueWaybill>>>();
const task=new AbortController();
function closeSession(){task.abort();emit('close');}
window.addEventListener('admin-session-changed',closeSession);
onBeforeUnmount(()=>{task.abort();window.removeEventListener('admin-session-changed',closeSession);});
async function check(){
  if(busy.value || task.signal.aborted || review.value)return;
  busy.value=true;message.value='';
  try{
    const result=await reviewQueueWaybill(props.row,task.signal);
    if(!task.signal.aborted && result.stop===stopping)review.value=result;
  }catch{message.value='无法核对这一批面单。请检查任务来源、签发状态、配置和权限。';}
  finally{busy.value=false;}
}
async function submit(){
  if(busy.value || task.signal.aborted || !review.value)return;
  busy.value=true;
  try{
    await review.value.confirm();
    if(!task.signal.aborted){review.value=undefined;emit('completed');}
  }catch{
    uncertain.value=true;
    message.value='结果未确认。请用原请求核对，避免重复申请。';
  }finally{busy.value=false;}
}
</script>
<style scoped>
p,li {line-height:1.65;overflow-wrap:anywhere;}
</style>
