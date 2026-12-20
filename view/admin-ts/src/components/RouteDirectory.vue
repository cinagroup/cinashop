<template>
  <section v-if="allowed" class="directory">
    <el-button @click="open = true">查看后台路由地址</el-button>
    <el-dialog v-model="open" title="后台路由地址" width="min(680px, 95vw)">
      <p>仅列出本人通过基础权限检查的地址模板。实际操作还需满足业务条件。</p>
      <form @submit.prevent="load(1)">
        <el-select v-model="method" clearable placeholder="全部方法" aria-label="请求方法" style="width: 140px">
          <el-option v-for="item in ['GET','POST','PUT','DELETE','PATCH']" :key="item" :value="item" />
        </el-select>
        <el-input v-model="keyword" clearable maxlength="120" placeholder="按地址筛选" aria-label="地址关键词" />
        <el-button type="primary" native-type="submit">查询</el-button>
      </form>
      <p v-if="failed" role="alert">读取失败，请检查查询参数和权限后重试。</p>
      <el-table v-else v-loading="busy" :data="rows" empty-text="未找到符合条件的路由">
        <el-table-column prop="method" label="方法" width="95" />
        <el-table-column prop="path" label="地址" min-width="180" />
      </el-table>
      <el-pagination v-if="total" :total="total" :page-size="20" :current-page="page"
        layout="total, prev, pager, next" small @current-change="load" />
    </el-dialog>
  </section>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useAuthStore } from '@/stores/auth';
import { readRouteDirectory, type RouteEntry } from '@/api/routeDirectory';

const auth = useAuthStore();
const allowed = computed(() => !!auth.token && (auth.userInfo?.level === 0 ||
  ['legacy_runtime.view', 'route_directory.view'].every(key => auth.uniqueAuth.includes(key))));
const open = ref(false), busy = ref(false), failed = ref(false);
const keyword = ref(''), method = ref(''), page = ref(1), total = ref(0);
const rows = ref<RouteEntry[]>([]);
let pending: AbortController | undefined;

function clear() {
  pending?.abort();
  pending = undefined;
  rows.value = [];
  total.value = 0;
  page.value = 1;
  busy.value = failed.value = false;
}
async function load(next: number) {
  if (!open.value || !allowed.value) return;
  pending?.abort();
  const request = pending = new AbortController();
  busy.value = true;
  failed.value = false;
  rows.value = [];
  try {
    const result = await readRouteDirectory({ page: next, limit: 20, keyword: keyword.value.trim() || undefined,
      method: method.value || undefined }, request.signal);
    if (pending !== request) return;
    rows.value = result.list;
    total.value = result.count;
    page.value = next;
  } catch {
    if (pending === request) {
      total.value = 0;
      failed.value = true;
    }
  } finally {
    if (pending === request) busy.value = false;
  }
}
watch(open, visible => visible ? load(1) : clear(), { flush: 'sync' });
watch([keyword, method], clear, { flush: 'sync' });
watch([() => auth.token, allowed, () => auth.uniqueAuth.join(',')], () => {
  open.value = false;
  keyword.value = method.value = '';
  clear();
}, { flush: 'sync' });
onBeforeUnmount(clear);
</script>
<style scoped>
.directory { margin: 12px 0; }
form { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
form .el-input { flex: 1 1 180px; }
.el-pagination { margin-top: 12px; overflow-x: auto; }
</style>
