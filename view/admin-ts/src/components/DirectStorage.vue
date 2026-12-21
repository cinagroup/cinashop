<template>
  <section aria-label="平台直传配置">
    <el-button v-if="!review" :loading="busy" @click="load">核对历史上传方式</el-button>
    <el-card v-else shadow="never">
      <p>当前历史配置为{{ provider }}。确认后，平台上传类型将恢复为直传。现有文件和私有 R2 绑定保持不变。</p>
      <label>输入“{{ provider }}”确认
        <el-input v-model="confirmation" :disabled="busy || retry" maxlength="20" />
      </label>
      <el-button type="primary" :disabled="confirmation !== provider || busy" @click="save">
        {{ retry ? '核对原请求并重试' : '恢复平台直传' }}
      </el-button>
      <el-button :disabled="busy" @click="reset">关闭</el-button>
    </el-card>
    <p v-if="message" role="status">{{ message }}</p>
  </section>
</template>
<script setup lang="ts">
import {computed,onBeforeUnmount,ref} from 'vue';
import {getAdminSession,getToken} from '@/utils/auth';
import {selectDirectStorage,type DirectReview} from '@/api/directStorage';
const emit=defineEmits<{changed:[]}>();
const review=ref<DirectReview>(),confirmation=ref(''),message=ref(''),busy=ref(false),retry=ref(false);
const provider=computed(()=>['七牛云','阿里云OSS','腾讯COS','京东云','华为云','天翼云'][(review.value?.previous??2)-2]);
const token=getToken(),session=localStorage.getItem('admin_session'),controller=new AbortController();
function active() {
  const auth=getAdminSession();
  return !controller.signal.aborted && token && token===getToken() && session===localStorage.getItem('admin_session')
    && auth?.userInfo.division_id===0 && (auth.userInfo.level===0 ||
      ['attachment.manage','storage_profile.manage','storage_type.manage'].every(rule=>auth.uniqueAuth.includes(rule)));
}
function reset() {
  review.value=undefined;
  confirmation.value=message.value='';
  retry.value=false;
}
async function load() {
  if (!active() || busy.value || review.value) return;
  busy.value=true;
  reset();
  try {
    const result=await selectDirectStorage(controller.signal);
    if (active()) review.value=result.review;
  } catch { if (active()) message.value='请核对是否已启用直传，或仍有历史存储引用。'; }
  finally { busy.value=false; }
}
async function save() {
  if (!active() || busy.value || !review.value || confirmation.value!==provider.value) return;
  if (review.value.expires_at<=Date.now()/1000) { reset(); message.value='确认已过期，请重新核对。'; return; }
  busy.value=true;
  try {
    const result=await selectDirectStorage(controller.signal,review.value);
    if (!active()) return;
    if (!result.cleared) {
      retry.value=true;
      message.value='已恢复直传，缓存清理待重试。';
      return;
    }
    reset();
    message.value='平台直传配置已恢复。';
    emit('changed');
  } catch {
    if (active()) { retry.value=true; message.value='未确认结果，请用原请求重试或重新核对配置。'; }
  } finally { busy.value=false; }
}
onBeforeUnmount(()=>controller.abort());
</script>
