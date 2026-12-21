<template>
  <el-button plain type="success" @click="begin">商品采集</el-button>
  <el-dialog :model-value="opened" title="商品采集" width="min(720px, 94vw)" append-to-body
    :show-close="!busy" :close-on-click-modal="false" :close-on-press-escape="false" @close="close">
    <el-form label-position="top" @submit.prevent>
      <template v-if="!preview">
        <el-form-item label="商品详情链接">
          <el-input v-model.trim="url" :disabled="busy || !!attempt" maxlength="180" placeholder="京东、淘宝、1688 或苏宁的 HTTPS 商品链接" />
          <small>请使用原始商品地址，去掉推广参数。仅支持已配置的一号通采集。</small>
        </el-form-item>
        <el-checkbox v-model="confirmed" :disabled="busy || !!attempt">{{ collectionConfirmation }}</el-checkbox>
      </template>
      <template v-else>
        <strong>{{ preview.product.store_name }}</strong>
        <p>{{ preview.url }}</p>
        <p>售价 ¥{{ preview.summary.lowest_price }} 至 ¥{{ preview.summary.highest_price }} ·
          {{ preview.summary.sku_count }} 个规格 · 总库存 {{ preview.summary.stock_total ?? '未知' }}</p>
        <p v-if="preview.product.store_info">{{ preview.product.store_info }}</p>
        <el-table :data="rows" max-height="245" size="small">
          <el-table-column label="规格" min-width="115"><template #default="{ row }">{{ row.options.join(' / ') || '默认' }}</template></el-table-column>
          <el-table-column label="价格" prop="price" width="104" />
          <el-table-column label="库存" width="90"><template #default="{ row }">{{ row.stock ?? '未知' }}</template></el-table-column>
          <el-table-column v-if="erpEnabled && canSave" label="ERP 规格编码" min-width="140">
            <template #default="{ $index }"><el-input v-model.trim="skuCodes[$index]" :disabled="locked" maxlength="50" /></template>
          </el-table-column>
        </el-table>
        <template v-if="canSave">
          <p>商品将保存为下架草稿。缺失的库存按零保存，所有规格使用第一张本地图片。</p>
          <el-form-item v-if="erpEnabled" label="ERP 商品编码">
            <el-input v-model.trim="code" :disabled="locked" maxlength="50" />
          </el-form-item>
          <el-form-item label="平台商品分类">
            <el-cascader v-model="categories" :options="options" :props="{ multiple: true, emitPath: false, checkStrictly: true }"
              :disabled="locked" filterable clearable collapse-tags />
          </el-form-item>
          <el-form-item label="轮播图（平台素材编号，按顺序用逗号分隔，最多 10 张）">
            <el-input v-model.trim="images" :disabled="locked" placeholder="例如 82,113" />
          </el-form-item>
          <template v-if="canBrowse && !locked">
            <div class="library">
              <el-select v-model="pid" placeholder="素材分类" @change="resetMedia">
                <el-option :value="0" label="未分类" />
                <el-option v-for="folder in folders" :key="folder.id" :value="folder.id" :label="folder.label" />
              </el-select>
              <el-input v-model.trim="search" maxlength="80" placeholder="按图片名搜索" @input="resetMedia" />
              <el-button :loading="busy" @click="browse(1)">查找图片</el-button>
            </div>
            <el-button v-for="image in choices" :key="image.att_id" text @click="add(image.att_id)">添加 #{{ image.att_id }} {{ image.real_name }}</el-button>
            <el-pagination v-if="total > 20" :current-page="page" :page-size="20" :total="total" layout="prev, pager, next" @current-change="browse" />
          </template>
          <small v-if="erpEnabled === null">未能核对 ERP 状态，暂不能保存。</small>
        </template>
        <p v-else>当前账号仅可预览，保存草稿需要独立权限。</p>
      </template>
      <p v-if="attempt">请求编号 {{ attempt }}</p>
      <el-alert v-if="error" :title="error" type="warning" :closable="false" />
    </el-form>
    <template #footer>
      <el-button :disabled="busy" @click="close">关闭</el-button>
      <el-button v-if="!preview && !attempt" type="primary" :disabled="!confirmed || !url" :loading="busy" @click="collect">采集并预览</el-button>
      <el-button v-if="preview && canSave" type="primary" :disabled="erpEnabled === null && !pending" :loading="busy" @click="save">
        {{ pending ? '重试原保存' : '保存下架商品' }}
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { apiAttachmentCategories, apiAttachmentList, type AttachmentItem } from '@/api/attachment';
import type { CatalogFilterNode } from '@/api/productCatalogFilters';
import { decodeLibraryCategories, decodeLibraryPage, type LibraryCategory } from '@/utils/attachmentLibrary';
import { createAdminSessionScope } from '@/utils/adminSessionScope';
import { AdminResponseError } from '@/utils/request';
import { crawlProduct } from '@/api/productCrawl';
import { saveCollectedProduct } from '@/api/productCollectionSave';
import { collectionConfirmation, productSource } from '../../../common/productCollection';
import { collectionSaveInput, type CollectionSave } from '../../../common/productCollectionSave';

const props = defineProps<{ options: CatalogFilterNode[]; erpEnabled: boolean | null; canSave: boolean; canBrowse: boolean }>();
const emit = defineEmits<{ saved: [] }>();
const opened = ref(false), confirmed = ref(false), busy = ref(false);
const url = ref(''), attempt = ref(''), error = ref(''), images = ref(''), code = ref('');
const skuCodes = ref<string[]>([]), categories = ref<number[]>([]);
const preview = ref<Awaited<ReturnType<typeof crawlProduct>> | null>(null);
const pending = ref<CollectionSave | null>(null);
const locked = computed(() => busy.value || !!pending.value);
const rows = computed(() => {
  const product = preview.value?.product;
  if (!product) return [];
  return product.variants.length ? product.variants : [{ options: [], price: product.price, stock: product.stock }];
});
const folders = ref<LibraryCategory[]>([]), choices = ref<AttachmentItem[]>([]);
const pid = ref(0), page = ref(1), total = ref(0), search = ref('');
const session = createAdminSessionScope(close);
onBeforeUnmount(() => session.dispose());

function resetMedia() {
  choices.value = [];
  page.value = 1;
  total.value = 0;
}
function close() {
  opened.value = confirmed.value = false;
  url.value = attempt.value = error.value = images.value = code.value = search.value = '';
  categories.value = [];
  skuCodes.value = [];
  folders.value = [];
  pid.value = 0;
  preview.value = pending.value = null;
  resetMedia();
}
function begin() {
  if (busy.value || !session.isCurrent()) return;
  close();
  opened.value = true;
}
async function collect() {
  if (!session.isCurrent() || !opened.value || locked.value || !confirmed.value || attempt.value) return;
  if (!productSource(url.value)) { error.value = '请核对商品链接与平台，去掉推广参数。'; return; }
  busy.value = true;
  error.value = '';
  attempt.value = crypto.randomUUID();
  try {
    const data = await crawlProduct({ url: url.value, request_id: attempt.value, confirm: collectionConfirmation }, session.signal);
    if (!session.isCurrent()) return;
    preview.value = data;
    skuCodes.value = Array(data.summary.sku_count).fill('');
  } catch {
    if (session.isCurrent()) error.value = '未取得有效预览。请记录请求编号并核对一号通额度，不要重复采集。';
  } finally { busy.value = false; }
}
async function browse(next: number) {
  if (!props.canBrowse || !props.canSave || locked.value || !preview.value || !session.isCurrent()) return;
  const query = { pid: pid.value, page: next, limit: 20 as const, name: search.value };
  busy.value = true;
  error.value = '';
  try {
    if (!folders.value.length) {
      const list = await apiAttachmentCategories(session.signal, { all: true });
      if (!session.isCurrent() || !props.canBrowse) return;
      folders.value = decodeLibraryCategories(list);
    }
    const result = decodeLibraryPage(await apiAttachmentList({ ...query, file_type: 1 }, session.signal), query);
    if (!session.isCurrent() || !props.canBrowse || query.pid !== pid.value || query.name !== search.value) return;
    choices.value = result.list.filter(row => row.canonical_url === '/api/assets/' + row.att_id);
    total.value = result.count;
    page.value = next;
    if (!choices.value.length) error.value = '当前页没有可用的平台图片，请切换分类或搜索。';
  } catch {
    if (session.isCurrent()) { resetMedia(); error.value = '素材读取失败，请核对权限或填写已知的平台素材编号。'; }
  } finally { busy.value = false; }
}
function add(id: number) {
  if (!props.canBrowse || locked.value || !session.isCurrent() || !choices.value.some(row => row.att_id === id)) return;
  const list = images.value ? images.value.split(/[,，]/u).map(s => s.trim()) : [];
  if (list.length < 10 && !list.includes(String(id))) images.value = [...list, String(id)].join(',');
}
async function save() {
  if (!props.canSave || busy.value || !session.isCurrent() || !preview.value) return;
  if (!pending.value) {
    if (props.erpEnabled === null) return;
    const { product, url, request_id } = preview.value;
    try {
      pending.value = collectionSaveInput({ product, url, request_id, cate_id: categories.value,
        slider_image: images.value.split(/[,，]/u).map(id => '/api/assets/' + id.trim()),
        ...(props.erpEnabled ? { code: code.value, sku_codes: skuCodes.value } : {}) });
    } catch { error.value = '请核对分类、图片编号、商品规格及 ERP 编码。'; return; }
  }
  busy.value = true;
  error.value = '';
  try {
    const receipt = await saveCollectedProduct(pending.value, session.signal);
    if (!session.isCurrent()) return;
    close();
    ElMessage.success('已保存下架商品 #' + receipt.id);
    emit('saved');
  } catch (cause) {
    if (!session.isCurrent()) return;
    if (cause instanceof AdminResponseError && cause.status === 400) {
      pending.value = null;
      error.value = '保存被拒绝，请核对分类、图片归属和规格编码。';
    } else error.value = '保存结果未确认。请核对请求编号，重试只会提交原内容。';
  } finally { busy.value = false; }
}
</script>

<style scoped>
.library { display: flex; flex-wrap: wrap; gap: 8px; }
.library > :is(.el-select, .el-input) { flex: 1 0 150px; }
p { overflow-wrap: anywhere; }
</style>
