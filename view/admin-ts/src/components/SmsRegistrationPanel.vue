<template>
  <details v-if="allowed">
    <summary>{{ platform?'注册一号通平台账号':'注册平台短信账号' }}</summary>
    <p v-if="platform">使用服务端预配置的手机号作为一号通账号。注册会把该手机号和验证码提交给服务商，完成后请另行登录。</p>
    <p v-else>仅支持服务端预设的账号、手机号和域名。注册会向短信服务商提交这些信息及签名，完成后请另行登录。</p>
    <fieldset :disabled="busy">
      <template v-if="!checking">
        <label v-if="!platform">账号 <input v-model="account" maxlength="64" autocomplete="off" /></label>
        <label v-if="!platform">商城域名 <input v-model="url" type="url" maxlength="253" placeholder="https://shop.example.com" /></label>
        <label v-if="!platform">注册签名 <input v-model="sign" maxlength="8" placeholder="至多八个字" /></label>
        <label>手机号 <input v-model="phone" type="tel" inputmode="numeric" maxlength="11" autocomplete="off" /></label>
        <button type="button" :disabled="!valid || cooldown>0" @click="send">
          {{ cooldown ? cooldown+' 秒后可重发' : '确认发送注册验证码' }}
        </button>
        <template v-if="challenge">
          <label>验证码 <input v-model="code" type="password" inputmode="numeric" maxlength="8" autocomplete="one-time-code" /></label>
          <label><input v-model="confirmed" type="checkbox" />确认向服务商注册上述账号</label>
          <button type="button" :disabled="!ready" @click="submit">提交注册</button>
        </template>
        <button type="button" @click="switchMode(true)">核对已有请求</button>
      </template>
      <template v-else>
        <label>注册请求编号 <input v-model="id" maxlength="36" autocomplete="off" /></label>
        <button type="button" :disabled="!ready" @click="submit">仅核对本地回执</button>
        <button type="button" @click="switchMode(false)">返回注册</button>
      </template>
    </fieldset>
    <p role="status">{{ message }}</p>
  </details>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { getToken } from '@/utils/auth';
import { onePassCode } from '@/api/onePassVerification';
import { registerPlatform } from '@/api/legacyPlatformRegistration';
import { registerSms } from '@/api/smsRegistration';

const props=defineProps<{platform?:boolean}>();
const platform=props.platform===true;
const auth = useAuthStore(), route = useRoute();
const authorized = () => !!auth.userInfo && !!auth.token && auth.token===getToken() && (auth.userInfo.level===0 ||
  ['notification.manage','sms_account.view',...(platform ?
    ['serve_captcha.manage','serve_register.manage','express.manage','waybill.manage','serve_account.view'] :
    ['sms_captcha.manage','sms_register.manage'])].every(key=>auth.uniqueAuth.includes(key)));
const allowed = computed(authorized);
const account = ref(''), url = ref(''), sign = ref(''), phone = ref(''), code = ref(''), challenge = ref('');
const checking = ref(false), id = ref(''), confirmed = ref(false), busy = ref(false), message = ref(''), cooldown = ref(0);
const valid = computed(()=>/^1[3-9]\d{9}$/u.test(phone.value) && (platform ||
  (/^[A-Za-z0-9_.@-]{5,64}$/u.test(account.value) &&
  /^(?=.*[a-zA-Z\p{Script=Han}])[a-zA-Z0-9\p{Script=Han}]{1,8}$/u.test(sign.value) &&
  /^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/u.test(url.value))));
const ready = computed(()=>!busy.value && (checking.value ?
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(id.value) :
  valid.value && confirmed.value && !!challenge.value && /^\d{4,8}$/u.test(code.value)));
let active:AbortController|undefined, timer:ReturnType<typeof setInterval>|undefined;
function clearChallenge() {
  active?.abort();
  active=undefined;
  busy.value=confirmed.value=false;
  challenge.value=code.value=message.value='';
}
watch([account,url,sign,phone,id],clearChallenge,{flush:'sync'});
function switchMode(check:boolean) {
  clearChallenge();
  account.value=url.value=sign.value=phone.value=id.value='';
  checking.value=check;
}
function reset() {
  switchMode(false);
  clearInterval(timer);
  cooldown.value=0;
}
watch(()=>[auth.token,auth.userInfo,auth.uniqueAuth,route.fullPath],reset,{flush:'sync',deep:true});
onBeforeUnmount(reset);

async function send() {
  if (busy.value || checking.value || !authorized() || !valid.value || cooldown.value) return;
  clearChallenge();
  const request=crypto.randomUUID(), controller=active=new AbortController();
  busy.value=true;
  cooldown.value=60;
  const until=Date.now()+60000;
  clearInterval(timer);
  timer=setInterval(()=>{
    cooldown.value=Math.max(0,Math.ceil((until-Date.now())/1000));
    if (!cooldown.value) clearInterval(timer);
  },1000);
  try {
    await onePassCode(phone.value,{kind:platform?'serve':'sms'},request,controller.signal);
    if (controller.signal.aborted || !authorized()) return;
    challenge.value=request;
    message.value='已发送，请在五分钟内完成注册。';
  } catch {
    if (!controller.signal.aborted) message.value='未确认发送结果，请稍后核对。';
  } finally {
    if (active===controller) {active=undefined;busy.value=false;}
  }
}
async function submit() {
  if (!ready.value || !authorized()) return;
  const request=checking.value?id.value:crypto.randomUUID(), controller=active=new AbortController();
  const application=checking.value ? undefined : {account:account.value,url:url.value,sign:sign.value,
    phone:phone.value,code:code.value,challenge:challenge.value};
  code.value=challenge.value=message.value='';
  confirmed.value=false;
  busy.value=true;
  try {
    if (platform) await registerPlatform(request,controller.signal,application);
    else await registerSms(request,controller.signal,application);
    if (controller.signal.aborted || !authorized()) return;
    switchMode(false);
    message.value='已确认注册，请另行登录'+(platform?'一号通账号':'短信账号')+'。请求编号 '+request;
  } catch {
    if (controller.signal.aborted) return;
    switchMode(true);
    id.value=request;
    message.value='未确认注册，请核对回执或联系服务商，勿重复提交。请求编号 '+request;
  } finally {
    if (active===controller) {active=undefined;busy.value=false;}
  }
}
</script>
<style scoped>
details { margin:12px 0; overflow-wrap:anywhere; }
summary,button { cursor:pointer; }
fieldset { display:flex; align-items:center; flex-wrap:wrap; gap:12px; }
input,button { padding:6px; }
</style>
