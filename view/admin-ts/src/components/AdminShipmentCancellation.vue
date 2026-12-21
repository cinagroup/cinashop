<template>
  <el-collapse v-if="mayCancelShipment()" class="section">
    <el-collapse-item title="取消商家寄件" name="shipment">
      <p>仅适用于平台自营的待取件订单。取消寄件不会取消商城订单或发起退款。费用以服务商账单为准。</p>
      <el-input v-if="!submitted" v-model="reason" :disabled="busy || !!review" maxlength="100" placeholder="填写将发送给寄件服务商的取消原因" aria-label="取消寄件原因" />
      <el-button v-if="!review && !submitted" :disabled="busy || !reason.trim()" @click="run('preview')">核对寄件信息</el-button>
      <template v-if="review && !submitted">
        <p>商城订单 {{ review.order_id }}，服务商记录扣费金额 {{ review.amount }}。请再次输入商城订单号以确认。</p>
        <el-input v-model="confirmation" :disabled="busy" maxlength="32" aria-label="输入商城订单号确认取消寄件" />
        <el-button type="danger" :disabled="busy || confirmation !== orderNo" @click="run('commit')">确认取消寄件</el-button>
        <el-button :disabled="busy" @click="reset">放弃</el-button>
      </template>
      <el-button v-if="!review || submitted" :disabled="busy" @click="run('lookup')">查询原取消结果</el-button>
      <p role="status">{{ notice }}</p>
    </el-collapse-item>
  </el-collapse>
</template>

<script setup lang="ts">
import {ref,onBeforeUnmount} from 'vue';
import {createAdminSessionScope} from '@/utils/adminSessionScope';
import {shipmentCancellation,mayCancelShipment,type ShipmentReview} from '@/api/shipmentCancellation';
const props=defineProps<{id:number; orderNo:string}>();
const review=ref<ShipmentReview>(),reason=ref(''),confirmation=ref(''),notice=ref('');
const busy=ref(false),submitted=ref(false);
const scope=createAdminSessionScope(()=>{ reset(); notice.value='账号已变化，请重新打开订单。'; });
onBeforeUnmount(()=>scope.dispose());
const stateText={
  uncertain:'取消结果暂未确认，请查询原结果，勿重复提交。',
  accepted:'服务商已受理取消，请继续核对最终结果。',
  rejected:'服务商拒绝了取消请求，请核对寄件记录。',
  cancelled:'服务商已确认取消寄件。',
};
function reset() {
  review.value=undefined;
  reason.value=confirmation.value=notice.value='';
}
async function run(mode:'preview'|'commit'|'lookup') {
  if (busy.value || !scope.isCurrent() || !mayCancelShipment()) return;
  const prior=review.value,commit=mode==='commit';
  if (mode!=='lookup' && (submitted.value || !reason.value.trim() || !!prior!==commit)) return;
  if (commit && confirmation.value!==props.orderNo) return;
  busy.value=true;
  notice.value='';
  if (commit) submitted.value=true;
  try {
    const result=await shipmentCancellation(props.id,props.orderNo,prior?.request_id??crypto.randomUUID(),scope.signal,
      mode==='lookup'?undefined:reason.value.trim(),commit?prior:undefined);
    if (!scope.isCurrent()) return;
    if (result.preview) review.value=result;
    else {
      submitted.value=true;
      reset();
      notice.value=stateText[result.state]+(result.local_cancelled?' 本地回调已更新备货状态。':
        ['accepted','cancelled'].includes(result.state)?' 本地仍在等待寄件回调。':'');
    }
  } catch {
    if (scope.isCurrent()) notice.value=submitted.value?'未核实结果，请查询原取消记录。':'未能核对寄件信息或取消记录。';
  } finally { busy.value=false; }
}
</script>
