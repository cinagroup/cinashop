<template>
  <details v-if="canLogin || canLogout">
    <summary>管理平台短信账号连接</summary>
    <p>更改会影响所有管理员的短信目录、模板申请和签名设置。不会退出当前后台账号或改变订单通知投递。</p>
    <fieldset :disabled="busy">
      <template v-if="!mode">
        <button v-if="canLogin" type="button" @click="choose('preview')">登录短信账号</button>
        <button v-if="canLogout" type="button" @click="choose('logout')">退出短信账号</button>
      </template>
      <template v-else>
        <label v-if="mode==='preview'">服务端已配置的账号
          <input v-model="account" maxlength="64" autocomplete="off" placeholder="请输入账号，无需密钥" />
        </label>
        <template v-if="mode==='login' && plan">
          <p>核对通过。登录时会领取以下 {{ plan.templates.length }} 个公共模板。已领取的模板无法通过取消登录撤回。</p>
          <ul v-if="plan.templates.length">
            <li v-for="item in plan.templates" :key="item.id">
              <strong>{{ item.title }}</strong> · {{ item.templateid }} · {{ item.type }}
              <span v-if="!item.status">（已锁定）</span>
              <p>{{ item.content }}</p>
            </li>
          </ul>
          <p v-if="locked">包含锁定的模板，请先与服务商核对。</p>
          <label><input type="checkbox" v-model="confirmed" />确认领取上述模板并登录平台短信账号</label>
        </template>
        <label v-if="mode==='logout'">
          <input type="checkbox" v-model="confirmed" />确认退出平台短信账号，停止后台账号查询和设置
        </label>
        <button type="button" :disabled="!ready" @click="submit">
          {{ mode==='preview' ? '核对账号及模板' : mode==='logout' ? '确认退出' : retry ? '按原编号继续核对' : '确认登录' }}
        </button>
        <button type="button" @click="reset">取消</button>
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
import { smsConnection, type Plan, type Step } from '@/api/smsConnection';

const emit = defineEmits<{ changed:[] }>();
const auth = useAuthStore(), route = useRoute();
const can = (logout:boolean) => !!auth.token && auth.token===getToken() && !!auth.userInfo &&
  (auth.userInfo.level===0 || ['notification.manage','sms_login.view','sms_account.view',
    ...(logout?['sms_logout.manage']:['sms_connect.manage','sms_public_templates.view'])].every(key=>auth.uniqueAuth.includes(key)));
const canLogin = computed(()=>can(false)), canLogout = computed(()=>can(true));
const mode = ref<Step>(), account = ref(''), id = ref(''), plan = ref<Plan>();
const busy = ref(false), confirmed = ref(false), message = ref(''), retry = ref(false);
const locked = computed(()=>plan.value?.templates.some(t=>t.status!==1));
const ready = computed(()=>!!mode.value && !busy.value && (mode.value==='preview'
  ? /^[a-zA-Z0-9_.@-]{5,64}$/u.test(account.value)
  : confirmed.value && (mode.value==='logout' || (!!plan.value && !locked.value))));
let current:AbortController|undefined;
function reset() {
  current?.abort();
  current = undefined;
  mode.value = plan.value = undefined;
  account.value = message.value = id.value = '';
  busy.value = confirmed.value = retry.value = false;
}
function choose(step:'logout'|'preview') {
  if (mode.value || !can(step==='logout')) return;
  reset();
  mode.value = step;
}
watch(()=>[auth.token,auth.userInfo,auth.uniqueAuth,route.fullPath],reset,{flush:'sync',deep:true});
onBeforeUnmount(reset);
async function submit() {
  const step = mode.value;
  if (!step || !ready.value || !can(step==='logout')) return;
  if (!id.value || step==='preview') id.value=crypto.randomUUID();
  const controller = current = new AbortController();
  const request = id.value;
  busy.value = true;
  message.value = '正在核对短信连接…';
  try {
    let previous = (plan.value?.templates.length??0)+1;
    while (true) {
      const result = await smsConnection(step,request,account.value,plan.value,controller.signal);
      if (controller.signal.aborted || !can(step==='logout')) return;
      if ('plan' in result) {
        plan.value=result;
        mode.value='login';
        message.value='';
        return;
      }
      if (step==='logout' || result.is_login) {
        reset();
        message.value=(step==='logout'?'已退出短信账号。':'短信账号已登录。')+'请求编号 '+request;
        emit('changed');
        return;
      }
      if (!result.remaining || result.remaining>=previous) throw Error('等待模板状态确认');
      previous=result.remaining;
      message.value='正在核对模板领取状态，剩余 '+previous+' 项。';
    }
  } catch {
    if (!controller.signal.aborted) {
      retry.value=step==='login';
      if (step!=='preview') emit('changed');
      message.value=step==='preview'?'无法核对账号或公共模板，请检查配置。':'操作结果未确认，请按原编号核对。请求编号 '+request;
    }
  } finally {
    if (current===controller) { current=undefined; busy.value=false; }
  }
}
</script>
<style scoped>
details { margin:12px 0; overflow-wrap:anywhere; }
summary,button { cursor:pointer; }
fieldset { display:flex; align-items:center; flex-wrap:wrap; gap:12px; }
ul { width:100%; max-height:16rem; overflow:auto; }
input,button { padding:6px; }
</style>
