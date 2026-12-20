<template>
  <div class="work-page">
    <header class="hero">
      <div>
        <p class="eyebrow">ENTERPRISE WECHAT</p>
        <h2>企业微信迁移目录</h2>
        <p>查看已导入 PostgreSQL 的成员、客户、客户群、渠道码和发送历史。</p>
      </div>
      <el-tag type="warning" effect="dark" size="large">导入目录 · 欢迎语管理</el-tag>
    </header>

    <el-alert
      title="目录同步与主动发送保持关闭"
      description="成员/客户同步、主动欢迎语、打标签与朋友圈投递均未开放。授权管理员可创建渠道码和指定群主的客户群文本任务，也可核对历史任务并提醒待发送成员。欢迎语存储与实际发送分开管理；后置动作人工处置提交尚未开放；待确认请求须单独核实。其他导入目录的人员标识、手机号和邮箱默认脱敏；欢迎语目录按当前管理范围显示成员标识与名称。"
      type="warning"
      show-icon
      :closable="false"
    />

    <section aria-label="企业微信迁移概览">
      <p v-if="summaryError" role="alert">{{ summaryError }} <el-button @click="refreshViews">重试概览</el-button></p>
      <p v-else-if="!summaryLoaded">{{ summaryLoading ? '正在加载概览' : '概览尚未加载' }}</p>
      <div v-if="summaryLoaded" class="summary-grid">
      <article><span>有效成员</span><strong>{{ summary.active_members }}</strong><small>共 {{ summary.members }} 名成员</small></article>
      <article><span>企业客户</span><strong>{{ summary.clients }}</strong><small>未删除的外部联系人</small></article>
      <article><span>客户群</span><strong>{{ summary.groups }}</strong><small>{{ summary.channels }} 个渠道码</small></article>
      <article class="pending"><span>待确认结果</span><strong>{{ summary.pending_delivery_results }}</strong><small>导入历史，不会自动重试</small></article>
      </div>
    </section>

    <el-card shadow="never" class="catalog-card">
      <div class="catalog-head">
        <el-tabs v-model="activeSection" class="catalog-tabs" @tab-change="changeSection">
          <el-tab-pane v-for="tab in tabs" :key="tab.key" :label="tab.label" :name="tab.key" />
        </el-tabs>
        <div class="authority"><span class="dot" /> PostgreSQL 导入历史</div>
      </div>

      <div v-if="activeSection !== 'welcome'" class="toolbar" :class="{ 'template-toolbar': activeSection === 'template' }">
        <el-input v-model="filters.keyword" clearable placeholder="按名称或标识搜索" @keyup.enter="loadRows(1)" />
        <el-select v-if="activeTab.hasStatus" v-model="filters.status" clearable placeholder="全部状态" @change="loadRows(1)">
          <template v-if="activeSection === 'channel'">
            <el-option label="开启" :value="1" />
            <el-option label="关闭" :value="0" />
          </template>
          <template v-else>
            <el-option label="正常 / 已启用" :value="activeSection === 'member' ? 1 : 0" />
            <el-option label="其他状态" :value="activeSection === 'member' ? 4 : 1" />
          </template>
        </el-select>
        <template v-if="activeSection === 'template'">
          <WorkChatCreate v-if="!isEnterpriseWechatPreview()" ref="chatCreator" :context="readContext" @saved="loadRows(1)" />
          <el-select v-model="filters.templateType" clearable placeholder="全部群发对象" @change="loadRows(1)">
            <el-option label="全部群发对象" :value="WORK_GROUP_TEMPLATE_ALL" />
            <el-option label="客户群发" :value="0" />
            <el-option label="客户群群发" :value="1" />
          </el-select>
          <el-select v-model="filters.clientType" clearable placeholder="全部客户范围" @change="loadRows(1)">
            <el-option label="全部客户" :value="0" />
            <el-option label="指定客户" :value="1" />
          </el-select>
          <el-select v-model="filters.templateTimeMode" clearable placeholder="更新时间（上海）" @change="changeTemplateTimeMode">
            <el-option v-for="[value, label] in WORK_GROUP_TEMPLATE_PERIODS" :key="value" :label="label" :value="value" />
            <el-option label="自定义时间" value="custom" />
          </el-select>
          <div v-if="filters.templateTimeMode === 'custom'" class="template-date-range">
            <el-date-picker v-model="filters.templateDateRange" type="datetimerange" value-format="YYYY/MM/DD HH:mm"
              start-placeholder="开始时间（上海）" end-placeholder="结束时间（上海）" @change="changeTemplateDates" />
          </div>
        </template>
        <template v-if="activeSection === 'channel'">
          <WorkChannelCreate v-if="!isEnterpriseWechatPreview()" ref="channelCreator" :context="readContext" @saved="loadRows(1)" />
          <el-select v-model="filters.category" clearable placeholder="全部渠道码分类"
            :disabled="!channelCategoriesLoaded || Boolean(filters.keyword.trim())" @change="loadRows(1)">
            <el-option label="未分类" :value="0" />
            <el-option v-for="category in channelCategories" :key="category.id" :label="category.name" :value="category.id" />
          </el-select>
          <span v-if="filters.keyword.trim()">按名称搜索全部分类</span>
          <span v-if="channelCategoriesLoading" role="status">正在加载分类</span>
          <span v-if="channelCategoriesError" role="alert">{{ channelCategoriesError }} <el-button @click="loadChannelCategories">重试分类</el-button></span>
        </template>
        <el-button @click="loadRows(1)">查询</el-button>
        <span v-if="rowsLoaded" class="result-count">共 {{ total }} 条</span>
      </div>
      <p v-if="rowsError && activeSection !== 'welcome'" role="alert">{{ rowsError }}</p>
      <p v-else-if="activeSection !== 'welcome' && !rowsLoaded">{{ loading ? '正在加载目录' : '目录尚未加载' }}</p>

      <div v-if="activeSection !== 'welcome' && rowsLoaded" class="desktop-table">
        <el-table :data="rows" v-loading="loading" stripe row-key="id" empty-text="暂无已导入记录">
          <el-table-column
            v-for="column in activeTab.columns"
            :key="column.key"
            :prop="column.key"
            :label="column.label"
            :min-width="column.width"
          >
            <template #default="{ row }">
              <el-tag v-if="column.kind === 'status'" :type="statusType(row[column.key])" effect="plain">
                {{ statusText(row[column.key]) }}
              </el-tag>
              <span v-else-if="column.kind === 'time'">{{ formatTime(row[column.key], activeSection === 'template' && column.key === 'update_time') }}</span>
              <span v-else-if="activeSection === 'channel' && column.key === 'skip_verify'">{{ channelVerificationText(row[column.key]) }}</span>
              <span v-else-if="column.kind === 'bool'">{{ row[column.key] ? "是" : "否" }}</span>
              <span v-else-if="activeSection === 'channel' && column.key === 'type'">{{ channelTypeText(row[column.key]) }}</span>
              <span v-else-if="activeSection === 'template' && column.key === 'type'">{{ templateTargetText(row[column.key]) }}</span>
              <span v-else-if="activeSection === 'template' && column.key === 'client_type'">{{ templateClientText(row[column.key]) }}</span>
              <strong v-else-if="column.primary">{{ displayValue(row[column.key]) }}</strong>
              <span v-else>{{ displayValue(row[column.key]) }}</span>
            </template>
          </el-table-column>
          <el-table-column v-if="activeSection === 'template' && !isEnterpriseWechatPreview() && (rows.some(mayRemoveChat) || rows.some(mayRemind))" label="操作" width="130">
            <template #default="{ row }">
              <el-button v-if="mayRemind(row)" text type="primary" :disabled="templateBusy" @click="reviewTemplateAction(row, true)">核对并提醒</el-button>
              <el-button v-if="mayRemoveChat(row)" text type="danger" :disabled="templateBusy" @click="reviewTemplateAction(row)">核对并移除</el-button>
            </template>
          </el-table-column>
          <el-table-column v-if="activeSection === 'moment'" label="详情" width="110">
            <template #default="{ row }">
              <el-button text @click="openMomentDetail(row)">查看详情</el-button>
            </template>
          </el-table-column>
        </el-table>
      </div>

      <div v-if="activeSection !== 'welcome' && rowsLoaded" class="mobile-list" v-loading="loading">
        <article v-for="row in rows" :key="String(row.id)" class="mobile-card">
          <div class="mobile-title">
            <strong>{{ displayValue(row[activeTab.columns[0].key]) }}</strong>
            <el-tag v-if="activeTab.hasStatus" :type="statusType(row.status)" size="small">{{ statusText(row.status) }}</el-tag>
          </div>
          <dl>
            <template v-for="column in activeTab.columns.slice(1, 5)" :key="column.key">
              <dt>{{ column.label }}</dt>
              <dd>{{ column.kind === "time" ? formatTime(row[column.key], activeSection === "template" && column.key === "update_time") : activeSection === "channel" && column.key === "skip_verify" ? channelVerificationText(row[column.key]) : column.kind === "bool" ? (row[column.key] ? "是" : "否") : activeSection === "channel" && column.key === "type" ? channelTypeText(row[column.key]) : activeSection === "template" && column.key === "type" ? templateTargetText(row[column.key]) : activeSection === "template" && column.key === "client_type" ? templateClientText(row[column.key]) : displayValue(row[column.key]) }}</dd>
            </template>
          </dl>
          <el-button v-if="activeSection === 'template' && !isEnterpriseWechatPreview() && mayRemind(row)" text type="primary" :disabled="templateBusy" @click="reviewTemplateAction(row, true)">核对并提醒成员</el-button>
          <el-button v-if="activeSection === 'template' && !isEnterpriseWechatPreview() && mayRemoveChat(row)" text type="danger" :disabled="templateBusy" @click="reviewTemplateAction(row)">核对并移除本地模板</el-button>
          <el-button v-if="activeSection === 'moment'" text @click="openMomentDetail(row)">查看详情</el-button>
        </article>
        <el-empty v-if="!rows.length && !loading" description="暂无已导入记录" />
      </div>

      <el-pagination
        v-if="activeSection !== 'welcome' && rowsLoaded && total > pageSize"
        class="pager"
        layout="total, prev, pager, next"
        :total="total"
        :page-size="pageSize"
        :current-page="page"
        @current-change="loadRows"
      />
    </el-card>

    <el-dialog v-model="momentDetailVisible" title="朋友圈发送详情" width="min(480px, 92vw)">
      <p>仅显示{{ isEnterpriseWechatPreview() ? '合成预览' : '已导入历史' }}统计，不会刷新企业微信或触发发送。</p>
      <p v-if="momentDetailLoading" role="status">正在加载朋友圈详情</p>
      <p v-else-if="momentDetailError" role="alert">{{ momentDetailError }}
        <el-button @click="retryMomentDetail">重试详情</el-button>
      </p>
      <div v-else-if="momentDetail">
        <strong>{{ momentDetail.name }}</strong>
        <p>更新时间（上海）：{{ formatTime(momentDetail.update_time, true) }}</p>
        <dl class="moment-detail-counts">
          <dt>成员结果总数</dt><dd>{{ momentDetail.info.userCount }}</dd>
          <dt>已发送（状态 1）</dt><dd>{{ momentDetail.info.sendUserCount }}</dd>
          <dt>未发送（状态 0）</dt><dd>{{ momentDetail.info.unSendUserCount }}</dd>
          <dt>其他状态</dt><dd>{{ momentDetail.info.userCount - momentDetail.info.sendUserCount - momentDetail.info.unSendUserCount }}</dd>
          <dt>已发送客户记录数（含重复）</dt><dd>{{ momentDetail.info.externalUserCount }}</dd>
        </dl>
        <p>详情严格按状态 1 统计已发送；列表将非零状态计入发送记录。</p>
      </div>
    </el-dialog>

    <section v-show="activeSection === 'welcome'" aria-label="欢迎语记录选择">
      <p>按当前管理范围查看欢迎语。选择记录后须重新读取完整详情才能编辑；时间筛选尚未开放。</p>
      <label for="welcome-userids">成员标识（每行一个；留空查看全部）</label>
      <textarea id="welcome-userids" v-model="welcomeUserids" :disabled="welcomeBusy || !welcomeLiveMode" />
      <el-button :disabled="welcomeBusy || !welcomeLiveMode" @click="loadWelcome(1)">查询欢迎语</el-button>
      <p v-if="welcomeError" role="alert">{{ welcomeError }}</p>
      <p v-else-if="!welcomeLoaded">{{ welcomeLoading ? '正在加载欢迎语' : '欢迎语尚未加载' }}</p>
      <p v-if="welcomeLoaded">共 {{ welcomeTotal }} 条</p>
      <p v-if="welcomeLoaded && !welcomeRows.length">暂无欢迎语</p>
      <div v-loading="welcomeLoading">
        <article v-for="row in welcomeRows" :key="row.id" class="welcome-list-card">
          <strong>#{{ row.id }} · 类型 {{ row.type }} · 排序 {{ row.sort }}</strong>
          <p class="welcome-list-content">{{ row.content || '—' }}</p>
          <p>创建时间：{{ formatTime(row.createTime) }}</p>
          <p>成员：<span v-for="(member, index) in row.members" :key="index">{{ index ? '、' : '' }}{{ member.name || '—' }} ({{ member.userid }})</span><span v-if="!row.members.length">—</span></p>
          <el-button :disabled="welcomeBusy || !welcomeLiveMode" @click="selectWelcome(row.id)">选择此记录</el-button>
        </article>
      </div>
      <el-pagination v-if="welcomeLoaded && welcomeTotal > welcomePageSize" layout="total, prev, pager, next" :total="welcomeTotal" :page-size="welcomePageSize" :current-page="welcomePage" :disabled="welcomeBusy || !welcomeLiveMode" @current-change="loadWelcome" />
    </section>
    <WelcomeCrudPanel v-show="activeSection === 'welcome'" :live-mode="welcomeLiveMode" :selected-id="selectedWelcomeId" :selected-scope="selectedWelcomeScope" @busy="welcomeBusy = $event" @refresh="loadWelcome(1)" />

    <el-card shadow="never" class="action-card">
      <template #header>
        <div class="action-head">
          <div>
            <strong>客户后置动作台账</strong>
            <p>Queue 仅携带动作引用；列表不展示客户、员工、欢迎码或标签内容。</p>
          </div>
          <el-tag type="info" effect="plain">只读 · 人工处置未开放</el-tag>
        </div>
      </template>

      <div class="action-toolbar">
        <el-select v-model="actionFilters.status" clearable placeholder="全部状态" @change="loadActions(1)">
          <el-option v-for="status in actionStatuses" :key="status" :label="actionStatusText(status)" :value="status" />
        </el-select>
        <el-select v-model="actionFilters.actionType" clearable placeholder="全部动作" @change="loadActions(1)">
          <el-option v-for="type in actionTypes" :key="type" :label="actionTypeText(type)" :value="type" />
        </el-select>
        <el-button @click="loadActions(1)">刷新</el-button>
        <span v-if="actionsLoaded" class="result-count">共 {{ actionTotal }} 条</span>
      </div>
      <p v-if="actionError" role="alert">{{ actionError }}</p>
      <p v-else-if="!actionsLoaded">{{ actionLoading ? '正在加载动作台账' : '动作台账尚未加载' }}</p>

      <div v-if="actionsLoaded" class="desktop-table">
        <el-table :data="actionRows" v-loading="actionLoading" stripe row-key="id" empty-text="暂无后置动作">
          <el-table-column prop="id" label="动作 ID" min-width="90" />
          <el-table-column label="动作类型" min-width="130">
            <template #default="{ row }">{{ actionTypeText(row.action_type) }}</template>
          </el-table-column>
          <el-table-column label="状态" min-width="115">
            <template #default="{ row }"><el-tag :type="actionStatusType(row.status)" effect="plain">{{ actionStatusText(row.status) }}</el-tag></template>
          </el-table-column>
          <el-table-column prop="attempt_count" label="处理次数" min-width="85" />
          <el-table-column prop="last_error_code" label="错误码" min-width="230">
            <template #default="{ row }">{{ displayValue(row.last_error_code) }}</template>
          </el-table-column>
          <el-table-column prop="provider_code" label="Provider" min-width="95">
            <template #default="{ row }">{{ displayValue(row.provider_code) }}</template>
          </el-table-column>
          <el-table-column label="更新时间" min-width="170">
            <template #default="{ row }">{{ formatTime(row.update_time) }}</template>
          </el-table-column>
          <el-table-column label="处置" fixed="right" min-width="90">
            <template #default="{ row }">
              <el-button type="primary" link @click="readActionContext(row)">查看当前处置依据</el-button>
            </template>
          </el-table-column>
        </el-table>
      </div>

      <div v-if="actionsLoaded" class="mobile-list" v-loading="actionLoading">
        <article v-for="row in actionRows" :key="row.id" class="mobile-card action-mobile-card">
          <div class="mobile-title">
            <strong>#{{ row.id }} · {{ actionTypeText(row.action_type) }}</strong>
            <el-tag :type="actionStatusType(row.status)" size="small">{{ actionStatusText(row.status) }}</el-tag>
          </div>
          <p>{{ displayValue(row.last_error_code) }}</p>
          <div class="mobile-action-meta">
            <span>处理 {{ row.attempt_count }} 次</span><span>{{ formatTime(row.update_time) }}</span>
          </div>
          <el-button type="primary" plain @click="readActionContext(row)">查看当前处置依据</el-button>
        </article>
        <el-empty v-if="!actionRows.length && !actionLoading" description="暂无后置动作" />
      </div>

      <el-pagination
        v-if="actionsLoaded && actionTotal > pageSize"
        class="pager"
        layout="total, prev, pager, next"
        :total="actionTotal"
        :page-size="pageSize"
        :current-page="actionPage"
        @current-change="loadActions"
      />
      <ContactActionRecoveryPanel :client="actionRecoveryClient" :eligible="actionRecoveryEligible" />
    </el-card>

    <el-dialog v-model="actionDetailVisible" title="当前处置依据" width="min(520px, 92vw)" destroy-on-close>
      <p v-if="actionDetailLoading">正在读取当前状态…</p>
      <p v-else-if="actionDetailError" role="alert">{{ actionDetailError }}</p>
      <template v-else-if="actionDetail">
        <p>当前管理范围：{{ actionDetail.corpId }} · 管理员 {{ actionDetail.actorId }}</p>
        <p>动作 #{{ actionDetail.actionId }} · {{ actionTypeText(actionDetail.actionType) }} · {{ actionStatusText(actionDetail.status) }}</p>
        <p>版本 {{ actionDetail.actionVersion }} · 处理 {{ actionDetail.attemptCount }} 次 · 投递 {{ actionDetail.dispatchCount }} 次</p>
        <p v-if="actionDetail.actionType === 'WELCOME_SEND'">欢迎语不允许重发。</p>
        <p>语义参考：{{ actionDetail.candidateOperations.length ? actionDetail.candidateOperations.map(operationText).join('、') : '当前没有可参考的处置方式' }}</p>
        <p>以上仅为当前观察，人工处置提交尚未开放。</p>
      </template>
    </el-dialog>

    <footer class="boundary-note">
      <strong>迁移边界</strong>
      <span>页面操作以服务端实时权限和回执为准。欢迎语完整筛选、真实租户授权、素材迁移与完整发布验收仍待完成。</span>
    </footer>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, reactive, ref, watch } from "vue";
import WelcomeCrudPanel from "./WelcomeCrudPanel.vue";
import ContactActionRecoveryPanel from "./ContactActionRecoveryPanel.vue";
import {createContactActionDecisionClient,createContactActionTransport,type ContactActionDecisionClient} from '@/api/contactActionDecision';
import {createContactActionPendingStore} from '@/utils/contactActionPendingStore';
import { channelTypeText, channelStatusText, channelStatusType, channelVerificationText } from "./enterpriseWechatPresentation";
import { getWelcomeRouterGate, noteWelcomePageLeave } from "@/api/welcomeRouterBridge";
import { onBeforeRouteLeave } from "vue-router";
import { createWelcomeSessionEpoch } from "@/api/welcomeSessionEpoch";
import { createWelcomeCrudTransport } from "@/api/welcomeCrudTransport";
import { createContactActionReader, type ActionContext } from '@/api/contactActionRead';
import { readScopedWelcomeList, type ScopedWelcomeRow } from "@/api/welcomeScopedList";
import { createLatestResultGate } from "@/utils/latestResultGate";
import WorkChatCreate from "./WorkChatCreate.vue";
import WorkChannelCreate from "./WorkChannelCreate.vue";
import { mayRemind, remindMembers } from "@/api/workGroupReminder";
import { mayRemoveChat, removeLocalChat } from "@/api/workChatTemplateDelete";
import { getToken } from "@/utils/auth";
import { ElMessage } from "element-plus";
import { WORK_GROUP_TEMPLATE_ALL, WORK_GROUP_TEMPLATE_PERIODS, parseWorkGroupTemplateTime } from "../../../../common/workGroupTemplateHistoryTime";
import {
  isEnterpriseWechatPreview,
  apiEnterpriseWechatCatalog,
  apiEnterpriseWechatMomentDetail,
  type EnterpriseWechatMomentDetail,
  apiEnterpriseWechatChannelCategories,
  type EnterpriseWechatChannelCategory,
  apiEnterpriseWechatSummary,
  type ContactActionDecision,
  type ContactActionRow,
  type ContactActionStatus,
  type ContactActionType,
  type EnterpriseWechatRow,
  type EnterpriseWechatSummary,
} from "@/api/enterpriseWechat";

type Section = "member" | "client" | "group" | "channel" | "template" | "moment" | "welcome";
type Column = { key: string; label: string; width: number; kind?: "status" | "time" | "bool"; primary?: boolean };
type Tab = { key: Section; label: string; hasStatus: boolean; columns: Column[] };

const tabs: Tab[] = [
  { key: "member", label: "成员", hasStatus: true, columns: [
    { key: "name", label: "成员", width: 130, primary: true }, { key: "position", label: "职务", width: 130 },
    { key: "userid", label: "企业标识", width: 135 }, { key: "mobile", label: "手机号", width: 130 },
    { key: "main_department", label: "主部门", width: 85 }, { key: "status", label: "状态", width: 95, kind: "status" },
    { key: "update_time", label: "更新时间", width: 170, kind: "time" },
  ] },
  { key: "client", label: "客户", hasStatus: false, columns: [
    { key: "name", label: "客户", width: 140, primary: true }, { key: "external_userid", label: "外部联系人标识", width: 150 },
    { key: "corp_name", label: "企业", width: 140 }, { key: "position", label: "职位", width: 110 },
    { key: "remark", label: "备注", width: 160 }, { key: "uid", label: "商城 UID", width: 95 },
    { key: "update_time", label: "更新时间", width: 170, kind: "time" },
  ] },
  { key: "group", label: "客户群", hasStatus: true, columns: [
    { key: "name", label: "客户群", width: 180, primary: true }, { key: "chat_id", label: "群标识", width: 135 },
    { key: "owner", label: "群主", width: 125 }, { key: "member_num", label: "成员数", width: 90 },
    { key: "retreat_group_num", label: "累计退群", width: 90 }, { key: "status", label: "状态", width: 95, kind: "status" },
    { key: "update_time", label: "更新时间", width: 170, kind: "time" },
  ] },
  { key: "channel", label: "渠道码", hasStatus: true, columns: [
    { key: "name", label: "渠道码", width: 170, primary: true }, { key: "type", label: "接待方式", width: 90 },
    { key: "assigned_member_count", label: "接待成员", width: 90 }, { key: "client_num", label: "新增客户", width: 90 },
    { key: "skip_verify", label: "自动通过", width: 90, kind: "bool" }, { key: "status", label: "状态", width: 95, kind: "status" },
    { key: "create_time", label: "创建时间", width: 170, kind: "time" },
  ] },
  { key: "template", label: "群发历史", hasStatus: false, columns: [
    { key: "name", label: "群发模板", width: 170, primary: true }, { key: "type", label: "对象类型", width: 90 },
    { key: "client_type", label: "客户范围", width: 100 }, { key: "update_time", label: "更新时间（上海）", width: 175, kind: "time" },
    { key: "assigned_member_count", label: "成员数", width: 85 },
    { key: "template_type", label: "发送方式", width: 90 },
    { key: "send_type", label: "发送状态", width: 90 }, { key: "has_failure_detail", label: "失败记录", width: 90, kind: "bool" },
    { key: "send_time", label: "发送时间", width: 170, kind: "time" },
  ] },
  { key: "moment", label: "朋友圈历史", hasStatus: false, columns: [
    { key: "name", label: "朋友圈任务", width: 180, primary: true }, { key: "assigned_member_count", label: "成员数", width: 85 },
    { key: "user_count", label: "已发送成员", width: 100 }, { key: "unuser_count", label: "未发送成员", width: 100 },
    { key: "client_type", label: "客户范围", width: 90 }, { key: "remote_job_state", label: "远端任务", width: 110 },
    { key: "remote_moment_state", label: "朋友圈 ID", width: 110 }, { key: "has_invalid_recipients", label: "无效接收人", width: 100, kind: "bool" },
    { key: "send_time", label: "发送时间", width: 170, kind: "time" },
  ] },
  { key: "welcome", label: "欢迎语", hasStatus: false, columns: [
    { key: "content_preview", label: "欢迎语预览", width: 300, primary: true }, { key: "type", label: "适用范围", width: 100 },
    { key: "attachment_count", label: "附件数", width: 85 }, { key: "sort", label: "排序", width: 75 },
    { key: "update_time", label: "更新时间", width: 170, kind: "time" },
  ] },
];

const emptySummary: EnterpriseWechatSummary = {
  members: 0, active_members: 0, clients: 0, groups: 0, channels: 0, templates: 0,
  moments: 0, pending_delivery_results: 0, catalog_authority: "postgresql_imported_history",
  remote_write_authority: "not_migrated_requires_idempotent_outbox", pii_display: "masked",
};

const summary = ref<EnterpriseWechatSummary>(emptySummary);
const summaryLoaded = ref(false), summaryLoading = ref(false), summaryError = ref('');
const activeSection = ref<Section>("member");
const rows = ref<EnterpriseWechatRow[]>([]);
const total = ref(0);
const page = ref(1);
const pageSize = 20;
const loading = ref(false);
const rowsLoaded = ref(false), rowsError = ref('');
const filters = reactive<{
  keyword: string; status: number | ""; category: number | "";
  templateType: number | "" | typeof WORK_GROUP_TEMPLATE_ALL; clientType: number | "";
  templateTimeMode: string; templateDateRange: [string, string] | null;
}>({ keyword: "", status: "", category: "", templateType: WORK_GROUP_TEMPLATE_ALL, clientType: "", templateTimeMode: "", templateDateRange: null });
const momentDetailVisible = ref(false), momentDetailLoading = ref(false), momentDetailError = ref("");
const momentDetailId = ref<number | null>(null);
const momentDetail = ref<EnterpriseWechatMomentDetail | null>(null);
const channelCategories = ref<EnterpriseWechatChannelCategory[]>([]);
const channelCategoriesLoaded = ref(false), channelCategoriesLoading = ref(false), channelCategoriesError = ref("");
const activeTab = computed(() => tabs.find((tab) => tab.key === activeSection.value) ?? tabs[0]);

const actionStatuses: ContactActionStatus[] = ["UNKNOWN", "DEAD", "RETRYABLE", "PENDING", "ENQUEUING", "ENQUEUED", "PROCESSING", "SUCCEEDED", "SKIPPED", "EXPIRED", "CLOSED"];
const actionTypes: ContactActionType[] = ["WELCOME_SEND", "AUTO_TAG", "CLIENT_UID_LINK"];
const actionRows = ref<ContactActionRow[]>([]);
const actionTotal = ref(0);
const actionPage = ref(1);
const actionLoading = ref(false);
const actionsLoaded = ref(false), actionError = ref('');
const actionFilters = reactive<{ status: ContactActionStatus | ""; actionType: ContactActionType | "" }>({ status: "", actionType: "" });
const actionDetailVisible = ref(false), actionDetailLoading = ref(false), actionDetailError = ref('');
const actionDetail = ref<ActionContext | null>(null);
let actionScope: Readonly<{actorId:number;corpId:string;scopeKey:string}> | null = null;
let actionRecoveryClient:ContactActionDecisionClient|null=null;
const actionRecoveryEligible=ref(false);
function clearActionRecovery(){actionRecoveryEligible.value=false;actionRecoveryClient?.invalidate();}
let actionDetailGeneration = 0;
function clearActionDetail() { actionDetailGeneration++; actionDetail.value = null; actionDetailVisible.value = false; actionDetailLoading.value = false; actionDetailError.value = ''; }

function displayValue(value: unknown): string { return value === null || value === undefined || value === "" ? "—" : String(value); }
function templateTargetText(value: unknown): string { return value === 0 ? "客户群发" : value === 1 ? "客户群群发" : displayValue(value); }
function templateClientText(value: unknown): string { return value === 0 ? "全部客户" : value === 1 ? "指定客户" : displayValue(value); }
function formatTime(value: unknown, shanghai = false): string { const epoch = Number(value); return epoch ? new Date(epoch * 1000).toLocaleString("zh-CN", { hour12: false, ...(shanghai ? { timeZone: "Asia/Shanghai" } : {}) }) : "—"; }
function templateTimeParam(): string | null {
  if (!filters.templateTimeMode) return "";
  if (filters.templateTimeMode !== "custom") return filters.templateTimeMode;
  const range = filters.templateDateRange;
  if (!Array.isArray(range) || range.length !== 2 || range.some(part => typeof part !== "string" || !part.trim())) return null;
  const wire = range.join("-");
  try { parseWorkGroupTemplateTime(wire); return wire; } catch { return null; }
}
function changeTemplateTimeMode() {
  if (filters.templateTimeMode !== "custom") filters.templateDateRange = null;
  void loadRows(1);
}
function changeTemplateDates() {
  if (!filters.templateDateRange || !filters.templateDateRange.length) {
    filters.templateTimeMode = "";
    filters.templateDateRange = null;
  }
  void loadRows(1);
}
function statusText(value: unknown): string { if (activeSection.value === "channel") return channelStatusText(value); const status = Number(value); if (activeSection.value === "member") return status === 1 ? "已激活" : status === 4 ? "未激活" : `状态 ${status}`; return status === 0 ? "正常" : status === 1 ? "异常" : `状态 ${status}`; }
function statusType(value: unknown): "success" | "warning" | "info" { if (activeSection.value === "channel") return channelStatusType(value); const status = Number(value); return activeSection.value === "member" ? (status === 1 ? "success" : "warning") : (status === 0 ? "success" : "info"); }
function actionTypeText(value: ContactActionType): string { return ({ WELCOME_SEND: "发送欢迎语", AUTO_TAG: "自动标签", CLIENT_UID_LINK: "关联商城用户" } as const)[value]; }
function actionStatusText(value: ContactActionStatus): string { return ({ PENDING: "待调度", ENQUEUING: "入队中", ENQUEUED: "已入队", PROCESSING: "处理中", RETRYABLE: "可重试", SUCCEEDED: "成功", SKIPPED: "已跳过", EXPIRED: "已过期", UNKNOWN: "结果未知", DEAD: "需人工处理", CLOSED: "已关闭" } as const)[value]; }
function actionStatusType(value: ContactActionStatus): "success" | "warning" | "danger" | "info" { if (value === "SUCCEEDED") return "success"; if (value === "UNKNOWN" || value === "RETRYABLE" || value === "EXPIRED") return "warning"; if (value === "DEAD") return "danger"; return "info"; }
function operationText(value: ContactActionDecision["operation"]): string { return ({ CONFIRM_SUCCEEDED: "对账后确认成功", RETRY_WITH_RISK: "接受重复风险并重试", CLOSE: "关闭动作" } as const)[value]; }

// Scoped list is a discovery view; its observation is not authority. Full PHP
// time filtering and native transaction/tenant commissioning remain open.
const routeGate = getWelcomeRouterGate(window);
const welcomeLiveMode = ref(routeGate.getState().eligible);
const welcomeBusy = ref(false);
const welcomeUserids = ref("");
const welcomeRows = ref<readonly ScopedWelcomeRow[]>([]);
const welcomeRequestedPageSize = 15;
const welcomePage = ref(1), welcomePageSize = ref(welcomeRequestedPageSize), welcomeTotal = ref(0), welcomeLoading = ref(false), welcomeError = ref("");
const welcomeLoaded = ref(false);
const selectedWelcomeId = ref<number | null>(null), selectedWelcomeScope = ref<string | null>(null);
let welcomeListScope: string | null = null;
let mounted = false;
const sessionEpoch = createWelcomeSessionEpoch(window, clearViews);
const welcomeTransport = createWelcomeCrudTransport(() => sessionEpoch.current());
const actionReader = createContactActionReader(() => sessionEpoch.current());
try {
  actionRecoveryClient=createContactActionDecisionClient({
    store:createContactActionPendingStore(window.indexedDB,navigator.locks),
    transport:createContactActionTransport(()=>sessionEpoch.current()),identity:()=>actionScope,
    generation:()=>sessionEpoch.current(),subtle:window.crypto.subtle,
  });
} catch { /* Unsupported durable storage leaves recovery disabled. */ }
function readContext(): string | null {
  const route = routeGate.getState();
  if (route.navigating || (!isEnterpriseWechatPreview() && (!route.eligible || !getToken()))) return null;
  return JSON.stringify([getToken(), sessionEpoch.current(), route.version, isEnterpriseWechatPreview()]);
}
const rowsGate = createLatestResultGate(() => {
  const context = readContext();
  return context === null ? null : JSON.stringify([context, activeSection.value, page.value, filters.keyword, filters.status, filters.category, filters.templateType, filters.clientType, filters.templateTimeMode, filters.templateDateRange?.[0], filters.templateDateRange?.[1]]);
});
const momentDetailGate = createLatestResultGate(() => {
  const context = readContext();
  return context !== null && activeSection.value === "moment" && rowsLoaded.value
    && momentDetailVisible.value && momentDetailId.value !== null
    && rows.value.some(row => row.id === momentDetailId.value)
    ? JSON.stringify([context, page.value, filters.keyword, momentDetailId.value]) : null;
});
function clearMomentDetail() {
  momentDetailGate.invalidate(); momentDetail.value = null; momentDetailId.value = null;
  momentDetailLoading.value = false; momentDetailError.value = ""; momentDetailVisible.value = false;
}
watch(momentDetailVisible, visible => { if (!visible) clearMomentDetail(); }, { flush: 'sync' });
async function openMomentDetail(row: EnterpriseWechatRow) {
  if (activeSection.value !== "moment" || !rowsLoaded.value || !rows.value.includes(row)
    || typeof row.id !== "number" || !Number.isSafeInteger(row.id) || row.id < 1 || readContext() === null) return;
  const id = row.id;
  momentDetailId.value = id; momentDetailVisible.value = true; momentDetail.value = null; momentDetailError.value = "";
  const ticket = momentDetailGate.begin();
  if (!ticket.mayPublish()) return;
  momentDetailLoading.value = true;
  try {
    const data = await apiEnterpriseWechatMomentDetail(id);
    if (!ticket.mayPublish()) return;
    const info = data?.info;
    if (data?.id !== id || !info || typeof data.name !== "string"
      || data.catalog_authority !== "postgresql_imported_history" || data.pii_display !== "masked"
      || data.remote_write_authority !== "not_migrated_requires_idempotent_outbox"
      || [info.userCount, info.sendUserCount, info.unSendUserCount, info.externalUserCount].some(value => !Number.isSafeInteger(value) || value < 0)
      || info.sendUserCount + info.unSendUserCount > info.userCount) throw Error("无效朋友圈详情");
    momentDetail.value = data;
  } catch {
    if (ticket.mayPublish()) momentDetailError.value = "朋友圈详情不可用，请重试。";
  } finally { if (ticket.mayPublish()) momentDetailLoading.value = false; }
}
function retryMomentDetail() {
  const row = rows.value.find(row => row.id === momentDetailId.value);
  if (row) void openMomentDetail(row);
}
const channelCategoriesGate = createLatestResultGate(() => {
  const context = readContext();
  return context !== null && activeSection.value === "channel" ? context : null;
});
function clearChannelCategories() {
  channelCategoriesGate.invalidate(); channelCategories.value = [];
  channelCategoriesLoaded.value = false; channelCategoriesLoading.value = false; channelCategoriesError.value = "";
  filters.category = "";
}
watch(activeSection, clearChannelCategories, { flush: 'sync' });
async function loadChannelCategories() {
  const ticket = channelCategoriesGate.begin();
  channelCategories.value = []; channelCategoriesLoaded.value = false; channelCategoriesError.value = "";
  if (!ticket.mayPublish()) { channelCategoriesLoading.value = false; return; }
  channelCategoriesLoading.value = true;
  try {
    const data = await apiEnterpriseWechatChannelCategories();
    if (!ticket.mayPublish()) return;
    if (!Array.isArray(data)) throw Error("无效分类目录");
    channelCategories.value = data; channelCategoriesLoaded.value = true;
  } catch {
    if (ticket.mayPublish()) channelCategoriesError.value = "渠道码分类不可用。";
  } finally { if (ticket.mayPublish()) channelCategoriesLoading.value = false; }
}
const actionsGate = createLatestResultGate(() => {
  const context = readContext();
  return context === null || isEnterpriseWechatPreview() || !routeGate.getState().eligible ? null : JSON.stringify([context, actionPage.value, actionFilters.status, actionFilters.actionType]);
});
const summaryGate = createLatestResultGate(readContext);
const welcomeGate = createLatestResultGate(() => {
  const context = readContext();
  return context !== null && activeSection.value === 'welcome' && routeGate.getState().eligible && !isEnterpriseWechatPreview()
    ? JSON.stringify([context, welcomePage.value, welcomeUserids.value]) : null;
});
function clearWelcome() {
  welcomeGate.invalidate(); welcomeRows.value = []; welcomeTotal.value = 0; welcomeLoading.value = false;
  welcomeError.value = ''; welcomeLoaded.value = false; welcomeListScope = null; selectedWelcomeId.value = null; selectedWelcomeScope.value = null;
}
watch(() => [activeSection.value, welcomeUserids.value], clearWelcome, { flush: 'sync' });
function selectWelcome(id: number) {
  if (!welcomeListScope || !welcomeRows.value.some(row => row.id === id) || !routeGate.getState().eligible || welcomeBusy.value) return;
  selectedWelcomeScope.value = welcomeListScope; selectedWelcomeId.value = id;
}
async function loadWelcome(targetPage = 1) {
  welcomePage.value = targetPage;
  const ticket = welcomeGate.begin();
  welcomeRows.value = []; welcomeTotal.value = 0; welcomeError.value = ''; welcomeLoaded.value = false;
  selectedWelcomeId.value = null; selectedWelcomeScope.value = null; welcomeListScope = null;
  if (!ticket.mayPublish()) { welcomeLoading.value = false; return; }
  welcomeLoading.value = true;
  try {
    const result = await readScopedWelcomeList(welcomeTransport, { page: targetPage, limit: welcomeRequestedPageSize, userids: welcomeUserids.value.split('\n').filter(x => x !== '') }, ticket.mayPublish);
    if (!ticket.mayPublish()) return;
    welcomeListScope = result.scopeKey; welcomeRows.value = result.list; welcomeTotal.value = result.count; welcomePageSize.value = result.limit; welcomeLoaded.value = true;
  } catch {
    if (ticket.mayPublish()) welcomeError.value = '欢迎语列表不可用；请核对权限和管理范围后重试。';
  } finally { if (ticket.mayPublish()) welcomeLoading.value = false; }
}
watch(() => [activeSection.value, filters.keyword, filters.status, filters.category, filters.templateType, filters.clientType, filters.templateTimeMode, filters.templateDateRange?.[0], filters.templateDateRange?.[1]], () => {
  clearMomentDetail(); rowsGate.invalidate(); rows.value = []; total.value = 0; loading.value = false; rowsLoaded.value = false; rowsError.value = '';
}, { flush: 'sync' });
watch(() => [actionFilters.status, actionFilters.actionType], () => {
  actionsGate.invalidate(); actionReader.invalidate(); clearActionRecovery(); clearActionDetail(); actionScope = null; actionRows.value = []; actionTotal.value = 0; actionLoading.value = false; actionsLoaded.value = false; actionError.value = '';
}, { flush: 'sync' });
const chatCreator = ref<InstanceType<typeof WorkChatCreate>>();
const channelCreator = ref<InstanceType<typeof WorkChannelCreate>>();
function clearViews() {
  chatCreator.value?.reset();
  channelCreator.value?.reset();
  templateAction?.abort(); templateAction = undefined; templateBusy.value = false;
  clearMomentDetail(); rowsGate.invalidate(); actionsGate.invalidate(); summaryGate.invalidate();
  filters.templateType = WORK_GROUP_TEMPLATE_ALL; filters.clientType = ""; filters.templateTimeMode = ""; filters.templateDateRange = null; clearChannelCategories(); clearWelcome(); welcomeUserids.value = ""; welcomeTransport.invalidateSession();
  rows.value = []; total.value = 0; loading.value = false; rowsLoaded.value = false; rowsError.value = '';
  actionRows.value = []; actionTotal.value = 0; actionLoading.value = false; actionsLoaded.value = false; actionError.value = '';
  summaryLoaded.value = false; summaryLoading.value = false; summaryError.value = '';
  actionReader.invalidate(); clearActionRecovery(); actionScope = null; clearActionDetail(); summary.value = { ...emptySummary };
}
const stopRoute = routeGate.subscribe(() => {
  const state = routeGate.getState();
  welcomeLiveMode.value = state.eligible;
  clearViews();
  if (mounted && !state.navigating && readContext() !== null) void refreshViews();
});
onBeforeRouteLeave(to => { noteWelcomePageLeave(to, window); return true; });
onBeforeUnmount(() => {
  mounted = false; stopRoute(); sessionEpoch.dispose();
  momentDetailGate.dispose(); rowsGate.dispose(); channelCategoriesGate.dispose(); actionsGate.dispose(); summaryGate.dispose(); welcomeGate.dispose(); clearViews();
});
const templateBusy = ref(false);
let templateAction: AbortController | undefined;
async function reviewTemplateAction(row: EnterpriseWechatRow, remind = false) {
  const context = readContext();
  if (!context || templateBusy.value || loading.value || isEnterpriseWechatPreview()) return;
  const controller = new AbortController();
  const active = () => mounted && templateAction === controller && context === readContext()
    && activeSection.value === "template" && rows.value.includes(row);
  templateAction = controller;
  templateBusy.value = true;
  try {
    if (remind) {
      const status = await remindMembers(row, active, controller.signal);
      if (active() && status === "confirmed") ElMessage.success("企业微信已确认提醒请求");
      if (active() && status === "complete") ElMessage.info("该模板没有待发送成员");
    } else if (await removeLocalChat(row, active, controller.signal) && active()) {
      ElMessage.success("本地未发送模板已移除");
      await loadRows(page.value);
    }
  } catch {
    if (active()) ElMessage.error(remind ? "无法确认提醒结果，请先核对企微任务，避免重复提醒。" : "无法确认本地移除结果，请刷新目录并核对发送记录。");
  } finally {
    if (templateAction === controller) { templateBusy.value = false; templateAction = undefined; }
  }
}
async function loadRows(targetPage = 1) {
  clearMomentDetail(); page.value = targetPage;
  const ticket = rowsGate.begin();
  rows.value = []; total.value = 0; rowsLoaded.value = false; rowsError.value = '';
  if (activeSection.value === "welcome" || !ticket.mayPublish()) { loading.value = false; return; }
  const section = activeSection.value;
  const time = section === "template" ? templateTimeParam() : undefined;
  if (time === null) {
    rowsError.value = "请选择完整有效的上海更新时间范围。";
    loading.value = false;
    return;
  }
  const params = { page: targetPage, limit: pageSize, keyword: filters.keyword,
    status: activeTab.value.hasStatus ? filters.status : undefined,
    cate_id: section === "channel" && !filters.keyword.trim() ? filters.category : undefined,
    type: section === "template" ? (filters.templateType === "" || filters.templateType == null
      ? WORK_GROUP_TEMPLATE_ALL : filters.templateType) : undefined,
    client_type: section === "template" ? filters.clientType : undefined,
    time };
  loading.value = true;
  try {
    const data = await apiEnterpriseWechatCatalog(section, params);
    if (!ticket.mayPublish()) return;
    rows.value = data.list; total.value = data.count; rowsLoaded.value = true;
  } catch (error) {
    if (ticket.mayPublish()) { rowsError.value = '企业微信目录不可用，请重试。'; ElMessage.error(error instanceof Error ? error.message : "企业微信目录加载失败"); }
  } finally { if (ticket.mayPublish()) loading.value = false; }
}

function changeSection() {
  filters.keyword = ""; filters.status = ""; filters.category = ""; filters.templateType = WORK_GROUP_TEMPLATE_ALL; filters.clientType = ""; filters.templateTimeMode = ""; filters.templateDateRange = null; void loadRows(1);
  if (activeSection.value === "welcome") void loadWelcome(1);
  if (activeSection.value === "channel") void loadChannelCategories();
}

async function loadActions(targetPage = 1) {
  actionPage.value = targetPage;
  const ticket = actionsGate.begin();
  actionReader.invalidate(); clearActionRecovery(); clearActionDetail(); actionScope = null;
  actionRows.value = []; actionTotal.value = 0; actionsLoaded.value = false; actionError.value = '';
  if (!ticket.mayPublish()) { actionLoading.value = false; return; }
  const params = { page: targetPage, limit: pageSize, status: actionFilters.status, actionType: actionFilters.actionType };
  actionLoading.value = true;
  try {
    const data = await actionReader.list(params, ticket.mayPublish);
    if (!ticket.mayPublish()) return;
    actionScope = Object.freeze({actorId:data.actorId,corpId:data.corpId,scopeKey:data.scopeKey});
    actionRows.value = [...data.list]; actionTotal.value = data.count; actionsLoaded.value = true;
    actionRecoveryEligible.value=actionRecoveryClient!==null;
  } catch {
    if (ticket.mayPublish()) { actionError.value = '动作台账不可用，请核对权限和管理范围后重试。'; ElMessage.error(actionError.value); }
  } finally { if (ticket.mayPublish()) actionLoading.value = false; }
}
async function readActionContext(row: ContactActionRow) {
  const scope = actionScope;
  if (!scope || !actionRows.value.some(x => x.id === row.id) || isEnterpriseWechatPreview() || !routeGate.getState().eligible) return;
  const generation = ++actionDetailGeneration;
  const startContext = readContext();
  const current = () => generation === actionDetailGeneration && actionScope === scope && startContext !== null && readContext() === startContext && !isEnterpriseWechatPreview() && routeGate.getState().eligible;
  actionDetail.value = null; actionDetailError.value = ''; actionDetailVisible.value = true; actionDetailLoading.value = true;
  try { const result = await actionReader.context(row.id,scope,current); if (current()) actionDetail.value = result; }
  catch { if (current()) actionDetailError.value = '当前处置依据不可用，请刷新列表后重试。'; }
  finally { if (current()) actionDetailLoading.value = false; }
}
watch(actionDetailVisible, visible => { if (!visible) clearActionDetail(); }, { flush: 'sync' });

async function refreshViews() {
  const ticket = summaryGate.begin();
  summaryLoaded.value = false; summaryError.value = '';
  if (!ticket.mayPublish()) { summaryLoading.value = false; return; }
  summaryLoading.value = true;
  try {
    const data = await apiEnterpriseWechatSummary();
    if (ticket.mayPublish()) { summary.value = data; summaryLoaded.value = true; }
  } catch (error) {
    if (ticket.mayPublish()) { summaryError.value = '企业微信概览不可用，请重试。'; ElMessage.error(error instanceof Error ? error.message : "企业微信概览加载失败"); }
  } finally {
    if (ticket.mayPublish()) summaryLoading.value = false;
  }
  if (ticket.mayPublish()) await Promise.all([
    activeSection.value === "welcome" ? loadWelcome(1) : loadRows(1), loadActions(1),
    ...(activeSection.value === "channel" ? [loadChannelCategories()] : []),
  ]);
}
onMounted(() => { mounted = true; void refreshViews(); });

</script>

<style scoped>
.moment-detail-counts { display: grid; grid-template-columns: 1fr auto; gap: 8px 12px; } .moment-detail-counts dd { margin: 0; font-variant-numeric: tabular-nums; }
.work-page { display: grid; gap: 16px; }
.hero { display: flex; align-items: flex-start; justify-content: space-between; gap: 20px; padding: 24px; border: 1px solid #dfe8e5; border-radius: 14px; background: radial-gradient(circle at 92% 12%, rgba(50, 190, 136, .17), transparent 31%), linear-gradient(135deg, #fff 0%, #f3fbf8 100%); }
.hero h2 { margin: 3px 0 8px; color: #14251f; font-size: 25px; }.hero p { margin: 0; color: #65766f; }.eyebrow { color: #16865e !important; font-size: 11px; font-weight: 800; letter-spacing: .15em; }
.summary-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }.summary-grid article { display: grid; gap: 5px; padding: 18px; border: 1px solid #e4ebe8; border-radius: 12px; background: #fff; }.summary-grid span,.summary-grid small { color: #74827d; }.summary-grid strong { color: #17342a; font-size: 26px; }.summary-grid .pending { background: #18372d; border-color: #18372d; }.summary-grid .pending span,.summary-grid .pending small { color: #b9d4ca; }.summary-grid .pending strong { color: #fff; }
.catalog-card { border-radius: 12px; }.catalog-head { display: flex; align-items: center; justify-content: space-between; gap: 20px; }.catalog-tabs { min-width: 0; flex: 1; }.authority { display: flex; align-items: center; gap: 7px; color: #697a73; font-size: 12px; white-space: nowrap; }.dot { width: 8px; height: 8px; border-radius: 50%; background: #2eaf78; box-shadow: 0 0 0 4px #e1f5eb; }
.toolbar { display: grid; grid-template-columns: minmax(240px, 1fr) 160px auto 1fr; gap: 10px; align-items: center; margin: 4px 0 16px; }.toolbar.template-toolbar { grid-template-columns: minmax(160px, 1fr) repeat(3, minmax(120px, 160px)) auto 1fr; }.template-date-range { grid-column: 1 / -1; min-width: 0; }.template-date-range :deep(.el-date-editor) { width: 100%; max-width: 560px; }.result-count { justify-self: end; color: #7b8883; font-size: 13px; }.mobile-list { display: none; }.pager { justify-content: flex-end; margin-top: 16px; }
.action-card { border-radius: 12px; }.action-head { display: flex; align-items: center; justify-content: space-between; gap: 16px; }.action-head p { margin: 5px 0 0; color: #73817c; font-size: 13px; }.action-toolbar { display: grid; grid-template-columns: 180px 180px auto 1fr; gap: 10px; align-items: center; margin-bottom: 16px; }.decision-form { margin-top: 16px; }.full-width { width: 100%; }.action-mobile-card p { margin: 12px 0; color: #596963; font-size: 12px; overflow-wrap: anywhere; }.mobile-action-meta { display: flex; justify-content: space-between; gap: 10px; margin-bottom: 12px; color: #87938f; font-size: 12px; }
.boundary-note { display: flex; gap: 12px; padding: 14px 16px; border: 1px solid #e5e9e7; border-radius: 10px; background: #fafcfb; color: #65736e; font-size: 13px; }.boundary-note strong { color: #273b34; white-space: nowrap; }
@media (max-width: 1050px) { .toolbar.template-toolbar { grid-template-columns: repeat(2, minmax(0, 1fr)); } .summary-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }.catalog-head,.action-head { align-items: flex-start; flex-direction: column; gap: 8px; }.catalog-tabs { width: 100%; } }
@media (max-width: 720px) {
  .hero { align-items: stretch; flex-direction: column; padding: 18px; }.hero .el-tag { align-self: flex-start; }.summary-grid { gap: 8px; }.summary-grid article { padding: 13px; }.summary-grid strong { font-size: 22px; }
  .toolbar,.toolbar.template-toolbar,.action-toolbar { grid-template-columns: 1fr; }.result-count { justify-self: start; }.desktop-table { display: none; }.mobile-list { display: grid; gap: 10px; }.mobile-card { padding: 14px; border: 1px solid #e4ebe8; border-radius: 10px; background: #fff; }.mobile-title { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }.mobile-card dl { display: grid; grid-template-columns: 92px minmax(0, 1fr); gap: 7px 10px; margin: 14px 0 0; font-size: 12px; }.mobile-card dt { color: #87938f; }.mobile-card dd { min-width: 0; margin: 0; overflow-wrap: anywhere; color: #354740; }.boundary-note { flex-direction: column; gap: 5px; }
}
.welcome-list-card { min-width: 0; padding: 0.75rem; border-bottom: 1px solid #e5e7eb; overflow-wrap: anywhere; }
.welcome-list-content { white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
