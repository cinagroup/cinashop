<template>
  <section aria-label="历史云存储配置">
    <el-button :disabled="busy" @click="load(2)">七牛云配置</el-button>
    <el-button :disabled="busy" @click="load(3)">阿里云配置</el-button>
    <el-button :disabled="busy" @click="load(4)">腾讯云配置</el-button>
    <el-alert v-if="notice" :type="ok?'success':'warning'" :title="notice" :closable="false" />
    <el-card v-if="form" shadow="never" v-loading="busy">
      <template #header>{{ provider }}历史配置</template>
      <p>仅保存域名、空间名与地域。当前上传继续使用私有 R2。</p>
      <p>当前值　{{ form.fields.map(item=>item.value || '未配置').join(' · ') }}</p>
      <el-select v-model="selected" :disabled="busy || retry" placeholder="选择已停用的私有空间" aria-label="目标空间">
        <el-option v-for="item in form.choices" :key="item.id" :value="item.id" :label="item.name+' · '+item.region+' · '+item.domain" />
      </el-select>
      <p v-if="choice">{{ choice.domain }} · {{ choice.name }} · {{ choice.region }}</p>
      <el-button type="primary" :disabled="!choice || busy" @click="save">{{ retry?'核对原请求并重试':'保存历史配置' }}</el-button>
      <el-button :disabled="busy" @click="reset">关闭</el-button>
    </el-card>
  </section>
</template>

<script setup lang="ts">
import { computed,onBeforeUnmount,ref } from 'vue';
import { getToken,getAdminSession } from '@/utils/auth';
import { loadProfile,saveProfile,type StorageProfile } from '@/api/storageProfile';

const form=ref<StorageProfile>(),selected=ref<number>(),notice=ref(''),busy=ref(false),ok=ref(false),retry=ref(false);
const choice=computed(()=>form.value?.choices.find(item=>item.id===selected.value));
const provider=computed(()=>['七牛云','阿里云','腾讯云'][(form.value?.type??2)-2]);
let pending:AbortController|undefined;
const token=getToken(),session=localStorage.getItem('admin_session');
function active() {
  const current=getAdminSession();
  return token && token===getToken() && session===localStorage.getItem('admin_session') && current?.userInfo.division_id===0
    && (current.userInfo.level===0 || ['attachment.manage','storage_profile.manage'].every(key=>current.uniqueAuth.includes(key)));
}
function reset() {
  pending?.abort();
  pending=undefined;
  form.value=selected.value=undefined;
  notice.value='';
  busy.value=ok.value=retry.value=false;
}
async function load(type:number) {
  if (busy.value) return;
  reset();
  if (!active()) return;
  const current=pending=new AbortController();
  busy.value=true;
  try {
    const data=await loadProfile(type,current.signal);
    if (!current.signal.aborted && active()) form.value=data;
  } catch {
    if (!current.signal.aborted) notice.value='无法读取配置，请核对权限、配置分类和可选的停用空间。';
  } finally {if (pending===current) busy.value=false;}
}
async function save() {
  const row=choice.value,current=pending;
  if (busy.value || !form.value || !row || !current || !active()) return;
  if (window.prompt('将更新'+provider.value+'历史配置，请输入空间名 '+row.name+' 确认。')!==row.name || !active()) return;
  busy.value=true;
  notice.value='';
  try {
    const result=await saveProfile(form.value,row.id,current.signal);
    if (current.signal.aborted || !active()) return;
    retry.value=result.cache_status==='pending';
    ok.value=!retry.value;
    notice.value=retry.value?'配置已保存，缓存清理未完成。请用原请求重试。':'历史配置已保存，当前上传方式未改变。';
    if (ok.value) form.value=undefined;
  } catch {
    if (!current.signal.aborted) {
      retry.value=true;
      notice.value='无法确认保存结果，请核对后用原请求重试，或重新读取配置。';
    }
  } finally {
    if (pending===current) {
      busy.value=false;
      if (!active()) reset();
    }
  }
}
onBeforeUnmount(reset);
</script>
<style scoped>
section { margin-block: 12px; }
.el-card, .el-alert { margin-top: 12px; }
.el-select { max-width: 620px; display: block; margin-bottom: 12px; }
</style>
