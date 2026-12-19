<template>
  <section v-loading="loading">
    <p>仅展示迁移时保留的 PHP 文件校验记录。未扫描当前运行环境。时间为原始时间戳。</p>
    <div class="file-tools">
      <el-input v-model="keyword" clearable placeholder="按项目路径或校验码筛选" aria-label="筛选历史文件" />
      <span>共 {{ rows.length }} 条，其中 {{ hidden }} 条路径已隐藏</span>
      <el-button :disabled="loading" @click="refresh">刷新快照</el-button>
    </div>
    <el-alert v-if="error" :title="error" type="error" :closable="false" />
    <template v-else>
      <el-table :data="pageRows" row-key="id" empty-text="没有匹配的历史文件">
        <el-table-column prop="id" label="编号" width="90" />
        <el-table-column label="项目路径" min-width="260">
          <template #default="{ row }">{{ row.redacted ? '路径已隐藏' : row.filename }}</template>
        </el-table-column>
        <el-table-column label="内容校验码" min-width="295">
          <template #default="{ row }"><code>{{ row.cthash || '—' }}</code></template>
        </el-table-column>
        <el-table-column v-for="item in times" :key="item.key" :label="item.label" min-width="132">
          <template #default="{ row }">{{ row[item.key] || '—' }}</template>
        </el-table-column>
      </el-table>
      <el-pagination v-model:current-page="page" layout="prev, pager, next, total" :total="filtered.length" :page-size="25" />
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { fileSnapshot, type FileRecord } from '@/api/fileSnapshot';
import { getToken } from '@/utils/auth';

const times = [{key:'atime',label:'访问时间'},{key:'mtime',label:'修改时间'},{key:'ctime',label:'状态变更时间'}] as const;
const rows = ref<FileRecord[]>([]), hidden = ref(0), page = ref(1), keyword = ref(''), error = ref(''), loading = ref(false);
const filtered = computed(() => {
  const term = keyword.value.trim().toLowerCase();
  return term ? rows.value.filter(row => row.filename?.toLowerCase().includes(term) || row.cthash?.toLowerCase().includes(term)) : rows.value;
});
const pageRows = computed(() => filtered.value.slice((page.value-1)*25,page.value*25));
watch(keyword, () => { page.value = 1; });
let pending: AbortController | undefined;
function clear() {
  pending?.abort();
  pending = undefined;
  rows.value = [];
  hidden.value = 0;
  page.value = 1;
  loading.value = false;
}
async function refresh() {
  clear();
  const token = getToken(), session = localStorage.getItem('admin_session');
  if (!token || !session) return;
  const controller = pending = new AbortController();
  const current = () => controller === pending && token === getToken() && session === localStorage.getItem('admin_session');
  loading.value = true;
  error.value = '';
  try {
    const data = await fileSnapshot(controller.signal);
    if (current()) { rows.value = data.list; hidden.value = data.hidden; }
  } catch {
    if (current()) error.value = '读取历史文件校验记录失败，请核对权限后重试。';
  } finally {
    if (controller === pending) { loading.value = false; pending = undefined; }
  }
}
onMounted(refresh);
onBeforeUnmount(clear);
</script>

<style scoped>
.file-tools { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; margin: 16px 0; }
.file-tools .el-input { width: min(300px, 100%); }
.file-tools .el-button { margin-left: auto; }
p { color: var(--el-text-color-secondary); font-size: 13px; }
</style>
