<template>
  <section aria-label="取消配送原因">
    <el-button :disabled="busy || spent" :loading="loading" @click="load">{{ choices ? '重新读取原因表单' : '查看取消原因表单' }}</el-button>
    <p v-if="message" role="status">{{ message }}</p>
    <template v-if="choices">
      <p>读取和复制原因不会取消配送。</p>
      <el-form label-position="top" :disabled="busy || spent">
        <el-form-item v-if="choices.length" label="达达取消原因" required>
          <el-select v-model="selected" placeholder="请选择取消原因">
            <el-option v-for="row in choices" :key="row.id" :value="row.id" :label="row.reason" />
          </el-select>
        </el-form-item>
        <el-form-item :label="choices.length ? '补充说明（选择其他时请填写）' : 'UU 取消原因'" :required="needsText">
          <el-input v-model="note" type="textarea" maxlength="255" show-word-limit />
        </el-form-item>
        <el-button :disabled="!draft" @click="copy">复制原因</el-button>
        <template v-if="mayCancelDada(record) && !spent">
          <el-button v-if="!review" :disabled="!choice || !note.trim()" @click="preview">核对达达配送单</el-button>
          <div v-else>
            <p>配送单 {{ review.delivery_no }} · {{ review.reason }} · {{ review.note }}</p>
            <p>达达未提供锁定报价。确认后可能产生扣费，订单付款不会自动退回。</p>
            <el-checkbox v-model="accepted">我确认取消此单配送并接受达达实际扣费</el-checkbox>
            <el-button type="danger" :disabled="!accepted" @click="submit">确认取消配送</el-button>
          </div>
        </template>
      </el-form>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { mayCancelDada, reviewDadaCancellation } from '@/api/cityCancellation';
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
const review=shallowRef<Awaited<ReturnType<typeof reviewDadaCancellation>>>();
const accepted=ref(false), busy=ref(false), spent=ref(false);
function resetReview(){review.value=undefined;accepted.value=false;}
watch([selected,note,()=>props.record.id,()=>props.record.delivery_no,()=>props.record.status],resetReview,{flush:'sync'});

async function preview(){
  if(busy.value || spent.value || !choice.value || !note.value.trim() || !controller)return;
  const signal=controller.signal,selectedId=choice.value.id,reason=note.value.trim();
  busy.value=true;message.value='';resetReview();
  try {
    const result=await reviewDadaCancellation(props.record,choice.value,reason,signal);
    if(!signal.aborted && selectedId===choice.value?.id && reason===note.value.trim())review.value=result;
  } catch {if(!signal.aborted)message.value='核对失败，请刷新配送详情并核实权限、原因及状态。';}
  finally {busy.value=false;}
}
async function submit(){
  const current=review.value;
  if(!current || !accepted.value || busy.value || spent.value || !controller)return;
  if(current.expires_at*1000<=Date.now()){resetReview();message.value='核对已过期，请重新核对。';return;}
  const signal=controller.signal;
  spent.value=true;busy.value=true;
  const reference='请求编号 '+current.request_id+'。';
  message.value=reference+'正在提交，请勿重复操作。';
  try{
    const result=await current.confirm(accepted.value);
    if(signal.aborted)return;
    const status=result.provider_cancelled?'达达查单已确认取消，请刷新核对本地履约状态。':
      result.submission==='ACCEPTED'?'达达已受理，取消状态待核对。':'提交结果未知，请核对原单，勿重复提交。';
    const fee=result.fee_disputed?'渠道扣费记录不一致，请人工核对。':
      result.deduct_fee===null?'扣费待核实。':'渠道返回扣费 '+result.deduct_fee+' 元。';
    message.value=status+fee+reference;
  }catch{if(!signal.aborted)message.value=reference+'未能核实结果，请核对原单，勿重复提交。';}
  finally{busy.value=false;resetReview();}
}
async function load() {
  if(busy.value || spent.value)return;
  resetReview();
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
