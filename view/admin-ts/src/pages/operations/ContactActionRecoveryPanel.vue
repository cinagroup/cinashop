<template>
  <section class="action-recovery" aria-labelledby="action-recovery-title">
    <div class="recovery-head">
      <div>
        <h3 id="action-recovery-title">人工处置结果核实</h3>
        <p>核实原请求的记录结果。业务处置提交尚未开放。</p>
      </div>
      <button type="button" :disabled="!eligible || !client || busy" @click="run('recover')">{{ busy ? '正在核实…' : '核实待确认请求' }}</button>
    </div>
    <p v-if="!client">当前浏览器无法启用持久恢复，请在可用环境继续核实。</p>
    <p v-else-if="!eligible">请先进入当前管理范围并读取动作台账。</p>
    <template v-else>
      <p role="status" aria-live="polite">{{ phaseText }}</p>
      <p v-if="failed || state.error" role="alert">暂时无法核实。原请求仍保留；请勿据此重新提交。</p>
      <p v-if="target">原请求：动作 #{{ target.actionId }} · 原版本 {{ target.actionVersion }} · {{ operationText(target.operation) }}</p>
      <template v-if="state.receipt">
        <p>已记录原请求：动作 #{{ state.receipt.actionId }} · 版本 {{ state.receipt.actionVersionBefore }} → {{ state.receipt.actionVersionAfter }} · {{ statusText(state.receipt.toStatus) }}</p>
        <p>这是处置记录回执，不代表已重新调用企微或完成新的发送。</p>
      </template>
      <p v-if="anotherRequest">服务端另有活动请求。当前核实和确认只针对上方原请求，其他请求会继续保留。</p>
      <p v-if="state.canVoid">永久取消会阻止原请求迟到写入；只有服务端确认取消后才释放匹配的本地记录。</p>
      <div class="recovery-actions">
        <button v-if="state.canAcknowledge" type="button" :disabled="busy" @click="run('acknowledge')">确认已核对原请求回执</button>
        <button v-if="state.canVoid" type="button" :disabled="busy" @click="run('voidPending')">永久取消原未提交请求</button>
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import {computed,onBeforeUnmount,ref,shallowRef,watch} from 'vue';
import type {ActionRecoveryState,ContactActionDecisionClient} from '@/api/contactActionDecision';
const props=defineProps<{client:ContactActionDecisionClient|null;eligible:boolean}>();
const empty:ActionRecoveryState=Object.freeze({phase:'idle',pending:null,reservation:null,receipt:null,error:false,canAcknowledge:false,canVoid:false});
const state=shallowRef<ActionRecoveryState>(empty),busy=ref(false),failed=ref(false);
let stop:(()=>void)|null=null,version=0;
watch(()=>props.client,client=>{version++;stop?.();stop=null;state.value=client?.getState()??empty;if(client)stop=client.subscribe(()=>{state.value=client.getState();});},{immediate:true,flush:'sync'});
watch(()=>props.eligible,()=>{version++;failed.value=false;},{flush:'sync'});
const target=computed(()=>state.value.pending??state.value.reservation);
const anotherRequest=computed(()=>!!state.value.pending&&!!state.value.reservation&&state.value.pending.requestId!==state.value.reservation.requestId);
const phaseText=computed(()=>({idle:'尚未核实原请求。',ready:'当前未发现待确认请求。',reserved:'原请求已预留；仍需核实结果，不会自动重发。',uncertain:'原请求结果尚未确认；未找到回执不代表没有生效。','awaiting-ack':'原请求回执已确认，请核对后确认收讫。',committed:'已确认原请求回执。',voided:'服务端已永久取消原请求。',occupied:'仍有活动请求需要核实，不会自动重发。'} satisfies Record<ActionRecoveryState['phase'],string>)[state.value.phase]);
const operationNames:Readonly<Record<string,string>>={CONFIRM_SUCCEEDED:'对账确认成功',RETRY_WITH_RISK:'接受风险并重试',CLOSE:'关闭动作'};
const operationText=(op:string)=>operationNames[op]??'待核实';
const statusNames:Readonly<Record<string,string>>={SUCCEEDED:'成功',RETRYABLE:'可重试',CLOSED:'已关闭'};
const statusText=(status:string)=>statusNames[status]??'待核实';
async function run(action:'recover'|'acknowledge'|'voidPending') {
 const client=props.client,ticket=version;
 if(!client||!props.eligible||busy.value)return;
 const current=client.getState();if(action==='acknowledge'&&!current.canAcknowledge||action==='voidPending'&&!current.canVoid)return;
 busy.value=true;failed.value=false;
 try{await client[action]();}catch{if(ticket===version)failed.value=true;}finally{busy.value=false;}
}
onBeforeUnmount(()=>{version++;stop?.();stop=null;});
</script>

<style scoped>
.action-recovery{margin-top:18px;padding:18px;border:1px solid #dce3ed;border-radius:10px;background:#f8fafc;color:#334155}
.recovery-head{display:flex;align-items:center;justify-content:space-between;gap:16px}.recovery-head h3{margin:0;font-size:16px}.action-recovery p{line-height:1.6;margin:8px 0;overflow-wrap:anywhere}.recovery-head p{color:#64748b;font-size:13px}.recovery-actions{display:flex;flex-wrap:wrap;gap:10px}
button{min-height:38px;padding:8px 12px;border:1px solid #b8c5d7;border-radius:6px;background:white;color:#253c5d;cursor:pointer;font:inherit;font-size:13px}button:hover:not(:disabled){border-color:#5279aa}button:focus-visible{outline:3px solid #9ac2f2;outline-offset:2px}button:disabled{cursor:default;opacity:.55}
@media(max-width:640px){.action-recovery{padding:14px}.recovery-head{align-items:stretch;flex-direction:column;gap:8px}.recovery-actions{flex-direction:column}}
</style>
