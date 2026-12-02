import type { SeckillVisitRecoveryMessage } from './services/activity/SeckillVisitEventService';
import type { SeckillVisitMessage } from './services/activity/SeckillVisitEventService';
import type { PurchasedProductLabelMessage, PurchasedProductLabelDispatch } from './services/order/PurchasedProductLabelQueue';
import type {RechargeRefundNoticeMessage,RechargeRefundNoticeDispatch}from '@/services/payment/RechargeRefundNoticeQueue';
import type {UserLabelSyncMessage} from './services/admin/AdminUserLabelSyncQueue';
import type { RechargeRefundRecoveryDispatchMessage,RechargeRefundRecoveryMessage } from './services/payment/RechargeRefundRecoveryQueue';
import type { CashierRuntimeConditionalBinding } from './migrations/cashierRuntimeConditionalBinding';
import type { RoutinePaymentRuntimeTarget } from './migrations/routinePaymentRuntime';
import type { RuntimeGiftPeerDeclarations } from './migrations/customerRuntimeGiftPeers';
/**
 * Workers 环境绑定类型
 *
 * 对应 wrangler.toml 中的 binding, 运行时由 Cloudflare 注入。
 * 这是整个应用唯一的"外部依赖入口", 所有 service 通过此类型访问基础设施。
 */
export interface Env extends Omit<WorkerBindings, "ALLOWED_ORIGINS" | "PC_AUTH_ALLOWED_ORIGINS" | "AUTH_ALLOWED_ORIGINS" | "KEFU_AUTH_ALLOWED_ORIGINS" | "OFFLINE_PC_RETURN_ORIGIN" | "OFFLINE_H5_RETURN_ORIGIN" | "PUBLIC_H5_ORIGIN"> {
  /** Independently commissioned manager application LOGIN. Selected only
   * after complete UserJWT authentication; ordinary customer keeps HYPERDRIVE. */
  HYPERDRIVE_MANAGER?: WorkerBindings["HYPERDRIVE"];
  /** Fixed Customer financial LOGIN; selected only after complete UserJWT
   * authentication for /mobile/work/financial. Never shares App/Admin/Manager. */
  HYPERDRIVE_CUSTOMER_FINANCIAL?: WorkerBindings["HYPERDRIVE"];
  /** Separately commissioned second-card Cashier LOGIN. Selected only after
   * complete App UserJWT authentication for the exact second-card HTTP domain. */
  HYPERDRIVE_CUSTOMER_CASHIER?: WorkerBindings["HYPERDRIVE"];
  /** Trusted maintenance receipt for that exact database and LOGIN. Never
   * derive these names/OIDs from request data, a DSN username or role grants. */
  CUSTOMER_CASHIER_RUNTIME_IDENTITY?: CashierRuntimeConditionalBinding;
  /** Same trusted full target returned by formal Cashier commissioning. Only
   * the dedicated read-only capability entry requires this additional receipt. */
  CUSTOMER_CASHIER_RUNTIME_TARGET?: RoutinePaymentRuntimeTarget;
  /** Trusted explicit full declaration returned by assignment commissioning.
   * Never accept this authority from HTTP, discover it from ACLs or borrow an
   * App/Manager connection. Missing configuration keeps the Admin author shut. */
  ADMIN_FULFILLMENT_ASSIGNMENT_RUNTIME?: RuntimeGiftPeerDeclarations;
  /** Trusted complete maintenance declaration for the independent purchased-label task. Never request JSON. */
  PURCHASED_PRODUCT_LABEL_RUNTIME?: RuntimeGiftPeerDeclarations;
  /** Exact trusted assignment plus success-receipt successor. The dedicated
   * Manager path never infers this authority from HTTP, ACLs or an App binding. */
  MANAGER_FULFILLMENT_ASSIGNMENT_RUNTIME?: RuntimeGiftPeerDeclarations;
  // ─── 密钥 (wrangler secret) ───────────────────────────
  /** JWT 签名密钥, 对应 PHP 的 app.app_key (默认 'crmeb_app_key') */
  APP_KEY: string;
  /** Upstash Redis REST URL */
  UPSTASH_REDIS_URL: string;
  /** Upstash Redis REST Token */
  UPSTASH_REDIS_TOKEN: string;
  /** PHP Redis cache prefix and pre-CRMEB tag prefix; both default empty. */
  REDIS_PREFIX?: string;
  CACHE_TAG_PREFIX?: string;
  /** 微信商户私钥 PEM (M6: Workers 不能读文件, 从环境变量读) */
  WECHAT_MCH_PRIVATE_KEY: string;
  /** 微信支付 APIv3 32 字节密钥；只允许通过 Worker secret 注入。 */
  WECHAT_API_V3_KEY?: string;
  /** 旧配置别名；内容也必须是 SPKI 公钥 PEM，不再允许跳过验签。 */
  WECHAT_PLATFORM_CERT?: string;
  /** 微信支付平台 SPKI 公钥 PEM；支付/退款成功响应与回调均强制验签。 */
  WECHAT_PLATFORM_PUBLIC_KEY?: string;
  /** 与平台公钥对应的 PUB_KEY_ID_*；配置后同时校验 Wechatpay-Serial。 */
  WECHAT_PLATFORM_PUBLIC_KEY_ID?: string;
  /** Closed, versioned historical Routine merchant bundles, provisioned as a
   * secret JSON registry. References require separate maintenance approval;
   * neither this registry nor current config authorizes an old account. */
  ROUTINE_PAYMENT_ACCOUNT_CREDENTIALS?: string;
  /** Explicit archived Mini AppSecret registry for approved original-account shipping only. */
  ROUTINE_SHIPPING_ACCOUNT_CREDENTIALS?: string;
  /** Archived Mini AppSecrets for separately approved subscription_send use.
   * Shipping/payment approvals and current configuration grant no such use. */
  ROUTINE_SUBSCRIPTION_ACCOUNT_CREDENTIALS?: string;
  /** Fixed HTTPS origin for individually pinned historical Routine refunds. */
  ROUTINE_REFUND_NOTIFY_ORIGIN?: string;
  /** 微信退款结果通知地址；必须是无查询参数的外网 HTTPS URL。 */
  WECHAT_REFUND_NOTIFY_URL?: string;
  /** 支付宝 AppID (M23: 支付宝 H5 支付, 可选) */
  ALIPAY_APP_ID?: string;
  /** 支付宝应用 PKCS#8 私钥 PEM (RSA2 签名) */
  ALIPAY_PRIVATE_KEY?: string;
  /** 支付宝 SPKI 公钥 PEM (异步回调验签) */
  ALIPAY_PUBLIC_KEY?: string;
  /** 可选: 支付宝卖家 ID, 回调时二次校验 */
  ALIPAY_SELLER_ID?: string;
  /** 支付宝异步回调地址 (非密钥) */
  ALIPAY_NOTIFY_URL?: string;
  /** 支付宝 H5 返回地址 (非密钥) */
  ALIPAY_RETURN_URL?: string;
  /** Operator-approved storefront origins for independent type=3 return bridges. */
  OFFLINE_PC_RETURN_ORIGIN?: string;
  OFFLINE_H5_RETURN_ORIGIN?: string;
  /** Canonical public H5 origin for storefront sharing; independent of API/PC hosts. */
  PUBLIC_H5_ORIGIN?: string;
  /** Independently commissioned legacy site_url for temporary seckill scans.
   * Set only after the ticket and scan-delivery schemas and roles are ready. */
  SECKILL_QR_CALLBACK_SITE_ORIGIN?: string;
  /** Explicit HTTPS image origins for imported public WeChat follow-code media. */
  WECHAT_FOLLOW_IMAGE_ORIGINS?: string;
  /** 阿里云物流市场 AppCode；优先于旧 system_config 中的同名配置。 */
  ALIYUN_EXPRESS_APP_CODE?: string;
  /** Aliyun SMS RPC credentials; secrets must only be injected as Worker secrets. */
  ALIYUN_SMS_ACCESS_KEY_ID?: string;
  ALIYUN_SMS_ACCESS_KEY_SECRET?: string;
  /** SMS signature and verification template identifiers are deployment settings. */
  ALIYUN_SMS_SIGN_NAME?: string;
  ALIYUN_SMS_VERIFICATION_TEMPLATE_CODE?: string;
  ALIYUN_SMS_REGION_ID?: string;
  /** Cloudflare Turnstile server secret; inject only with `wrangler secret put`. */
  TURNSTILE_SECRET_KEY?: string;
  /** CRMEB 一号通电子面单凭据；只允许通过 Worker Secret 注入。 */
  CRMEB_ONEPASS_ACCESS_KEY?: string;
  CRMEB_ONEPASS_SECRET_KEY?: string;
  /** Kuaidi100 callback salt passed on every direct merchant-shipment order. */
  KUAIDI100_CALLBACK_SALT?: string;
  /** Unguessable Dada callback URL token; required because Dada's checksum is unkeyed. */
  DADA_CALLBACK_TOKEN?: string;
  /** Exact Dada callback client_id assigned to this production integration. */
  DADA_CLIENT_ID?: string;
  /** Dada active-query credentials; inject as Worker secrets, never Queue payloads. */
  DADA_APP_KEY?: string;
  DADA_APP_SECRET?: string;
  DADA_SOURCE_ID?: string;
  /** Independent 32-byte base64url key for SQL city-delivery credentials and immutable intents. */
  CITY_DELIVERY_CONFIG_KEY?: string;
  /** Independent 32-byte base64url key for ERP OAuth credentials sealed in SQL. */
  ERP_CONFIG_KEY?: string;
  /** Reviewed fixed HTTPS origin for ERP OAuth and capability callback URLs. */
  ERP_CALLBACK_ORIGIN?: string;
  /** Explicit HTTPS public callback origin, validated before admission. */
  CUSTOMER_CITY_CALLBACK_ORIGIN?: string;
  /** Requires reviewed evidence that this commissioned UU V3 integration
   * returns originId; absence keeps UU create unavailable. */
  CUSTOMER_CITY_UU_ORIGIN_BINDING_CONTRACT?: 'uu-v3-originId-return-v1';
  /** Independent unguessable UU callback URL token; callback sign rules are not public. */
  UU_CALLBACK_TOKEN?: string;
  /** UU V3 production credentials; inject as Worker secrets, never Queue payloads. */
  UU_APP_ID?: string;
  UU_APP_KEY?: string;
  UU_OPEN_ID?: string;
  /** Must be verified in UU sandbox because current official prose/examples conflict. */
  UU_API_TIMESTAMP_UNIT?: "seconds" | "milliseconds";
  /** Public Turnstile widget site key. */
  TURNSTILE_SITE_KEY?: string;
  /** Comma-separated hostnames accepted from Siteverify (no schemes or paths). */
  TURNSTILE_EXPECTED_HOSTNAMES?: string;
  /** Comma-separated Sign in with Apple client IDs (Service ID / bundle ID audiences). */
  APPLE_SIGN_IN_CLIENT_IDS?: string;
  /** Browser origins allowed to read CORS responses. Exact origins, comma-separated. */
  ALLOWED_ORIGINS?: string;
  /** Legacy PC-only fallback for QR/OAuth bootstrap; prefer PC_AUTH_ALLOWED_ORIGINS. */
  AUTH_ALLOWED_ORIGINS?: string;
  /** Exact browser origins allowed to bootstrap PC-user QR/OAuth login. */
  PC_AUTH_ALLOWED_ORIGINS?: string;
  /** Exact browser origins allowed to bootstrap Kefu QR/OAuth login. No PC fallback. */
  KEFU_AUTH_ALLOWED_ORIGINS?: string;
  /** Explicit canonical Kefu app origin for role-gated storefront entries.
   * Must also be present in both Kefu auth and global CORS allowlists. */
  PUBLIC_KEFU_ORIGIN?: string;
  /** WeChat Open Platform AppSecret. Never store this in system_config. */
  WECHAT_OPEN_APP_SECRET?: string;
  /** Enterprise-level JS-SDK credential. Inject only with `wrangler secret put`. */
  WECHAT_WORK_CORP_SECRET?: string;
  /** Self-built application JS-SDK credential. Inject only with `wrangler secret put`. */
  WECHAT_WORK_AGENT_SECRET?: string;
  /** Withdrawal group robot webhook. Inject as a Worker Secret; never read system_notification.url. */
  WECHAT_WITHDRAWAL_ROBOT_WEBHOOK?: string;
  /** Default off. Arm only after the independently installed delivery CHECK is verified. */
  WITHDRAWAL_WECOM_ROBOT_ENABLED?: string;
  /** Least-privilege Enterprise WeChat directory credential for member/department reads. */
  WECHAT_WORK_DIRECTORY_SECRET?: string;
  /** Set to `verified` only after a real full-directory visibility acceptance test. */
  WECHAT_WORK_DIRECTORY_FULL_VISIBILITY?: string;
  /** Set to `verified` only after migration, reconciliation, and rollback acceptance gates pass. */
  WECHAT_WORK_MEMBER_CURRENT_AUTHORITY?: string;
  /** Set to `verified` only after the department current tree and replay gates pass. */
  WECHAT_WORK_DEPARTMENT_CURRENT_AUTHORITY?: string;
  /** Least-privilege Enterprise WeChat customer-contact credential for client/group/tag reads. */
  WECHAT_WORK_EXTERNAL_CONTACT_SECRET?: string;
  /** Set to `verified` only after a full external-contact visibility acceptance test. */
  WECHAT_WORK_EXTERNAL_CONTACT_FULL_VISIBILITY?: string;
  /** Set to `verified` only after client/follow current projection cutover gates pass. */
  WECHAT_WORK_CLIENT_CURRENT_AUTHORITY?: string;
  /** Set to `verified` only after group/member current projection cutover gates pass. */
  WECHAT_WORK_GROUP_CHAT_CURRENT_AUTHORITY?: string;
  /** Set to `verified` only after external-tag catalog reconciliation and replay gates pass. */
  WECHAT_WORK_TAG_CURRENT_AUTHORITY?: string;
  /** Final C8 gate for welcome, automatic-tag and commerce-identity actions. */
  WECHAT_WORK_CONTACT_ACTION_AUTHORITY?: string;
  /** Enterprise WeChat callback token. Never store it in system_config. */
  WECHAT_WORK_CALLBACK_TOKEN?: string;
  /** Enterprise WeChat 43-character callback EncodingAESKey. */
  WECHAT_WORK_CALLBACK_AES_KEY?: string;
  /** Official callback deployment authority. Any nonempty token/AES binding
   * takes priority; database fallback is official-only and explicitly enabled. */
  WECHAT_OFFICIAL_CALLBACK_TOKEN?: string;
  /** Official-account 43-character deployment EncodingAESKey. Partial or
   * invalid deployment bindings never fall back to database credentials. */
  WECHAT_OFFICIAL_CALLBACK_AES_KEY?: string;
  /** Mini Program callback token; intentionally separate from the official account. */
  WECHAT_MINI_CALLBACK_TOKEN?: string;
  /** Mini Program 43-character callback EncodingAESKey. */
  WECHAT_MINI_CALLBACK_AES_KEY?: string;
  /** Exact HTTPS origins whose page URLs may be signed for Enterprise WeChat JS-SDK. */
  WORK_WECHAT_ALLOWED_ORIGINS?: string;
  /** 开发运维接口专用 token; 通过 wrangler secret put 设置 */
  OPERATIONS_TOKEN?: string;
  /** 首次迁移时创建管理员所用账号；默认 admin，仅在账号不存在时创建 */
  INITIAL_ADMIN_ACCOUNT?: string;
  /** 首次迁移管理员密码；必须至少 12 位，只从 Worker secret 读取 */
  INITIAL_ADMIN_PASSWORD?: string;
  /** Worker 自身可访问的 API 根地址，例如 https://api.example.com */
  /** 仅在本地或显式调试环境启用运维路由 */
  DEBUG?: string;

  // ─── Queues ───────────────────────────────────────────
  /** 订单领域队列；支付 outbox 消息有可重试消费者，历史消息仍只兼容告警。 */
  /** Enable after commissioning the visit event table and recovery reader. */
  SECKILL_VISIT_RECOVERY_ENABLED?: string;
  ORDER_QUEUE: Queue<OrderMessage>;

}

export interface OrderPaidOutboxMessage {
  action: "processOrderPaidOutbox";
  outboxId: number;
  eventKey: string;
}

/** Durable presale delivery; no order snapshots or secrets in Queue messages. */
export interface PresaleDeliveryOutboxMessage {
  action: "processPresaleDeliveryOutbox";
  outboxId: number;
  eventKey: string;
}

/** Delivery/refund notices share the durable order outbox but have a distinct consumer contract. */
export interface OrderNotificationOutboxMessage {
  action: "processOrderNotificationOutbox";
  outboxId: number;
  eventKey: string;
}

/** One durable provider side effect; target and payload never leave PostgreSQL. */
export interface OrderNotificationDeliveryMessage {
  action: "processOrderNotificationDelivery";
  deliveryId: number;
  eventKey: string;
  channel: "sms" | "wechat_official" | "wechat_routine" | "wechat_shipping" | "wecom_robot";
}

/** One durable receipt-printer side effect; content and credentials stay in PostgreSQL. */
export interface OrderPrintJobMessage {
  action: "processOrderPrintJob";
  printJobId: number;
  eventKey: string;
}

/** One durable electronic-waybill allocation; all PII and provider fields stay in PostgreSQL. */
export interface OrderWaybillJobMessage {
  action: "processOrderWaybillJob";
  waybillJobId: number;
  eventKey: string;
}

export type ScheduledMaintenanceJob =
  | "payment_outbox_dispatch"
  | "notification_delivery_dispatch"
  | "print_job_dispatch"
  | "waybill_job_dispatch"
  | "unpaid_order_cancel"
  | "pink_timeout"
  | "auto_receipt"
  | "auto_comment"
  | "live_sync_dispatch"
  | "live_room_sync"
  | "live_goods_sync"
  | "live_anchor_sync"
  | "refund_reconciliation"
  | "pink_cancellation_recovery"
  | "product_auto_shelf"
  | "reminder_unverified_remind"
  | "sign_remind_time";

/** Cron only writes root jobs; cursor and threshold make every page replayable. */
export interface ScheduledMaintenanceMessage {
  action: "runScheduledMaintenance";
  job: ScheduledMaintenanceJob;
  runId: string;
  scheduledAt: number;
  cursor: number;
  threshold: number | null;
  /** Source binding for live_room_sync/live_goods_sync/live_anchor_sync only.
   * Historical unbound live jobs are acknowledged without remote/local work. */
  routineStamp?: string;
}

/** Product scans use a timestamp/ID keyset, not an unbounded product-table scan. */
export interface ProductAutoShelfScanMessage {
  action: 'scanProductAutoShelf';
  job: 'product_auto_shelf';
  runId: string;
  scheduledAt: number;
  phase: 'on' | 'off';
  maximumId: number;
  cursorTime: number;
  cursorId: number;
}
export interface ProductAutoShelfMessage {
  action: 'processProductAutoShelf';
  job: 'product_auto_shelf';
  runId: string;
  scheduledAt: number;
  productId: number;
}

/** Candidate order work is separate from scanning and remains idempotent on redelivery. */
export interface ScheduledOrderMessage {
  action: "processScheduledOrder";
  job: "auto_receipt" | "auto_comment" | "unpaid_order_cancel";
  runId: string;
  scheduledAt: number;
  orderId: number;
  threshold: number;
}

/** One expired group is processed independently so refunds can be retried safely. */
export interface PinkTimeoutMessage {
  action: "processPinkTimeout";
  job: "pink_timeout";
  runId: string;
  scheduledAt: number;
  pinkId: number;
}

/** One unconsumed second-card row; customer data remains in PostgreSQL. */
export interface SecondCardReminderMessage {
  action: "processSecondCardReminder";
  job: "reminder_unverified_remind";
  runId: string;
  scheduledAt: number;
  cartInfoId: number;
  orderId: number;
  writeEnd: number;
  kind: "advent" | "expired";
}

/** One user/day reminder candidate; phone numbers and rendered content stay in PostgreSQL. */
export interface SignReminderMessage {
  action: "processSignReminder";
  job: "sign_remind_time";
  runId: string;
  scheduledAt: number;
  userId: number;
  /** Integer Asia/Shanghai calendar day, used in the durable idempotency key. */
  shanghaiDay: number;
}

/** 尚未迁移消费者的 PHP 历史消息，仅用于识别并显式告警。 */
export interface LegacyOrderMessage {
  action:
    | "compute" // OrderCreateAfterJob: 佣金/拆分价计算
    | "delCart" // 清购物车
    | "sendNotice" // 10 分钟未支付短信
    | "cancelOrder"; // 自动取消
  orderId: string;
  uid: number;
  payload?: unknown;
}

/** SMS verification is retryable and therefore delivered through Cloudflare Queues. */
export interface SmsVerificationMessage {
  action: "sendSmsVerification";
  recordId: number;
  uid: number;
  phone: string;
  code: string;
  expiresIn: number;
  purpose:
    | "supplier_application"
    | "user_promoter_application"
    | "user_division_application"
    | "user_register"
    | "user_login"
    | "user_password_reset"
    | "user_phone_binding"
    | "user_social_binding"
    | "user_phone_update";
  templateCode: string;
}

/** Admin phone verification has its own identity realm and absolute deadline. */
export interface AdminProfileSmsMessage {
  action: "sendAdminProfileSmsVerification";
  purpose: "admin_phone_update";
  recordId: number;
  adminId: number;
  credentialTag: string;
  sessionExpiresAt: number;
  expiresAt: number;
  phone: string;
  code: string;
  templateCode: string;
}

/** Idempotent R2 cleanup after attachment metadata has been removed. */
export interface AttachmentObjectCleanupMessage {
  action: "deleteAttachmentObjects";
  keys: string[];
}

/** Read terminal upload facts before deleting any temporary/final video key. */
export interface ProductVideoCleanupMessage {
  action: 'cleanupProductVideoUpload';
  uploadId: string;
}

/** Supplier cleanup resolves its immutable tenant/actor tuple from SQL. */
export interface SupplierVideoCleanupMessage {
  action: 'cleanupSupplierVideoUpload';
  uploadId: string;
}

/** Fixed-scope durable traversal; all cursors and leases stay in SQL. */
export interface ProductVideoGcMessage {
  action: 'dispatchProductVideoCleanup';
  scope: 'admin' | 'supplier';
}

/** Permanent official-account QR codes are provisioned outside HTTP requests. */
export interface OfficialAccountQrcodeMessage {
  action: "provisionOfficialAccountQrcode";
  thirdType: "reply" | "wechatqrcode";
  thirdId: number;
}

/** Decrypted callback data stays in PostgreSQL; Queue receives only opaque identifiers. */
export interface WorkCallbackOutboxMessage {
  action: "processWorkCallbackOutbox";
  outboxId: number;
  eventId: number;
  eventKey: string;
}

/** Cron emits a root message; PostgreSQL scanning happens only in Queue consumption. */
export interface WorkCallbackDispatchMessage {
  action: "dispatchWorkCallbackOutbox";
  scheduledAt: number;
}

/** One durable post-projection contact action; targets and payload remain in PostgreSQL. */
export interface WorkContactActionMessage {
  action: "processWorkContactAction";
  actionId: number;
  actionKey: string;
}

/** Cron root message for action delivery recovery and callback-payload redaction. */
export interface WorkContactActionDispatchMessage {
  action: "dispatchWorkContactActions";
  scheduledAt: number;
}

/** Provider-verified payment data stays in PostgreSQL; Queue receives only opaque identifiers. */
export interface PaymentCallbackMessage {
  action: "processPaymentCallback";
  eventId: number;
  replayKey: string;
}

/** Cron root message for recovering callback outbox dispatch after Queue failures. */
export interface PaymentCallbackDispatchMessage {
  action: "dispatchPaymentCallbackOutbox";
  scheduledAt: number;
}

/** Verified social callback data stays in PostgreSQL; Queue receives opaque keys only. */
export interface WechatCallbackOutboxMessage {
  action: "processWechatCallbackOutbox";
  outboxId: number;
  eventId: number;
  replayKey: string;
}

/** Cron root for recovering social callback outbox dispatch. */
export interface WechatCallbackDispatchMessage {
  action: "dispatchWechatCallbackOutbox";
  scheduledAt: number;
}

/** Verified Kuaidi100 data remains in PostgreSQL; Queue receives opaque keys only. */
export interface MerchantShipmentCallbackOutboxMessage {
  action: "processMerchantShipmentCallbackOutbox";
  outboxId: number;
  eventId: number;
  replayKey: string;
}

/** Cron root for recovering merchant-shipment callback outbox dispatch. */
export interface MerchantShipmentCallbackDispatchMessage {
  action: "dispatchMerchantShipmentCallbackOutbox";
  scheduledAt: number;
}

/** Verified same-city delivery data remains in PostgreSQL; Queue receives opaque keys only. */
export interface CityDeliveryCallbackOutboxMessage {
  action: "processCityDeliveryCallbackOutbox";
  outboxId: number;
  eventId: number;
  replayKey: string;
}

/** Cron root for callback outbox recovery and Dada active-query reconciliation. */
export interface CityDeliveryCallbackDispatchMessage {
  action: "dispatchCityDeliveryCallbacks";
  scheduledAt: number;
}

/** One active provider query; provider evidence and order data stay in PostgreSQL. */
export interface PaymentReconciliationMessage {
  action: "processPaymentReconciliation";
  caseId: number;
  replayKey: string;
}

/** Cron root message for recovering payment attempts that did not receive a callback. */
export interface PaymentReconciliationDispatchMessage {
  action: "dispatchPaymentReconciliation";
  scheduledAt: number;
  cursor: number;
}

export type OrderMessage =
  | SeckillVisitRecoveryMessage
  | SeckillVisitMessage
  | PurchasedProductLabelMessage
  | PurchasedProductLabelDispatch
  | RechargeRefundNoticeMessage
  | RechargeRefundNoticeDispatch
  | RechargeRefundRecoveryDispatchMessage
  | RechargeRefundRecoveryMessage
  | UserLabelSyncMessage
  | OrderPaidOutboxMessage
  | PresaleDeliveryOutboxMessage
  | OrderNotificationOutboxMessage
  | OrderNotificationDeliveryMessage
  | OrderPrintJobMessage
  | OrderWaybillJobMessage
  | ScheduledMaintenanceMessage
  | ScheduledOrderMessage
  | ProductAutoShelfScanMessage
  | ProductAutoShelfMessage
  | PinkTimeoutMessage
  | SecondCardReminderMessage
  | SignReminderMessage
  | SmsVerificationMessage
  | AdminProfileSmsMessage
  | AttachmentObjectCleanupMessage
  | ProductVideoCleanupMessage
  | SupplierVideoCleanupMessage
  | ProductVideoGcMessage
  | OfficialAccountQrcodeMessage
  | WorkCallbackOutboxMessage
  | WorkCallbackDispatchMessage
  | WorkContactActionMessage
  | WorkContactActionDispatchMessage
  | PaymentCallbackMessage
  | PaymentCallbackDispatchMessage
  | WechatCallbackOutboxMessage
  | WechatCallbackDispatchMessage
  | MerchantShipmentCallbackOutboxMessage
  | MerchantShipmentCallbackDispatchMessage
  | CityDeliveryCallbackOutboxMessage
  | CityDeliveryCallbackDispatchMessage
  | PaymentReconciliationMessage
  | PaymentReconciliationDispatchMessage
  | LegacyOrderMessage;

/**
 * 应用全局变量 (Hono c.var)
 * 由 auth 中间件注入, 业务代码通过 c.get('uid') 读取。
 *
 * 对应 PHP Request macro: $request->uid() / $request->user()
 */
export interface AppVariables {
  /** 当前登录用户 ID, 0 表示未登录; 对应 $request->uid() */
  uid: number;
  /** 当前登录用户对象; 对应 $request->user() */
  user?: AuthUser;
  /** 是否已登录; 对应 $request->isLogin() */
  isLogin: boolean;
  /** Verified token metadata forwarded to a per-principal chat DO without the raw token. */
  socketTokenKey?: string;
  socketTokenExp?: number;
  socketAuthId?: number;
  socketAuthVersion?: string;
  /** Worker-owned anonymous customer-service session; never contains the raw token. */
  visitorSession?: import("@/services/kefu/KefuVisitorSessionService").KefuVisitorIdentity;
  /** DI 容器 (container 中间件注入, 对应 PHP app()->make) */
  container: import("@/lib/di").Container;
  /** Original least-privileged request connection, retained for assisted checkout.
   * Only the authenticated Admin runtime boundary sets this server-side value. */
  applicationContainer?: import("@/lib/di").Container;
  /** Server-only, scoped by the dedicated authenticated Cashier capability
   * middleware. Never accepted from request parameters or ordinary App context. */
  cashierCapabilityContext?: import("@/services/customer-work/CustomerCashierCapabilities").CustomerCashierCapabilityContext;
  /** 当前登录管理员 ID (adminAuthMiddleware 注入) */
  adminId?: number;
  /** 当前登录管理员信息 (adminAuthMiddleware 注入) */
  adminInfo?: {
    id: number;
    account: string;
    level: number;
    roles: string;
    realName: string;
    divisionId: number;
  };
  /** 当前供应商后台管理员 ID。 */
  supplierAdminId?: number;
  /** 当前供应商后台管理员；主管理员身份只由 system_supplier.admin_id 派生。 */
  supplierAdminInfo?: {
    id: number;
    account: string;
    realName: string;
    level: number;
    roles: string;
    isPrimary: boolean;
  };
  /** 当前请求已解析的稳定 Supplier 权限键。 */
  supplierPermissions?: string[];
  /** 当前供应商 ID，只能由 supplierAuthMiddleware 从 token 关系中注入。 */
  supplierId?: number;
  supplierInfo?: {
    id: number;
    /** system_supplier.admin_id 指向的主管理员，不是当前子账号。 */
    adminId: number;
    supplierName: string;
    name: string;
    isShow: number;
  };
  /** Dedicated customer-service identity derived only from a verified kefu token. */
  kefuId?: number;
  /** Legacy store_service.uid used as the chat participant identifier. */
  kefuUid?: number;
  kefuInfo?: {
    id: number;
    uid: number;
    account: string;
    avatar: string;
    nickname: string;
    phone: string;
    online: number;
  };
  /** Third-party API identity derived only from a verified type=out token. */
  outId?: number;
  outInfo?: import("@/services/out/OutApiService").AuthenticatedOutAccount;
}

/**
 * 鉴权用户精简结构 (对应 PHP authInfo['user'] 的常用字段)
 * 完整字段见 UserDao, 这里只放中间件需要的。
 */
export interface AuthUser {
  uid: number;
  account: string;
  pwd: string; // md5, 用于校验 auth claim
  status: number;
  nickname: string;
  avatar: string;
  phone: string;
  now_money: string;
  integral: number;
  level: number;
}
