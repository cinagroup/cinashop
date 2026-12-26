<template>
  <div class="login-page">
    <div class="login-shell" :class="{ 'no-slides': !slides.length }">
      <section v-if="slides.length" class="login-visual" aria-label="品牌轮播图">
        <el-carousel height="100%" :interval="5000" arrow="never">
          <el-carousel-item v-for="(slide, index) in slides" :key="`${slide}-${index}`">
            <img :src="slide" alt="" />
          </el-carousel-item>
        </el-carousel>
        <div class="visual-shade">
          <span>SECURE COMMERCE OPERATIONS</span>
          <strong>{{ siteName }} 管理中心</strong>
        </div>
      </section>
      <div class="login-panel">
        <div class="login-box">
          <ShopPreferences />
          <img :src="loginLogo" :alt="siteName" class="login-logo" />
          <h1 class="title">{{ siteName }} 管理后台</h1>
          <el-form v-if="sms" @submit.prevent="finishSms">
            <p v-if="sms.action" role="status">若 {{ sms.phone }} 已获授权，将收到短信验证码。请在 5 分钟内输入。</p>
            <p v-else role="status">验证码已发送至 {{ sms.phone }}，请在 5 分钟内输入。</p>
            <el-form-item>
              <el-input v-model="smsCode" aria-label="六位短信验证码" placeholder="六位短信验证码"
                :disabled="loading" maxlength="6" inputmode="numeric" autocomplete="one-time-code" size="large" />
            </el-form-item>
            <template v-if="sms.action === 'reset'">
              <el-form-item><el-input v-model="newPassword" type="password" autocomplete="new-password"
                aria-label="新密码" placeholder="新密码，至少 12 个字符" :disabled="loading" size="large" /></el-form-item>
              <el-form-item><el-input v-model="confirmPassword" type="password" autocomplete="new-password"
                aria-label="确认新密码" placeholder="确认新密码" :disabled="loading" size="large" /></el-form-item>
            </template>
            <el-button type="primary" native-type="submit" size="large" class="submit-btn" :loading="loading">
              {{ sms.action === "reset" ? "验证并重置密码" : "验证并登录" }}
            </el-button>
            <el-button link :disabled="loading" @click="refresh">返回账号登录</el-button>
          </el-form>
          <el-form v-else :model="form" @submit.prevent @keyup.enter="handleLogin">
            <el-form-item v-if="phoneMode">
              <el-input v-model="phone" :disabled="loading" placeholder="管理员绑定的手机号" size="large"
                aria-label="管理员绑定的手机号" inputmode="tel" maxlength="11" autocomplete="tel" />
            </el-form-item>
            <el-form-item v-else>
              <el-input v-model="form.account" placeholder="账号" size="large" maxlength="64">
                <template #prefix><el-icon><User /></el-icon></template>
              </el-input>
            </el-form-item>
            <el-form-item v-if="!phoneMode">
              <el-input
                v-model="form.pwd"
                type="password"
                placeholder="密码"
                size="large"
                maxlength="256"
                show-password
              >
                <template #prefix><el-icon><Lock /></el-icon></template>
              </el-input>
            </el-form-item>
            <div v-if="puzzle?.captchaType === 'imageCode'" class="image-code">
              <img :src="'data:image/png;base64,' + puzzle.originalImageBase64" alt="六位数字验证码" width="180" height="52" />
              <el-input v-model="code" :disabled="loading" maxlength="6" inputmode="numeric" autocomplete="off"
                aria-label="输入图片中的六位数字" placeholder="六位数字" />
            </div>
            <div v-else-if="puzzle" class="puzzle">
              <div class="scene">
                <img :src="'data:image/png;base64,' + puzzle.originalImageBase64" alt="拼图背景" />
                <img :src="'data:image/png;base64,' + puzzle.jigsawImageBase64" alt=""
                  :style="{ left: offset / 310 * 100 + '%' }" class="piece" />
              </div>
              <label>拖动滑块，让拼图与缺口对齐
                <input v-model.number="offset" type="range" min="0" max="262" step="1" :disabled="loading" />
              </label>
            </div>
            <div v-if="policyError || puzzle" class="refresh">
              <span role="alert">{{ policyError }}</span>
              <el-button link :disabled="loading" @click="refresh">{{ puzzle ? "换一张" : "重试" }}</el-button>
            </div>
            <el-button
              :disabled="!ready"
              type="primary"
              size="large"
              class="submit-btn"
              :loading="loading"
              @click="handleLogin"
            >
              {{ phoneMode ? (phoneMode === "reset" ? "发送重置验证码" : "发送登录验证码") : requireSms ? "验证密码并发送短信" : "登录" }}
            </el-button>
          </el-form>
          <div v-if="phoneActions.length && !sms" class="phone-actions">
            <el-button v-if="phoneMode" link :disabled="loading" @click="choosePhone()">账号登录</el-button>
            <el-button v-if="phoneMode!=='login' && phoneActions.includes('login')" link :disabled="loading" @click="choosePhone('login')">短信登录</el-button>
            <el-button v-if="phoneMode!=='reset' && phoneActions.includes('reset')" link :disabled="loading" @click="choosePhone('reset')">忘记密码</el-button>
          </div>
          <p v-else-if="!sms" class="hint">请使用管理员账号登录</p>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { sendLoginSms, completeLoginSms, requestPhoneCode, confirmPhoneLogin, resetPhonePassword, type PhoneMode } from "@/api/loginSms";
import { loginCaptchaMode, getPuzzle, verifyPuzzle, type Puzzle } from "@/api/loginCaptcha";
import { onBeforeUnmount, onMounted, ref, reactive } from "vue";
import { useRouter } from "vue-router";
import { ElMessage } from "element-plus";
import { useAuthStore } from "@/stores/auth";
import { apiPublicBranding, applyFavicon } from "@/api/publicBranding";

const router = useRouter();
const authStore = useAuthStore();
const loading = ref(false);
const form = reactive({ account: "", pwd: "" });
const slides = ref<string[]>([]);
const siteName = ref("CinaShop");
const loginLogo = ref("/logo.png");

onMounted(async () => {
  try {
    const branding = await apiPublicBranding();
    slides.value = branding.admin_login_slide.slice(0, 5);
    siteName.value = branding.site_name || "CinaShop";
    loginLogo.value = branding.login_logo || branding.site_logo_square || "/logo.png";
    applyFavicon(branding.ico_path);
  } catch {
    // 品牌素材失败不能阻断管理员登录。
  }
});

const requireSms = ref(false);
const phoneActions=ref<PhoneMode[]>([]), phoneMode=ref<PhoneMode>(), phone=ref("");
const newPassword=ref(""), confirmPassword=ref("");
const sms = ref<Awaited<ReturnType<typeof sendLoginSms>> & {action?:PhoneMode}>();
function choosePhone(action?:PhoneMode) {
  if(loading.value || (action && !phoneActions.value.includes(action))) return;
  form.pwd="";
  phone.value="";
  phoneMode.value=action;
}
const smsCode = ref("");
const ready = ref(false);
const policyError = ref("");
const puzzle = ref<Puzzle>();
const code = ref("");
const offset = ref(0);
const controller = new AbortController();
const { signal } = controller;
onBeforeUnmount(() => controller.abort());
let clientUid = "";
async function refresh() {
  sms.value = undefined;
  phoneMode.value=undefined;
  phoneActions.value=[];
  phone.value=newPassword.value=confirmPassword.value="";
  smsCode.value = "";
  ready.value = false;
  loading.value = true;
  puzzle.value = undefined;
  code.value = "";
  offset.value = 0;
  policyError.value = "";
  try {
    const mode = await loginCaptchaMode(signal, (enabled,actions) => {
      requireSms.value = enabled;
      if(actions!==undefined) {
        if(enabled || !Array.isArray(actions) || actions.some(k=>k!=="login" && k!=="reset"))
          throw Error("手机验证设置无效");
        phoneActions.value=actions;
      }
    });
    if (mode !== "off") {
      clientUid = crypto.randomUUID();
      puzzle.value = await getPuzzle(clientUid, signal, mode);
    }
    ready.value = true;
  } catch {
    policyError.value = "登录验证加载失败";
  } finally {
    loading.value = false;
  }
}
onMounted(refresh);

async function finishSms() {
  if (!sms.value || loading.value) return;
  if (!/^\d{6}$/.test(smsCode.value)) return ElMessage.error("请输入六位短信验证码");
  loading.value = true;
  try {
    const {action,account,secure_key}=sms.value;
    if(action==="reset") {
      if([...newPassword.value].length<12 || new TextEncoder().encode(newPassword.value).length>72 ||
        !newPassword.value.trim() || newPassword.value!==confirmPassword.value)
        return ElMessage.error("新密码须至少12字符、最多72字节，且两次一致");
      await resetPhonePassword(account,secure_key,smsCode.value,newPassword.value,confirmPassword.value,signal);
      if(signal.aborted) return;
      form.pwd="";
      ElMessage.success("密码已重置，请使用账号和新密码登录");
      await refresh();
      return;
    }
    const result = action==="login" ? await confirmPhoneLogin(account,secure_key,smsCode.value,signal)
      : await completeLoginSms(account,secure_key,smsCode.value,signal);
    if (signal.aborted) return;
    authStore.acceptLogin(result);
    ElMessage.success("登录成功");
    router.push("/dashboard");
  } catch (e) {
    if (signal.aborted) return;
    ElMessage.error(e instanceof Error ? e.message : "验证失败，请重新登录");
    await refresh();
  } finally {
    loading.value = false;
  }
}

async function handleLogin() {
  if (!ready.value || loading.value) return;
  const action=phoneMode.value, account=action ? phone.value : form.account, pwd=form.pwd;
  if(action && (!puzzle.value || !/^1[3-9]\d{9}$/.test(account))) return ElMessage.error("请输入管理员绑定的手机号");
  if (!action && (!account.trim() || !pwd)) return ElMessage.error("请输入账号和密码");
  loading.value = true;
  try {
    const proof = puzzle.value ? await verifyPuzzle(clientUid, puzzle.value.token, account, puzzle.value.captchaType === "imageCode" ? code.value : offset.value, signal) : undefined;
    if (signal.aborted) return;
    if(action && proof) {
      const result=await requestPhoneCode(action,account,proof,signal);
      if(signal.aborted) return;
      sms.value=result;
      puzzle.value=undefined;
      return;
    }
    if(action) throw Error("请重新完成验证");
    if (requireSms.value) {
      form.pwd = "";
      sms.value = await sendLoginSms(account.trim(), pwd, signal, proof);
      puzzle.value = undefined;
      return;
    }
    await authStore.login(account, pwd, proof);
    ElMessage.success("登录成功");
    router.push("/dashboard");
  } catch (e) {
    if (signal.aborted) return;
    ElMessage.error(e instanceof Error ? e.message : "登录失败");
    await refresh();
  } finally {
    loading.value = false;
  }
}
</script>

<style scoped>
.phone-actions { display:flex; justify-content:space-between; margin-top:14px; }
.image-code { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding-bottom: 8px; }
.image-code .el-input { flex: 1 0 110px; }
.image-code img { max-width: 100%; height: auto; border-radius: 6px; }
.puzzle { width: min(310px, 100%); margin: 0 auto; font-size: 14px; }
.scene { position: relative; aspect-ratio: 2; margin-bottom: 8px; }
.scene img, .puzzle input { width: 100%; margin: 0; }
.scene .piece { position: absolute; top: 0; width: 15.483871%; }
.refresh { display: flex; justify-content: space-between; margin-bottom: 12px; color: var(--shop-error, #a42323); }
/* Adapt the original PHP account layout to the current Vue 3 form. */
.login-page {
  min-height:100vh;
  min-height:100dvh;
  display:flex;
  align-items:center;
  justify-content:center;
  padding:40px 24px;
  background:#0c164f url('/php-assets/admin/login-bg.jpg') center/cover no-repeat;
}
.login-shell {
  display:flex;
  width:930px;
  max-width:100%;
  min-height:420px;
  overflow:hidden;
  background:#fff;
  border:1px solid rgba(255,255,255,.32);
  border-radius:8px;
  box-shadow:0 24px 72px rgba(5,12,58,.22);
}
.login-shell.no-slides {
  max-width:400px;
}
.login-visual {
  position:relative;
  flex:0 0 510px;
  width:55%;
  min-width:0;
  overflow:hidden;
}
.login-visual :deep(.el-carousel) {
  position: absolute;
  inset: 0;
}
.login-visual img {
  width:100%;
  height:100%;
  object-fit:cover;
}
.visual-shade {
  position:absolute;
  inset:0;
  z-index:2;
  display:flex;
  flex-direction:column;
  justify-content:flex-end;
  gap:12px;
  padding:36px;
  color:white;
  pointer-events:none;
  background:linear-gradient(180deg,rgba(8,23,52,.02),rgba(8,23,52,.74));
}
.visual-shade span {
  font-size:11px;
  font-weight:600;
  letter-spacing:2px;
}
.visual-shade strong {
  font-size:30px;
  line-height:1.35;
  overflow-wrap:anywhere;
}
.login-panel {
  flex:1;
  display:flex;
  align-items:center;
  justify-content:center;
  min-width:0;
  padding:32px 38px;
  background:#fff;
}
.login-box {
  width:320px;
  max-width:100%;
}
.login-logo {
  display:block;
  width:auto;
  max-width:180px;
  height:75px;
  object-fit:contain;
  margin:0 auto 18px;
}
.title {
  margin:0 0 30px;
  color:#17233d;
  font-size:21px;
  font-weight:600;
  text-align:center;
  overflow-wrap:anywhere;
}
.login-box :deep(.el-form-item) {
  margin-bottom:20px;
}
.login-box :deep(.el-input__wrapper) {
  min-height:44px;
  padding:1px 12px;
  border-radius:4px;
  box-shadow:0 0 0 1px #dcdee2 inset;
}
.login-box :deep(.el-input__wrapper.is-focus) {
  box-shadow:0 0 0 1px #0e73e8 inset,0 0 0 3px rgba(25,180,241,.12);
}
.login-box :deep(.el-input__prefix) {
  margin-right:4px;
  color:#808695;
}
.submit-btn {
  width:100%;
  min-height:44px;
  border:0;
  border-radius:4px;
  color:#fff;
  background:linear-gradient(90deg,#0874bc,#0e73e8);
  font-weight:600;
}
.submit-btn:hover {
  filter:brightness(1.05);
}
.submit-btn:focus-visible {
  outline:3px solid #19b4f1;
  outline-offset:3px;
}
.hint {
  margin-top:22px;
  color:#808695;
  font-size:12px;
  line-height:1.6;
  text-align:center;
}
@media (max-width:980px) {
  .login-visual {
    flex-basis:50%;
    width:50%;
  }
  .login-panel {
    padding:32px;
  }
  .visual-shade {
    padding:28px;
  }
}
@media (max-width:720px) {
  .login-page {
    padding:24px 16px;
    background:#f5f7f9;
  }
  .login-shell {
    width:400px;
    min-height:0;
    border-color:#e8eaec;
    box-shadow:0 12px 40px rgba(23,35,61,.06);
  }
  .login-visual {
    display:none;
  }
  .login-panel {
    padding:36px 28px;
  }
  .title {
    font-size:20px;
  }
}
</style>
