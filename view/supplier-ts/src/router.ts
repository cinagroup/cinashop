import { createRouter, createWebHistory, type RouteRecordRaw } from "vue-router";
import { useAuthStore } from "@/stores/auth";
import { previewMode } from "@/api/supplier";
import Login from "@/pages/Login.vue";
import AppShell from "@/components/AppShell.vue";

const protectedDestinations = [
  { path: "/dashboard", permission: "supplier.dashboard.view" },
  { path: "/products", permission: "supplier.product.view" },
  { path: "/product-specifications", permission: "supplier.product.view" },
  { path: "/product-reviews", permission: "supplier.product.view" },
  { path: '/product-labels', permission: 'supplier.product.view' },
  { path: "/shipping-templates", permission: "supplier.shipping.view" },
  { path: "/orders", permission: "supplier.order.view" },
  { path: "/refunds", permission: "supplier.refund.view" },
  { path: "/finance", permission: "supplier.finance.view" },
  { path: '/finance/bills', permission: 'supplier.finance.view' },
  { path: '/finance/flows', permission: 'supplier.finance.view' },
  { path: '/finance/extracts', permission: 'supplier.finance.view' },
  { path: '/finance/accounts', permission: 'supplier.finance.view' },
  { path: "/printers", permission: "supplier.print.view" },
  { path: "/waybills", permission: "supplier.waybill.view" },
  { path: "/settings", permission: "supplier.config.view" },
  { path: "/profile", permission: "supplier.profile.view" },
  { path: "/administrators", permission: "supplier.admin.view" },
] as const;

// Reviewed static legacy browser entries only. A legacy path does not confer
// permission, supply resource IDs, or carry modern query/fragment selectors.
const legacyBrowserEntries = [
  ["/supplier/login", "/login"],
  ["/supplier/home/index", "/dashboard"],
  ["/supplier/order/list", "/orders"],
  ["/supplier/order/refund", "/refunds"],
  ["/supplier/capital/index", "/finance"],
  ["/supplier/finance/set", "/finance/accounts"],
  ["/supplier/product/index", "/products"],
  ["/supplier/product/product_attr", "/product-specifications"],
  ["/supplier/product/product_reply", "/product-reviews"],
  ["/supplier/product/shipping_template", "/shipping-templates"],
  ["/supplier/setting/merchant", "/profile"],
  ["/supplier/setting/managers", "/administrators"],
  ["/supplier/setting/document", "/printers"],
] as const;

// Initial createWebHistory may replace the browser URL with just
// pathname+search+hash; an otherwise bare '?' or '#' is then lost before
// routing. Capture only exact allowlisted legacy paths, once before history.
function browserBareDelimiterPath() {
  if (typeof window === "undefined" || !window.location) return undefined;
  const { pathname, search, hash, href } = window.location;
  return !search && !hash && typeof href === "string" && /[?#]$/.test(href)
    && legacyBrowserEntries.some(([legacy]) => legacy === pathname) ? pathname : undefined;
}
let initialBareDelimiterPath = browserBareDelimiterPath();

const legacyBrowserRoutes: RouteRecordRaw[] = legacyBrowserEntries.map(([legacy, path]) => ({
  path: legacy,
  strict: true,
  sensitive: true,
  redirect: (to) => {
    // fullPath distinguishes bare delimiters on programmatic navigation.
    // The pre-history snapshot and live browser URL cover cold/history entry.
    if (to.path !== legacy || to.fullPath !== legacy || Object.keys(to.query).length || to.hash
      || initialBareDelimiterPath === legacy || browserBareDelimiterPath() === legacy) {
      return { path: "/404", query: {}, hash: "" };
    }
    return { path, query: {}, hash: "" };
  },
}));

// Classify only the first segment of unmatched paths for rejection. Never
// decode/rewrite a malformed legacy entry into an allowed canonical route.
function isLegacySupplierNamespace(path: string) {
  const firstSegment = path.split("/").find(Boolean) ?? "";
  const decoded = firstSegment.replace(/%(?:25)*([0-9a-f]{2})/gi,
    (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
  return /^[\\/]*supplier(?:[\\/%]|$)/i.test(decoded);
}

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: "/login", component: Login, meta: { public: true } },
    ...legacyBrowserRoutes,
    { path: "/orders/picking-sheet", component: () => import("@/pages/PickingSheets.vue"), meta: { permission: "supplier.order.view" } },
    {
      path: "/",
      component: AppShell,
      children: [
        { path: "", redirect: "/dashboard" },
        { path: "dashboard", component: () => import("@/pages/Dashboard.vue"), meta: { permission: "supplier.dashboard.view" } },
        { path: "products", component: () => import("@/pages/Products.vue"), meta: { permission: "supplier.product.view" } },
        { path: 'products/recycle', component: () => import('@/pages/ProductRecycle.vue'), meta: { permission: 'supplier.product.view' } },
        { path: 'products/copy-result', component: () => import('@/pages/ProductForm.vue') },
        { path: "product-specifications", component: () => import("@/pages/ProductSpecifications.vue"), meta: { permission: "supplier.product.view" } },
        { path: "product-reviews", component: () => import("@/pages/ProductReviews.vue"), meta: { permission: "supplier.product.view" } },
        { path: 'product-labels', component: () => import('@/pages/ProductLabels.vue'), meta: { permission: 'supplier.product.view' } },
        { path: "products/new", component: () => import("@/pages/ProductForm.vue"), meta: { permission: "supplier.product.manage" } },
        { path: "products/:id/edit", component: () => import("@/pages/ProductForm.vue"), meta: { permission: "supplier.product.manage" } },
        { path: 'products/:id/view', component: () => import('@/pages/ProductDetail.vue'), meta: { permission: 'supplier.product.view' } },
        { path: "products/virtual-alerts", component: () => import("@/pages/VirtualInventoryAlerts.vue"), meta: { permission: "supplier.product.view" } },
        { path: "products/:id/virtual-inventory", component: () => import("@/pages/VirtualInventory.vue"), meta: { permission: "supplier.product.manage" } },
        { path: "shipping-templates", component: () => import("@/pages/ShippingTemplates.vue"), meta: { permission: "supplier.shipping.view" } },
        { path: "orders", component: () => import("@/pages/Orders.vue"), meta: { permission: "supplier.order.view" } },
        { path: 'orders/edit-result', component: () => import('@/pages/OrderEdit.vue') },
        { path: 'orders/:id/edit', component: () => import('@/pages/OrderEdit.vue'), meta: { permission: 'supplier.order.manage' } },
        { path: 'orders/cash-result', component: () => import('@/pages/CashOperation.vue') },
        { path: 'orders/:id/offline', component: () => import('@/pages/CashOperation.vue'), meta: { permission: 'supplier.order.manage' } },
        { path: 'orders/refund-result', component: () => import('@/pages/ProactiveRefund.vue') },
        { path: 'orders/:id/refund', component: () => import('@/pages/ProactiveRefund.vue'), meta: { permission: 'supplier.order.manage' } },
        { path: "refunds", component: () => import("@/pages/Refunds.vue"), meta: { permission: "supplier.refund.view" } },
        { path: 'refunds/cash-result', component: () => import('@/pages/CashOperation.vue') },
        { path: 'refunds/:id/cash', component: () => import('@/pages/CashOperation.vue'), meta: { permission: 'supplier.refund.manage' } },
        { path: "finance", component: () => import("@/pages/Finance.vue"), meta: { permission: "supplier.finance.view" } },
        { path: 'finance/bills', component: () => import('@/pages/FinanceBills.vue'), meta: { permission: 'supplier.finance.view' } },
        { path: 'finance/flows', component: () => import('@/pages/FinanceFlows.vue'), meta: { permission: 'supplier.finance.view' } },
        { path: 'finance/extracts', component: () => import('@/pages/FinanceExtracts.vue'), meta: { permission: 'supplier.finance.view' } },
        { path: 'finance/accounts', component: () => import('@/pages/FinanceAccounts.vue'), meta: { permission: 'supplier.finance.view' } },
        { path: 'finance/apply', component: () => import('@/pages/FinanceApply.vue'), meta: { permission: 'supplier.finance.manage' } },
        { path: 'finance/application-result', component: () => import('@/pages/FinanceApply.vue') },
        { path: "printers", component: () => import("@/pages/Printers.vue"), meta: { permission: "supplier.print.view" } },
        { path: "waybills", component: () => import("@/pages/Waybills.vue"), meta: { permission: "supplier.waybill.view" } },
        { path: "settings", component: () => import("@/pages/Settings.vue"), meta: { permission: "supplier.config.view" } },
        { path: "profile", component: () => import("@/pages/Profile.vue"), meta: { permission: "supplier.profile.view" } },
        { path: "administrators", component: () => import("@/pages/Administrators.vue"), meta: { permission: "supplier.admin.view" } },
      ],
    },
    { path: "/404", component: () => import("@/pages/NotFound.vue"), meta: { public: true, notFound: true } },
    { path: "/:pathMatch(.*)*", redirect: (to) => isLegacySupplierNamespace(to.path)
      ? { path: "/404", query: {}, hash: "" } : "/dashboard" },
  ],
});

router.beforeEach((to) => {
  // Redirect resolution precedes the guard. Never carry the first location
  // into a later clean navigation, irrespective of first-route permissions.
  initialBareDelimiterPath = undefined;
  if (to.meta.public || previewMode) return true;
  const auth = useAuthStore();
  if (!auth.token) return { path: "/login", query: { redirect: to.fullPath } };
  const permission = typeof to.meta.permission === "string" ? to.meta.permission : "";
  if (permission && !auth.can(permission)) {
    const fallback = protectedDestinations.find((item) => auth.can(item.permission));
    return fallback?.path ?? "/login";
  }
  return true;
});

export default router;
