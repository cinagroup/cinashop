<template>
  <section v-if="client.current()" class="storage-status">
    <el-button :disabled="busy" @click="open ? close() : load(1)">{{ open ? '收起历史空间' : '管理历史存储空间' }}</el-button>
    <template v-if="open">
      <p>只修改历史记录。启用后锁定域名维护和删除，素材仍由 R2 存储。</p>
      <el-alert v-if="error" type="error" :closable="false" :title="error" />
      <el-table :data="rows" row-key="id" v-loading="busy" empty-text="暂无历史云存储空间">
        <el-table-column prop="id" label="编号" width="100" />
        <el-table-column prop="name" label="空间名" />
        <el-table-column label="类型"><template #default="{ row }">{{ providers[row.type] }}</template></el-table-column>
        <el-table-column label="状态"><template #default="{ row }">{{ row.status ? '已启用' : '已停用' }}</template></el-table-column>
        <el-table-column label="操作"><template #default="{ row }">
          <span v-if="row.blocked">{{ reasons[row.blocked] }}</span>
          <el-button v-else link type="primary" :disabled="busy" @click="toggle(row)">{{ row.next ? '启用' : '停用' }}</el-button>
        </template></el-table-column>
      </el-table>
      <el-pagination v-if="total > 20" :disabled="busy" :current-page="page" :total="Math.min(total,10020)"
        :page-size="20" layout="prev, pager, next" @current-change="load" />
      <el-button :disabled="busy" @click="load(page)">刷新状态</el-button>
    </template>
  </section>
</template>
<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';
import { storageStatusClient, type StorageStatusRow } from '@/api/storageStatus';

const client = storageStatusClient();
const reasons:Record<string,string> = { references:'同类空间仍有附件', missing_domain:'请先补全域名',
  duplicate_domain:'域名已占用', active_peer:'请先停用同类空间' };
const providers:Record<number,string> = {2:'七牛',3:'OSS',4:'COS'};
const open = ref(false), busy = ref(false), page = ref(1), total = ref(0), error = ref('');
const rows = ref<StorageStatusRow[]>([]);
let pending:AbortController|undefined;

function close() {
  pending?.abort();
  pending=undefined;
  open.value=false;
  busy.value=false;
  rows.value=[];
  total.value=0;
  error.value='';
}
async function load(n:number) {
  if (busy.value || !client.current()) return;
  const controller = new AbortController();
  pending=controller;
  open.value=true;
  busy.value=true;
  rows.value=[];
  error.value='';
  try {
    const result = await client.list(n,controller.signal);
    if (pending!==controller || !client.current()) return;
    page.value=n;
    total.value=result.count;
    rows.value=result.list;
  } catch {
    if (pending===controller) error.value='无法读取历史空间，请核对权限后刷新。';
  } finally {
    if (pending===controller) {
      busy.value=false;
      if (!client.current()) close();
    }
  }
}
async function toggle(row:StorageStatusRow) {
  if (busy.value || !client.current() || !rows.value.includes(row) || row.blocked!==null) return;
  const action = row.next ? '启用' : '停用';
  const name = window.prompt('确认'+action+'历史空间 #'+row.id+'？请输入空间名“'+row.name+'”。此操作不会切换 R2。');
  if (name===null || !client.current()) return;
  if (name!==row.name) {error.value='空间名不一致，未提交。';return;}
  const controller = new AbortController();
  pending=controller;
  busy.value=true;
  error.value='';
  try {
    await client.change(row,name,controller.signal);
  } catch {
    if (pending===controller) {
      rows.value=[];
      error.value='未确认操作结果，请刷新核对状态、引用和同类型已启用空间。';
    }
  } finally {
    if (pending===controller) {
      busy.value=false;
      if (!client.current()) close();
      else if (!error.value) await load(page.value);
    }
  }
}
onBeforeUnmount(close);
</script>
<style scoped>
.storage-status { margin-block: 12px; }
.storage-status p { color: var(--el-text-color-secondary); }
</style>
