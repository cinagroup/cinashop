<template>
  <el-button v-if="mayAssign()" type="primary" :loading="loading" @click="open">创建客户群群发</el-button>
  <el-dialog v-model="visible" title="创建客户群群发" width="min(560px, 94vw)" :close-on-click-modal="false"
    :show-close="!busy" :close-on-press-escape="!busy" @close="reset">
    <el-alert v-if="uncertain" type="warning" :closable="false" title="无法确认任务是否已创建。请先核对群发历史和企微记录，避免重复创建。" />
    <template v-else-if="current">
      <p>创建后由群主在企微确认发送。每次可选同一群主的 1 至 10 个客户群。</p>
      <el-form label-position="top" :disabled="busy || confirming">
        <el-form-item label="任务名称"><el-input v-model="name" maxlength="100" /></el-form-item>
        <el-form-item label="客户群">
          <el-select v-model="selected" multiple filterable :multiple-limit="10" placeholder="搜索群主或群名">
            <el-option v-for="g in current.options.groups" :key="g.key" :value="g.key"
              :disabled="!!chosen.length && chosen[0].owner!==g.owner" :label="g.staff+' · '+g.name+'（'+g.count+' 人）'" />
          </el-select>
        </el-form-item>
        <el-form-item :label="'消息正文（'+size+' / 4000 字节）'"><el-input v-model="content" type="textarea" :rows="5" /></el-form-item>
      </el-form>
      <el-alert v-if="confirming" :closable="false" type="warning" :title="'请核对正文和全部 '+chosen.length+' 个群，确认后会立即创建任务。'" />
    </template>
    <template #footer>
      <el-button :disabled="busy" @click="reset">关闭</el-button>
      <template v-if="!uncertain">
        <el-button v-if="confirming" :disabled="busy" @click="confirming=false">返回修改</el-button>
        <el-button type="primary" :loading="busy" :disabled="!name.trim() || !content.trim() || !chosen.length || size>4000" @click="submit">
          {{ confirming ? '确认创建任务' : '核对群发内容' }}
        </el-button>
      </template>
    </template>
  </el-dialog>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue';
import { ElMessage } from 'element-plus';
import { mayAssign, reviewChat } from '@/api/workChatCreate';

const props=defineProps<{context:()=>string|null}>();
const emit=defineEmits<{saved:[]}>();
const current=shallowRef<Awaited<ReturnType<typeof reviewChat>>>();
const loading=ref(false),visible=ref(false),busy=ref(false),uncertain=ref(false),confirming=ref(false);
const name=ref(''),content=ref(''),selected=ref<string[]>([]);
const chosen=computed(()=>current.value?.options.groups.filter(g=>selected.value.includes(g.key))??[]);
const size=computed(()=>new TextEncoder().encode(content.value).length);
let controller:AbortController|undefined;
function reset(){
  controller?.abort(); controller=undefined; current.value=undefined;
  visible.value=loading.value=busy.value=uncertain.value=confirming.value=false;
  name.value=content.value=''; selected.value=[];
}
defineExpose({reset});
onBeforeUnmount(reset);
async function open(){
  if (busy.value || loading.value || visible.value) return;
  const context=props.context();
  if (!context) return;
  const request=controller=new AbortController();
  const active=()=>request===controller && context===props.context();
  loading.value=true;
  try {
    const review=await reviewChat(active,request.signal);
    if (!active()) return;
    if (!review.options.groups.length) { ElMessage.info('没有可核对的客户群'); return; }
    current.value=review;
    visible.value=true;
  } catch { if (active()) ElMessage.error('无法获取可用群聊，请核对权限和企业配置'); }
  finally { if (request===controller) loading.value=false; }
}
async function submit(){
  if (busy.value || !current.value || uncertain.value) return;
  if (!confirming.value) {confirming.value=true;return;}
  const request=controller;
  busy.value=true;
  try {
    const send=current.value.prepare({name:name.value.trim(),content:content.value,groups:selected.value});
    const result=await send();
    if (request!==controller) return;
    reset();
    ElMessage.success('任务 '+result.id+' 已创建，等待群主确认发送');
    emit('saved');
  } catch { if (request===controller) uncertain.value=true; }
  finally { if (request===controller) busy.value=false; }
}
</script>
