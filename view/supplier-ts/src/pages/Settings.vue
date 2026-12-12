<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { ElMessage } from "element-plus";
import { getExpressList, getStoreConfig, previewMode, saveStoreConfig } from "@/api/supplier";
import { findWaybillCarrier, getWaybillTemplates, type WaybillTemplate } from "@/api/waybillTemplates";
import { useAuthStore } from "@/stores/auth";
import type { SupplierConfigGroup, SupplierConfigView } from "@/types";
import { positiveId } from "@/utils/orderView";
import { createSupplierSessionScope } from "@/utils/supplierSession";

const auth = useAuthStore();
const loading = ref(true);
const saving = ref<string | null>(null);
const config = ref<SupplierConfigView | null>(null);
const invalidated = ref(false);
const session = createSupplierSessionScope(invalidate, previewMode);
const sheet = computed(() => config.value?.groups.find(group => group.key === "store_electronic_sheet"));
const carrierId = computed(() => sheet.value?.fields.find(field => field.key === "store_config_export_id")?.value);
const printer = computed(() => sheet.value?.fields.find(field => field.key === "store_config_export_siid")?.value);
const savedPrinter = ref<string | number>();
const printerChanged = computed(() => printer.value !== savedPrinter.value);
const canEdit = computed(() => !invalidated.value && auth.can("supplier.config.manage"));
const canChoose = computed(() => !previewMode && !invalidated.value && auth.permissionsLoaded && !!auth.token
  && positiveId(auth.user?.id) && positiveId(auth.user?.supplier_id)
  && auth.can("supplier.order.view") && auth.can("supplier.waybill.manage")
  && auth.can("supplier.config.view") && canEdit.value
  && savedPrinter.value !== undefined && !loading.value && !saving.value);
const querying = ref(false);
const templates = ref<WaybillTemplate[]>([]);
const notice = ref("");
let request: AbortController | undefined;

function clearTemplates() {
  request?.abort();
  request = undefined;
  templates.value = [];
  notice.value = "";
  querying.value = false;
}

function invalidate() {
  invalidated.value = true;
  config.value = null;
  savedPrinter.value = undefined;
  loading.value = false;
  clearTemplates();
}

watch([() => auth.token, () => auth.user?.id, () => auth.user?.supplier_id], invalidate, { flush: "sync" });
watch(() => auth.can("supplier.config.view"), allowed => { if (!allowed) invalidate(); }, { flush: "sync" });
watch([carrierId, printer, canChoose], clearTemplates, { flush: "sync" });
onBeforeUnmount(() => { invalidate(); session.dispose(); });

function active() { return !invalidated.value && session.isCurrent(); }

async function queryTemplates() {
  if (!active() || !canChoose.value || printerChanged.value || querying.value) return;
  clearTemplates();
  const id = Number(carrierId.value);
  if (!positiveId(id) || String(id) !== String(carrierId.value)) {
    notice.value = "请填写有效的默认快递公司 ID。";
    return;
  }
  request = new AbortController();
  const { signal } = request;
  querying.value = true;
  try {
    const companies = await getExpressList(signal);
    if (signal.aborted || !active()) return;
    const code = findWaybillCarrier(companies, id);
    if (!code) {
      notice.value = "未找到唯一可用的快递公司，请核对公司 ID。";
      return;
    }
    const rows = await getWaybillTemplates(code, signal);
    if (signal.aborted || !active()) return;
    templates.value = rows;
    notice.value = rows.length ? "选择模板后，请保存电子面单配置。" : "该快递公司暂无可选模板，可手动填写模板 ID。";
  } catch {
    if (!signal.aborted && active()) notice.value = "模板查询失败，请重试或手动填写模板 ID。";
  } finally {
    if (!signal.aborted) querying.value = false;
  }
}

function chooseTemplate(item: WaybillTemplate) {
  if (!active() || !canChoose.value || printerChanged.value || !templates.value.includes(item)) return;
  const target = sheet.value?.fields.find(field => field.key === "store_config_export_temp_id");
  if (target) target.value = item.temp_id;
}

async function load() {
  if (!active()) return;
  loading.value = true;
  savedPrinter.value = undefined;
  try {
    const result = await getStoreConfig("store_electronic_sheet");
    if (!active()) return;
    config.value = result;
    savedPrinter.value = printer.value;
  } catch (error) {
    if (active()) ElMessage.error(error instanceof Error ? error.message : "履约配置加载失败");
  } finally {
    loading.value = false;
  }
}

async function save(group: SupplierConfigGroup) {
  if (!active() || !canEdit.value || loading.value || saving.value || !config.value?.groups.includes(group)) return;
  saving.value = group.key;
  try {
    const values = Object.fromEntries(group.fields.map((field) => [field.key, field.value]));
    await saveStoreConfig(group.key, values);
    if (!active()) return;
    ElMessage.success(`${group.label}配置已保存`);
    await load();
  } catch (error) {
    if (active()) ElMessage.error(error instanceof Error ? error.message : "配置保存失败");
  } finally {
    saving.value = null;
  }
}

onMounted(load);
</script>

<template>
  <section class="page-section fulfillment-settings-page">
    <header class="page-heading settings-heading">
      <div>
        <h1>履约配置</h1>
        <p>填写默认快递公司 ID 后，可查询对应的面单模板或手动输入模板 ID。</p>
      </div>
    </header>

    <el-alert
      v-if="config?.groups.some(group => group.fields.some(field => field.input_type === 'password'))"
      class="settings-security-note"
      title="已配置的密钥留空即可保持不变。"
      type="info"
      :closable="false"
      show-icon
    />

    <p v-if="invalidated" role="alert">登录身份或权限已变化，请重新进入履约配置。</p>
    <div v-loading="loading" class="settings-grid">
      <article v-for="group in config?.groups ?? []" :key="group.key" class="surface settings-card">
        <header class="settings-card__header">
          <div>
            <span>{{ group.key === "store_printing_deploy" ? "PRINT" : "SHIPPING" }}</span>
            <h2>{{ group.label }}</h2>
          </div>
          <p>{{ group.key === "store_printing_deploy" ? "订单支付完成后的打印终端参数" : "快递公司、模板、云打印机与默认发件信息" }}</p>
        </header>

        <el-form label-position="top" class="settings-form" :disabled="!canEdit || !!saving">
          <el-form-item v-for="field in group.fields" :key="field.key" :label="field.label"
            :class="{ 'template-row': field.key === 'store_config_export_temp_id' }">
            <div v-if="field.input_type === 'password'" class="secret-field">
              <el-input
                v-model="field.value"
                type="password"
                show-password
                autocomplete="new-password"
                :placeholder="field.configured ? '已配置，留空保持不变' : '请输入密钥'"
              />
              <el-tag v-if="field.configured" type="success" effect="plain" size="small">已配置</el-tag>
            </div>
            <el-switch
              v-else-if="field.input_type === 'switch'"
              v-model="field.value"
              :active-value="1"
              :inactive-value="0"
              active-text="开启"
              inactive-text="关闭"
            />
            <div
              v-else-if="group.key === 'store_electronic_sheet' && field.key === 'store_config_export_temp_id' && canChoose"
              class="template-picker"
            >
              <div class="template-input">
                <el-input v-model="field.value" clearable />
                <el-button type="primary" plain :loading="querying" :disabled="printerChanged" @click="queryTemplates">
                  查询模板
                </el-button>
              </div>
              <p v-if="printerChanged" role="status">请先保存云打印机编号，再查询模板。</p>
              <p v-else-if="notice" role="status">{{ notice }}</p>
              <div v-if="templates.length" class="template-options">
                <button
                  v-for="item in templates"
                  :key="item.temp_id"
                  type="button"
                  :aria-pressed="item.temp_id === field.value"
                  @click="chooseTemplate(item)"
                >
                  {{ item.title }}<small>ID：{{ item.temp_id }}</small>
                </button>
              </div>
            </div>
            <el-input v-else v-model="field.value" clearable />
          </el-form-item>
        </el-form>

        <footer class="settings-card__footer">
          <span>{{ group.fields.filter((field) => field.configured).length }} 项已有配置</span>
          <el-button v-if="canEdit" type="primary" :loading="saving === group.key" @click="save(group)">
            保存{{ group.label }}
          </el-button>
          <span v-else>仅可查看</span>
        </footer>
      </article>
    </div>
  </section>
</template>

<style scoped>
.settings-card:only-child, .template-row { grid-column: 1 / -1; }
.settings-card__header { min-height: 0; align-items: center; }
.settings-card__header p { max-width: 50%; }
.settings-card__footer .el-button { background: #087b76; border-color: #087b76; }
.settings-card__footer .el-button :deep(span) { color: white; font-size: 14px; }
.settings-card__footer .el-button:hover { background: #056560; }
.template-input .el-button { color: #086f6a; }
.template-input .el-button:not(.is-disabled):hover { color: white; background: #087b76; }
.template-input .el-button.is-disabled { color: var(--muted); }
.template-picker { width: 100%; min-width: 0; }
.template-input { display: flex; flex-wrap: wrap; gap: 8px; }
.template-input .el-input { flex: 1 1 120px; min-width: 0; }
.template-picker p { margin: 6px 0; color: var(--muted); font-size: 12px; line-height: 1.6; }
.template-options { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr)); gap: 1px; background: var(--border); max-height: 240px; overflow-y: auto; border: 1px solid var(--border); border-radius: var(--radius); }
.template-options button {
  width: 100%; display: block; padding: 8px 10px; border: 0; background: var(--surface);
  text-align: left; cursor: pointer; overflow-wrap: anywhere; line-height: 1.5;
}
.template-options button:hover { background: #f4fbfa; }
.template-options button[aria-pressed="true"] { background: var(--accent-soft); box-shadow: inset 3px 0 #087b76; color: #075c58; }
.template-options button:focus-visible { outline: 2px solid var(--accent-dark); outline-offset: -2px; }
.template-options small { display: block; color: var(--muted); }
</style>
