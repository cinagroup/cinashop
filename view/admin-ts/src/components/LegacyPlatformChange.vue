<template>
  <details v-if="allowed.length">
    <summary>修改旧一号通平台账号</summary>
    <p>请先登录一号通。操作只使用服务端预置的变更信息。提交后原平台登录会失效，结果未确认时请联系服务商，勿重复提交。</p>
    <fieldset :disabled="busy">
      <label>变更项目
        <select v-model="kind">
          <option v-for="op in allowed" :key="op" :value="op">{{ op==='phone'?'换绑手机号':'修改密码' }}</option>
        </select>
      </label>
      <template v-if="checking">
        <label>原请求编号 <input v-model="id" autocomplete="off" maxlength="36" /></label>
        <button type="button" :disabled="!ready" @click="submit">核对本地回执</button>
        <button type="button" @click="select(false)">返回</button>
      </template>
      <template v-else>
        <label>平台账号 <input v-model="account" autocomplete="off" maxlength="64" /></label>
        <label>{{ kind==='phone'?'新手机号':'当前绑定手机号' }}
          <input v-model="phone" autocomplete="off" type="tel" maxlength="11" inputmode="numeric" />
        </label>
        <button type="button" :disabled="!valid || cooldown>0" @click="send">
          {{ cooldown ? cooldown+' 秒后可重发' : '确认发送验证码' }}
        </button>
        <template v-if="challenge">
          <label>验证码 <input v-model="code" type="password" inputmode="numeric" maxlength="8" autocomplete="one-time-code" /></label>
          <label><input type="checkbox" v-model="confirmed" />
            {{ kind==='phone'?'确认换绑至上述手机号':'确认启用服务端预置的新密码' }}
          </label>
          <button type="button" :disabled="!ready" @click="submit">提交变更</button>
        </template>
        <button type="button" @click="select(true)">核对已有请求</button>
      </template>
    </fieldset>
    <p role="status">{{ message }}</p>
  </details>
</template>
<script setup lang="ts">
import { computed,onBeforeUnmount,ref,watch } from 'vue';
import { useRoute } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { getToken } from '@/utils/auth';
import { onePassCode } from '@/api/onePassVerification';
import { changeAccount,type Operation } from '@/api/legacyPlatformChange';

const emit=defineEmits<{changed:[]}>();
const auth=useAuthStore(), route=useRoute();
function can(op:Operation) {
  return !!auth.token && auth.token===getToken() && !!auth.userInfo && (auth.userInfo.level===0 ||
    ['serve_'+op+'.manage','serve_login.manage','serve_captcha.manage','serve_account.view','express.manage',
      'waybill.manage','notification.manage','sms_account.view'].every(key=>auth.uniqueAuth.includes(key)));
}
const allowed=computed(()=>(['phone','password'] as const).filter(can));
const kind=ref<Operation>(allowed.value[0]??'phone');
const id=ref(''),phone=ref(''),account=ref(''),code=ref(''),challenge=ref(''),message=ref('');
const checking=ref(false),busy=ref(false),confirmed=ref(false),cooldown=ref(0);
const valid=computed(()=>/^1[3-9]\d{9}$/u.test(phone.value) && /^[A-Za-z0-9_.@-]{5,64}$/u.test(account.value));
const ready=computed(()=>!busy.value && (checking.value?
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(id.value):
  valid.value && confirmed.value && !!challenge.value && /^\d{4,8}$/u.test(code.value)));
let active:AbortController|undefined,timer:ReturnType<typeof setInterval>|undefined;
function clearChallenge() {
  active?.abort();
  active=undefined;
  busy.value=confirmed.value=false;
  message.value=code.value=challenge.value='';
}
function select(check:boolean) {
  clearChallenge();
  checking.value=check;
  phone.value=account.value=id.value='';
}
function reset() {
  clearInterval(timer);
  cooldown.value=0;
  kind.value=allowed.value[0]??'phone';
  select(false);
}
watch([account,phone,id],clearChallenge,{flush:'sync'});
watch(kind,()=>select(false),{flush:'sync'});
watch(()=>[auth.token,auth.userInfo,auth.uniqueAuth,route.fullPath],reset,{flush:'sync',deep:true});
onBeforeUnmount(reset);

async function send() {
  if (busy.value || checking.value || cooldown.value || !valid.value || !can(kind.value)) return;
  clearChallenge();
  const request=crypto.randomUUID(), controller=active=new AbortController();
  busy.value=true;
  cooldown.value=60;
  clearInterval(timer);
  const until=Date.now()+60000;
  timer=setInterval(()=>{
    cooldown.value=Math.max(0,Math.ceil((until-Date.now())/1000));
    if (!cooldown.value) clearInterval(timer);
  },1000);
  try {
    await onePassCode(phone.value,{kind:'serve'},request,controller.signal);
    if (controller.signal.aborted || !can(kind.value)) return;
    challenge.value=request;
    message.value='已发送，请在五分钟内提交。';
  } catch {
    if (!controller.signal.aborted) message.value='未确认发送结果，请稍后核对。';
  } finally {
    if (active===controller) {active=undefined;busy.value=false;}
  }
}
async function submit() {
  if (!can(kind.value) || !ready.value) return;
  const request=checking.value?id.value:crypto.randomUUID(), controller=active=new AbortController();
  const input=checking.value?undefined:{account:account.value,phone:phone.value,code:code.value,challenge:challenge.value};
  busy.value=true;
  code.value=challenge.value=message.value='';
  confirmed.value=false;
  try {
    await changeAccount(kind.value,request,controller.signal,input);
    if (controller.signal.aborted || !can(kind.value)) return;
    select(false);
    message.value='已确认变更受理回执，请核实服务配置后重新登录。请求编号 '+request;
    emit('changed');
  } catch {
    if (controller.signal.aborted) return;
    select(true);
    id.value=request;
    message.value='未确认变更，请核对回执或联系服务商。请求编号 '+request;
    if (input) emit('changed');
  } finally {
    if (active===controller) {active=undefined;busy.value=false;}
  }
}
</script>
<style scoped>
details { margin:12px 0; overflow-wrap:anywhere; }
summary,button { cursor:pointer; }
fieldset { display:flex; align-items:center; flex-wrap:wrap; gap:12px; }
input,button,select { padding:6px; }
</style>
