<template>
  <div class="live-page">
    <header class="page-head">
      <div>
        <p class="eyebrow">WECHAT MINI PROGRAM</p>
        <h2>小程序直播目录</h2>
        <p>管理本地直播目录，并通过队列只读同步微信状态。</p>
      </div>
      <el-button type="primary" :loading="syncing" @click="syncStatus">同步微信状态</el-button>
    </header>

    <el-alert
      title="微信远程写操作仍受保护"
      description="商品详情支持撤回、重新提审和删除，直播间详情可导入已过审商品。删除微信商品会在所有直播间同步移除，无法恢复。"
      type="warning"
      show-icon
      :closable="false"
    />

    <section class="summary-grid" aria-label="直播目录概览">
      <article><span>直播间</span><strong>{{ counts.rooms }}</strong><small>本地目录</small></article>
      <article><span>直播商品</span><strong>{{ counts.goods }}</strong><small>审核通过可本地展示</small></article>
      <article><span>主播</span><strong>{{ counts.anchors }}</strong><small>本地管理 + 角色同步</small></article>
      <article class="boundary"><span>运行边界</span><strong>本地管理 + 只读同步</strong><small>修改微信目录需单独确认</small></article>
    </section>

    <el-card shadow="never" class="catalog-card">
      <el-tabs v-model="activeTab" @tab-change="changeTab">
        <el-tab-pane label="直播间" name="rooms" />
        <el-tab-pane label="直播商品" name="goods" />
        <el-tab-pane label="主播" name="anchors" />
      </el-tabs>

      <div class="toolbar">
        <div>
          <strong>{{ tabTitle }}</strong>
          <p>{{ tabNote }}</p>
        </div>
        <div class="filters">
          <el-button v-if="activeTab === 'goods' && canGenerate" type="primary" @click="draftOpen = true">生成直播商品</el-button>
          <el-button v-if="activeTab === 'anchors'" type="primary" plain @click="openAnchor(0)">新增主播</el-button>
          <el-select v-if="activeTab === 'rooms'" v-model="roomStatus" aria-label="筛选直播状态" @change="resetAndLoad">
            <el-option label="全部状态" :value="0" />
            <el-option label="直播中" :value="1" />
            <el-option label="未开始" :value="2" />
            <el-option label="已结束" :value="3" />
          </el-select>
          <el-select v-if="activeTab === 'goods'" v-model="goodsStatus" aria-label="筛选审核状态" @change="resetAndLoad">
            <el-option label="全部审核状态" :value="99" />
            <el-option label="审核通过" :value="1" />
            <el-option label="未审核或审核中" :value="0" />
            <el-option label="审核失败" :value="-1" />
          </el-select>
          <el-input v-model="keyword" clearable :placeholder="searchPlaceholder" aria-label="搜索直播目录" @clear="resetAndLoad" @keyup.enter="resetAndLoad">
            <template #append><el-button @click="resetAndLoad">查询</el-button></template>
          </el-input>
        </div>
      </div>

      <div class="desktop-table">
        <el-table v-if="activeTab === 'rooms'" :data="rooms" v-loading="loading" stripe row-key="id" empty-text="暂无直播间">
          <el-table-column label="直播间" min-width="260">
            <template #default="{ row }"><strong>{{ row.name }}</strong><div class="sub-text mono">room_id: {{ row.room_id || '-' }}</div></template>
          </el-table-column>
          <el-table-column label="主播" min-width="170"><template #default="{ row }">{{ row.anchor_name || '-' }}<div class="sub-text">{{ row.anchor_wechat || '-' }}</div></template></el-table-column>
          <el-table-column label="状态" width="120"><template #default="{ row }"><el-tag :type="roomTone(row.live_status)">{{ roomStatusText(row.live_status) }}</el-tag></template></el-table-column>
          <el-table-column label="开播时间" min-width="180"><template #default="{ row }">{{ formatTime(row.start_time) }}</template></el-table-column>
          <el-table-column label="展示" width="90"><template #default="{ row }"><el-tag :type="row.is_show ? 'success' : 'info'" effect="plain">{{ row.is_show ? '展示' : '隐藏' }}</el-tag></template></el-table-column>
          <el-table-column label="操作" width="190" fixed="right"><template #default="{ row }"><div class="row-actions"><el-button link type="primary" @click="openRoomDetail(row.id)">详情</el-button><el-button link type="primary" :loading="operationBusy === `room:${row.id}:show`" @click="toggleRoom(row)">{{ row.is_show ? '隐藏' : '显示' }}</el-button><el-button link type="danger" :loading="operationBusy === `room:${row.id}:delete`" @click="deleteRoom(row)">删除</el-button></div></template></el-table-column>
        </el-table>

        <el-table v-else-if="activeTab === 'goods'" :data="goods" v-loading="loading" stripe row-key="id" empty-text="暂无直播商品">
          <el-table-column label="商品" min-width="260"><template #default="{ row }"><strong>{{ row.name }}</strong><div class="sub-text mono">product_id: {{ row.product_id }} · goods_id: {{ row.goods_id || '-' }}</div></template></el-table-column>
          <el-table-column label="直播价" width="145"><template #default="{ row }">¥{{ row.price }}<div v-if="row.price_type === 2" class="sub-text">至 ¥{{ row.price2 }}</div></template></el-table-column>
          <el-table-column label="审核" width="120"><template #default="{ row }"><el-tag :type="goodsTone(row.audit_status)">{{ goodsStatusText(row.audit_status) }}</el-tag></template></el-table-column>
          <el-table-column label="本地展示" width="105"><template #default="{ row }"><el-tag :type="row.is_show ? 'success' : 'info'" effect="plain">{{ row.is_show ? '展示' : '隐藏' }}</el-tag></template></el-table-column>
          <el-table-column label="加入时间" min-width="180"><template #default="{ row }">{{ formatTime(row.add_time) }}</template></el-table-column>
          <el-table-column label="操作" width="150" fixed="right"><template #default="{ row }"><div class="row-actions"><el-button link type="primary" @click="openGoodsDetail(row.id)">详情</el-button><el-button link type="primary" :disabled="row.audit_status !== 2" :loading="operationBusy === `goods:${row.id}:show`" @click="toggleGoods(row)">{{ row.is_show ? '隐藏' : '显示' }}</el-button></div></template></el-table-column>
        </el-table>

        <el-table v-else :data="anchors" v-loading="loading" stripe row-key="id" empty-text="暂无主播">
          <el-table-column label="主播" min-width="220"><template #default="{ row }"><strong>{{ row.name }}</strong><div class="sub-text mono">#{{ row.id }}</div></template></el-table-column>
          <el-table-column prop="wechat" label="微信号" min-width="190" />
          <el-table-column prop="phone" label="手机号" min-width="160" />
          <el-table-column label="展示" width="100"><template #default="{ row }"><el-tag :type="row.is_show ? 'success' : 'info'">{{ row.is_show ? '已启用' : '已停用' }}</el-tag></template></el-table-column>
          <el-table-column label="创建时间" min-width="180"><template #default="{ row }">{{ formatTime(row.add_time) }}</template></el-table-column>
          <el-table-column label="操作" width="300" fixed="right"><template #default="{ row }"><div class="row-actions"><el-button v-if="canSchedule && row.is_show" link type="primary" @click="schedule(row)">创建直播间</el-button><el-button link type="primary" @click="openAnchor(row.id)">编辑</el-button><el-button link type="primary" :loading="operationBusy === `anchor:${row.id}:show`" @click="toggleAnchor(row)">{{ row.is_show ? '停用' : '启用' }}</el-button><el-button link type="danger" :loading="operationBusy === `anchor:${row.id}:delete`" @click="deleteAnchor(row)">删除</el-button></div></template></el-table-column>
        </el-table>
      </div>

      <div class="mobile-list" v-loading="loading">
        <article v-for="row in mobileRows" :key="`${activeTab}-${row.id}`" class="mobile-card">
          <div class="mobile-title">
            <div><strong>{{ rowTitle(row) }}</strong><span class="mono">{{ rowIdentity(row) }}</span></div>
            <el-tag :type="rowTone(row)">{{ rowState(row) }}</el-tag>
          </div>
          <p>{{ rowDetail(row) }}</p>
          <small>{{ formatTime(rowTimestamp(row)) }}</small>
          <div class="mobile-actions">
            <template v-if="isRoom(row)"><el-button size="small" @click="openRoomDetail(row.id)">详情</el-button><el-button size="small" @click="toggleRoom(row)">{{ row.is_show ? '隐藏' : '显示' }}</el-button><el-button size="small" type="danger" plain @click="deleteRoom(row)">删除</el-button></template>
            <template v-else-if="isGood(row)"><el-button size="small" @click="openGoodsDetail(row.id)">详情</el-button><el-button size="small" :disabled="row.audit_status !== 2" @click="toggleGoods(row)">{{ row.is_show ? '隐藏' : '显示' }}</el-button></template>
            <template v-else><el-button v-if="canSchedule && row.is_show" size="small" @click="schedule(row)">创建直播间</el-button><el-button size="small" @click="openAnchor(row.id)">编辑</el-button><el-button size="small" @click="toggleAnchor(row)">{{ row.is_show ? '停用' : '启用' }}</el-button><el-button size="small" type="danger" plain @click="deleteAnchor(row)">删除</el-button></template>
          </div>
        </article>
        <el-empty v-if="!mobileRows.length && !loading" description="暂无数据" />
      </div>

      <el-pagination class="pager" background layout="prev, pager, next" :current-page="page" :page-size="20" :total="activeCount" @current-change="changePage" />
    </el-card>

    <el-dialog v-model="scheduleOpen" title="创建手机直播间" width="min(520px, 94vw)" :before-close="closeSchedule">
      <p>主播 {{ host?.name }}（{{ host?.wechat }}）</p>
      <el-form label-position="top" :disabled="scheduling" @submit.prevent="confirmRoom">
        <el-form-item label="直播间名称"><el-input v-model="plan.name" maxlength="32" /></el-form-item>
        <el-form-item label="直播时间（本地时间）">
          <el-date-picker v-model="plan.times" type="datetimerange" start-placeholder="开始" end-placeholder="结束" />
        </el-form-item>
        <p>提前 10 分钟以上，最多提前 180 天。时长 30 分钟至 24 小时。</p>
        <p>填写平台素材库的图片编号。图片将居中裁剪，频道图压缩后须在 100 KB 以内。</p>
        <el-form-item v-for="(label, index) in ['背景图 1080×1920','分享图 800×640','频道图 800×800']"
          :key="label" :label="label"><el-input v-model="plan.images[index]" inputmode="numeric" maxlength="10" /></el-form-item>
        <p v-if="scheduleError" role="alert">{{ scheduleError }}</p>
        <el-button native-type="submit" type="primary" :loading="scheduling" :disabled="!canSchedule">核对并创建</el-button>
      </el-form>
    </el-dialog>

    <el-dialog v-model="draftOpen" title="生成直播商品" width="min(600px, 92vw)" @closed="resetDrafts">
      <p>输入平台商城商品编号，用逗号分隔，最多 20 件。生成后逐件确认，关闭会清空未提交的草稿。</p>
      <el-input v-model="draftInput" :disabled="publishing !== 0" aria-label="商城商品编号" maxlength="256" placeholder="例如 1024, 1025" @input="resetDrafts(false)" />
      <p v-if="draftError" role="alert">{{ draftError }}</p>
      <article v-for="draft in drafts" :key="draft.product_id" class="draft-row">
        <img :src="draft.preview" alt="商品主图" width="64" height="64" referrerpolicy="no-referrer" />
        <div>
          <strong>{{ draft.name }}</strong> · #{{ draft.product_id }}
          <div v-if="draft.price_type === 3">现价 ¥{{ draft.price2 }}　原价 ¥{{ draft.price }}</div>
          <div v-else>¥{{ draft.price }}<span v-if="draft.price_type === 2"> 至 ¥{{ draft.price2 }}</span></div>
          <small>{{ draft.url }}</small>
          <div v-if="draft.current" class="sub-text">
            微信商品 #{{ draft.current.goods_id }} · {{ draft.current.name }} · {{ goodsStatusText(draft.current.audit_status) }}
            <div>当前报价 {{ offerText(draft.current) }}</div>
            <div v-if="draft.current.audit_status === 2">仅可更新价格，保留微信原名称、链接和图片。</div>
            <div v-if="!publishAction(draft)">当前商品无需更新或不允许修改。</div>
          </div>
          <el-button v-if="canPublish && publishAction(draft)" type="primary" plain size="small"
            :loading="publishing === draft.product_id" :disabled="!!publishing"
            @click="confirmPublish(draft)">{{ publishAction(draft) }}</el-button>
        </div>
      </article>
      <template #footer>
        <el-button :disabled="!!publishing" @click="draftOpen = false">关闭</el-button>
        <el-button type="primary" :loading="generating" :disabled="!!publishing || !canGenerate || !draftInput.trim()" @click="generateDrafts">生成草稿</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="roomDialog" title="直播间详情" width="min(620px, 92vw)">
      <div v-loading="detailLoading">
        <el-descriptions v-if="roomDetail" :column="1" border>
          <el-descriptions-item label="直播间">{{ roomDetail.name }}</el-descriptions-item>
          <el-descriptions-item label="微信 room_id">{{ roomDetail.room_id || '-' }}</el-descriptions-item>
          <el-descriptions-item label="主播">{{ roomDetail.anchor_name || '-' }} · {{ roomDetail.anchor_wechat || '-' }}</el-descriptions-item>
          <el-descriptions-item label="时间">{{ formatTime(roomDetail.start_time) }} — {{ formatTime(roomDetail.end_time) }}</el-descriptions-item>
          <el-descriptions-item label="状态">{{ roomStatusText(roomDetail.live_status) }} · {{ roomDetail.is_show ? '本地展示' : '本地隐藏' }}</el-descriptions-item>
        </el-descriptions>
        <div v-if="canImport" class="room-import">
          <strong>导入已过审商品</strong>
          <el-select v-model="picked" multiple filterable remote :remote-method="searchGoods" :loading="finding"
            :disabled="reviewing" :multiple-limit="20" value-key="id" placeholder="按商品名或微信商品号查找，最多选择 20 件"
            @visible-change="onPickerVisibility">
            <el-option v-for="item in choices" :key="item.id" :value="item" :label="item.name + ' · ' + item.goods_id" />
          </el-select>
          <el-button v-if="moreGoods" :disabled="finding || reviewing" @click="searchGoods(searchTerm, true)">加载更多</el-button>
          <el-button type="primary" :disabled="!picked.length || detailLoading" :loading="reviewing" @click="confirmCatalog(true)">
            导入到微信直播间
          </el-button>
        </div>
      </div>
    </el-dialog>

    <el-dialog v-model="goodsDialog" title="直播商品详情" width="min(620px, 92vw)">
      <div v-loading="detailLoading">
        <el-descriptions v-if="goodsDetail" :column="1" border>
          <el-descriptions-item label="商品">{{ goodsDetail.name }}</el-descriptions-item>
          <el-descriptions-item label="平台商品 ID">{{ goodsDetail.product_id }}</el-descriptions-item>
          <el-descriptions-item v-if="goodsDetail.audit_id" label="微信审核单">{{ goodsDetail.audit_id }}</el-descriptions-item>
          <el-descriptions-item label="微信 goods_id">{{ goodsDetail.goods_id || '-' }}</el-descriptions-item>
          <el-descriptions-item label="价格">¥{{ goodsDetail.price }}<span v-if="goodsDetail.price_type === 2"> — ¥{{ goodsDetail.price2 }}</span></el-descriptions-item>
          <el-descriptions-item label="状态">{{ goodsStatusText(goodsDetail.audit_status) }} · {{ goodsDetail.is_show ? '本地展示' : '本地隐藏' }}</el-descriptions-item>
        </el-descriptions>
        <el-button v-if="goodsDetail && reviewable(goodsDetail) && canReview" :loading="reviewing"
          :disabled="detailLoading" type="primary" @click="confirmReview">
          {{ goodsDetail.audit_status === 1 ? "撤回审核" : "重新提审" }}
        </el-button>
        <el-button v-if="canRemove" type="danger" plain :disabled="detailLoading" :loading="reviewing" @click="confirmCatalog(false)">
          删除微信商品
        </el-button>
      </div>
    </el-dialog>

    <el-dialog v-model="anchorDialog" :title="anchorForm.id ? '编辑主播' : '新增主播'" width="min(560px, 92vw)" :close-on-click-modal="false">
      <el-form label-position="top" @submit.prevent="saveAnchor">
        <el-form-item label="主播名称" required><el-input v-model="anchorForm.name" maxlength="20" show-word-limit /></el-form-item>
        <el-form-item label="主播微信号" required><el-input v-model="anchorForm.wechat" maxlength="32" show-word-limit /></el-form-item>
        <el-form-item label="手机号" required><el-input v-model="anchorForm.phone" maxlength="20" /></el-form-item>
        <el-form-item label="主播图像路径" required><el-input v-model="anchorForm.cover_img" maxlength="255" placeholder="HTTPS 地址或站内 /uploads/... 路径" /></el-form-item>
      </el-form>
      <el-alert title="保存前会只读核对小程序主播身份；不会修改微信侧角色。" type="info" :closable="false" show-icon />
      <template #footer><el-button @click="anchorDialog = false">取消</el-button><el-button type="primary" :loading="anchorSaving" @click="saveAnchor">保存并核验</el-button></template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from "vue";
import { generateLiveDrafts, identified, prepareCatalogChange, publishingDraft, publishAction, preparePublish, prepareRoom, type PublishableDraft, type LiveItem } from "@/api/liveCatalog";
import { reviewable, reviewConfirmation, submitReview } from "@/api/liveGoodsReview";
import { getAdminSession, getToken } from "@/utils/auth";
import { useAuthStore } from "@/stores/auth";
import { ElMessage, ElMessageBox } from "element-plus";
import {
  apiWechatLiveAnchorDelete,
  apiWechatLiveAnchorForm,
  apiWechatLiveAnchorSave,
  apiWechatLiveAnchors,
  apiWechatLiveAnchorShow,
  apiWechatLiveGoods,
  apiWechatLiveGoodsDetail,
  apiWechatLiveGoodsShow,
  apiWechatLiveRoomDelete,
  apiWechatLiveRoomDetail,
  apiWechatLiveRooms,
  apiWechatLiveRoomShow,
  apiWechatLiveSync,
  type WechatLiveAnchor,
  type WechatLiveAnchorInput,
  type WechatLiveGood,
  type WechatLiveRoom,
} from "@/api/wechatLive";

type TabName = "rooms" | "goods" | "anchors";
type CatalogRow = WechatLiveRoom | WechatLiveGood | WechatLiveAnchor;

const activeTab = ref<TabName>("rooms");
const keyword = ref("");
const roomStatus = ref(0);
const goodsStatus = ref(99);
const page = ref(1);
const loading = ref(false);
const syncing = ref(false);
const detailLoading = ref(false);
const operationBusy = ref("");
const rooms = ref<WechatLiveRoom[]>([]);
const goods = ref<WechatLiveGood[]>([]);
const anchors = ref<WechatLiveAnchor[]>([]);
const counts = reactive({ rooms: 0, goods: 0, anchors: 0 });
const roomDialog = ref(false);
const goodsDialog = ref(false);
const anchorDialog = ref(false);
const anchorSaving = ref(false);
const roomDetail = ref<(WechatLiveRoom & { closeGoods?: number }) | null>(null);
const goodsDetail = ref<(WechatLiveGood & { audit_id?: number }) | null>(null);
const auth = useAuthStore();
const reviewing = ref(false);
const reviewRequest = new AbortController();
onBeforeUnmount(() => reviewRequest.abort());
const canReview = computed(() => !!auth.userInfo && !!auth.token && (auth.userInfo.level === 0 ||
  ["live_broadcast.manage", "live_goods_review.manage"].every(key => auth.uniqueAuth.includes(key))));
let detailVersion = 0;
const choices = ref<LiveItem[]>([]), picked = ref<LiveItem[]>([]);
const finding = ref(false), moreGoods = ref(false), searchTerm = ref("");
let searchVersion = 0, searchPage = 0;

function catalogAccess(grant: string) {
  return !!auth.userInfo && !auth.userInfo.division_id && !!auth.token && (auth.userInfo.level === 0 ||
    [grant, "live_broadcast.manage"].every(key => auth.uniqueAuth.includes(key)));
}
const canSchedule=computed(()=>catalogAccess("live_room_create.manage") && catalogAccess("attachment.manage"));
const scheduleOpen=ref(false), scheduling=ref(false), scheduleError=ref("");
const host=ref<WechatLiveAnchor>();
const plan=reactive({name:"",times:[] as Date[],images:["","",""]});
function schedule(row:WechatLiveAnchor) {
  if(!canSchedule.value || row.is_show!==1 || scheduling.value) return;
  host.value={...row};
  Object.assign(plan,{name:"",times:[],images:["","",""]});
  scheduleError.value="";
  scheduleOpen.value=true;
}
function closeSchedule(done:()=>void) { if(!scheduling.value) done(); }
async function confirmRoom() {
  const row=host.value, signal=reviewRequest.signal;
  if(!row || !scheduleOpen.value || scheduling.value || !canSchedule.value || signal.aborted) return;
  const [start,end]=(plan.times??[]).map(t=>Math.floor(t.getTime()/1000));
  scheduleError.value="";
  if(!plan.name.trim() || !start || !end || start<=Date.now()/1000+600 || start>Date.now()/1000+180*86400 ||
    end-start<1800 || end-start>86400 || !plan.images.every(id=>/^[1-9]\d{0,9}$/.test(id) && Number(id)<=2147483647)) {
    scheduleError.value="请检查直播名称、时间和三个图片编号。";
    return;
  }
  const [cover_id,share_id,feeds_id]=plan.images.map(Number);
  const snapshot=JSON.stringify(plan);
  const name=plan.name.trim();
  scheduling.value=true;
  try {
    const send=prepareRoom({name,anchor_id:row.id,anchor_name:row.name,anchor_wechat:row.wechat,
      start_time:start,end_time:end,cover_id,share_id,feeds_id});
    const message=`为 ${row.name}（${row.wechat}）创建「${name}」，${formatTime(start)} 至 ${formatTime(end)}。`+
      `背景、分享、频道图编号依次为 ${plan.images.join("、")}。将上传至微信并在商城展示。`+
      "开启点赞、商品、评论和分享，关闭回放、客服和官方收录。";
    try { await ElMessageBox.confirm(message,"确认创建微信直播间",{type:"warning",confirmButtonText:"创建",cancelButtonText:"取消"}); }
    catch { return; }
    if(!canSchedule.value || signal.aborted || !scheduleOpen.value || snapshot!==JSON.stringify(plan)) return;
    const result=await send(signal);
    if(signal.aborted || !canSchedule.value) return;
    scheduleOpen.value=false;
    ElMessage.success(`微信直播间 #${result.room_id} 已创建`);
    await loadCounts();
  } catch (error) {
    scheduleError.value=errorText(error,"请核对微信直播间结果，勿重复创建");
  } finally { scheduling.value=false; }
}
const canGenerate = computed(() => catalogAccess("live_goods_author.manage") &&
  (auth.userInfo?.level === 0 || ["product.view","product.manage"].some(key => auth.uniqueAuth.includes(key))));
const drafts = ref<PublishableDraft[]>([]);
const publishing = ref(0);
const canPublish = computed(() => canGenerate.value && catalogAccess("live_goods_publish.manage"));
function offerText(row: {price_type:number;price:string;price2?:string}) {
  return row.price_type === 3 ? `现价 ¥${row.price2}（原价 ¥${row.price}）` :
    row.price_type === 2 ? `¥${row.price} 至 ¥${row.price2}` : `¥${row.price}`;
}
async function confirmPublish(row:PublishableDraft) {
  const task = generation, action = publishAction(row);
  if (!task || task.signal.aborted || !draftOpen.value || !canPublish.value || publishing.value ||
      generating.value || !drafts.value.includes(row) || !action) return;
  publishing.value = row.product_id;
  draftError.value = "";
  try {
    const send = preparePublish(row);
    const name = row.current?.audit_status === 2 ? row.current.name : row.name;
    const prompt = `商城商品 #${row.product_id}「${name}」，${offerText(row)}。` +
      (row.current ? `将修改微信商品 #${row.current.goods_id}。` : "将上传封面并向微信提交审核，新商品默认隐藏。") +
      (row.current?.audit_status === 2 ? "保留原名称、链接和封面。" : "");
    try {
      await ElMessageBox.confirm(prompt,action,{type:"warning",confirmButtonText:action,cancelButtonText:"取消"});
    } catch { return; }
    if (!canPublish.value || !draftOpen.value || !drafts.value.includes(row) || task.signal.aborted) return;
    const result = await send(task.signal);
    if (task.signal.aborted || !canPublish.value) return;
    drafts.value = drafts.value.filter(item=>item.product_id!==row.product_id);
    ElMessage.success(`微信商品 #${result.goods_id} 已${row.current ? "更新" : "提审"}，审核单 #${result.audit_id}`);
    await loadActive();
  } catch {
    if (!task.signal.aborted) {
      drafts.value = drafts.value.filter(item=>item.product_id!==row.product_id);
      draftError.value = "无法确认保存结果，请核对微信商品库和本地记录，勿重复提交。";
    }
  } finally { publishing.value = 0; }
}
const draftInput = ref(""), draftError = ref("");
const draftOpen = ref(false), generating = ref(false);
let generation: AbortController | undefined;
function resetDrafts(clear = true) {
  generation?.abort();
  generating.value = false;
  if (clear) draftInput.value = "";
  drafts.value = [];
  draftError.value = "";
}
onBeforeUnmount(() => generation?.abort());
async function generateDrafts() {
  if (!draftOpen.value || !canGenerate.value || generating.value || publishing.value) return;
  resetDrafts(false);
  const input = draftInput.value;
  const ids = input.split(/[,，]/).map(part => /^[1-9]\d{0,9}$/.test(part.trim()) ? Number(part.trim()) : 0);
  const task = generation = new AbortController();
  generating.value = true;
  try {
    const list = await generateLiveDrafts(ids,task.signal);
    if (!task.signal.aborted && canGenerate.value && draftOpen.value && input === draftInput.value) drafts.value = list.map(publishingDraft);
  } catch (error) {
    if (!task.signal.aborted) draftError.value = error instanceof Error ? error.message : "请核对商品编号和主图";
  } finally {
    if (generation === task) generating.value = false;
  }
}
const canRemove = computed(() => !!goodsDetail.value && identified(goodsDetail.value) && catalogAccess("live_goods_delete.manage"));
const canImport = computed(() => !!roomDetail.value && roomDetail.value.room_id > 0 && roomDetail.value.closeGoods === 0 &&
  [101,102].includes(roomDetail.value.live_status) && catalogAccess("live_room_goods.manage"));

function onPickerVisibility(visible: boolean) {
  if (visible && !choices.value.length) void searchGoods("");
}

async function searchGoods(term: string, append = false) {
  if (!canImport.value || !roomDialog.value || reviewing.value) return;
  const version = ++searchVersion, next = append ? searchPage + 1 : 1;
  const token = getToken(), session = localStorage.getItem("admin_session");
  if (!append) { choices.value = []; moreGoods.value = false; }
  finding.value = true;
  try {
    const result = await apiWechatLiveGoods({ status: 1, keyword: term, page: next, limit: 20 });
    if (version !== searchVersion || !roomDialog.value || !canImport.value || token !== getToken() ||
      session !== localStorage.getItem("admin_session") || reviewRequest.signal.aborted) return;
    const rows = result.list.filter(identified).filter(item => item.audit_status === 2);
    choices.value = [...new Map([...choices.value, ...rows].map(row => [row.id, row])).values()];
    searchPage = next;
    searchTerm.value = term;
    moreGoods.value = result.count > 20 * next;
  } catch {
    if (version === searchVersion) ElMessage.error("无法读取已过审商品");
  } finally { if (version === searchVersion) finding.value = false; }
}

async function confirmCatalog(adding: boolean) {
  const room = roomDetail.value, item = goodsDetail.value;
  const rows = adding ? [...picked.value] : item && identified(item) ? [item] : [];
  if (reviewing.value || detailLoading.value || !rows.length || (adding ? !room || !canImport.value : !canRemove.value)) return;
  const token = getToken(), session = localStorage.getItem("admin_session");
  const current = () => !reviewRequest.signal.aborted && token && token === getToken() && auth.token === token &&
    session && session === localStorage.getItem("admin_session") && getAdminSession()?.userInfo.id === auth.userInfo?.id;
  const active = () => adding ? canImport.value && roomDialog.value && room === roomDetail.value &&
    picked.value.length === rows.length && picked.value.every((row,i) => row === rows[i])
    : canRemove.value && goodsDialog.value && item === goodsDetail.value;
  if (!current() || !active()) return;
  reviewing.value = true;
  try {
    const submit = prepareCatalogChange(rows, adding && room ? room : undefined);
    const list = rows.map(row => `「${row.name}」(${row.goods_id})`).join("、");
    const prompt = adding && room ? `将 ${list} 导入微信直播间「${room.name}」(${room.room_id})？`
      : `确认永久删除微信商品 ${list}？此商品将从所有直播间同步移除，无法恢复。商城原商品不受影响。`;
    try {
      await ElMessageBox.confirm(prompt, "确认微信直播操作", {
        confirmButtonText: adding ? "确认导入" : "永久删除", cancelButtonText: "取消", type: "warning",
      });
    } catch { return; }
    if (!active() || !current()) return;
    await submit(reviewRequest.signal);
    if (!current()) return;
    if (adding) { picked.value = []; roomDialog.value = false; }
    else { goodsDialog.value = false; goodsDetail.value = null; }
    ElMessage.success(adding ? "商品已导入微信直播间" : "微信商品已删除");
    if (activeTab.value === "goods") await loadActive();
    else if (!adding) await loadCounts();
  } catch {
    if (current()) ElMessage.error("请核对微信直播目录，勿重复提交");
  } finally { reviewing.value = false; }
}

async function confirmReview() {
  const row = goodsDetail.value;
  if (!row || !reviewable(row) || !canReview.value || reviewing.value || detailLoading.value) return;
  const key = crypto.randomUUID(), confirmed = reviewConfirmation(row, key);
  const session = localStorage.getItem("admin_session"), token = getToken();
  const current = () => !reviewRequest.signal.aborted && session && session === localStorage.getItem("admin_session")
    && token && token === getToken() && token === auth.token && getAdminSession()?.userInfo.id === auth.userInfo?.id;
  if (!current()) return ElMessage.warning("登录状态已变化，请刷新页面");
  const label = row.audit_status === 1 ? "撤回审核" : "重新提审";
  reviewing.value = true;
  try {
    try {
      await ElMessageBox.confirm(`确定为「${row.name}」${label}？微信商品 ${row.goods_id}，审核单 ${row.audit_id}。`,
        "确认微信直播操作", { confirmButtonText: label, cancelButtonText: "取消", type: "warning" });
    } catch { return; }
    if (!current() || !canReview.value || !goodsDialog.value || goodsDetail.value !== row) return;
    const saved = await submitReview(row, key, confirmed, reviewRequest.signal);
    if (!current()) return;
    if (goodsDetail.value === row) Object.assign(row, saved);
    ElMessage.success(saved.audit_status === 1 ? "已重新提审" : "已撤回审核");
    if (activeTab.value === "goods") await loadActive();
  } catch {
    if (current()) ElMessage.error("未确认审核结果，请先核对微信记录，勿重复提交");
  } finally { reviewing.value = false; }
}
const anchorForm = reactive<WechatLiveAnchorInput>({ id: 0, name: "", wechat: "", phone: "", cover_img: "" });

const tabTitle = computed(() => ({ rooms: "直播间状态", goods: "直播商品审核", anchors: "主播资料" })[activeTab.value]);
const tabNote = computed(() => ({ rooms: "可查看详情、切换本地展示或本地删除；状态由队列从微信读取。", goods: "可在详情中核对审核单。审核通过后可切换本地展示。", anchors: "支持本地资料管理，并只读核对、同步微信主播角色。" })[activeTab.value]);
const searchPlaceholder = computed(() => ({ rooms: "名称、主播或微信号", goods: "名称、商品 ID", anchors: "姓名、微信号或手机号" })[activeTab.value]);
const activeCount = computed(() => counts[activeTab.value]);
const mobileRows = computed<CatalogRow[]>(() => ({ rooms: rooms.value, goods: goods.value, anchors: anchors.value })[activeTab.value]);

function formatTime(timestamp: number) {
  return timestamp ? new Date(timestamp * 1000).toLocaleString("zh-CN", { hour12: false }) : "-";
}

function roomStatusText(status: number) {
  if ([101, 105, 106].includes(status)) return "直播中";
  if (status === 102) return "未开始";
  if ([103, 104, 107].includes(status)) return "已结束";
  return `未知 ${status}`;
}

function roomTone(status: number): "danger" | "warning" | "info" {
  if ([101, 105, 106].includes(status)) return "danger";
  if (status === 102) return "warning";
  return "info";
}

function goodsStatusText(status: number) {
  if (status === 2) return "审核通过";
  if (status === 3) return "审核失败";
  return status === 0 ? "未审核" : status === 1 ? "审核中" : "未知状态";
}

function goodsTone(status: number): "success" | "danger" | "warning" {
  if (status === 2) return "success";
  if (status === 3) return "danger";
  return "warning";
}

function isRoom(row: CatalogRow): row is WechatLiveRoom { return "room_id" in row; }
function isGood(row: CatalogRow): row is WechatLiveGood { return "goods_id" in row; }
function rowTitle(row: CatalogRow) { return row.name || `#${row.id}`; }
function rowIdentity(row: CatalogRow) {
  if (isRoom(row)) return `room_id: ${row.room_id || "-"}`;
  if (isGood(row)) return `product_id: ${row.product_id}`;
  return row.wechat || `#${row.id}`;
}
function rowState(row: CatalogRow) {
  if (isRoom(row)) return roomStatusText(row.live_status);
  if (isGood(row)) return goodsStatusText(row.audit_status);
  return row.is_show ? "已启用" : "已停用";
}
function rowTone(row: CatalogRow): "success" | "danger" | "warning" | "info" {
  if (isRoom(row)) return roomTone(row.live_status);
  if (isGood(row)) return goodsTone(row.audit_status);
  return row.is_show ? "success" : "info";
}
function rowDetail(row: CatalogRow) {
  if (isRoom(row)) return `主播 ${row.anchor_name || "-"} · ${row.anchor_wechat || "未绑定微信号"}`;
  if (isGood(row)) return `直播价 ¥${row.price}${row.price_type === 2 ? ` - ¥${row.price2}` : ""}`;
  return `${row.phone || "未登记手机号"} · ${row.is_show ? "本地展示" : "本地隐藏"}`;
}
function rowTimestamp(row: CatalogRow) { return isRoom(row) ? row.start_time : row.add_time; }

function errorText(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

async function openRoomDetail(id: number) {
  if (reviewing.value) return;
  const version = ++detailVersion;
  ++searchVersion;
  picked.value = []; choices.value = []; finding.value = false; moreGoods.value = false;
  roomDialog.value = true;
  roomDetail.value = null;
  detailLoading.value = true;
  try {
    const detail = await apiWechatLiveRoomDetail(id);
    if (version === detailVersion && detail.id === id) roomDetail.value = detail;
  } catch (error) {
    if (version === detailVersion) { roomDialog.value = false; ElMessage.error(errorText(error, "直播间详情加载失败")); }
  } finally { if (version === detailVersion) detailLoading.value = false; }
}

async function openGoodsDetail(id: number) {
  if (reviewing.value) return;
  const version = ++detailVersion;
  goodsDialog.value = true;
  goodsDetail.value = null;
  detailLoading.value = true;
  try {
    const detail = await apiWechatLiveGoodsDetail(id);
    if (version === detailVersion && detail.id === id) goodsDetail.value = detail;
  } catch (error) {
    if (version === detailVersion) { goodsDialog.value = false; ElMessage.error(errorText(error, "直播商品详情加载失败")); }
  } finally { if (version === detailVersion) detailLoading.value = false; }
}

async function toggleRoom(row: WechatLiveRoom) {
  const next = row.is_show ? 0 : 1;
  operationBusy.value = `room:${row.id}:show`;
  try {
    const result = await apiWechatLiveRoomShow(row.id, next);
    Object.assign(row, result.room);
    ElMessage.success(next ? "直播间已本地显示" : "直播间已本地隐藏");
  } catch (error) { ElMessage.error(errorText(error, "直播间状态更新失败")); }
  finally { operationBusy.value = ""; }
}

async function deleteRoom(row: WechatLiveRoom) {
  try {
    await ElMessageBox.confirm(`仅删除本地直播间“${row.name}”及其商品关系，不会删除微信直播间。`, "确认本地删除", { type: "warning", confirmButtonText: "本地删除" });
    operationBusy.value = `room:${row.id}:delete`;
    await apiWechatLiveRoomDelete(row.id);
    await Promise.all([loadActive(), loadCounts()]);
    ElMessage.success("直播间已本地删除");
  } catch (error) {
    if (error !== "cancel" && error !== "close") ElMessage.error(errorText(error, "直播间删除失败"));
  } finally { operationBusy.value = ""; }
}

async function toggleGoods(row: WechatLiveGood) {
  if (row.audit_status !== 2) return;
  const next = row.is_show ? 0 : 1;
  operationBusy.value = `goods:${row.id}:show`;
  try {
    const result = await apiWechatLiveGoodsShow(row.id, next);
    Object.assign(row, result.goods);
    ElMessage.success(next ? "直播商品已本地显示" : "直播商品已本地隐藏");
  } catch (error) { ElMessage.error(errorText(error, "直播商品状态更新失败")); }
  finally { operationBusy.value = ""; }
}

async function openAnchor(id: number) {
  try {
    const row = await apiWechatLiveAnchorForm(id);
    Object.assign(anchorForm, {
      id: row.id,
      name: row.name,
      wechat: row.wechat,
      phone: row.phone,
      cover_img: row.cover_img,
    });
    anchorDialog.value = true;
  } catch (error) { ElMessage.error(errorText(error, "主播资料加载失败")); }
}

async function saveAnchor() {
  if (!anchorForm.name.trim() || !anchorForm.wechat.trim() || !anchorForm.phone.trim() || !anchorForm.cover_img.trim()) {
    ElMessage.warning("请完整填写主播名称、微信号、手机号和图像路径");
    return;
  }
  if (!/^1[3-9]\d{9}$/.test(anchorForm.phone.trim())) {
    ElMessage.warning("请输入正确的中国大陆手机号");
    return;
  }
  anchorSaving.value = true;
  try {
    await apiWechatLiveAnchorSave({
      id: anchorForm.id,
      name: anchorForm.name.trim(),
      wechat: anchorForm.wechat.trim(),
      phone: anchorForm.phone.trim(),
      cover_img: anchorForm.cover_img.trim(),
    });
    anchorDialog.value = false;
    await Promise.all([loadActive(), loadCounts()]);
    ElMessage.success("主播已保存并核验身份");
  } catch (error) { ElMessage.error(errorText(error, "主播保存失败")); }
  finally { anchorSaving.value = false; }
}

async function toggleAnchor(row: WechatLiveAnchor) {
  const next = row.is_show ? 0 : 1;
  operationBusy.value = `anchor:${row.id}:show`;
  try {
    const result = await apiWechatLiveAnchorShow(row.id, next);
    Object.assign(row, result.anchor);
    ElMessage.success(next ? "主播已本地启用" : "主播已本地停用");
  } catch (error) { ElMessage.error(errorText(error, "主播状态更新失败")); }
  finally { operationBusy.value = ""; }
}

async function deleteAnchor(row: WechatLiveAnchor) {
  try {
    await ElMessageBox.confirm(`删除本地主播“${row.name}”？仍有关联直播间时服务端会拒绝。`, "确认删除", { type: "warning", confirmButtonText: "删除" });
    operationBusy.value = `anchor:${row.id}:delete`;
    await apiWechatLiveAnchorDelete(row.id);
    await Promise.all([loadActive(), loadCounts()]);
    ElMessage.success("主播已本地删除");
  } catch (error) {
    if (error !== "cancel" && error !== "close") ElMessage.error(errorText(error, "主播删除失败"));
  } finally { operationBusy.value = ""; }
}

async function loadActive() {
  loading.value = true;
  try {
    const base = { page: page.value, limit: 20, keyword: keyword.value || undefined };
    if (activeTab.value === "rooms") {
      const result = await apiWechatLiveRooms({ ...base, status: roomStatus.value });
      rooms.value = result.list; counts.rooms = result.count;
    } else if (activeTab.value === "goods") {
      const result = await apiWechatLiveGoods({ ...base, status: goodsStatus.value });
      goods.value = result.list; counts.goods = result.count;
    } else {
      const result = await apiWechatLiveAnchors(base);
      anchors.value = result.list; counts.anchors = result.count;
    }
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "直播目录加载失败");
  } finally {
    loading.value = false;
  }
}

async function loadCounts() {
  const [roomResult, goodsResult, anchorResult] = await Promise.all([
    apiWechatLiveRooms({ page: 1, limit: 1, status: 0 }),
    apiWechatLiveGoods({ page: 1, limit: 1, status: 99 }),
    apiWechatLiveAnchors({ page: 1, limit: 1 }),
  ]);
  counts.rooms = roomResult.count; counts.goods = goodsResult.count; counts.anchors = anchorResult.count;
}

async function changeTab(name: string | number) { activeTab.value = String(name) as TabName; page.value = 1; keyword.value = ""; await loadActive(); }
async function resetAndLoad() { page.value = 1; await loadActive(); }
async function changePage(next: number) { page.value = next; await loadActive(); }

async function syncStatus() {
  syncing.value = true;
  try {
    const result = await apiWechatLiveSync();
    ElMessage.success(`已排队 ${result.jobs.length} 个只读同步任务`);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "状态同步入队失败");
  } finally {
    syncing.value = false;
  }
}

onMounted(async () => {
  try { await loadCounts(); } catch { /* 当前标签仍会给出明确错误 */ }
  await loadActive();
});
</script>

<style scoped>
.room-import { display: grid; gap: 12px; margin-top: 18px; }
.room-import .el-button { margin-left: 0; }
.live-page { display: grid; gap: 16px; }
.page-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 20px; padding: 24px; border: 1px solid #e5e9f0; border-radius: 14px; background: linear-gradient(135deg, #fff 0%, #f2f8ff 100%); }
.page-head h2 { margin: 2px 0 8px; color: #172033; font-size: 24px; }
.page-head p { margin: 0; color: #6f7a8e; }
.eyebrow { color: #2f70d0 !important; font-size: 11px; font-weight: 700; letter-spacing: .14em; }
.summary-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
.summary-grid article { display: grid; gap: 5px; padding: 18px; border: 1px solid #e7eaf0; border-radius: 12px; background: #fff; }
.summary-grid span, .summary-grid small { color: #7d8799; }
.summary-grid strong { color: #1d2a3f; font-size: 25px; }
.summary-grid .boundary { background: #172c4a; border-color: #172c4a; }
.summary-grid .boundary span, .summary-grid .boundary small { color: #b8c7dd; }
.summary-grid .boundary strong { color: #fff; font-size: 18px; }
.catalog-card { border-radius: 12px; }
.toolbar { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 16px; }
.toolbar p { margin: 6px 0 0; color: #8791a3; font-size: 12px; }
.filters { display: flex; gap: 10px; }
.filters .el-select { width: 160px; }
.filters .el-input { width: 300px; }
.sub-text { margin-top: 5px; color: #8a94a5; font-size: 12px; }
.mono { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; }
.row-actions { display: flex; align-items: center; white-space: nowrap; }
.pager { justify-content: flex-end; margin-top: 18px; }
.mobile-list { display: none; }
@media (max-width: 1100px) {
  .summary-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .toolbar { flex-direction: column; }
  .filters, .filters .el-input { width: 100%; }
}
@media (max-width: 720px) {
  .page-head { flex-direction: column; padding: 18px; }
  .page-head .el-button { width: 100%; }
  .summary-grid { gap: 8px; }
  .summary-grid article { padding: 13px; }
  .summary-grid strong { font-size: 21px; }
  .summary-grid .boundary strong { font-size: 15px; }
  .filters { flex-direction: column; }
  .filters .el-select { width: 100%; }
  .desktop-table { display: none; }
  .mobile-list { display: grid; gap: 10px; min-height: 80px; }
  .mobile-card { padding: 14px; border: 1px solid #e7eaf0; border-radius: 10px; background: #fff; }
  .mobile-card p { margin: 10px 0; color: #6f7a8e; font-size: 12px; line-height: 1.55; }
  .mobile-card small { color: #99a2b2; }
  .mobile-actions { display: flex; flex-wrap: wrap; gap: 7px; margin-top: 12px; padding-top: 12px; border-top: 1px solid #edf0f5; }
  .mobile-actions .el-button { margin-left: 0; }
  .mobile-title { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
  .mobile-title strong, .mobile-title span { display: block; }
  .mobile-title span { margin-top: 4px; color: #8a94a5; font-size: 11px; }
  .pager { justify-content: center; }
}
.draft-row { display: flex; align-items: center; gap: 14px; margin-top: 16px; overflow-wrap: anywhere; }
.draft-row img { object-fit: contain; border-radius: 6px; }
</style>
