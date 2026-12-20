<template>
  <el-table-column v-if="allowed" label="推广方式" width="130">
    <template #default="{row}">
      <el-button link type="primary" @click="select(row.uid)">查看已发布内容</el-button>
    </template>
  </el-table-column>
  <el-dialog v-if="allowed" :model-value="!!uid" title="查看已发布的推广内容" width="min(520px, 94vw)"
    append-to-body @close="close">
    <p>推广员 UID {{ uid }}。仅读取本人已发布的内容，不生成新码。</p>
    <el-form label-width="88px" @submit.prevent="load">
      <el-form-item label="推广方式">
        <el-select v-model="mode">
          <el-option v-if="products" :value="1" label="商品详情分享链接" />
          <el-option v-if="products" :value="2" label="商品海报" />
          <el-option :value="3" label="分销推广二维码" />
        </el-select>
      </el-form-item>
      <el-form-item v-if="mode !== 3" label="自营商品">
        <el-input v-model="product" maxlength="10" placeholder="输入商品编号" />
      </el-form-item>
      <el-form-item v-if="mode !== 1" label="发布渠道">
        <el-select v-model="channel">
          <el-option label="H5" value="h5" />
          <el-option label="公众号" value="official" />
          <el-option label="小程序" value="routine" />
        </el-select>
      </el-form-item>
      <el-form-item><el-button type="primary" native-type="submit" :loading="busy">查询</el-button></el-form-item>
    </el-form>
    <p v-if="failure" role="alert">{{ failure }}</p>
    <section v-if="preview" class="promotion">
      <img v-if="preview.type === 2" class="cover" :src="preview.cover" referrerpolicy="no-referrer" alt="商品图片" />
      <strong v-if="preview.name">{{ preview.name }}</strong>
      <el-input v-if="preview.type === 1" readonly type="textarea" :rows="3" aria-label="商品分享链接" :model-value="preview.link" />
      <img v-else class="code" :src="preview.code" alt="已发布的推广码" />
    </section>
  </el-dialog>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useAuthStore } from '@/stores/auth';
import { publishedPromotion, type PromotionMode, type PromotionChannel, type PromotionPreview } from '@/api/promotionMode';

const auth = useAuthStore();
const can = (grant:string) => auth.userInfo?.level === 0 || auth.uniqueAuth.includes(grant);
const allowed = computed(() => !!auth.token && auth.userInfo?.division_id === 0 &&
  ['distribution.view','user.view','promoter_directory.view','promoter_code.view','promoter_mode.view'].every(can));
const products = computed(() => can('product.view'));
const uid = ref(0), mode = ref<PromotionMode>(3), channel = ref<PromotionChannel>('h5'), product = ref('');
const busy = ref(false), failure = ref(''), preview = ref<PromotionPreview>();
let pending: AbortController | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
function clear() {
  pending?.abort();
  pending = undefined;
  clearTimeout(timer);
  busy.value = false;
  failure.value = '';
  preview.value = undefined;
}
function close() {
  clear();
  uid.value = 0;
  product.value = '';
  channel.value = 'h5';
  mode.value = 3;
}
function select(id:number) {
  close();
  if (allowed.value) uid.value = id;
}
function lifetime(result: PromotionPreview) {
  const now = Date.now();
  let until = Math.min(now + 900000, result.scene_expires_at ? result.scene_expires_at * 1000 : Infinity);
  if (result.type === 2) {
    const cover = result.cover ?? '';
    // Never load a catalogue field as an arbitrary relative Admin operation.
    const asset = /^\/api\/assets\/[1-9]\d{0,9}\?expires=([1-9]\d{0,12})&signature=[A-Za-z0-9_-]{43}$/u.exec(cover);
    if (asset) until = Math.min(until,Number(asset[1]) * 1000);
    else if (/^https:\/\//u.test(cover)) {
      const url = new URL(cover);
      if (url.origin === window.location.origin || url.username || url.password || url.hash) return 0;
    } else if (!/^\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-][A-Za-z0-9_.-]*\.(?:png|jpe?g|gif|webp)$/iu.test(cover)
      || /^\/(?:api|adminapi|erpapi|supplierapi)\//iu.test(cover)) return 0;
  }
  return until - now;
}
async function load() {
  clear();
  if (!uid.value || !allowed.value) return;
  if (mode.value !== 3 && (!products.value || !/^[1-9]\d{0,9}$/u.test(product.value) || Number(product.value) > 2147483647)) {
    failure.value = '请输入有效的自营商品编号';
    return;
  }
  const request = pending = new AbortController();
  busy.value = true;
  try {
    const result = await publishedPromotion(mode.value, uid.value, mode.value === 1 ? 'h5' : channel.value,
      mode.value === 3 ? undefined : Number(product.value), request.signal);
    if (request !== pending) return;
    const ttl = lifetime(result);
    if (ttl <= 0) throw new Error('预览素材无效');
    preview.value = result;
    timer = setTimeout(() => { clear(); failure.value = '预览已过期，请重新查询'; }, ttl);
  } catch {
    if (request === pending) failure.value = '未找到有效的发布内容，请核对推广资格、渠道和权限';
  } finally {
    if (request === pending) busy.value = false;
  }
}
watch([mode,channel,product], clear, {flush:'sync'});
watch([() => auth.token, () => auth.userInfo?.id, allowed, products], close, {flush:'sync'});
onBeforeUnmount(clear);
</script>
<style scoped>
.promotion { display: grid; gap: 12px; justify-items: center; text-align: center; overflow-wrap: anywhere; }
.cover { max-width: 100%; max-height: 230px; object-fit: contain; }
.code { width: min(220px,100%); height: auto; }
</style>
