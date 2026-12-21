<template>
  <section class="storage-create">
    <el-button v-if="!opened" @click="begin">登记历史空间</el-button>
    <span v-if="message" role="status">{{ message }}</span>
    <el-card v-if="opened" shadow="never">
      <template #header>登记历史云存储空间</template>
      <p>请按原空间资料填写。新记录保持停用，不会在云端开户、调整访问权限或更改当前 R2 绑定。</p>
      <el-form label-position="top" @submit.prevent>
        <el-form-item label="原服务商">
          <el-radio-group v-model="type" :disabled="busy || !!form">
            <el-radio-button :value="2">七牛</el-radio-button>
            <el-radio-button :value="3">OSS</el-radio-button>
            <el-radio-button :value="4">COS</el-radio-button>
          </el-radio-group>
        </el-form-item>
        <template v-if="form">
          <div class="fields">
            <el-form-item label="空间名称"><el-input v-model.trim="fields.name" maxlength="63" placeholder="3 至 63 位小写字母、数字或短横线" :disabled="locked" /></el-form-item>
            <el-form-item label="地域"><el-input v-model.trim="fields.region" maxlength="63" placeholder="如 cn-east-1" :disabled="locked" /></el-form-item>
            <el-form-item label="空间域名"><el-input v-model.trim="fields.domain" maxlength="100" placeholder="小写域名，不含协议、端口或路径" :disabled="locked" /></el-form-item>
            <el-form-item label="CNAME（可选）"><el-input v-model.trim="fields.cname" maxlength="100" :disabled="locked" /></el-form-item>
            <el-form-item label="原访问权限">
              <el-radio-group v-model="fields.acl" :disabled="locked">
                <el-radio value="private">私有</el-radio><el-radio value="public-read">公共读</el-radio>
              </el-radio-group>
            </el-form-item>
            <el-form-item label="原协议">
              <el-radio-group v-model="fields.is_ssl" :disabled="locked">
                <el-radio :value="1">HTTPS</el-radio><el-radio :value="0">HTTP</el-radio>
              </el-radio-group>
            </el-form-item>
          </div>
        </template>
        <el-alert v-if="error" :title="error" type="warning" :closable="false" />
        <el-button v-if="!form" type="primary" :loading="busy" @click="load">核对空间清单</el-button>
        <el-button v-else type="primary" :loading="busy" :disabled="!fields.name || !fields.domain || !fields.region" @click="save">
          {{ pending ? '重试原登记' : '保存停用记录' }}
        </el-button>
        <el-button :disabled="busy" @click="close">关闭</el-button>
      </el-form>
    </el-card>
  </section>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { createAdminSessionScope } from '@/utils/adminSessionScope';
import { prepareStorage, registerStorage, type StorageFields } from '@/api/storageCreation';
import { AdminResponseError } from '@/utils/request';

const emit = defineEmits<{ registered: [] }>();
const defaults = (): StorageFields => ({ name:'', region:'', domain:'', cname:'', acl:'private', is_ssl:1 });
const type = ref(2), fields = ref(defaults()), form = ref<Awaited<ReturnType<typeof prepareStorage>> | null>(null);
const opened = ref(false), busy = ref(false), pending = ref(false), message = ref(''), error = ref('');
const locked = computed(() => busy.value || pending.value);
const session = createAdminSessionScope(close);
onBeforeUnmount(() => session.dispose());

function close() {
  opened.value = false;
  pending.value = false;
  message.value = error.value = '';
  fields.value = defaults();
  form.value = null;
}
function begin() {
  if (!session.isCurrent() || busy.value) return;
  close();
  opened.value = true;
}
async function load() {
  if (form.value || busy.value || !session.isCurrent()) return;
  busy.value = true;
  error.value = '';
  try {
    const prepared = await prepareStorage(type.value,session.signal);
    if (session.isCurrent()) form.value = prepared;
  } catch {
    if (session.isCurrent()) error.value = '无法登记，请核对权限和同类空间的附件引用。';
  } finally { busy.value = false; }
}
async function save() {
  if (!form.value || busy.value || !session.isCurrent()) return;
  if (!pending.value && form.value.expires_at <= Date.now()/1000) {
    form.value = null;
    error.value = '表单已过期，请重新核对清单。';
    return;
  }
  busy.value = true;
  error.value = '';
  try {
    const receipt = await registerStorage(form.value,fields.value,session.signal);
    if (!session.isCurrent()) return;
    close();
    message.value = '已登记历史空间 #' + receipt.id + '，状态为停用。';
    emit('registered');
  } catch (failure) {
    if (!session.isCurrent()) return;
    if (!pending.value && failure instanceof AdminResponseError && failure.status === 400) {
      error.value = '请检查名称、地域、域名和 CNAME 格式。';
    } else if (!pending.value && failure instanceof AdminResponseError && failure.status === 409) {
      form.value = null;
      error.value = '清单有变或空间名称、域名已被占用。请重新核对。';
    } else {
      pending.value = true;
      error.value = '登记结果未核实，请重试原登记或关闭后核对历史清单。';
    }
  } finally { busy.value = false; }
}
</script>
<style scoped>
.storage-create { margin-block: 12px; }
.storage-create span { margin-inline-start: 12px; }
.fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr)); column-gap: 20px; }
.el-alert { margin-bottom: 12px; }
</style>
