<template>
  <div class="balance-list container">
    <h2 class="title">余额明细</h2>

    <!-- 余额卡片 -->
    <div class="balance-card">
      <div class="balance-label">当前余额</div>
      <div class="balance-num">{{ state.summary ? '¥' + state.summary.now_money : '—' }}</div>
      <template v-if="state.summary">
        <span>累计充值 ¥{{ state.summary.recharge.toFixed(2) }}</span>
        <span>累计消费 ¥{{ state.summary.orderStatusSum.toFixed(2) }}</span>
      </template>
      <button v-if="state.summaryError" @click="reader.summary()">{{ state.summaryError }}，重试</button>
    </div>

    <!-- 筛选 -->
    <div class="filter-bar">
      <el-radio-group :model-value="state.direction" @change="selectDirection">
        <el-radio-button :value="0">全部</el-radio-button>
        <el-radio-button :value="2">收入</el-radio-button>
        <el-radio-button :value="1">支出</el-radio-button>
      </el-radio-group>
    </div>

    <!-- 明细列表 -->
    <el-table :data="state.rows" v-loading="state.loading" border>
      <el-table-column label="标题" prop="title" min-width="140" />
      <el-table-column label="备注" prop="mark" min-width="180" show-overflow-tooltip />
      <el-table-column label="类型" width="80">
        <template #default="{ row }">
          <el-tag :type="row.pm === 1 ? 'success' : 'warning'">
            {{ row.pm === 1 ? "收入" : "支出" }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="金额" width="120">
        <template #default="{ row }">
          <span :class="{ income: row.pm === 1 }">
            {{ row.pm === 1 ? "+" : "-" }}¥{{ row.number }}
          </span>
        </template>
      </el-table-column>
      <el-table-column label="时间" width="160">
        <template #default="{ row }">{{ row.add_time || "—" }}</template>
      </el-table-column>
    </el-table>

    <div class="load-more" v-if="state.more">
      <el-button :loading="state.loading" @click="reader.next()">{{ state.historyError ? '加载失败，重试' : '加载更多' }}</el-button>
    </div>

    <el-button type="primary" class="recharge-btn" @click="$router.push('/user/recharge')">充值</el-button>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, reactive } from 'vue';
import { apiBalance } from '@/api/user';
import { onAuthChange, getToken } from '@/utils/auth';
import request, { getData } from '@/utils/request';
import { memberBalanceReader, memberBalanceState, type MemberMoneyPage } from '../../../../common/memberBalance';

const state = reactive(memberBalanceState());
const reader = memberBalanceReader(state, {
  summary: apiBalance,
  history: (direction, page) => getData<MemberMoneyPage>(
    request.get('/pc/get_balance_record/' + direction, { params: { page, limit: 20 } }),
  ),
});
function selectDirection(value: unknown) {
  if (value === 0 || value === 1 || value === 2) void reader.select(value);
}
function loadAccount() {
  if (getToken()) void reader.refresh();
  else reader.clear();
}
const stopAuth = onAuthChange(loadAccount);
onMounted(loadAccount);
onBeforeUnmount(() => { stopAuth(); reader.clear(); });
</script>

<style scoped>
.title {
  font-size: 20px;
  margin: 20px 0;
}

.balance-card {
  background: linear-gradient(135deg, #e64340, #ff7a45);
  border-radius: 8px;
  padding: 24px;
  color: #fff;
  margin-bottom: 20px;
  display: flex;
  align-items: baseline;
  gap: 16px;
}

.balance-label {
  font-size: 14px;
  opacity: 0.9;
}

.balance-num {
  font-size: 32px;
  font-weight: 700;
}

.filter-bar {
  margin-bottom: 16px;
}

.income {
  color: #67c23a;
  font-weight: 600;
}

.load-more {
  text-align: center;
  margin-top: 16px;
}

.recharge-btn {
  position: fixed;
  right: 40px;
  bottom: 40px;
}
</style>
