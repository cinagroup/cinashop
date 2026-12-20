<template>
  <div class="login-entry">
    <button type="button" :disabled="busy" @click="toggle">{{ open ? '关闭登录码' : '主管理员登录' }}</button>
    <div v-if="open">
      <p>仅交给本店已绑定的主管理员。在商城登录后，进入「门店经营统计」输入登录码和门店密码。登录码两分钟内有效，仅可使用一次。</p>
      <button v-if="!code" type="button" :disabled="busy" @click="issue">{{ busy ? '正在申请' : '确认申请登录码' }}</button>
      <input v-else readonly aria-label="门店一次性登录码" :value="code" @focus="select" />
      <p v-if="error" role="alert">{{ error }}</p>
    </div>
  </div>
</template>
<script setup lang="ts">
import { ref, watch, onBeforeUnmount, onMounted } from 'vue';
import { useAuthStore } from '@/stores/auth';
import { useRoute } from 'vue-router';
import { issueStoreCode } from '@/api/primaryStoreLogin';

const props = defineProps<{ id:number }>(), auth=useAuthStore(), route=useRoute();
const open=ref(false), busy=ref(false), code=ref(''), error=ref('');
let request:AbortController|undefined, timer:ReturnType<typeof setTimeout>|undefined;
function reset(){
  request?.abort();
  clearTimeout(timer);
  open.value=busy.value=false;
  code.value=error.value='';
}
function toggle(){ if (open.value) reset(); else open.value=true; }
function select(event:Event){ (event.target as HTMLInputElement).select(); }
async function issue(){
  if(!open.value || busy.value || code.value) return;
  const current=request=new AbortController();
  busy.value=true;
  error.value='';
  try{
    const result=await issueStoreCode(props.id,current.signal);
    if(current.signal.aborted) return;
    code.value=result.code;
    timer=setTimeout(reset, Math.max(0,Math.min(120000,result.expires_at*1000-Date.now())));
  }catch{
    if(!current.signal.aborted) error.value='申请失败，请核对主管理员账号、商城绑定和门店状态。';
  }finally{ if(!current.signal.aborted) busy.value=false; }
}
watch(()=>[props.id,auth.token,auth.userInfo?.id,auth.uniqueAuth.join(','),route.fullPath],reset,{flush:'sync'});
onMounted(()=>window.addEventListener('storage',reset));
onBeforeUnmount(()=>{window.removeEventListener('storage',reset);reset();});
</script>
<style scoped>
.login-entry{max-width:23rem;line-height:1.5}
input{width:100%;font-family:monospace}
button,input{padding:6px 8px}
</style>
