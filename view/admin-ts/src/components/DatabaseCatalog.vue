<template>
  <section aria-label="商城数据表" v-loading="loading">
    <div class="catalog-toolbar">
      <el-button v-if="selected" @click="back">返回表目录</el-button>
      <strong v-if="selected">{{ selected.name }} · {{ selected.columns }} 个字段</strong>
      <template v-else>
        <el-input v-model="keyword" placeholder="筛选表名" aria-label="筛选表名" clearable />
        <span>共 {{ filtered.length }} 张表</span>
      </template>
      <el-button class="refresh" @click="refresh">刷新目录</el-button>
    </div>
    <el-alert v-if="error" type="error" :title="error" show-icon :closable="false" />
    <el-table v-else-if="selected" :data="fields" row-key="field" border>
      <el-table-column prop="position" label="序号" width="68" />
      <el-table-column prop="field" label="字段名" min-width="184" />
      <el-table-column prop="type" label="数据类型" min-width="180" />
      <el-table-column label="允许空值" width="105">
        <template #default="{ row }">{{ row.nullable ? '是' : '否' }}</template>
      </el-table-column>
      <el-table-column label="属性" min-width="150">
        <template #default="{ row }">{{ attributes(row) }}</template>
      </el-table-column>
    </el-table>
    <template v-else>
      <el-table :data="filtered" row-key="name" border max-height="600" empty-text="没有匹配的数据表">
        <el-table-column prop="name" label="表名" min-width="215" />
        <el-table-column prop="columns" label="字段数" width="100" />
        <el-table-column label="估计行数" min-width="112">
          <template #default="{ row }">{{ row.rows_estimate === null ? '暂无统计' : row.rows_estimate.toLocaleString('zh-CN') }}</template>
        </el-table-column>
        <el-table-column label="操作" width="110">
          <template #default="{ row }"><el-button link type="primary" @click="openTable(row)">查看结构</el-button></template>
        </el-table-column>
      </el-table>
      <p>行数来自 PostgreSQL 统计信息，可能与当前数据量有差异。</p>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { databaseTables, databaseFields, type DatabaseTable, type DatabaseField } from '@/api/databaseCatalog';
import { getToken } from '@/utils/auth';

const tables = ref<DatabaseTable[]>([]), fields = ref<DatabaseField[]>([]);
const selected = ref<DatabaseTable>(), keyword = ref(''), error = ref(''), loading = ref(false);
const filtered = computed(() => tables.value.filter(row => row.name.includes(keyword.value.trim().toLowerCase())));
let pending: AbortController | undefined;
function attributes(row: DatabaseField) {
  return [row.primary_key && '主键', row.identity && '标识列', row.generated && '生成列',
    row.has_default && '有默认值'].filter(Boolean).join('、') || '—';
}
function back() {
  pending?.abort();
  pending = undefined;
  loading.value = false;
  selected.value = undefined;
  fields.value = [];
  error.value = '';
}
async function load(table?: DatabaseTable) {
  back();
  const controller = new AbortController(), token = getToken(), session = localStorage.getItem('admin_session');
  const current = () => pending === controller && token === getToken() && session === localStorage.getItem('admin_session');
  pending = controller;
  loading.value = true;
  selected.value = table;
  if (!table) tables.value = [];
  try {
    if (table) {
      const rows = await databaseFields(table, controller.signal);
      if (current()) fields.value = rows;
    } else {
      const rows = await databaseTables(controller.signal);
      if (current()) tables.value = rows;
    }
  } catch {
    if (current()) error.value = '无法读取数据表结构，请确认权限后刷新目录。';
  } finally {
    if (pending === controller) {
      if (!current()) { tables.value = []; back(); }
      pending = undefined;
      loading.value = false;
    }
  }
}
function refresh() { return load(); }
function openTable(table: DatabaseTable) {
  if (tables.value.includes(table)) return load(table);
}
onMounted(refresh);
onBeforeUnmount(back);
</script>

<style scoped>
.catalog-toolbar { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; margin-bottom: 16px; }
.catalog-toolbar .el-input { width: min(280px, 100%); }
.refresh { margin-left: auto; }
p { font-size: 13px; color: var(--el-text-color-secondary); }
</style>
