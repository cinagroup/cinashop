<template>
  <el-collapse v-if="mayChangeUploadOrigin()">
    <el-collapse-item title="更换旧上传资源域名" name="origin">
      <p>只更新平台本地附件的原图、视频和缩略图地址。不会搬移文件、修改站点设置或更改 R2 和云存储。请先确认新域名下的文件可访问。</p>
      <el-input v-model="url" :disabled="disabled || busy || !!review" maxlength="160" aria-label="新上传域名" placeholder="https://cdn.example.com" />
      <el-button v-if="!review" :disabled="disabled || busy || !url" @click="run(false)">预览影响范围</el-button>
      <template v-else>
        <p>{{ review.from }} → {{ review.to }}，共 {{ review.count }} 条附件记录。</p>
        <template v-if="review.count">
          <el-input v-model="confirmation" :disabled="disabled || busy" aria-label="确认新上传域名" placeholder="再次输入完整的新域名以确认" />
          <el-button type="danger" :disabled="disabled || busy || confirmation !== review.to" @click="run(true)">
            {{ retry ? '重试原请求' : '确认更换域名' }}
          </el-button>
        </template>
        <el-button :disabled="busy" @click="reset">取消预览</el-button>
      </template>
      <p role="status">{{ notice }}</p>
    </el-collapse-item>
  </el-collapse>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';
import { getToken } from '@/utils/auth';
import { mayChangeUploadOrigin, uploadOrigin, type OriginPreview } from '@/api/uploadOrigin';

const props = defineProps<{ disabled: boolean }>();
const emit = defineEmits<{ changed: [] }>();
const token = getToken(), session = localStorage.getItem('admin_session'), abort = new AbortController();
const active = () => !abort.signal.aborted && token === getToken() && session === localStorage.getItem('admin_session')
  && mayChangeUploadOrigin();
const busy = ref(false), retry = ref(false), url = ref(''), confirmation = ref(''), notice = ref('');
const review = ref<OriginPreview>();
onBeforeUnmount(() => abort.abort());

function reset() {
  review.value = undefined;
  retry.value = false;
  confirmation.value = notice.value = '';
}

async function run(commit: boolean) {
  if (busy.value || props.disabled || !active() || commit !== !!review.value) return;
  const prior = review.value;
  if (prior && (!prior.count || confirmation.value !== prior.to || url.value !== prior.to)) return;
  busy.value = true;
  notice.value = '';
  try {
    const result = await uploadOrigin(url.value, prior?.request_id ?? crypto.randomUUID(), abort.signal, prior);
    if (!active()) return;
    if (result.preview) review.value = result;
    else {
      reset();
      notice.value = '已核实 ' + result.count + ' 条附件记录的域名更换结果。';
      emit('changed');
    }
  } catch {
    if (!active()) return;
    retry.value = commit;
    notice.value = commit ? '未能核实结果。可重试原请求，若范围已变化请取消后重新预览。' : '预览失败，请核对授权域名和附件范围。';
  } finally {
    busy.value = false;
  }
}
</script>
