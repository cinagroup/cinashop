<template>
  <ThemePage>
    <view class="page">
      <view v-if="!loggedIn" class="empty">
        <text>登录后管理您的收货地址</text>
        <button class="button" @tap="login">登录</button>
      </view>
      <template v-else>
        <view v-if="state.error" class="notice error">{{ state.error }}</view>
        <view v-if="state.message" class="notice">{{ state.message }}</view>
        <view v-if="state.blocked || !state.loaded" class="notice-actions">
          <button size="mini" :disabled="state.loading" @tap="load()">刷新地址列表</button>
          <button v-if="state.blocked && state.inspected" size="mini" @tap="acknowledge">已核对实际结果，继续管理</button>
        </view>
        <view v-if="state.loading" class="empty">正在读取地址…</view>
        <view v-else-if="state.addresses.length" class="addr-list">
          <view v-for="addr in state.addresses" :key="addr.id" class="addr-card">
            <view class="addr-top">
              <text class="addr-name">{{ addr.real_name }}</text>
              <text class="addr-phone">{{ addr.phone }}</text>
              <text v-if="addr.is_default" class="default-tag">默认</text>
            </view>
            <view class="addr-detail">{{ addressRegionText(addr) }} {{ addr.detail }}</view>
            <view class="addr-actions">
              <button v-if="!addr.is_default" size="mini" :disabled="actionsDisabled" @tap="setDefault(addr.id)">设为默认</button>
              <button size="mini" :disabled="actionsDisabled" @tap="openEdit(addr.id)">编辑</button>
              <button size="mini" class="danger" :disabled="actionsDisabled" @tap="remove(addr.id)">删除</button>
            </view>
          </view>
        </view>
        <view v-else-if="state.loaded" class="empty">暂无地址</view>
        <button class="add-btn" :disabled="actionsDisabled" @tap="openEdit()">＋ 新增地址</button>
      </template>

      <view v-if="state.form" class="mask" @tap="closeForm">
        <view class="sheet" @tap.stop>
          <view class="sheet-title">{{ state.form.id ? '编辑地址' : '新增地址' }}</view>
          <scroll-view scroll-y class="sheet-content">
            <view v-if="state.formLoading" class="notice">正在读取地址详情…</view>
            <input v-model="state.form.real_name" class="sheet-input" :disabled="fieldsDisabled" maxlength="25" placeholder="收货人姓名" />
            <input v-model="state.form.phone" class="sheet-input" :disabled="fieldsDisabled" maxlength="16" placeholder="联系电话" />
            <view class="region">
              <view class="region-title">配送区域（省/市/区/街道）</view>
              <view v-if="state.original && !regionComplete()" class="notice">原地址：{{ addressRegionText(state.original) }}</view>
              <view v-for="(options, depth) in state.options" :key="depth" class="region-level">
                <text class="region-label">{{ regionLabels[depth] }}：{{ state.selected[depth]?.label || '请选择' }}</text>
                <scroll-view scroll-x class="region-options">
                  <button v-for="node in options" :key="node.id" size="mini" class="region-opt"
                    :class="{ active: state.selected[depth]?.id === node.id }" :disabled="fieldsDisabled"
                    @tap="pick(depth, node.id)">{{ node.label }}</button>
                </scroll-view>
              </view>
              <view v-if="state.regionLoading" class="notice">正在读取配送区域…</view>
              <view v-if="state.regionError" class="error">{{ state.regionError }}</view>
              <button v-if="state.regionError || state.selected.length" size="mini" :disabled="fieldsDisabled" @tap="restartRegions">重新选择区域</button>
            </view>
            <input v-model="state.form.detail" class="sheet-input" :disabled="fieldsDisabled" maxlength="256" placeholder="详细地址（门牌号）" />
            <view class="default-field">
              <text>设为默认地址</text>
              <switch :checked="state.form.isDefault" :disabled="fieldsDisabled" @change="changeDefault" />
            </view>
            <view v-if="state.formError" class="error">{{ state.formError }}</view>
          </scroll-view>
          <view class="sheet-actions">
            <button :disabled="state.pending" @tap="closeForm">取消</button>
            <button class="button" :loading="state.pending" :disabled="fieldsDisabled || !regionComplete()" @tap="save">保存</button>
          </view>
        </view>
      </view>
    </view>
    <DiySuspendedNavigation />
  </ThemePage>
</template>

<script setup lang="ts">
import ThemePage from '@/components/ThemePage.vue';
import { computed } from 'vue';
import { useAddressBook } from '@/composables/useAddressBook';
import { addressRegionText } from '../../../../common/addressBook';
const { state, loggedIn, login, load, acknowledge, openEdit, closeForm, restartRegions, pick, regionComplete, save, setDefault, remove } = useAddressBook();
const regionLabels = ['省/自治区', '市', '区/县', '街道/乡镇'];
const actionsDisabled = computed(() => !state.loaded || state.loading || state.blocked || state.confirming || !!state.form);
const fieldsDisabled = computed(() => state.formLoading || state.pending);
function changeDefault(event: unknown) {
  const value = (event as { detail?: { value?: unknown } })?.detail?.value;
  if (state.form && !fieldsDisabled.value && typeof value === 'boolean') state.form.isDefault = value;
}
</script>

<style scoped>
.page { padding: 20rpx 20rpx 140rpx; }
.addr-card { background: #fff; border-radius: 16rpx; padding: 24rpx; margin-bottom: 20rpx; }
.addr-top { display: flex; align-items: center; flex-wrap: wrap; gap: 16rpx; }
.addr-name { font-size: 30rpx; font-weight: 600; }
.addr-phone { color: #666; font-size: 26rpx; }
.default-tag { background: var(--view-theme, #e93323); color: #fff; font-size: 20rpx; border-radius: 6rpx; padding: 2rpx 10rpx; }
.addr-detail { font-size: 26rpx; color: #666; margin: 12rpx 0; line-height: 1.5; overflow-wrap: anywhere; }
.addr-actions { display: flex; justify-content: flex-end; gap: 12rpx; border-top: 1rpx solid #f5f5f5; padding-top: 16rpx; }
.addr-actions button { margin: 0; font-size: 24rpx; }
.danger:not([disabled]) { color: #b42318; }
.empty { text-align: center; color: #666; padding: 80rpx 0; font-size: 26rpx; }
.notice { padding: 14rpx 10rpx; font-size: 26rpx; color: #645328; }
.notice-actions { display: flex; flex-wrap: wrap; gap: 10rpx; padding: 12rpx 0; }
.notice-actions button { margin: 0; }
.error { font-size: 26rpx; color: #b42318; padding: 10rpx 0; }
.button, .add-btn { background: var(--view-theme, #e93323); color: #fff; border-radius: 40rpx; }
.add-btn { position: fixed; bottom: calc(30rpx + env(safe-area-inset-bottom)); left: 30rpx; right: 30rpx; font-size: 30rpx; }
.mask { position: fixed; inset: 0; background: rgba(0,0,0,.5); z-index: 100; display: flex; align-items: flex-end; }
.sheet { background: #fff; width: 100%; border-radius: 24rpx 24rpx 0 0; padding: 30rpx 30rpx calc(30rpx + env(safe-area-inset-bottom)); max-height: 85vh; display: flex; flex-direction: column; box-sizing: border-box; }
.sheet-title { font-size: 32rpx; font-weight: 600; text-align: center; margin-bottom: 20rpx; }
.sheet-content { max-height: 62vh; min-height: 0; }
.sheet-input { background: #f7f7f7; border-radius: 12rpx; padding: 16rpx 20rpx; margin-bottom: 16rpx; font-size: 28rpx; }
.sheet-actions { display: flex; gap: 16rpx; margin-top: 20rpx; }
.sheet-actions button { flex: 1; font-size: 28rpx; }
.region { background: #f7f7f7; border-radius: 12rpx; padding: 18rpx; margin-bottom: 16rpx; }
.region-title, .region-label { display: block; font-size: 26rpx; margin: 6rpx 0 10rpx; }
.region-level { margin-bottom: 12rpx; }
.region-options { display: block; width: 100%; white-space: nowrap; }
.region-opt { display: inline-block; font-size: 24rpx; margin: 0 10rpx 4rpx 0; }
.region-opt.active:not([disabled]) { color: var(--view-theme, #e93323); font-weight: 600; background: var(--view-minorColorT, rgba(233,51,35,.1)); }
.default-field { display: flex; justify-content: space-between; align-items: center; font-size: 28rpx; padding: 8rpx 0; }
</style>
