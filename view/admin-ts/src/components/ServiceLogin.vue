<template>
  <div v-if="canOpenServiceLogin()">
    <el-button v-if="!link" :loading="busy" @click="prepare">打开客服登录入口</el-button>
    <template v-else>
      <a :href="link.url" target="_blank" rel="noopener noreferrer" @click="check">前往客服 #{{ id }} 登录</a>
      <p>需在独立客服端输入该客服的账号和密码。入口两分钟内有效。</p>
    </template>
    <p v-if="error" role="alert">{{ error }}</p>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref, shallowRef } from 'vue';
import { canOpenServiceLogin, serviceLoginLink } from '@/api/serviceLogin';

const props = defineProps<{id:number}>();
const link = shallowRef<Awaited<ReturnType<typeof serviceLoginLink>>>();
const error = ref(''), busy = ref(false);
const task = new AbortController();
async function prepare() {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try { link.value = await serviceLoginLink(props.id,task.signal); }
  catch { if (!task.signal.aborted) error.value = '无法打开登录入口，请刷新客服列表后重试。'; }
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
