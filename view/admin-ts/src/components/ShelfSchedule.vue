<template>
  <el-dialog :model-value="true" :title="row ? '编辑商品上下架任务' : '新增商品上下架任务'" width="min(500px, 92vw)" @close="emit('close')">
    <p>仅管理 auto_show。提交会接管平台、门店和供应商的商品自动上下架，旧周期的排队消息将跳过。</p>
    <el-form v-if="!review" label-position="top" :disabled="busy" @submit.prevent>
      <el-form-item label="任务名称"><el-input v-model="draft.name" maxlength="50" /></el-form-item>
      <el-form-item label="说明"><el-input v-model="draft.title" type="textarea" maxlength="255" /></el-form-item>
      <el-form-item label="执行间隔（分钟）">
        <el-select v-model="draft.cycle">
          <el-option v-for="m in 59" :key="m" :value="String(m)" :label="String(m)" />
        </el-select>
      </el-form-item>
      <el-form-item label="接管后状态"><el-switch v-model="draft.is_open" :active-value="1" :inactive-value="0" active-text="开启" inactive-text="暂停" /></el-form-item>
    </el-form>
    <template v-else>
      <p v-if="review.current">当前 #{{ review.id }} {{ review.current.name }} · {{ review.current.cycle }} 分钟 · {{ review.current.is_open ? '开启' : '暂停' }}</p>
      <p>{{ review.managed ? '重设已绑定任务' : '首次接管独立调度' }}</p>
      <p>提交后 {{ review.definition.name }} · {{ review.definition.cycle }} 分钟 · {{ review.definition.is_open ? '开启' : '暂停' }}</p>
      <p>说明 {{ review.definition.title || '无' }}</p>
      <label>输入 auto_show 确认
        <el-input v-model="typed" maxlength="9" autocomplete="off" :disabled="busy" />
      </label>
    </template>
    <p v-if="error" role="alert">{{ error }}</p>
    <template #footer>
      <el-button @click="emit('close')">关闭</el-button>
      <el-button v-if="!review" type="primary" :loading="busy" :disabled="!draft.name.trim()" @click="send">核对配置</el-button>
      <el-button v-else type="warning" :loading="busy" :disabled="typed!=='auto_show'" @click="send">确认保存</el-button>
    </template>
  </el-dialog>
</template>
<script setup lang="ts">
import { onBeforeUnmount, reactive, ref } from 'vue';
import { scheduleRequest, type Definition, type ScheduleReview } from '@/api/shelfSchedule';
import type { LegacyTimerItem } from '@/api/legacyRuntime';
const {row}=defineProps<{row:LegacyTimerItem|null}>();
const emit=defineEmits<{changed:[];close:[]}>();
const draft=reactive<Definition>({name:row?.name??'自动上下架商品',title:row?.title??'',mark:'auto_show',
  cycle:row?.cycle??'1',type:1,is_open:row?.is_open===1?1:0});
const controller=new AbortController();
const busy=ref(false),typed=ref(''),error=ref(''),review=ref<ScheduleReview>();
let request:ReturnType<typeof scheduleRequest>|undefined;
onBeforeUnmount(()=>controller.abort());
async function send(){
  if(busy.value || controller.signal.aborted || (review.value && typed.value!=='auto_show'))return;
  busy.value=true;
  error.value='';
  try{
    if(!review.value) request=scheduleRequest(row,draft,controller.signal);
    const result=await request!(review.value);
    if(controller.signal.aborted)return;
    if(result.preview)review.value=result;
    else emit('changed');
  }catch{
    if(!controller.signal.aborted)error.value=review.value?'保存结果未确认，请原样重试或关闭后重新核对。':
      '无法核对配置，请检查任务名称、重复记录、字段及权限。';
  }finally{busy.value=false;}
}
</script>
