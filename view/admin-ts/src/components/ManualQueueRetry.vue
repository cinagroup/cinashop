<template>
  <el-dialog :model-value="true" :title="'重试发货任务 #' + row.id" width="min(720px, 94vw)"
    :close-on-click-modal="false" :show-close="!busy" :close-on-press-escape="!busy" @close="emit('close')">
    <p>只处理尚未发货的订单。请逐单核对交付信息，已成功的订单不会再次发货。</p>
    <p v-if="message" role="status">{{ message }}</p>
    <template v-if="review">
      <p v-for="item in review.orders" :key="item.id">
        订单 {{ item.order_id }} · {{ item.total_num }} 件
        <template v-if="row.type===9"> · 配送员 {{ item.delivery_name }}（UID {{ item.delivery_uid }}）</template>
        <template v-else-if="row.type===10"> · 虚拟交付内容 {{ item.content }}</template>
        <template v-else> · {{ item.delivery_name }} · {{ item.delivery_id }}</template>
      </p>
    </template>
    <template v-else-if="draft">
      <fieldset v-for="item in draft.entries" :key="item.id" :disabled="busy">
        <legend>订单 {{ item.order_id }}</legend>
        <el-input v-if="row.type===9" v-model.trim="item.rider" placeholder="平台配送员 UID" inputmode="numeric"
          :aria-label="item.order_id+' 配送员 UID'" :maxlength="10" :disabled="busy" />
        <el-input v-else-if="row.type===10" v-model="item.content" placeholder="本单虚拟交付内容" autocomplete="off"
          :aria-label="item.order_id+' 虚拟交付内容'" :maxlength="500" :disabled="busy" />
        <el-input v-else v-model.trim="item.code" placeholder="快递公司编码" :aria-label="item.order_id+' 快递公司编码'" :maxlength="50" :disabled="busy" />
        <el-input v-if="row.type===7" v-model.trim="item.number" placeholder="实际运单号" :aria-label="item.order_id+' 运单号'" :maxlength="64" :disabled="busy" />
      </fieldset>
    </template>
    <template #footer>
      <el-button :disabled="busy" @click="emit('close')">关闭</el-button>
      <el-button v-if="review && !uncertain" :disabled="busy" @click="review=undefined">修改交付信息</el-button>
      <el-button v-if="review" type="primary" :loading="busy" @click="submit">
        {{ uncertain ? '用原请求核对结果' : '确认发货并完成任务' }}
      </el-button>
      <el-button v-else type="primary" :loading="busy" @click="load">{{ draft ? '核对本批发货' : '读取待发订单' }}</el-button>
    </template>
  </el-dialog>
</template>
<script setup lang="ts">
import {onBeforeUnmount,ref,shallowRef} from 'vue';
import type {LegacyQueueItem} from '@/api/legacyRuntime';
import {loadManualRetry} from '@/api/manualQueueRetry';
const props=defineProps<{row:LegacyQueueItem}>();
const emit=defineEmits<{close:[];completed:[]}>();
type Draft=Awaited<ReturnType<typeof loadManualRetry>>;
const draft=ref<Draft>(),review=shallowRef<Awaited<ReturnType<Draft['review']>>>();
const message=ref(''),busy=ref(false),uncertain=ref(false);
const task=new AbortController();
function closeSession(){ task.abort(); emit('close'); }
window.addEventListener('admin-session-changed',closeSession);
onBeforeUnmount(()=>{task.abort();window.removeEventListener('admin-session-changed',closeSession);});
async function load(){
  if(task.signal.aborted || busy.value || review.value)return;
  busy.value=true;message.value='';
  try{
    if(!draft.value)draft.value=await loadManualRetry(props.row,task.signal);
    else review.value=await draft.value.review(draft.value.entries);
  }catch{message.value='无法核对待发订单。请检查任务状态、权限和交付信息。';}
  finally{busy.value=false;}
}
async function submit(){
  if(task.signal.aborted || busy.value || !review.value)return;
  busy.value=true;
  try{
    await review.value.confirm();
    if(!task.signal.aborted){review.value=undefined;emit('completed');}
  }catch{
    uncertain.value=true;
    message.value='结果未确认。请用原请求核对，避免重复发货。';
  }finally{busy.value=false;}
}
</script>
<style scoped>
fieldset { display: flex; gap: 12px; margin: 12px 0; border: 1px solid var(--el-border-color); border-radius: 6px; }
p, legend { overflow-wrap: anywhere; line-height: 1.6; }
@media (max-width: 600px) { fieldset { flex-direction: column; } }
</style>
