<template>
  <section v-if="channels.length" aria-label="同步微信模板" class="template-sync">
    <el-button v-for="item in channels" :key="item.key" :disabled="busy || !!pending"
      :loading="pending === item.key" @click="confirm(item.key, item.label)">同步{{ item.label }}</el-button>
    <p role="status">{{ message }}</p>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { ElMessageBox } from 'element-plus';
import { syncWechatTemplates, type SyncChannel } from '@/api/wechatTemplateSync';
import { useAuthStore } from '@/stores/auth';
import { getToken } from '@/utils/auth';
import { createAdminSessionScope } from '@/utils/adminSessionScope';

const props = defineProps<{ busy: boolean }>();
const emit = defineEmits<{ synced: [] }>();
const auth = useAuthStore();
const choices = [{ key:'routine', label:'小程序订阅模板' }, { key:'wechat', label:'公众号消息模板' }] as const;
const channels = computed(() => choices.filter(({key}) => auth.userInfo && (auth.userInfo.division_id ?? 0) === 0 &&
  auth.token && auth.token === getToken() &&
  (auth.userInfo.level === 0 || ['notification.manage', key + '_template.view', key + '_template_sync.manage']
    .every(rule => auth.uniqueAuth.includes(rule)))));
const pending = ref<SyncChannel>();
const message = ref('');
let active: ReturnType<typeof createAdminSessionScope> | undefined;
function reset() {
  active?.dispose();
  active = undefined;
  pending.value = undefined;
  message.value = '';
}
watch([() => auth.token, () => channels.value.map(item => item.key).join(',')], reset, { flush:'sync' });
onBeforeUnmount(reset);

async function confirm(channel: SyncChannel, label: string) {
  const token = getToken(), session = localStorage.getItem('admin_session');
  if (props.busy || pending.value || !token || !session || token !== auth.token ||
    !channels.value.some(item => item.key === channel)) return;
  const op = createAdminSessionScope(reset);
  active = op;
  pending.value = channel;
  message.value = '';
  const current = () => op.isCurrent() && auth.token === token && getToken() === token &&
    localStorage.getItem('admin_session') === session;
  try {
    const accepted = await ElMessageBox.confirm(
      '将按标题和完整字段匹配微信账号中已添加的模板，更新缺失或失效的模板 ID。启用中的模板同步后会用于后续通知。未匹配的记录保持原样。',
      '同步' + label, { confirmButtonText:'确认同步', cancelButtonText:'取消', type:'warning' },
    ).catch(() => null);
    if (accepted !== 'confirm' || !current() || props.busy) return;
    const id = crypto.randomUUID();
    const result = await syncWechatTemplates(channel, id, 'sync-templates:' + channel + ':' + id, op.signal);
    if (!current()) return;
    message.value = `${label}共 ${result.local} 条，已更新 ${result.updated} 条，原已关联 ${result.current} 条，未匹配 ${result.unmatched} 条。`;
    if (result.updated) emit('synced');
  } catch {
    if (current()) message.value = '同步未确认，请刷新目录并核对操作记录。';
  } finally {
    op.dispose();
    if (active === op) { pending.value = undefined; active = undefined; }
  }
}
</script>

<style scoped>
.template-sync { display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin-bottom:12px; }
.template-sync p { margin:0; color:var(--el-text-color-regular); font-size:14px; }
</style>
