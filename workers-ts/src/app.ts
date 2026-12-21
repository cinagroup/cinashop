/**
 * Hono 应用装配
 *
 * 中间件顺序:
 *   1. cors
 *   2. container (DI 注入, 必须在 auth 之前, 因为 auth 要用 container.userDao)
 *   3. 业务路由 (/api/*)
 *   4. onError (兜底)
 *
 * 对应 PHP 的中间件栈: AllowOrigin → InstallMiddleware → StationOpen → AuthToken
 * (InstallMiddleware / StationOpen M1 暂不实现, M2 补)
 */
import { Hono } from "hono";
import { corsMiddleware } from "@/middleware/cors";
import { containerMiddleware } from "@/middleware/container";
import { observabilityMiddleware } from "@/middleware/observability";
import { errorHandler } from "@/middleware/error";
import { securityHeadersMiddleware } from "@/middleware/security-headers";
import { responseCacheMiddleware } from "@/middleware/response-cache";
import { apiRoutes } from "@/routes";
import { adminWorkReadRoutes } from './routes/admin-work-reads';
import { adminapiRoutes } from "@/routes/adminapi";
import { adminFulfillmentAssignmentRoutes } from '@/routes/admin-fulfillment-assignments';
import { managerAssignedFulfillmentRoutes } from '@/routes/manager-assigned-fulfillment';
import { adminRefundOperationRoutes } from "@/routes/admin-refund-operations";
import { adminRechargeRefundRoutes } from '@/routes/admin-recharge-refunds';
import { adminRefundCreationRoutes } from "@/routes/admin-refund-creation";
import { supplierapiRoutes } from "@/routes/supplierapi";
import { outapiRoutes } from "@/routes/outapi";
import { erpapiRoutes } from '@/routes/erpapi';
import { kefuapiRoutes } from "@/routes/kefuapi";
import type { AppVariables, Env } from "@/env";

export function createApp() {
  const app = new Hono<{
    Bindings: Env;
    Variables: AppVariables;
  }>();

  // Default to no HTTP storage, including early CORS/DI/auth/error responses.
  // Explicit successful public-resource cache policies remain opt-in.
  app.use("*", responseCacheMiddleware);

  // 1. Critical-flow latency and failures, including container/auth failures.
  app.use("*", observabilityMiddleware);

  // Fixed Worker response policy; not editable through legacy system_config.
  app.use("*", securityHeadersMiddleware);

  // 2. CORS
  app.use("*", corsMiddleware);

  // 3. DI 容器 (每请求注入)
  app.use("*", containerMiddleware);

  // 4. 健康检查 (无 auth, 无 DB)
  app.get("/health", (c) => c.json({ ok: true, ts: Date.now() }));

  // 5. 业务路由
  // Register before legacy catch-alls. Each operation route retains its own
  // auth/permission boundary; no public path exposes the SQL receipt service.
  app.route('/api/admin/refund/operations', adminRefundOperationRoutes);
  app.route('/adminapi/refund/operations', adminRefundOperationRoutes);
  app.route('/api/admin/finance/recharge-refunds', adminRechargeRefundRoutes);
  app.route('/adminapi/finance/recharge-refunds', adminRechargeRefundRoutes);
  app.route('/api/admin/refund/creation', adminRefundCreationRoutes);
  app.route('/adminapi/refund/creation', adminRefundCreationRoutes);
  app.route('/api/admin/order/fulfillment_assignment', adminFulfillmentAssignmentRoutes);
  app.route('/adminapi/order/fulfillment_assignment', adminFulfillmentAssignmentRoutes);
  app.route('/api/store/manager/assigned-order', managerAssignedFulfillmentRoutes);
  app.route("/api", apiRoutes);

  // 6. Admin 前端兼容路由 (/adminapi/*)
  // Resolve the scoped welcome list before the legacy /work/welcome/:id entry.
  app.route('/adminapi', adminWorkReadRoutes);
  app.route("/adminapi", adminapiRoutes);

  // 7. Supplier 独立后台兼容路由 (/supplierapi/*)
  app.route("/supplierapi", supplierapiRoutes);

  // 8. PHP-compatible third-party API routes use a separate token/ACL domain.
  app.route("/outapi", outapiRoutes);
  app.route('/erpapi', erpapiRoutes);

  // 9. Dedicated customer-service token and data scope (/kefuapi/*).
  app.route("/kefuapi", kefuapiRoutes);

  // 10. 404 (对应 PHP Route::miss)
  app.notFound((c) => c.json({ status: 404, msg: "not found", data: null }));

  // 11. 错误兜底
  app.onError(errorHandler);

  return app;
}
