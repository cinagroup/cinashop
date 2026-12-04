<template>
  <div class="address-list container">
    <h2 class="title">收货地址</h2>
    <div v-if="!loggedIn" class="address-notice">
      <p>登录后管理您的收货地址。</p>
      <el-button type="primary" @click="login">登录</el-button>
    </div>
    <template v-else>
      <el-alert v-if="state.error" :title="state.error" type="error" :closable="false" show-icon />
      <el-alert v-if="state.message" :title="state.message" :type="state.blocked ? 'warning' : 'success'" :closable="false" show-icon />
      <div v-if="state.blocked || !state.loaded" class="address-notice">
        <el-button :disabled="state.loading" @click="load()">刷新地址列表</el-button>
        <el-button v-if="state.blocked && state.inspected" @click="acknowledge">已核对实际结果，继续管理</el-button>
      </div>
      <p v-if="state.loading" role="status">正在读取地址…</p>
      <div v-else-if="state.addresses.length" class="addr-grid">
        <div v-for="addr in state.addresses" :key="addr.id" class="addr-card">
          <div class="addr-top">
            <span class="name">{{ addr.real_name }}</span>
            <span class="phone">{{ addr.phone }}</span>
            <el-tag v-if="addr.is_default" size="small" type="danger">默认</el-tag>
          </div>
          <div class="addr-detail">{{ addressRegionText(addr) }} {{ addr.detail }}</div>
          <div class="addr-actions">
            <el-button v-if="!addr.is_default" link :disabled="actionsDisabled" @click="setDefault(addr.id)">设为默认地址</el-button>
            <el-button link :disabled="actionsDisabled" @click="openEdit(addr.id)">编辑</el-button>
            <el-button link type="danger" :disabled="actionsDisabled" @click="remove(addr.id)">删除</el-button>
          </div>
        </div>
      </div>
      <el-empty v-else-if="state.loaded" description="暂无地址" />
      <el-button type="primary" class="add-btn" :disabled="actionsDisabled" @click="openEdit()">+ 新增地址</el-button>
    </template>

    <el-dialog :model-value="!!state.form" :title="state.form?.id ? '编辑地址' : '新增地址'" width="min(680px, 92vw)"
      :close-on-click-modal="!state.pending" :close-on-press-escape="!state.pending" :show-close="!state.pending"
      @update:model-value="(value: boolean) => { if (!value) closeForm(); }">
      <el-form v-if="state.form" :model="state.form" label-width="90px" :disabled="state.formLoading || state.pending">
        <p v-if="state.formLoading" role="status">正在读取地址详情…</p>
        <el-form-item label="收货人"><el-input v-model="state.form.real_name" maxlength="25" /></el-form-item>
        <el-form-item label="联系电话"><el-input v-model="state.form.phone" maxlength="16" /></el-form-item>
        <el-form-item label="配送区域">
          <div class="region-fields">
            <p v-if="state.original && !regionComplete()" class="region-previous">原地址：{{ addressRegionText(state.original) }}</p>
            <label v-for="(options, depth) in state.options" :key="depth" class="region-field">
              <span>{{ regionLabels[depth] }}</span>
              <el-select :model-value="state.selected[depth]?.id" :placeholder="'请选择' + regionLabels[depth]"
                @change="(id: number) => pick(depth, id)">
                <el-option v-for="node in options" :key="node.id" :value="node.id" :label="node.label" />
              </el-select>
            </label>
            <p v-if="state.regionLoading" role="status">正在读取配送区域…</p>
            <p v-if="state.regionError" class="form-error" role="alert">{{ state.regionError }}</p>
            <el-button v-if="state.regionError || state.selected.length" size="small" @click="restartRegions">重新选择区域</el-button>
          </div>
        </el-form-item>
        <el-form-item label="详细地址"><el-input v-model="state.form.detail" type="textarea" maxlength="256" /></el-form-item>
        <el-form-item><el-checkbox v-model="state.form.isDefault">设为默认地址</el-checkbox></el-form-item>
        <p v-if="state.formError" class="form-error" role="alert">{{ state.formError }}</p>
      </el-form>
      <template #footer>
        <el-button :disabled="state.pending" @click="closeForm">取消</el-button>
        <el-button type="primary" :loading="state.pending" :disabled="state.formLoading || !regionComplete() || !!state.formError && !!state.form?.id && !state.original"
          @click="save">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useAddressBook } from '@/composables/useAddressBook';
import { addressRegionText } from '../../../../common/addressBook';
const { state, loggedIn, login, load, acknowledge, openEdit, closeForm, restartRegions, pick, regionComplete, save, setDefault, remove } = useAddressBook();
const regionLabels = ['省/自治区', '市', '区/县', '街道/乡镇'];
const actionsDisabled = computed(() => !state.loaded || state.loading || state.blocked || state.confirming || !!state.form);
</script>

<style scoped>
.title { font-size: 20px; margin: 20px 0; }
.address-notice { margin: 16px 0; }
.addr-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(250px, 100%), 1fr)); gap: 16px; margin: 16px 0; }
.addr-card { background: #fff; border-radius: 8px; padding: 16px; }
.addr-top { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 8px; }
.name { font-weight: 600; }
.phone { color: #666; }
.addr-detail { font-size: 13px; color: #666; margin-bottom: 8px; overflow-wrap: anywhere; }
.addr-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; }
.add-btn { margin-top: 20px; }
.region-fields { width: 100%; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 12px; }
.region-field { display: grid; gap: 2px; }
.region-previous, .region-fields > p, .region-fields > button { grid-column: 1 / -1; margin: 0; }
.region-previous { color: #666; }
.form-error { color: #b42318; }
@media (max-width: 540px) { .region-fields { grid-template-columns: minmax(0, 1fr); } }
</style>
