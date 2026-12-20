<template>
  <el-button @click="begin">同步公众号用户</el-button>
  <el-dialog v-model="visible" title="同步公众号用户" width="min(480px, 94vw)" append-to-body
    :close-on-click-modal="false" :close-on-press-escape="!busy" :show-close="!busy">
    <p>按公众号关注者列表更新关注状态，为已关注满一天且身份未绑定的用户建立档案。每批最多 100 人。</p>
    <p>跳过待处理的关注事件、首次关注待确认和身份冲突的记录。若已开启注册赠礼，含新用户的批次将被拒绝。</p>
    <p v-if="total !== null">已核对 {{ through }} / {{ total }} 人，新增 {{ created }} 人，更新 {{ updated }} 人，已一致 {{ current }} 人，跳过 {{ skipped }} 人。</p>
    <el-alert v-if="error" type="warning" :closable="false" :title="error" />
    <p v-if="id">请求编号 {{ id }}</p>
    <template #footer>
      <el-button :disabled="busy" @click="visible=false">{{ id ? '暂停并关闭' : '完成' }}</el-button>
      <el-button v-if="id" type="primary" :loading="busy" @click="run">
        {{ error ? '重试原请求' : previous ? '继续同步' : '确认同步' }}
      </el-button>
    </template>
  </el-dialog>
</template>
<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';
import { syncFollowers } from '@/api/wechatFollowerSync';
import { createAdminSessionScope } from '@/utils/adminSessionScope';

const emit = defineEmits<{ synced: [] }>();
const visible = ref(false), busy = ref(false), error = ref('');
const id = ref(''), previous = ref(''), total = ref<number|null>(null), through = ref(0);
const created = ref(0), updated = ref(0), skipped = ref(0), current = ref(0);
function reset() {
  visible.value = false;
  error.value = previous.value = id.value = '';
  total.value = null;
  through.value = created.value = updated.value = skipped.value = current.value = 0;
}
const session = createAdminSessionScope(reset);
onBeforeUnmount(() => session.dispose());
function begin() {
  if (busy.value || !session.isCurrent()) return;
  if (!id.value) { reset(); id.value = crypto.randomUUID(); }
  visible.value = true;
}
async function run() {
  if (!id.value || busy.value || !visible.value || !session.isCurrent()) return;
  busy.value = true;
  try {
    const row = await syncFollowers(id.value,previous.value,through.value,total.value,session.signal);
    if (!session.isCurrent()) return;
    previous.value = id.value;
    id.value = row.next_request_id ?? '';
    total.value = row.total;
    through.value = row.through;
    created.value += row.created;
    updated.value += row.updated;
    current.value += row.current;
    skipped.value += row.skipped;
    error.value = '';
    if (row.created || row.updated) emit('synced');
  } catch {
    if (session.isCurrent()) error.value = '未确认本批结果，请核对权限和配置后重试。若关注者列表已变化，刷新页面后重新同步。';
  } finally { busy.value = false; }
}
</script>
<style scoped>p { overflow-wrap: anywhere; }</style>
