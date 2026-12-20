<template>
  <div class="runtime-page">
    <QueueWaybill v-if="waybill && mayOperateWaybill(waybill)" :key="queueKey(waybill)" :row="waybill"
      @close="waybill=null" @completed="onCleared" />
    <ManualQueueRetry v-if="retrying && canRetry(retrying)" :key="queueKey(retrying)" :row="retrying"
      @close="retrying=null" @completed="onCleared" />
    <LegacyQueueClear v-if="failed && canClear(failed)" :key="queueKey(failed)" :row="failed"
      @close="failed=null" @cleared="onCleared" />
    <ShelfSchedule v-if="editing !== undefined && canDefine(editing)" :row="editing" @close="editing=undefined" @changed="onRemoved" />
    <ShelfTimerSwitch v-if="shelf && canSwitch(shelf)" :key="shelf.id" :row="shelf" @close="shelf=null" @changed="onRemoved" />
    <LegacyTimerDeletion v-if="canDelete && selected" :key="selected.id" :row="selected"
      @close="selected=null" @removed="onRemoved" />
    <el-alert
      title="这里展示迁移自 PHP 的运行历史，不是 Cloudflare 的任务控制台"
      description="历史批处理仅供追溯。商品自动上下架可按指定分钟数调度，其他旧定时开关不控制 Worker。"
      type="warning"
      show-icon
      :closable="false"
    />

    <RouteDirectory />
    <MarketingStockWarm />
    <div class="summary-grid">
      <el-card shadow="never"><span>定时目录</span><strong>{{ timerCount }}</strong></el-card>
      <el-card shadow="never"><span>Worker 已实现</span><strong class="success">{{ implementedCount }}</strong></el-card>
      <el-card shadow="never"><span>部分迁移 / 待迁移</span><strong class="warning">{{ Math.max(0, timerCount - implementedCount) }}</strong></el-card>
      <el-card shadow="never"><span>历史批处理</span><strong>{{ queueCount }}</strong></el-card>
    </div>

    <el-card shadow="never">
      <el-tabs v-model="activeTab">
        <el-tab-pane label="定时任务目录" name="timers">
          <div class="toolbar">
            <div>
              <strong>PHP 定时任务迁移映射</strong>
              <p>源开关显示目录值。商品自动上下架的绑定状态可在“上下架开关”中核对。</p>
            </div>
            <el-button v-if="canDefine(null)" type="primary" @click="editing=null">新增商品上下架任务</el-button>
            <el-input v-model="timerKeyword" clearable placeholder="搜索名称或标识" aria-label="搜索定时任务" @keyup.enter="loadTimers">
              <template #append><el-button @click="loadTimers">查询</el-button></template>
            </el-input>
          </div>

          <div class="desktop-table">
            <el-table :data="timers" v-loading="timerLoading" stripe row-key="id" empty-text="暂无迁移定时任务">
              <el-table-column label="任务" min-width="210">
                <template #default="{ row }"><strong>{{ row.name }}</strong><div class="sub-text mono">{{ row.mark }}</div></template>
              </el-table-column>
              <el-table-column label="源配置" min-width="190">
                <template #default="{ row }"><el-tag :type="row.is_open ? 'success' : 'info'" effect="plain">{{ row.is_open ? '源端开启' : '源端关闭' }}</el-tag><div class="sub-text">{{ row.execution_cycle }}</div></template>
              </el-table-column>
              <el-table-column label="Worker 状态" min-width="220">
                <template #default="{ row }"><el-tag :type="timerTone(row.runtime_status)">{{ timerStatusText(row.runtime_status) }}</el-tag><div class="sub-text mono">{{ row.worker_job || 'no consumer' }}</div></template>
              </el-table-column>
              <el-table-column label="边界说明" min-width="360"><template #default="{ row }"><span class="note">{{ row.runtime_note }}</span></template></el-table-column>
              <el-table-column v-if="canDelete || timers.some(canSwitch) || timers.some(canDefine)" label="操作" width="220">
                <template #default="{row}"><el-button v-if="canDefine(row)" link type="primary" @click="editing=row">编辑周期</el-button><el-button v-if="canSwitch(row)" link type="primary" @click="shelf=row">上下架开关</el-button><el-button v-if="canDelete && row.is_open === 0" link type="danger" @click="selected=row">删除目录项</el-button></template>
              </el-table-column>
              <el-table-column label="历史执行" width="185"><template #default="{ row }">{{ formatTime(row.last_execution_time) }}</template></el-table-column>
            </el-table>
          </div>

          <div class="mobile-list">
            <article v-for="row in timers" :key="row.id" class="mobile-card">
              <div class="mobile-title"><div><strong>{{ row.name }}</strong><span class="mono">{{ row.mark }}</span></div><el-tag :type="timerTone(row.runtime_status)">{{ timerStatusText(row.runtime_status) }}</el-tag></div>
              <p>{{ row.execution_cycle }} · {{ row.is_open ? '源端开启' : '源端关闭' }}</p>
              <p>{{ row.runtime_note }}</p>
              <el-button v-if="canDefine(row)" plain @click="editing=row">编辑周期</el-button>
              <el-button v-if="canSwitch(row)" type="primary" plain @click="shelf=row">上下架开关</el-button>
              <el-button v-if="canDelete && row.is_open === 0" type="danger" plain @click="selected=row">删除目录项</el-button>
            </article>
          </div>
        </el-tab-pane>

        <el-tab-pane label="历史批处理" name="queues">
          <div class="toolbar queue-toolbar">
            <div><strong>旧系统批处理记录</strong><p>发货失败后可核对重试。由本平台重试的电子面单可在请求签发前停止。清除失败项会保留任务头、进度和逐项结果。</p></div>
            <div class="filters">
              <el-select v-model="queueType" clearable placeholder="全部类型" aria-label="筛选任务类型" @change="resetQueues">
                <el-option v-for="item in queueTypeOptions" :key="item.value" :label="item.label" :value="item.value" />
              </el-select>
              <el-select v-model="queueStatus" clearable placeholder="全部状态" aria-label="筛选任务状态" @change="resetQueues">
                <el-option label="未处理" :value="0" /><el-option label="正在处理" :value="1" /><el-option label="完成" :value="2" /><el-option label="失败" :value="3" /><el-option label="已删除" :value="4" />
              </el-select>
            </div>
          </div>

          <div class="desktop-table">
            <el-table :data="queues" v-loading="queueLoading" stripe :row-key="queueKey" empty-text="暂无旧批处理记录">
              <el-table-column prop="id" label="任务 ID" width="90" />
              <el-table-column label="批处理" min-width="225"><template #default="{ row }"><strong>{{ row.type_cn }}</strong><div class="sub-text">任务 #{{ row.id }}</div></template></el-table-column>
              <el-table-column label="状态" width="115"><template #default="{ row }"><el-tag :type="queueTone(row.status)">{{ row.status_cn }}</el-tag></template></el-table-column>
              <el-table-column label="历史进度" min-width="230"><template #default="{ row }"><el-progress :percentage="queueProgress(row)" :status="row.status === 3 ? 'exception' : row.status === 2 ? 'success' : undefined" /><div class="sub-text">成功 {{ row.success_num }} / 总计 {{ row.total_num }}，剩余 {{ row.surplus_num }}</div></template></el-table-column>
              <el-table-column label="来源 / 创建时间" min-width="210"><template #default="{ row }"><span>{{ row.source }}</span><div class="sub-text">{{ formatTime(row.add_time) }}</div></template></el-table-column>
              <el-table-column label="操作" width="245" fixed="right">
                <template #default="{ row }">
                  <el-button v-if="row.is_show_log" link type="primary" @click="openLogs(row)">查看明细</el-button>
                  <el-button v-if="mayOperateWaybill(row)" link :type="row.status===1?'danger':'primary'" @click="waybill=row">{{row.status===1?'停止面单':'重试面单'}}</el-button>
                  <el-button v-if="canRetry(row)" link type="primary" @click="retrying=row">重试发货</el-button>
                  <el-button v-if="canClear(row)" link type="danger" @click="failed=row">清除</el-button>
                  <span v-else-if="!row.is_show_log" class="sub-text">只读</span>
                </template>
              </el-table-column>
            </el-table>
          </div>

          <div class="mobile-list">
            <article v-for="row in queues" :key="queueKey(row)" class="mobile-card">
              <div class="mobile-title"><div><strong>#{{ row.id }} {{ row.type_cn }}</strong><span>{{ formatTime(row.add_time) }}</span></div><el-tag :type="queueTone(row.status)">{{ row.status_cn }}</el-tag></div>
              <el-progress :percentage="queueProgress(row)" :status="row.status === 3 ? 'exception' : row.status === 2 ? 'success' : undefined" />
              <p>成功 {{ row.success_num }} / 总计 {{ row.total_num }}，剩余 {{ row.surplus_num }}</p>
              <el-button v-if="mayOperateWaybill(row)" :type="row.status===1?'danger':'primary'" size="small" plain @click="waybill=row">{{row.status===1?'停止面单':'重试面单'}}</el-button>
              <el-button v-if="canRetry(row)" type="primary" plain size="small" @click="retrying=row">重试发货</el-button>
              <el-button v-if="canClear(row)" type="danger" plain size="small" @click="failed=row">清除异常任务</el-button>
              <el-button v-if="row.is_show_log" plain size="small" @click="openLogs(row)">查看逐项结果</el-button>
            </article>
          </div>

          <el-pagination class="pager" background layout="prev, pager, next" :current-page="queuePage" :page-size="20" :total="queueCount" @current-change="changeQueuePage" />
        </el-tab-pane>
      </el-tabs>
    </el-card>

    <el-drawer v-model="logDrawer" @close="closeLogs" :title="logTitle" size="min(720px, 92vw)">
      <el-alert title="仅显示自营订单的处理结果，最多显示最近 100 条。查看不会触发发货或通知。" type="info" :closable="false" show-icon />
      <el-table :data="logs" v-loading="logLoading" stripe empty-text="暂无逐项结果">
        <el-table-column prop="relation_id" label="关联 ID" width="110" />
        <el-table-column label="结果" width="100"><template #default="{ row }"><el-tag :type="row.status === 1 ? 'success' : row.status === 2 ? 'danger' : 'info'">{{ row.status_cn }}</el-tag></template></el-table-column>
        <el-table-column label="明细 ID" prop="id" min-width="115" />
        <el-table-column label="时间" width="180"><template #default="{ row }">{{ formatTime(row.update_time || row.add_time) }}</template></el-table-column>
      </el-table>
    </el-drawer>
  </div>
</template>

<script setup lang="ts">
import MarketingStockWarm from '@/components/MarketingStockWarm.vue';
import QueueWaybill from '@/components/QueueWaybill.vue';
import { mayOperateWaybill } from '@/api/queueWaybill';
import ManualQueueRetry from '@/components/ManualQueueRetry.vue';
import { mayRetryManualQueue } from '@/api/manualQueueRetry';
import LegacyQueueClear from '@/components/LegacyQueueClear.vue';
import { mayClearLegacyQueue } from '@/api/legacyQueueClear';
import ShelfSchedule from '@/components/ShelfSchedule.vue';
import { mayDefineShelf } from '@/api/shelfSchedule';
import ShelfTimerSwitch from '@/components/ShelfTimerSwitch.vue';
import { maySwitchShelfTimer, shelfGrants } from '@/api/shelfTimer';
import LegacyTimerDeletion from '@/components/LegacyTimerDeletion.vue';
import { mayDeleteLegacyTimer } from '@/api/legacyTimerDeletion';
import RouteDirectory from '@/components/RouteDirectory.vue';
import { useAuthStore } from '@/stores/auth';
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { ElMessage } from "element-plus";
import { apiLegacyQueueLogs, apiLegacyQueues, apiLegacyTimers, type LegacyQueueItem, type LegacyQueueLogItem, type LegacyTimerItem } from "@/api/legacyRuntime";

const auth=useAuthStore();
const failed=ref<LegacyQueueItem|null>(null);
const waybill=ref<LegacyQueueItem|null>(null);
const retrying=ref<LegacyQueueItem|null>(null);
function canRetry(row:LegacyQueueItem){
  return !!auth.token && mayRetryManualQueue(row);
}
const queueKey=(row:LegacyQueueItem)=>[row.id,row.type,row.status].join(':');
function canClear(row:LegacyQueueItem) {
  const grants=['legacy_runtime.view','system.manage','queue_clear.manage'];
  if(row.type>=7) grants.push('order.manage');
  return !!auth.token && mayClearLegacyQueue(row) && (auth.userInfo?.level===0 || grants.every(k=>auth.uniqueAuth.includes(k)));
}
let queueRequest=0;
function onCleared() {
  waybill.value=null;
  closeLogs();
  retrying.value=null;
  failed.value=null;
  queues.value=[];
  queueCount.value=0;
  void resetQueues();
}
const canDelete=computed(()=>!!auth.token && mayDeleteLegacyTimer() && (auth.userInfo?.level===0 ||
  ['legacy_runtime.view','system.manage','timer_delete.manage'].every(k=>auth.uniqueAuth.includes(k))));
const editing=ref<LegacyTimerItem|null>();
function canDefine(row:LegacyTimerItem|null) {
  return !!auth.token && mayDefineShelf(row) && (auth.userInfo?.level===0 ||
    [...shelfGrants,row?'shelf_schedule.update':'shelf_schedule.create'].every(k=>auth.uniqueAuth.includes(k)));
}
const shelf=ref<LegacyTimerItem|null>(null);
function canSwitch(row:LegacyTimerItem) {
  return !!auth.token && maySwitchShelfTimer(row) && (auth.userInfo?.level===0 || shelfGrants.every(k=>auth.uniqueAuth.includes(k)));
}
const selected=ref<LegacyTimerItem|null>(null);
let timerRequest=0;
function onRemoved() {
  shelf.value=null;
  editing.value=undefined;
  selected.value=null;
  timers.value=[];
  timerCount.value=0;
  void loadTimers();
}
const activeTab = ref("timers");
const timers = ref<LegacyTimerItem[]>([]);
const timerCount = ref(0);
const timerKeyword = ref("");
const timerLoading = ref(false);
const queues = ref<LegacyQueueItem[]>([]);
const queueCount = ref(0);
const queuePage = ref(1);
const queueType = ref<number | "">("");
const queueStatus = ref<number | "">("");
const queueLoading = ref(false);
const logs = ref<LegacyQueueLogItem[]>([]);
const logDrawer = ref(false);
const logLoading = ref(false);
const logTitle = ref("旧批处理逐项结果");

const implementedCount = computed(() => timers.value.filter((row) => row.runtime_status === "implemented_independently").length);
const queueTypeOptions = Object.entries({ 1: "批量发放优惠券", 2: "批量设置用户分组", 3: "批量设置用户标签", 4: "批量下架商品", 5: "批量删除商品规格", 6: "批量删除订单", 7: "批量手动发货", 8: "批量打印电子面单", 9: "批量配送", 10: "批量虚拟发货" }).map(([value, label]) => ({ value: Number(value), label }));

function formatTime(timestamp: number) {
  return timestamp ? new Date(timestamp * 1000).toLocaleString("zh-CN", { hour12: false }) : "-";
}

function queueProgress(row: LegacyQueueItem) {
  return row.total_num > 0 ? Math.min(100, Math.max(0, Math.round((row.success_num / row.total_num) * 100))) : 0;
}

function queueTone(status: number): "success" | "warning" | "danger" | "primary" | "info" {
  if (status === 2) return "success";
  if (status === 3) return "danger";
  if (status === 1) return "primary";
  return "info";
}

function timerTone(status: LegacyTimerItem["runtime_status"]): "success" | "warning" | "info" {
  if (status === "implemented_independently") return "success";
  if (status === "partially_implemented") return "warning";
  return "info";
}

function timerStatusText(status: LegacyTimerItem["runtime_status"]): string {
  if (status === "implemented_independently") return "已独立实现";
  if (status === "partially_implemented") return "部分迁移";
  return "尚未迁移";
}

async function loadTimers() {
  const request=++timerRequest;
  timerLoading.value = true;
  try {
    const result = await apiLegacyTimers({ page: 1, limit: 100, keyword: timerKeyword.value || undefined });
    if(request!==timerRequest) return;
    timers.value = result.list;
    timerCount.value = result.count;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "定时任务目录加载失败");
  } finally {
    if(request===timerRequest) timerLoading.value = false;
  }
}

async function loadQueues() {
  const request=++queueRequest;
  queueLoading.value = true;
  try {
    const result = await apiLegacyQueues({ page: queuePage.value, limit: 20, type: queueType.value === "" ? undefined : queueType.value, status: queueStatus.value === "" ? undefined : queueStatus.value });
    if(request!==queueRequest) return;
    queues.value = result.list;
    queueCount.value = result.count;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "历史批处理加载失败");
  } finally {
    if(request===queueRequest) queueLoading.value = false;
  }
}

async function resetQueues() { queuePage.value = 1; await loadQueues(); }
async function changeQueuePage(page: number) { queuePage.value = page; await loadQueues(); }

let logRequest=0;
function closeLogs(){
  ++logRequest;
  logDrawer.value=false;
  logs.value=[];
  logLoading.value=false;
}
function clearQueueView(){
  waybill.value=null;
  ++queueRequest;
  queues.value=[];
  queueCount.value=0;
  queueLoading.value=false;
  retrying.value=null;
  failed.value=null;
  closeLogs();
}
watch(()=>auth.token,clearQueueView,{flush:"sync"});
onBeforeUnmount(clearQueueView);
async function openLogs(row: LegacyQueueItem) {
  const request=++logRequest;
  logDrawer.value = true;
  logTitle.value = `#${row.id} ${row.type_cn} · 逐项结果`;
  logLoading.value = true;
  logs.value = [];
  try {
    const result = await apiLegacyQueueLogs(row.id, row.cache_type);
    if(request!==logRequest || !logDrawer.value)return;
    if(result.list.some(line=>line.binding_id!==row.id || line.type!==Number(row.cache_type)))throw Error("任务明细已变化，请刷新");
    logs.value = result.list;
  } catch (error) {
    if(request===logRequest)ElMessage.error(error instanceof Error ? error.message : "逐项结果加载失败");
  } finally {
    if(request===logRequest)logLoading.value = false;
  }
}

onMounted(() => Promise.all([loadTimers(), loadQueues()]));
</script>

<style scoped>
.runtime-page { display: grid; gap: 16px; }
.summary-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; }
.summary-grid span { color: #7a8495; font-size: 13px; }
.summary-grid strong { display: block; margin-top: 10px; color: #172b4d; font-size: 26px; font-variant-numeric: tabular-nums; }
.summary-grid .success { color: #14875d; }
.summary-grid .warning { color: #d07a12; }
.toolbar { display: flex; align-items: flex-start; justify-content: space-between; gap: 20px; margin-bottom: 16px; }
.toolbar p { margin: 6px 0 0; color: #8a94a5; font-size: 12px; }
.toolbar > .el-input { width: 300px; }
.filters { display: flex; gap: 10px; }
.filters .el-select { width: 170px; }
.sub-text { margin-top: 5px; color: #8a94a5; font-size: 12px; }
.mono { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; }
.note { color: #556176; font-size: 13px; line-height: 1.55; }
.pager { justify-content: flex-end; margin-top: 18px; }
code { color: #445168; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 12px; overflow-wrap: anywhere; white-space: pre-wrap; }
.mobile-list { display: none; }
@media (max-width: 1100px) {
  .summary-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .toolbar { flex-direction: column; }
  .toolbar > .el-input, .filters { width: 100%; }
  .filters .el-select { flex: 1; }
}
@media (max-width: 720px) {
  .summary-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .summary-grid strong { font-size: 22px; }
  .desktop-table { display: none; }
  .mobile-list { display: grid; gap: 10px; }
  .mobile-card { padding: 14px; border: 1px solid #e7eaf0; border-radius: 10px; background: #fff; }
  .mobile-card p { margin: 10px 0 0; color: #6f7a8e; font-size: 12px; line-height: 1.55; }
  .mobile-title { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
  .mobile-title strong, .mobile-title span { display: block; }
  .mobile-title span { margin-top: 4px; color: #8a94a5; font-size: 11px; }
  .filters { flex-direction: column; }
  .filters .el-select { width: 100%; }
  .pager { justify-content: center; }
}
</style>
