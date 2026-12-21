<template>
  <section aria-label="商城数据表" v-loading="loading">
    <div class="catalog-toolbar">
      <el-button v-if="selected || showingBackups" @click="back">返回表目录</el-button>
      <strong v-if="selected">{{ selected.name }} · {{ selected.columns }} 个字段</strong>
      <strong v-else-if="showingBackups">备份文件 · {{ backups.length }} 份</strong>
      <template v-else>
        <el-button v-if="mayListBackups()" :disabled="loading" @click="openBackups">备份文件</el-button>
        <el-input v-model="keyword" placeholder="筛选表名" aria-label="筛选表名" clearable />
        <span>共 {{ filtered.length }} 张表</span>
      </template>
      <template v-if="selected && !error && fields.length">
        <el-button v-if="mayArchive('backup',selected.name)" :disabled="loading" @click="runArchive()">备份此表</el-button>
        <el-button v-if="mayMaintain('optimize',selected.name)" :disabled="loading" @click="runMaintenance('optimize')">优化表</el-button>
        <el-button v-if="mayMaintain('repair',selected.name)" :disabled="loading" @click="runMaintenance('repair')">重建索引</el-button>
      </template>
      <el-button class="refresh" @click="refresh">刷新目录</el-button>
    </div>
    <el-alert v-if="archiveNote" :type="archiveOK ? 'success' : 'warning'" :title="archiveNote" :closable="false" />
    <el-alert v-if="maintenanceNote" :type="maintenanceOK ? 'success' : 'warning'" :title="maintenanceNote" :closable="false" />
    <el-alert v-if="error" type="error" :title="error" show-icon :closable="false" />
    <template v-else-if="showingBackups">
      <el-table :data="backups.slice((page - 1) * 50, page * 50)" row-key="name" border max-height="600" empty-text="暂无备份文件">
        <el-table-column prop="name" label="文件名" min-width="260" />
        <el-table-column label="字节数" min-width="145">
          <template #default="{ row }">{{ row.size.toLocaleString('zh-CN') }}</template>
        </el-table-column>
        <el-table-column label="上传时间（本地）" min-width="190">
          <template #default="{ row }">{{ new Date(row.uploaded_at * 1000).toLocaleString('zh-CN') }}</template>
        </el-table-column>
        <el-table-column v-if="mayDownloadBackup()" label="加密备份" width="135">
          <template #default="{ row }">
            <el-button link type="primary" :disabled="loading || !validBackupSelection(row)" @click="saveVolume(row)">下载分卷</el-button>
          </template>
        </el-table-column>
        <el-table-column v-if="mayArchive('import')" label="单表备份" width="130">
          <template #default="{ row }">
            <el-button v-if="row.name.endsWith('.backup')" link type="danger" :disabled="loading || !validBackupSelection(row)" @click="runArchive(row)">恢复数据</el-button>
          </template>
        </el-table-column>
        <el-table-column v-if="mayEraseBackup()" label="已批准删除" width="130">
          <template #default="{ row }">
            <el-button link type="danger" :disabled="loading || !validBackupSelection(row)" @click="eraseVolume(row)">擦除分卷</el-button>
          </template>
        </el-table-column>
      </el-table>
      <el-pagination v-if="backups.length > 50" v-model:current-page="page" :page-size="50" :total="backups.length" layout="prev, pager, next" />
      <p>目录未校验备份内容或可恢复性。</p>
      <p v-if="mayArchive('import')">恢复会替换整张表的数据。仅支持本系统创建的单表加密备份，审批须包含当前数据的回退副本。</p>
      <p v-if="mayDownloadBackup()">仅可下载单独获批的加密分卷，每份授权限用一次，最大 16 MiB。</p>
      <p v-if="mayEraseBackup()">擦除会永久清空单个分卷的内容，保留空标记。缺少分卷可能导致整份备份无法恢复。</p>
      <p v-if="eraseError" role="alert">{{ eraseError }}</p>
      <p v-if="downloadError" role="alert">{{ downloadError }}</p>
    </template>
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
import { getAdminSession, getToken } from '@/utils/auth';
import { archive, mayArchive } from '@/api/databaseArchive';
import { maintain, mayMaintain, type Maintenance } from '@/api/databaseMaintenance';
import { eraseBackup, mayEraseBackup } from '@/api/backupErase';
import { downloadBackup, mayDownloadBackup } from '@/api/backupDownload';
import { validBackupSelection } from '../../../common/backupDownload';
import { databaseBackups, type BackupFile } from '@/api/databaseBackups';

const backups = ref<BackupFile[]>([]), showingBackups = ref(false), page = ref(1);
function mayListBackups() {
  const session = getAdminSession();
  return !!getToken() && session?.userInfo.division_id === 0 && (session.userInfo.level === 0 ||
    ['system.view','database_catalog.view','database_backups.view'].every(key => session.uniqueAuth.includes(key)));
}

const tables = ref<DatabaseTable[]>([]), fields = ref<DatabaseField[]>([]);
const selected = ref<DatabaseTable>(), keyword = ref(''), error = ref(''), loading = ref(false);
const filtered = computed(() => tables.value.filter(row => row.name.includes(keyword.value.trim().toLowerCase())));
let pending: AbortController | undefined;
function attributes(row: DatabaseField) {
  return [row.primary_key && '主键', row.identity && '标识列', row.generated && '生成列',
    row.has_default && '有默认值'].filter(Boolean).join('、') || '—';
}
const downloadError = ref('');
async function saveVolume(row:BackupFile) {
  if (loading.value || !mayDownloadBackup() || !backups.value.includes(row) || !validBackupSelection(row)) return;
  const token = getToken(), session = localStorage.getItem('admin_session');
  const active = () => token === getToken() && session === localStorage.getItem('admin_session') && mayDownloadBackup();
  if (!window.confirm('确认下载加密分卷 ' + row.name + '？即使下载中断，本次授权也可能已使用。') || !active()) return;
  const current = new AbortController();
  pending = current;
  loading.value = true;
  downloadError.value = '';
  try {
    const result = await downloadBackup(row,current.signal);
    if (pending !== current || !active()) return;
    const link = document.createElement('a');
    link.download = result.name;
    const url = URL.createObjectURL(result.blob);
    try { link.href = url; link.click(); }
    finally { setTimeout(()=>URL.revokeObjectURL(url),1000); }
  } catch {
    if (pending === current) downloadError.value = '无法下载，请核对分卷和授权记录后再试。';
  } finally {
    if (pending === current) {
      pending = undefined;
      loading.value = false;
      if (!active()) back();
    }
  }
}
const eraseError = ref('');
async function eraseVolume(row:BackupFile) {
  if (loading.value || !mayEraseBackup() || !backups.value.includes(row) || !validBackupSelection(row)) return;
  const token = getToken(), session = localStorage.getItem('admin_session');
  const active = () => token === getToken() && session === localStorage.getItem('admin_session') && mayEraseBackup();
  const prompt = '永久清空 ' + row.name + '（' + row.size + ' 字节）可能导致整份备份无法恢复。请输入完整文件名确认。';
  if (window.prompt(prompt) !== row.name || !active()) return;
  const current = new AbortController();
  pending = current;
  loading.value = true;
  eraseError.value = downloadError.value = '';
  try {
    await eraseBackup(row,current.signal);
    if (pending !== current || !active()) return;
    backups.value = backups.value.filter(item => item.name !== row.name);
    page.value = Math.min(page.value,Math.max(1,Math.ceil(backups.value.length/50)));
  } catch {
    if (pending === current) eraseError.value = '无法确认擦除结果，请刷新目录并核对归档和审计回执。';
  } finally {
    if (pending === current) {
      pending = undefined;
      loading.value = false;
      if (!active()) back();
    }
  }
}
const maintenanceNote=ref(''),maintenanceOK=ref(false);
async function runMaintenance(operation:Maintenance) {
  const table=selected.value?.name;
  if (loading.value || !table || !fields.value.length || !mayMaintain(operation,table)) return;
  const token=getToken(),session=localStorage.getItem('admin_session');
  const active=()=>token===getToken() && session===localStorage.getItem('admin_session')
    && table===selected.value?.name && mayMaintain(operation,table);
  const label=operation==='optimize'?'整理数据并更新统计':'重建全部索引';
  const approval=window.prompt('将为 '+table+' '+label+'。维护期间会独占该表，请输入本次单表审批号。');
  if (!approval || !active()) return;
  if (window.prompt('请再次输入表名 '+table+' 确认。')!==table || !active()) return;
  const current=pending=new AbortController();
  loading.value=true;
  maintenanceNote.value='';
  maintenanceOK.value=false;
  try {
    const receipt=await maintain(operation,table,approval,current.signal);
    if (pending!==current || !active()) return;
    maintenanceNote.value=table+' 已完成'+label+(receipt.replayed?'，本次仅核对已有回执。':'。');
    maintenanceOK.value=true;
  } catch {
    if (pending===current && active()) maintenanceNote.value='无法确认维护结果，请核对审批及操作记录。再次提交请使用原审批号。';
  } finally {
    if (pending===current) {
      pending=undefined;
      loading.value=false;
      if (!active()) back();
    }
  }
}
const archiveNote=ref(''),archiveOK=ref(false);
async function runArchive(file?:BackupFile) {
  const action=file?'import':'backup';
  if (loading.value || !mayArchive(action)) return;
  if (file ? !showingBackups.value || !backups.value.includes(file) || !validBackupSelection(file)
    || !file.name.endsWith('.backup') : !selected.value || !fields.value.length) return;
  const token=getToken(),session=localStorage.getItem('admin_session');
  const table=file?window.prompt('请输入 '+file.name+' 对应的目标表名。'):selected.value?.name;
  if (!table || !tables.value.some(row=>row.name===table)) return;
  const active=()=>token===getToken() && session===localStorage.getItem('admin_session') && mayArchive(action,table)
    && (file?backups.value.includes(file):table===selected.value?.name);
  if (!active()) return;
  const name=file?.name??window.prompt('请输入获批的文件名，例如 20261220-010101.backup');
  if (!name || !active()) return;
  const approval=window.prompt('请输入本次单表'+(file?'恢复':'备份')+'审批号。');
  if (!approval || !active()) return;
  const warning=file?'将用 '+name+' 替换 '+table+' 的全部数据。':'将把 '+table+' 的数据加密保存为 '+name+'。';
  if (window.prompt(warning+'请再次输入表名确认。')!==table || !active()) return;
  const current=pending=new AbortController();
  loading.value=true;
  maintenanceNote.value=archiveNote.value='';
  archiveOK.value=false;
  try {
    const receipt=await archive(table,file??name,approval,current.signal);
    if (pending!==current || !active()) return;
    archiveNote.value=table+(file?' 已从备份恢复':' 已完成备份')+'，文件 '+name+(receipt.replayed?'，本次仅核对已有回执。':'。');
    archiveOK.value=true;
  } catch {
    if (pending===current && active()) archiveNote.value='无法确认操作结果，请核对表名、文件、审批及操作记录。';
  } finally {
    if (pending===current) {
      pending=undefined;
      loading.value=false;
      if (!active()) back();
    }
  }
}
function back() {
  archiveNote.value='';
  maintenanceNote.value='';
  eraseError.value = '';
  downloadError.value = '';
  pending?.abort();
  pending = undefined;
  loading.value = false;
  backups.value = [];
  showingBackups.value = false;
  page.value = 1;
  selected.value = undefined;
  fields.value = [];
  error.value = '';
}
async function load(table?: DatabaseTable, archive = false) {
  back();
  const controller = new AbortController(), token = getToken(), session = localStorage.getItem('admin_session');
  const current = () => pending === controller && token === getToken() && session === localStorage.getItem('admin_session');
  pending = controller;
  loading.value = true;
  selected.value = table;
  showingBackups.value = archive;
  if (!table && !archive) tables.value = [];
  try {
    if (archive) {
      const rows = await databaseBackups(controller.signal);
      if (current() && mayListBackups()) backups.value = rows;
    } else if (table) {
      const rows = await databaseFields(table, controller.signal);
      if (current()) fields.value = rows;
    } else {
      const rows = await databaseTables(controller.signal);
      if (current()) tables.value = rows;
    }
  } catch {
    if (current()) error.value = archive ? '无法读取备份文件，请检查权限及归档存储后重试。' : '无法读取数据表结构，请确认权限后刷新目录。';
  } finally {
    if (pending === controller) {
      if (!current()) { tables.value = []; back(); }
      pending = undefined;
      loading.value = false;
    }
  }
}
function openBackups() {
  if (!mayListBackups()) { back(); return; }
  return load(undefined, true);
}
function refresh() { return showingBackups.value ? openBackups() : load(); }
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
