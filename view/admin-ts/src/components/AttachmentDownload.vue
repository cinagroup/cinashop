<template>
  <el-button v-if="downloadableImage(item)" :loading="busy" link type="primary" @click="save">下载原图</el-button>
</template>
<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import type { AttachmentItem } from '@/api/attachment';
import { downloadImage, downloadableImage } from '@/api/attachmentDownload';

const props = defineProps<{ item: AttachmentItem }>();
const busy = ref(false);
let pending: AbortController | undefined;
function cancel() {
  pending?.abort();
  pending = undefined;
  busy.value = false;
}
async function save() {
  if (busy.value) return;
  const request = pending = new AbortController();
  busy.value = true;
  try {
    await downloadImage(props.item, request.signal);
  } catch {
    if (!request.signal.aborted) ElMessage.error('原图下载失败，请重新选择素材并检查权限');
  } finally {
    if (pending === request) {
      busy.value = false;
      pending = undefined;
    }
  }
}
watch(() => props.item, cancel, { flush: 'sync' });
onBeforeUnmount(cancel);
</script>
