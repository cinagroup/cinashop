<template>
  <el-card shadow="never" aria-label="同步历史云存储清单">
    <div class="inventory-tools">
      <strong>同步云存储空间</strong>
      <el-select v-model="type" aria-label="存储平台" style="width: 160px" :disabled="busy">
        <el-option :value="2" label="七牛" /><el-option :value="3" label="阿里云 OSS" /><el-option :value="4" label="腾讯云 COS" />
      </el-select>
      <el-button :loading="busy" @click="load">核对云端清单</el-button>
    </div>
    <p>只登记空间名称和地域。新增空间保持停用，当前 R2 存储不变。</p>
    <p v-if="message" role="status">{{ message }}</p>
    <template v-if="review && review.additions.length">
      <p>云端共 {{ review.total }} 个空间，将新增 {{ review.additions.length }} 个。已有记录不会被覆盖或删除。</p>
      <el-table :data="review.additions" max-height="280" size="small">
        <el-table-column prop="name" label="空间名称" /><el-table-column prop="region" label="地域" />
      </el-table>
      <el-button type="primary" :loading="busy" @click="submit">{{ retry ? '使用原请求核对同步结果' : '确认登记这些空间' }}</el-button>
    </template>
  </el-card>
</template>
<script setup lang="ts">
import {onBeforeUnmount,ref,shallowRef,watch} from 'vue';
import {previewInventory} from '@/api/storageInventory';
const emit=defineEmits<{changed:[]}>();
const type=ref(2),busy=ref(false),message=ref(''),retry=ref(false);
const review=shallowRef<Awaited<ReturnType<typeof previewInventory>>>();
let task:AbortController|undefined;
watch(type,()=>{task?.abort();review.value=undefined;retry.value=false;message.value='';},{flush:'sync'});
async function load(){
  if(busy.value)return;
  task?.abort();
  const signal=(task=new AbortController()).signal;
  review.value=undefined;message.value='';retry.value=false;busy.value=true;
  try{
    const data=await previewInventory(type.value,signal);
    if(signal.aborted)return;
    review.value=data;
    if(!data.additions.length)message.value='云端的 '+data.total+' 个空间均已登记。';
  }catch{
    if(!signal.aborted)message.value='未能核对清单，请检查读取授权、同名空间及附件引用。';
  }finally{busy.value=false;}
}
async function submit(){
  if(busy.value || !review.value || type.value!==review.value.type || !review.value.additions.length || !task)return;
  const signal=task.signal;
  busy.value=true;
  try{
    const result=await review.value.confirm();
    if(signal.aborted)return;
    review.value=undefined;retry.value=false;
    message.value='已登记 '+result.added+' 个停用空间。';
    emit('changed');
  }catch{
    if(!signal.aborted){retry.value=true;message.value='同步结果未确认。可使用原请求重试，若清单已变化请重新核对。';}
  }finally{busy.value=false;}
}
onBeforeUnmount(()=>task?.abort());
</script>
<style scoped>
.inventory-tools { display:flex; flex-wrap:wrap; align-items:center; gap:12px; }
p { line-height:1.5; color:var(--el-text-color-regular); }
.el-table { margin-bottom:12px; }
</style>
