<script setup lang="ts">
import { computed, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { Box, ChatDotRound, DataAnalysis, Goods, List, Menu, Printer, RefreshLeft, Setting, SwitchButton, Tickets, Tools, User, Wallet } from "@element-plus/icons-vue";
import { ElMessage } from "element-plus";
import { useAuthStore } from "@/stores/auth";
import { translate } from "@/presentation";
import { previewMode } from "@/api/supplier";

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const mobileOpen = ref(false);

const supplierName = computed(
  () => auth.user?.supplier_name || (previewMode ? "优选贸易有限公司" : translate("供应商中心")),
);

const navigationCatalog = [
  { path: "/dashboard", label: "经营概览", icon: DataAnalysis, permission: "supplier.dashboard.view" },
  { path: "/products", label: "商品管理", icon: Goods, permission: "supplier.product.view" },
  { path: "/product-specifications", label: "规格模板", icon: Goods, permission: "supplier.product.view" },
  { path: "/product-reviews", label: "商品评价", icon: ChatDotRound, permission: "supplier.product.view" },
  { path: '/product-labels', label: '商品标签', icon: Goods, permission: 'supplier.product.view' },
  { path: "/shipping-templates", label: "运费模板", icon: Box, permission: "supplier.shipping.view" },
  { path: "/orders", label: "订单管理", icon: List, permission: "supplier.order.view" },
  { path: "/refunds", label: "售后管理", icon: RefreshLeft, permission: "supplier.refund.view" },
  { path: "/finance", label: "财务结算", icon: Wallet, permission: "supplier.finance.view" },
  { path: '/finance/bills', label: '周期账单', icon: Wallet, permission: 'supplier.finance.view' },
  { path: '/finance/flows', label: '资金流水', icon: Wallet, permission: 'supplier.finance.view' },
  { path: '/finance/extracts', label: '提现记录', icon: Wallet, permission: 'supplier.finance.view' },
  { path: '/finance/accounts', label: '收款设置', icon: Wallet, permission: 'supplier.finance.view' },
  { path: '/finance/apply', label: '申请提现', icon: Wallet, permission: 'supplier.finance.manage' },
  { path: '/finance/application-result', label: '提现申请结果', icon: Wallet, permission: '' },
  { path: "/printers", label: "小票打印机", icon: Printer, permission: "supplier.print.view" },
  { path: "/waybills", label: "电子面单", icon: Tickets, permission: "supplier.waybill.view" },
  { path: "/settings", label: "履约配置", icon: Tools, permission: "supplier.config.view" },
  { path: "/profile", label: "供应商资料", icon: Setting, permission: "supplier.profile.view" },
  { path: "/administrators", label: "子账号管理", icon: User, permission: "supplier.admin.view" },
];
const navigation = computed(() =>
  navigationCatalog.filter((item) => previewMode || item.permission === '' || auth.can(item.permission)),
);

async function navigate(path: string) {
  mobileOpen.value = false;
  await router.push(path);
}

async function signOut() {
  mobileOpen.value = false;
  const serverRevoked = await auth.signOut();
  if (auth.token || localStorage.getItem('supplier-token')) return;
  await router.push("/login");
  if (!serverRevoked) {
    ElMessage.warning("本机已退出，但服务器会话撤销未确认；旧会话可能持续到过期，请联系管理员禁用账号或重置密码");
  }
}
</script>

<template>
  <div class="app-shell">
    <aside class="sidebar" aria-label="供应商后台导航">
      <div class="brand">CinaShop <span>供应商中心</span></div>
      <nav class="main-nav">
        <button
          v-for="item in navigation"
          :key="item.path"
          type="button"
          class="nav-item"
          :class="{ active: route.path === item.path }"
          @click="navigate(item.path)"
        >
          <el-icon><component :is="item.icon" /></el-icon>
          <span>{{ item.label }}</span>
        </button>
      </nav>
      <button type="button" class="sidebar-logout" @click="signOut">
        <el-icon><SwitchButton /></el-icon>
        <span>退出登录</span>
      </button>
    </aside>

    <div class="workspace">
      <header class="topbar">
        <button
          type="button"
          class="mobile-menu-button"
          aria-label="打开导航"
          @click="mobileOpen = true"
        >
          <el-icon><Menu /></el-icon>
        </button>
        <div class="mobile-brand">CinaShop <span>供应商中心</span></div>
        <div class="supplier-name">{{ supplierName }}</div>
        <ShopPreferences compact />
        <button type="button" class="topbar-logout" @click="signOut">退出登录</button>
      </header>
      <main class="page-content">
        <RouterView />
      </main>
    </div>

    <Transition name="fade">
      <button
        v-if="mobileOpen"
        type="button"
        class="drawer-backdrop"
        aria-label="关闭导航"
        @click="mobileOpen = false"
      />
    </Transition>
    <Transition name="slide">
      <aside v-if="mobileOpen" class="mobile-drawer" aria-label="移动端导航">
        <div class="drawer-title">CinaShop 供应商中心</div>
        <nav>
          <button
            v-for="item in navigation"
            :key="item.path"
            type="button"
            class="drawer-item"
            :class="{ active: route.path === item.path }"
            @click="navigate(item.path)"
          >
            <el-icon><component :is="item.icon" /></el-icon>
            <span>{{ item.label }}</span>
          </button>
        </nav>
        <button type="button" class="drawer-item danger" @click="signOut">
          <el-icon><SwitchButton /></el-icon>
          <span>退出登录</span>
        </button>
      </aside>
    </Transition>
  </div>
</template>
