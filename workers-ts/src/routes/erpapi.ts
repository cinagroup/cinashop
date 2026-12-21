import { Hono } from 'hono';
import type { AppVariables, Env } from '@/env';
import { adminRuntimeAuthMiddleware } from '@/middleware/admin-runtime-auth';
import * as ErpController from '@/controllers/erp/ErpController';

export const erpapiRoutes = new Hono<{ Bindings: Env; Variables: AppVariables }>();
erpapiRoutes.use('*', async (c, next) => {
  c.header('Cache-Control', 'private, no-store');
  c.header('Pragma', 'no-cache');
  c.header('Referrer-Policy', 'no-referrer');
  // The application-wide PHP fallback returns HTTP 200 for an unknown
  // address. A sender could interpret it as a successful acknowledgement.
  // CORS preflight is handled by the application before this middleware.
  const allowed = methods.get(new URL(c.req.url).pathname);
  if (!allowed) return c.json({ status: 404, msg: 'ERP 接口不存在', data: null }, 404);
  if (c.req.method !== allowed) {
    c.header('Allow', allowed);
    return c.json({ status: 405, msg: 'ERP 方法不支持', data: null }, 405);
  }
  await next();
});
const admin = adminRuntimeAuthMiddleware();
// Exact PHP route/erp.php paths. OAuth/callback authority is established by
// the independent connection services; management uses a genuine Admin JWT.
erpapiRoutes.get('/auth', admin, ErpController.erpAuth);
erpapiRoutes.get('/auth/call_back', ErpController.erpAuthCallback);
erpapiRoutes.get('/auth/access_token', admin, ErpController.erpAccessToken);
erpapiRoutes.get('/product/syncProduct', admin, ErpController.erpProductSync);
erpapiRoutes.post('/stock/callback', ErpController.erpStockCallback);
erpapiRoutes.post('/order/deliver_callback', ErpController.erpDeliverCallback);
erpapiRoutes.post('/order/cancel_callback', ErpController.erpCancelCallback);
erpapiRoutes.post('/refund/receive_callback', ErpController.erpRefundReceiveCallback);

// Each PHP address has one verb. Derive it from the actual registrations,
// including the multiple handlers used by authenticated routes.
const methods = new Map(erpapiRoutes.routes.filter(row => row.method !== 'ALL')
  .map(row => ['/erpapi' + row.path, row.method] as const));
