<template>
  <el-button v-if="mayCreateChannel()" type="primary" @click="openForm">创建渠道码</el-button>
  <el-dialog v-model="visible" title="创建渠道码" width="min(94vw, 640px)" append-to-body
    :close-on-click-modal="false" :close-on-press-escape="!busy" :show-close="!busy" @close="reset">
    <p v-if="busy" role="status">{{ submit ? '正在核对创建结果…' : '正在读取可选成员和标签…' }}</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <template v-if="result">
      <p role="status">已保存渠道码 #{{ result.id }}。{{ result.remote_created ? '已在企业微信核对接待配置。' : '当前关闭，未创建远端二维码。' }}</p>
      <a v-if="result.qr_code" :href="result.qr_code" target="_blank" rel="noreferrer noopener">查看企业微信二维码</a>
    </template>
    <el-form v-else-if="review && !submit" label-position="top" @submit.prevent="confirm">
      <el-form-item label="渠道名称" required><el-input v-model="form.name" maxlength="50" /></el-form-item>
      <el-form-item label="分类" required>
        <el-select v-model="category" placeholder="请选择分类" filterable>
          <el-option v-for="c in review.options.categories" :key="c.key" :label="c.name" :value="Number(c.key)" />
        </el-select>
      </el-form-item>
      <el-form-item label="接待方式">
        <el-radio-group v-model="form.type"><el-radio :value="0">全天在线</el-radio><el-radio :value="1">按上海时间轮值</el-radio></el-radio-group>
      </el-form-item>
      <el-form-item v-if="form.type===0" label="接待成员" required>
        <el-select v-model="form.userids" multiple filterable>
          <el-option v-for="m in review.options.members" :key="m.key" :label="m.name" :value="m.key" />
        </el-select>
      </el-form-item>
      <template v-else>
        <p>创建时按当前班次选人，起止相同表示全天。跨日请拆分，后续班次不会自动同步。</p>
        <fieldset v-for="(shift,i) in shifts" :key="i">
          <legend>班次 {{ i+1 }}</legend>
          <el-checkbox-group v-model="shift.wokr_time" aria-label="工作日">
            <el-checkbox v-for="day in [1,2,3,4,5,6,0]" :key="day" :value="day">周{{ '日一二三四五六'[day] }}</el-checkbox>
          </el-checkbox-group>
          <label>开始 <input type="time" v-model="shift.start_time" /></label>
          <label>结束 <input type="time" v-model="shift.end_time" /></label>
          <el-select v-model="shift.userids" multiple filterable placeholder="选择轮值成员">
            <el-option v-for="m in review.options.members" :key="m.key" :label="m.name" :value="m.key" />
          </el-select>
          <el-button link type="danger" @click="shifts.splice(i,1)">移除班次</el-button>
        </fieldset>
        <el-button :disabled="shifts.length>=100" @click="addShift">添加班次</el-button>
      </template>
      <el-form-item label="备用成员（无人当班或均达上限时接待）" required>
        <el-select v-model="form.reserve_userid" multiple filterable>
          <el-option v-for="m in review.options.members" :key="m.key" :label="m.name" :value="m.key" />
        </el-select>
      </el-form-item>
      <el-checkbox v-model="form.add_upper_limit" :true-value="1" :false-value="0">创建时按累计客户数筛选接待成员</el-checkbox>
      <div v-if="form.add_upper_limit">
        <el-form-item v-for="m in primary" :key="m.key" :label="m.name+' 的累计上限'">
          <el-input-number v-model="maxima[m.key]" :min="0" :max="2147483647" :precision="0" />
        </el-form-item>
      </div>
      <el-form-item label="客户标签" required>
        <el-select v-model="form.label_id" multiple filterable>
          <el-option v-for="t in review.options.tags" :key="t.key" :label="t.name" :value="t.key" />
        </el-select>
      </el-form-item>
      <el-form-item label="欢迎语">
        <el-radio-group v-model="form.welcome_type"><el-radio :value="1">继承成员设置</el-radio><el-radio :value="0">自定义文字</el-radio></el-radio-group>
        <el-input v-if="!form.welcome_type" v-model="text" type="textarea" maxlength="900" show-word-limit />
      </el-form-item>
      <p>欢迎语与标签按现有回调权限处理。开启后将创建企业微信二维码。</p>
      <el-checkbox v-model="form.skip_verify" :true-value="1" :false-value="0">自动通过客户申请</el-checkbox>
      <el-checkbox v-model="form.status" :true-value="1" :false-value="0">立即开启</el-checkbox>
    </el-form>
    <template #footer>
      <el-button :disabled="busy" @click="visible=false">关闭</el-button>
      <el-button v-if="review && !result" type="primary" :disabled="busy" @click="confirm">
        {{ submit ? '核对原请求' : form.status ? '核对并创建二维码' : '保存关闭的渠道' }}
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue';
import { mayCreateChannel, reviewChannel, type ChannelDraft, type ChannelResult } from '@/api/workChannelCreate';
const props=defineProps<{context:()=>string|null}>();
const emit=defineEmits<{saved:[]}>();
const visible=ref(false),busy=ref(false),error=ref(''),text=ref(''),category=ref<number>();
const review=shallowRef<Awaited<ReturnType<typeof reviewChannel>>>();
const submit=shallowRef<()=>Promise<ChannelResult>>();
const result=ref<ChannelResult>();
const empty=():ChannelDraft=>({name:'',type:0,cate_id:0,userids:[],reserve_userid:[],label_id:[],cycle:[],
  status:0,skip_verify:0,add_upper_limit:0,useridLimit:[],welcome_type:1,welcome_words:[]});
const form=ref(empty()),shifts=ref<ChannelDraft['cycle']>([]),maxima=ref<Record<string,number>>({});
const primary=computed(()=>{
  const keys=new Set(form.value.type===0 ? form.value.userids : shifts.value.flatMap(s=>s.userids));
  return review.value?.options.members.filter(m=>keys.has(m.key))??[];
});
function addShift(){ shifts.value.push({userids:[],wokr_time:[],start_time:'09:00',end_time:'18:00'}); }
let controller:AbortController|undefined;
function reset(){
  controller?.abort();
  controller=undefined;
  visible.value=false;busy.value=false;review.value=undefined;submit.value=undefined;result.value=undefined;
  error.value='';text.value='';category.value=undefined;form.value=empty();shifts.value=[];maxima.value={};
}
onBeforeUnmount(reset);
defineExpose({reset});
async function openForm(){
  const current=props.context();
  if (!current || busy.value || visible.value) return;
  reset();
  const scope=controller=new AbortController();
  const active=()=>visible.value && controller===scope && props.context()===current;
  visible.value=true;busy.value=true;
  try {
    const selection=await reviewChannel(active,scope.signal);
    if (!active()) return;
    const {members,tags,categories}=selection.options;
    if (!members.length || !tags.length || !categories.length) error.value='请先核对企业成员、标签和渠道分类。';
    else review.value=selection;
  } catch { if (active()) error.value='当前无法核验企业目录或创建权限。'; }
  finally { if (controller===scope) busy.value=false; }
}
async function confirm(){
  const scope=controller;
  if (!scope || busy.value || !review.value || result.value) return;
  if (!submit.value) {
    const a=form.value;
    if (!a.name.trim() || !category.value || !a.reserve_userid.length || !a.label_id.length
      || (!a.welcome_type && !text.value.trim()) || !primary.value.length
      || (a.type && shifts.value.some(s=>!s.wokr_time.length || !s.userids.length || !s.start_time || !s.end_time || s.start_time>s.end_time))
      || (a.add_upper_limit && primary.value.some(m=>!Number.isInteger(maxima.value[m.key])))) {
      error.value='请补齐名称、分类、接待和备用成员、客户标签及所选设置。';return;
    }
    if (!window.confirm('确认'+(a.status?'在企业微信创建二维码':'仅保存关闭的渠道')+'「'+a.name+'」？')) return;
    try {
      submit.value=review.value.prepare({...a,cate_id:category.value,userids:a.type?[]:a.userids,cycle:a.type?shifts.value:[],
        useridLimit:a.add_upper_limit?primary.value.map(m=>({userid:m.key,max:maxima.value[m.key]})):[],
        welcome_words:a.welcome_type?[]:{text:{content:text.value},attachments:[]}});
    } catch { error.value='会话已变化，请重新核对。';return; }
  }
  busy.value=true;error.value='';
  try {
    const saved=await submit.value();
    if (controller===scope) { result.value=saved;emit('saved'); }
  } catch {
    if (controller===scope) error.value='创建未确认。请核对原请求和企业微信记录，避免重复创建。';
  } finally { if (controller===scope) busy.value=false; }
}
</script>

<style scoped>
fieldset { min-width:0; margin:12px 0; border:1px solid var(--el-border-color); border-radius:6px; }
input[type=time] { margin:6px 10px 10px 0; padding:4px; max-width:110px; }
p { line-height:1.6; }
[role=alert] { color:var(--el-color-danger); }
</style>
