<template>
  <div v-if="canOpenSupplierLogin()">
    <el-button v-if="!link" :loading="busy" @click="prepare">打开供应商登录入口</el-button>
    <template v-else>
      <a :href="link.url" target="_blank" rel="noopener noreferrer" @click="check">前往供应商 #{{ id }} 登录</a>
      <p>需在独立供应商端输入该供应商的主账号和密码。入口两分钟内有效。</p>
    </template>
    <p v-if="error" role="alert">{{ error }}</p>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref, shallowRef } from 'vue';
import { canOpenSupplierLogin, supplierLoginLink } from '@/api/supplierLogin';

const props = defineProps<{id:number;name:string}>();
const link = shallowRef<Awaited<ReturnType<typeof supplierLoginLink>>>();
const error = ref(''), busy = ref(false);
const task = new AbortController();
async function prepare() {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try { link.value = await supplierLoginLink(props.id,props.name,task.signal); }
  catch { if (!task.signal.aborted) error.value = '无法打开登录入口，请刷新供应商列表后重试。'; }
  finally { busy.value = false; }
}
function check(event:MouseEvent) {
  if (!link.value?.valid()) {
    event.preventDefault();
    link.value = undefined;
    error.value = '登录入口已失效，请重新获取。';
  }
}
onBeforeUnmount(()=>task.abort());
</script>
