<template>
  <view v-if="manager.auth.isLoggedIn && manager.context.value" class="store-entry">
    <button @tap="toggle">{{ open ? '取消登录' : '使用门店主管理员登录码' }}</button>
    <view v-if="open">
      <text>请输入平台提供的本店登录码和门店密码。验证一次后登录码即失效。</text>
      <input v-model="code" placeholder="门店登录码" :disabled="busy" :maxlength="43" />
      <input v-model="password" password placeholder="门店密码" :disabled="busy" :maxlength="72" />
      <button :disabled="!code || !password || busy" @tap="submit">{{ busy ? '正在验证' : '登录门店' }}</button>
      <text v-if="error">{{ error }}</text>
    </view>
  </view>
</template>
<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import { createMerchantRequests, type MerchantRequests } from '@/api/merchantOrders';
import type { MerchantController } from '@/composables/useMerchantOrders';

const props=defineProps<{manager:MerchantController}>();
const open=ref(false),busy=ref(false),code=ref(''),password=ref(''),error=ref('');
let pending:MerchantRequests|undefined;
function reset(){
  pending?.abort();
  pending=undefined;
  code.value=password.value=error.value='';
  open.value=busy.value=false;
}
function toggle(){ if(open.value) reset(); else open.value=true; }
watch(()=>props.manager.context.value,reset,{flush:'sync'});
onBeforeUnmount(reset);
async function submit(){
  const manager=props.manager, context=manager.context.value, value=code.value.trim();
  if(!open.value || !context || !manager.current() || busy.value) return;
  const id=Number(value.split('.')[0]);
  const selected=context.data.stores.find(store=>store.store_id===id);
  if(!selected || !/^[1-9]\d{0,9}\.[a-zA-Z0-9_-]{32}$/u.test(value) || !password.value){
    error.value='请核对当前商城账号、门店和登录码。';
    return;
  }
  const scope=pending=createMerchantRequests(()=>manager.current() && context===manager.context.value && open.value);
  busy.value=true;
  error.value='';
  try {
    const request=scope.request<{actor_uid:number;store_id:number;staff_id:number}>(
      '/store/manager/order/login','POST',{code:value,password:password.value});
    password.value=code.value='';
    const result=await request;
    if(!scope.active()) return;
    if(result?.actor_uid!==scope.owner.uid || result.store_id!==id || result.staff_id!==selected.staff_id)
      throw Error('门店身份已变化');
    reset();
    manager.selectedStore.value=id;
    await manager.load();
  } catch {
    if(scope.active()) error.value='登录失败，请重新申请登录码并核对门店密码。';
  } finally {
    scope.abort();
    if(pending===scope){pending=undefined;busy.value=false;}
  }
}
</script>
<style scoped>
.store-entry{background:#fff;border-radius:16rpx;padding:20rpx;margin:12rpx 0}
input{padding:14rpx 12rpx;border:1px solid #d1d5db;margin:16rpx 0}
</style>
