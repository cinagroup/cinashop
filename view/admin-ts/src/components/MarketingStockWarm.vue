<template>
  <el-card v-if="allowed" shadow="never" class="stock-warm">
    <strong>营销商品库存预热</strong>
    <p>预读平台秒杀、砍价、拼团、积分商品、优惠套餐、新人专享和预售的库存与规格。此操作将增加数据库读取量，不会变更库存。</p>
    <el-button v-if="!confirming" @click="prepare">预热库存</el-button>
    <template v-else>
      <el-button type="primary" :loading="busy" @click="submit">确认预热</el-button>
      <el-button :disabled="busy" @click="reset">取消</el-button>
    </template>
    <p v-if="message" role="status">{{ message }}</p>
  </el-card>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useAuthStore } from '@/stores/auth';
import { useRoute } from 'vue-router';
import { stockWarmGrants, warmMarketingStock } from '@/api/marketingStockWarm';
const auth=useAuthStore(), route=useRoute();
const allowed=computed(()=>!!auth.token && auth.userInfo?.division_id===0 &&
  (auth.userInfo.level===0 || stockWarmGrants.every(key=>auth.uniqueAuth.includes(key))));
const confirming=ref(false),busy=ref(false),message=ref('');
let active:AbortController|undefined;
function prepare(){ if(allowed.value && !busy.value){message.value='';confirming.value=true;} }
function reset(){
  active?.abort();
  active=undefined;
  message.value='';
  confirming.value=busy.value=false;
}
async function submit(){
  if(!confirming.value || !allowed.value || busy.value) return;
  const controller=active=new AbortController();
  busy.value=true;
  try{
    const data=await warmMarketingStock(controller.signal);
    if(active===controller) message.value=data.rows
      ? `已预读 ${data.rows} 条库存相关记录。共享缓冲区命中 ${data.shared_hits} 次，读入 ${data.shared_reads} 个块。`
      : '没有符合条件的营销库存记录。';
  }catch{
    if(active===controller) message.value='未确认完成，请核对操作日志后再试。';
  }finally{
    if(active===controller){active=undefined;confirming.value=busy.value=false;}
  }
}
watch(()=>[allowed.value,auth.userInfo?.id,auth.token,auth.uniqueAuth.join(','),route.fullPath],reset,{flush:'sync'});
onMounted(()=>window.addEventListener('storage',reset));
onBeforeUnmount(()=>{window.removeEventListener('storage',reset);reset();});
</script>
<style scoped>
.stock-warm{margin:12px 0}
.stock-warm p{font-size:14px;line-height:1.5}
</style>
