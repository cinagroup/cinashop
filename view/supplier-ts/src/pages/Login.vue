<script setup lang="ts">
import { translate } from "@/presentation";
import { onBeforeUnmount, onMounted, reactive, ref } from "vue";
import { loadLoginPuzzle, verifyLoginPuzzle, type LoginPuzzle } from "@/api/loginCaptcha";
import { useRoute, useRouter } from "vue-router";
import { ElMessage, type FormInstance, type FormRules } from "element-plus";
import { Goods, Lock, User } from "@element-plus/icons-vue";
import { createSupplierSessionScope } from "@/utils/supplierSession";
import { useAuthStore } from "@/stores/auth";

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const formRef = ref<FormInstance>();
const loading = ref(false);
const form = reactive({ account: "", password: "" });
const rules: FormRules = {
  account: [{ required: true, message: "请输入供应商账号", trigger: "blur" }],
  password: [{ required: true, message: "请输入密码", trigger: "blur" }],
};

const ready = ref(false);
const errorText = ref("");
const puzzle = ref<LoginPuzzle>();
const code = ref("");
const offset = ref(0);
const controller = new AbortController();
const { signal } = controller;
const hash = route.hash ?? "";
const target = hash.startsWith("#supplier=") ? hash.slice(10) : undefined;
const scope = target === undefined ? undefined : createSupplierSessionScope(() => {}, true);
const selectedId = target?.split(".")[0];
function current() {
  if (signal.aborted || hash !== (route.hash ?? "")) return false;
  if (target === undefined) return !hash;
  return !!scope?.isCurrent() && !auth.token && !localStorage.getItem("supplier-token")
    && route.fullPath === "/login" + hash && !Object.keys(route.query).length
    && /^[1-9]\d{0,9}\.[1-9]\d{9}\.[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.[a-f0-9]{64}$/u.test(target)
    && Number(selectedId) <= 2147483647 && Number(target.split(".")[1]) > Date.now()/1000;
}
onBeforeUnmount(() => { controller.abort(); scope?.dispose(); });

async function refresh() {
  ready.value = false;
  loading.value = true;
  errorText.value = "";
  puzzle.value = undefined;
  code.value = "";
  offset.value = 0;
  try {
    if (!current()) {
      errorText.value = "请先退出已有会话，再从平台重新打开供应商登录入口";
      return;
    }
    puzzle.value = await loadLoginPuzzle(signal);
    ready.value = true;
  } catch {
    errorText.value = "登录验证加载失败";
  } finally {
    loading.value = false;
  }
}
onMounted(refresh);

async function submit() {
  if (loading.value || !ready.value || !formRef.value) return;
  loading.value = true;
  try {
    if (!await formRef.value.validate().catch(() => false) || signal.aborted) return;
    if (!current()) throw new Error("登录入口已失效");
    const { account, password } = form;
    const proof = puzzle.value ? await verifyLoginPuzzle(puzzle.value, account, puzzle.value.captchaType === "imageCode" ? code.value : offset.value, signal) : undefined;
    if (signal.aborted) return;
    if (!current()) throw new Error("登录入口已失效");
    if (target !== undefined) {
      await auth.signIn(account, password, proof, {target, current});
      await router.replace("/dashboard");
      return;
    }
    await auth.signIn(account, password, proof);
    const redirect = typeof route.query.redirect === "string" ? route.query.redirect : "/dashboard";
    await router.replace(redirect);
  } catch (error) {
    if (signal.aborted) return;
    ElMessage.error(error instanceof Error ? error.message : "登录失败");
    await refresh();
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <main class="login-page">
    <section class="login-intro">
      <div class="login-mark"><el-icon><Goods /></el-icon></div>
      <h1>CinaShop 供应商中心</h1>
      <p>管理供应商商品、订单与经营数据。</p>
      <div class="login-lines" aria-hidden="true"><span /><span /><span /></div>
    </section>
    <section class="login-panel">
      <div class="login-form-wrap">
        <ShopPreferences />
        <h2>登录供应商后台</h2>
        <p v-if="target !== undefined && ready">请使用供应商 #{{ selectedId }} 的主账号和密码登录</p>
        <p v-else>使用平台分配的供应商账号登录</p>
        <el-form ref="formRef" :model="form" :rules="rules" label-position="top" @submit.prevent="submit">
          <el-form-item label="账号" prop="account">
            <el-input v-model="form.account" size="large" autocomplete="username" placeholder="供应商账号">
              <template #prefix><el-icon><User /></el-icon></template>
            </el-input>
            <template #error="{ error }"><div class="el-form-item__error">{{ translate(error) }}</div></template>
          </el-form-item>
          <el-form-item label="密码" prop="password">
            <el-input
              v-model="form.password"
              size="large"
              type="password"
              show-password
              autocomplete="current-password"
              placeholder="登录密码"
              @keyup.enter="submit"
            >
              <template #prefix><el-icon><Lock /></el-icon></template>
            </el-input>
            <template #error="{ error }"><div class="el-form-item__error">{{ translate(error) }}</div></template>
          </el-form-item>
          <div v-if="puzzle?.captchaType === 'imageCode'" class="image-code">
            <img :src="'data:image/png;base64,' + puzzle.originalImageBase64" alt="六位数字验证码" width="180" height="52" />
            <el-input v-model="code" :disabled="loading" maxlength="6" inputmode="numeric" autocomplete="off"
              aria-label="输入图片中的六位数字" placeholder="六位数字" />
          </div>
          <div v-else-if="puzzle" class="puzzle">
            <div class="scene">
              <img :src="'data:image/png;base64,' + puzzle.originalImageBase64" alt="拼图背景" />
              <img class="piece" :src="'data:image/png;base64,' + puzzle.jigsawImageBase64"
                :style="{ left: offset / 310 * 100 + '%' }" alt="" />
            </div>
            <label>拖动滑块，让拼图与缺口对齐
              <input v-model.number="offset" type="range" min="0" max="262" step="1" :disabled="loading" />
            </label>
          </div>
          <div v-if="puzzle || errorText" class="refresh">
            <span role="alert">{{ errorText }}</span>
            <el-button link :disabled="loading" @click="refresh">{{ puzzle ? "换一张" : "重试" }}</el-button>
          </div>
          <el-button :disabled="!ready" class="login-submit" type="primary" size="large" :loading="loading" @click="submit">
            登录
          </el-button>
        </el-form>
        <div class="login-security">账号权限由平台管理员配置，请勿与他人共享。</div>
      </div>
    </section>
  </main>
</template>

<style scoped>
.image-code { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding-bottom: 8px; }
.image-code .el-input { flex: 1 0 110px; }
.image-code img { max-width: 100%; height: auto; border-radius: 6px; }
.puzzle { width: min(310px, 100%); margin: 0 auto; font-size: 14px; }
.scene { position: relative; aspect-ratio: 2; margin-bottom: 8px; }
.scene img, .puzzle input { width: 100%; margin: 0; }
.scene .piece { position: absolute; top: 0; width: 15.483871%; }
.refresh { display: flex; justify-content: space-between; margin-bottom: 12px; color: #a42323; }
</style>
