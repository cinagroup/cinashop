<template>
  <el-card shadow="never" class="section">
    <template #header>确认线下收款</template>
    <el-form inline @submit.prevent>
      <el-form-item label="订单归属">
        <el-radio-group v-model="managed" :disabled="busy || !!review">
          <el-radio-button v-if="self" :value="false">自营</el-radio-button>
          <el-radio-button v-if="supplier" :value="true">供应商</el-radio-button>
        </el-radio-group>
      </el-form-item>
      <el-form-item v-if="managed" label="供应商编号">
        <el-input v-model="owner" inputmode="numeric" maxlength="10" :disabled="busy || !!review" />
      </el-form-item>
      <el-button v-if="!review" :loading="busy" @click="preview">核对收款信息</el-button>
    </el-form>
    <template v-if="review">
      <p>订单 {{ review.order_no }} · {{ managed ? '供应商 ' + review.supplier_id : '自营' }} · 应收 ¥{{ review.amount }}</p>
      <el-form inline @submit.prevent>
        <el-form-item label="输入实收金额">
          <el-input v-model="amount" inputmode="decimal" placeholder="保留两位小数" :disabled="busy || submitted" />
        </el-form-item>
        <el-button type="danger" :loading="busy" :disabled="amount !== review.amount" @click="confirm">
          {{ submitted ? '核对原请求结果' : amount === '0.00' ? '确认无需收款' : '确认已收妥现金' }}
        </el-button>
        <el-button v-if="!submitted" :disabled="busy" @click="review = null; amount = ''; error = ''">取消</el-button>
      </el-form>
    </template>
    <el-alert v-if="error" :title="error" type="warning" :closable="false" />
  </el-card>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { createAdminSessionScope } from '@/utils/adminSessionScope';
import { collectOffline, reviewCollection } from '@/api/orderOffline';

const props = defineProps<{ order: { id: number; orderId: string; payPrice: string }; self: boolean; supplier: boolean }>();
const emit = defineEmits<{ paid: [] }>();
const busy = ref(false), managed = ref(!props.self), submitted = ref(false);
const owner = ref(''), amount = ref(''), error = ref('');
const review = ref<Awaited<ReturnType<typeof reviewCollection>> | null>(null);
const session = createAdminSessionScope(() => { review.value = null; amount.value = ''; });
onBeforeUnmount(() => session.dispose());

async function preview() {
  if (busy.value || review.value || !session.isCurrent()) return;
  if (managed.value && !/^[1-9]\d{0,9}$/.test(owner.value)) { error.value = '请输入供应商编号'; return; }
  busy.value = true;
  error.value = '';
  try {
    const result = await reviewCollection(props.order, managed.value ? Number(owner.value) : 0, session.signal);
    if (session.isCurrent()) review.value = result;
  } catch { if (session.isCurrent()) error.value = '无法预览，请核对订单归属、支付状态和权限'; }
  finally { busy.value = false; }
}

async function confirm() {
  if (!review.value || amount.value !== review.value.amount || busy.value || !session.isCurrent()) return;
  if (!submitted.value && review.value.expires_at <= Date.now() / 1000) {
    error.value = '预览已过期，请取消后重新核对';
    return;
  }
  busy.value = true;
  submitted.value = true;
  try {
    await collectOffline(review.value, amount.value, session.signal);
    if (session.isCurrent()) {
      ElMessage.success('已确认订单线下收款');
      emit('paid');
    }
  } catch {
    if (session.isCurrent()) error.value = '收款结果未核实。请核对原请求或刷新订单，请勿再次向顾客收款。';
  } finally { busy.value = false; }
}
</script>
