<template>
  <el-button plain @click="open=true">ERP 商品导入</el-button>
  <el-dialog v-model="open" title="从聚水潭导入自营商品" width="min(720px,94vw)" destroy-on-close
    :close-on-click-modal="false" :close-on-press-escape="!busy" :show-close="!busy" @close="close">
    <el-form label-position="top" :disabled="busy || !!preview">
      <el-form-item label="平台专用 ERP 连接 ID"><el-input v-model.trim="connection" maxlength="36" /></el-form-item>
      <el-form-item label="平台商品分类">
        <el-cascader v-model="category" :options="options" :props="{emitPath:false,checkStrictly:true}" filterable clearable />
      </el-form-item>
      <el-form-item label="平台图片素材编号（所有商品和规格共用）">
        <el-input-number v-model="cover" :min="1" :max="2147483647" :precision="0" />
      </el-form-item>
      <el-form-item label="UTF-8 单列 CSV，首行填写 SPU，后续每行一个款式编码，最多 10 款">
        <input type="file" accept=".csv,.txt,.tsv" :disabled="busy || !!preview" @change="select" />
      </el-form-item>
    </el-form>
    <template v-if="preview">
      <p>将新建 {{ preview.list.length }} 款下架商品，初始库存均为 0。已有商品不会被覆盖。</p>
      <el-table :data="rows" max-height="300" size="small">
        <el-table-column label="款式" prop="style" min-width="90" />
        <el-table-column label="商品" prop="name" min-width="130" />
        <el-table-column label="规格" prop="option" />
        <el-table-column label="SKU" prop="code" />
        <el-table-column label="售价" prop="price" />
        <el-table-column label="成本" prop="cost" />
        <el-table-column label="原价" prop="market" />
      </el-table>
      <p>核对后输入 {{ preview.confirmation }} 确认导入。</p>
      <el-input v-model="typed" :disabled="busy" />
    </template>
    <p v-if="error" role="alert">{{ error }}</p>
    <template #footer>
      <el-button :disabled="busy" @click="close">关闭</el-button>
      <el-button v-if="!preview" type="primary" :loading="busy" :disabled="!file || !category || !connection || !cover" @click="review">预览</el-button>
      <el-button v-else type="primary" :loading="busy" :disabled="typed!==preview.confirmation" @click="save">确认导入</el-button>
    </template>
  </el-dialog>
</template>
<script setup lang="ts">
import { computed,onBeforeUnmount,ref,shallowRef,watch } from 'vue';
import { ElMessage } from 'element-plus';
import type { CatalogFilterNode } from '@/api/productCatalogFilters';
import { previewErpProducts } from '@/api/productErpImport';

const props=defineProps<{options:CatalogFilterNode[];contextKey:string}>();
const emit=defineEmits<{saved:[]}>();
const open=ref(false),busy=ref(false),connection=ref(''),typed=ref(''),error=ref('');
const category=ref<number>(),cover=ref<number>(),file=shallowRef<File>();
const preview=shallowRef<Awaited<ReturnType<typeof previewErpProducts>>>();
const rows=computed(()=>preview.value?.list.flatMap(p=>p.variants.map(v=>({...v,name:p.name,style:p.style,option:v.option||'默认'})))??[]);
let controller:AbortController|undefined;
function select(event:Event){file.value=(event.target as HTMLInputElement).files?.[0];}
function close(){
  controller?.abort();controller=undefined;
  busy.value=open.value=false;
  connection.value=typed.value=error.value='';
  file.value=category.value=cover.value=preview.value=undefined;
}
watch(()=>props.contextKey,close,{flush:'sync'});
onBeforeUnmount(close);
async function review(){
  if(busy.value || !file.value || !category.value || !cover.value)return;
  controller?.abort();
  controller=new AbortController();
  const signal=controller.signal;
  busy.value=true;error.value='';
  try{
    if(file.value.size>65536)throw Error('文件不能超过 64 KiB');
    const sheet=new TextDecoder('utf-8',{fatal:true}).decode(await file.value.arrayBuffer());
    if(signal.aborted)return;
    const result=await previewErpProducts({connection:connection.value,cate_id:category.value,cover_id:cover.value,sheet},signal);
    if(!signal.aborted)preview.value=result;
  }catch(e){if(!signal.aborted)error.value=e instanceof Error?e.message:'请核对文件和 ERP 连接';}
  finally{if(!signal.aborted)busy.value=false;}
}
async function save(){
  if(busy.value || !preview.value || !controller)return;
  const signal=controller.signal;
  busy.value=true;error.value='';
  try{
    const ids=await preview.value.confirm(typed.value);
    if(signal.aborted)return;
    ElMessage.success('已导入下架商品，编号 '+ids.join(', '));
    close();emit('saved');
  }catch(e){
    if(!signal.aborted)error.value=(e instanceof Error?e.message:'导入结果未确认')+'。若响应中断，请在本窗口重试同一请求。';
  }finally{if(!signal.aborted)busy.value=false;}
}
</script>
