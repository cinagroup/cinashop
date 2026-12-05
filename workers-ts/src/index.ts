/**
 * Worker 入口
 *
 * 导出 4 个 handler:
 *   - fetch:      HTTP 请求 (主入口)
 *   - queue:      业务消息消费 + DLQ 持久化告警归档
 *   - scheduled:  outbox 补偿 + 自动收货/评价/退款对账
 *   - TokenBucketDO / OrderLockDO: Durable Object 类
 */
import { createApp } from "./app";
import { TokenBucketDO } from "./do/TokenBucketDO";
import { OrderLockDO } from "./do/OrderLockDO";
import { SequenceDO } from "./do/SequenceDO";
import { ChatRoomDO } from "./do/ChatRoomDO";
import { StaffNotificationDO } from "./do/StaffNotificationDO";
import type { Env, OrderMessage } from "./env";
import {
  emitOperationalEvent,
  operationalErrorCode,
  type OperationalComponent,
} from "./utils/observability";

const app = createApp();

function scheduledComponent(job: string): OperationalComponent {
  if (job === "refund_reconciliation") return "refund";
  if (job === "print_job_dispatch") return "print";
  if (job === "waybill_job_dispatch") return "waybill";
  return "queue";
}

// ─── HTTP ────────────────────────────────────────────────────
export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return app.fetch(req, env, ctx);
  },

  // ─── Queue：业务消息至少一次消费；DLQ 先持久化再确认 ─────────
  async queue(
    batch: MessageBatch<OrderMessage>,
    env: Env,
  ): Promise<void> {
    const { createContainer } = await import("./lib/di");
    const container = createContainer(env);

    if (batch.queue === env.ORDER_DLQ_NAME) {
      const { OrderQueueDeadLetterService } = await import(
        "./services/order/OrderQueueDeadLetterService"
      );
      const { consumeOrderQueueDeadLetterMessage } = await import(
        "./services/order/OrderQueueDeadLetterConsumer"
      );
      const archiver = new OrderQueueDeadLetterService(container, env.ORDER_QUEUE);
      for (const message of batch.messages) {
        await consumeOrderQueueDeadLetterMessage(batch.queue, message, archiver);
      }
      return;
    }

    const {
      OrderOutboxService,
      isOrderNotificationOutboxMessage,
      isOrderPaidOutboxMessage,
      isPresaleDeliveryOutboxMessage,
    } = await import(
      "./services/order/OrderOutboxService"
    );
    const {
      consumeWorkCallbackQueueMessage,
      EnterpriseWechatCallbackService,
      isWorkCallbackDispatchMessage,
      isWorkCallbackOutboxMessage,
    } = await import("./services/work/EnterpriseWechatCallbackService");
    const {
      consumeWorkContactActionMessage,
      EnterpriseWechatContactActionService,
      isWorkContactActionDispatchMessage,
      isWorkContactActionMessage,
    } = await import("./services/work/EnterpriseWechatContactActionService");
    const {
      consumePaymentCallbackMessage,
      isPaymentCallbackDispatchMessage,
      isPaymentCallbackMessage,
      PaymentCallbackEventService,
    } = await import("./services/payment/PaymentCallbackEventService");
    const {
      consumeWechatCallbackMessage,
      isWechatCallbackDispatchMessage,
      isWechatCallbackOutboxMessage,
      WechatCallbackService,
    } = await import("./services/wechat/WechatCallbackService");
    const {
      consumeMerchantShipmentCallbackMessage,
      isMerchantShipmentCallbackDispatchMessage,
      isMerchantShipmentCallbackOutboxMessage,
      MerchantShipmentCallbackService,
    } = await import("./services/shipping/MerchantShipmentCallbackService");
    const {
      CityDeliveryCallbackService,
      consumeCityDeliveryCallbackMessage,
      isCityDeliveryCallbackDispatchMessage,
      isCityDeliveryCallbackOutboxMessage,
    } = await import("./services/delivery/CityDeliveryCallbackService");
    const { CustomerCityDeliveryService } = await import(
      "./services/customer-work/CustomerCityDeliveryService"
    );
    const {
      consumePaymentReconciliationMessage,
      isPaymentReconciliationDispatchMessage,
      isPaymentReconciliationMessage,
      PaymentReconciliationService,
    } = await import("./services/payment/PaymentReconciliationService");
    const {
      consumeOrderNotificationOutboxQueueMessage,
      consumeOrderPaidOutboxQueueMessage,
      consumePresaleDeliveryOutboxQueueMessage,
    } = await import(
      "./services/order/OrderPaidOutboxQueueConsumer"
    );
    const {
      ScheduledMaintenanceService,
      isScheduledMaintenanceMessage,
      isScheduledOrderMessage,
      isPinkTimeoutMessage,
      scheduledRetryDelaySeconds,
    } = await import("./services/order/ScheduledMaintenanceService");
    const { ProductAutoShelfService, isProductAutoShelfMessage, isProductAutoShelfScanMessage } = await import('./services/product/ProductAutoShelfService');
    const {
      consumeSignReminderQueueMessage,
      isSignReminderMessage,
      SignReminderService,
    } = await import("./services/message/SignReminderService");
    const {
      consumeSecondCardReminderQueueMessage,
      isSecondCardReminderMessage,
      SecondCardReminderService,
    } = await import("./services/order/SecondCardReminderService");
    const { SmsVerificationService, isSmsVerificationMessage } = await import(
      "./services/message/SmsVerificationService"
    );
    const { AdminProfileSmsService, isAdminProfileSmsMessage } = await import('./services/admin/AdminProfileSmsService');
    const { hasExhaustedOrderQueueRetries } = await import(
      "./services/order/OrderQueuePolicy"
    );
    const { AttachmentService, isAttachmentObjectCleanupMessage } = await import(
      "./services/system/AttachmentService"
    );
    const { SupplierProductVideoUploadService, isSupplierVideoCleanupMessage } = await import('./services/supplier/SupplierProductVideoUploadService');
    const { ProductVideoGcService, isProductVideoGcMessage } = await import('./services/system/ProductVideoGcService');
    const { AdminProductVideoUploadService, isProductVideoCleanupMessage } = await import('./services/admin/AdminProductVideoUploadService');
    const {
      OfficialAccountQrcodeService,
      isOfficialAccountQrcodeMessage,
    } = await import("./services/wechat/OfficialAccountQrcodeService");
    const {
      OrderNotificationDeliveryService,
      consumeOrderNotificationDeliveryMessage,
      isOrderNotificationDeliveryMessage,
    } = await import("./services/order/OrderNotificationDeliveryService");
    const {
      ReceiptPrintJobService,
      consumeOrderPrintJobMessage,
      isOrderPrintJobMessage,
    } = await import("./services/printing/ReceiptPrintJobService");
    const {
      OrderWaybillJobService,
      consumeOrderWaybillJobMessage,
      isOrderWaybillJobMessage,
    } = await import("./services/waybill/OrderWaybillJobService");
    const { PurchasedProductLabelTaskService } = await import('./services/order/PurchasedProductLabelTaskService');
    const { isPurchasedProductLabelMessage, isPurchasedProductLabelDispatch } = await import('./services/order/PurchasedProductLabelQueue');
    const { consumePurchasedProductLabelQueueMessage } = await import('./services/order/PurchasedProductLabelQueueConsumer');
    const purchasedLabels = new PurchasedProductLabelTaskService(container, env);
    const outbox = new OrderOutboxService(container, env);
    const paymentCallbacks = new PaymentCallbackEventService(container, env);
    const wechatCallbacks = new WechatCallbackService(container, env);
    const merchantShipmentCallbacks = new MerchantShipmentCallbackService(container, env);
    const cityDeliveryCallbacks = new CityDeliveryCallbackService(container, env);
    const customerCityDeliveries = new CustomerCityDeliveryService(container, env);
    const paymentReconciliation = new PaymentReconciliationService(container, env);
    const workCallbacks = new EnterpriseWechatCallbackService(container, env);
    const workContactActions = new EnterpriseWechatContactActionService(container, env);
    const maintenance = new ScheduledMaintenanceService(container, env);
    const signReminders = new SignReminderService(container, env);
    const secondCardReminders = new SecondCardReminderService(container, env);
    const sms = new SmsVerificationService(container, env);
    const adminProfileSms = new AdminProfileSmsService(container, env);
    const attachments = new AttachmentService(container, env);
    const officialQrcodes = new OfficialAccountQrcodeService(container, env);
    const notificationDeliveries = new OrderNotificationDeliveryService(container, env);
    const printJobs = new ReceiptPrintJobService(container, env);
    const waybillJobs = new OrderWaybillJobService(container, env);

    const {isUserLabelSyncMessage,dispatchQueuedUserLabelSync}=await import('./services/admin/AdminUserLabelSyncQueue');
    const {isRechargeRefundRecoveryMessage,isRechargeRefundRecoveryDispatch}=await import('./services/payment/RechargeRefundRecoveryQueue');
    const {RechargeRefundRecoveryQueueService}=await import('./services/payment/RechargeRefundRecoveryQueueService');

    const {isRechargeRefundNoticeMessage,isRechargeRefundNoticeDispatch}=await import('./services/payment/RechargeRefundNoticeQueue');
    const {RechargeRefundNoticeQueueService}=await import('./services/payment/RechargeRefundNoticeQueueService');

    for (const msg of batch.messages) {
      const messageStartedAt = Date.now();
      if (msg.body?.action === 'recoverSeckillVisits') {
        try {
          const { dispatchSeckillVisitRecoveryPage } = await import('./services/activity/SeckillVisitEventService');
          await dispatchSeckillVisitRecoveryPage(container, env, msg.body);
          msg.ack();
        } catch (error) {
          const delaySeconds = scheduledRetryDelaySeconds(msg.attempts);
          emitOperationalEvent('warn', {
            event: 'seckill_visit_recovery_failed', component: 'queue', operation: 'seckill_visit_recovery',
            outcome: 'retry', queueAttempt: msg.attempts, retryDelaySeconds: delaySeconds,
            errorCode: operationalErrorCode(error),
          });
          msg.retry({ delaySeconds });
        }
        continue;
      }
      if (msg.body?.action === 'processSeckillVisit') {
        try {
          const { consumeSeckillVisitEvent } = await import('./services/activity/SeckillVisitEventService');
          await consumeSeckillVisitEvent(container, msg.body);
          msg.ack();
        } catch (error) {
          const delaySeconds = scheduledRetryDelaySeconds(msg.attempts);
          emitOperationalEvent('error', {
            event: 'seckill_visit_consume_failed', component: 'queue', operation: 'seckill_visit',
            outcome: 'retry', queueAttempt: msg.attempts, retryDelaySeconds: delaySeconds,
            errorCode: operationalErrorCode(error),
          });
          msg.retry({ delaySeconds });
        }
        continue;
      }

      if(isRechargeRefundNoticeMessage(msg.body)||isRechargeRefundNoticeDispatch(msg.body)){
        try{
          const notices=new RechargeRefundNoticeQueueService(container,env);
          if(isRechargeRefundNoticeDispatch(msg.body))await notices.dispatch(msg.body);
          else{const result=await notices.process(msg.body);if(result!=='waiting'&&result!=='dead')await notificationDeliveries.dispatchPending(10,msg.body.eventKey);}
          msg.ack();
        }catch(error){
          emitOperationalEvent('warn',{event:'recharge_refund_notice_deferred',component:'queue',operation:'recharge_refund_notice',outcome:'retry',errorCode:operationalErrorCode(error)});
          msg.retry({delaySeconds:60});
        }
        continue;
      }

      if(isRechargeRefundRecoveryDispatch(msg.body)||isRechargeRefundRecoveryMessage(msg.body)){
        try{
          const recovery=new RechargeRefundRecoveryQueueService(container,env);
          const result=isRechargeRefundRecoveryDispatch(msg.body)?await recovery.dispatch(msg.body):await recovery.process(msg.body);
          emitOperationalEvent('info',{event:'recharge_refund_recovery_completed',component:'refund',operation:'recharge_refund_recovery',
            outcome:'outcome'in result&&!['captured','released'].includes(result.outcome)?'unknown':'success',durationMs:Date.now()-messageStartedAt,queueAttempt:msg.attempts,
            ...('outcome'in result?{result:result.outcome}:{resourceCount:result.enqueued})});
          msg.ack();
        }catch(error){
          const delaySeconds=Math.min(60*2**Math.min(Math.max(msg.attempts-1,0),4),900);
          emitOperationalEvent('error',{event:'recharge_refund_recovery_failed',component:'refund',operation:'recharge_refund_recovery',outcome:'retry',
            durationMs:Date.now()-messageStartedAt,queueAttempt:msg.attempts,retryDelaySeconds:delaySeconds,errorCode:operationalErrorCode(error)});
          msg.retry({delaySeconds});
        }
        continue;
      }
      if(isUserLabelSyncMessage(msg.body)){
        try{const result=await dispatchQueuedUserLabelSync(msg.body,env);if(result.done||hasExhaustedOrderQueueRetries(msg.attempts))msg.ack();else msg.retry({delaySeconds:30});}
        catch(error){emitOperationalEvent('error',{event:'user_label_sync_dispatch_failed',component:'queue',operation:'user_label_sync',outcome:'retry',queueAttempt:msg.attempts,errorCode:operationalErrorCode(error,'user_label_sync_dispatch_failed')});if(hasExhaustedOrderQueueRetries(msg.attempts))msg.ack();else msg.retry({delaySeconds:60});}
        continue;
      }

      if (isCityDeliveryCallbackDispatchMessage(msg.body)) {
        try {
          const customerDispatched = await customerCityDeliveries.dispatchPending(20);
          const [dispatched, seeded, reconciled] = await Promise.all([
            cityDeliveryCallbacks.dispatchPending(100),
            cityDeliveryCallbacks.seedReconciliation(100),
            cityDeliveryCallbacks.reconcileDue(3),
          ]);
          emitOperationalEvent("info", {
            event: "city_delivery_callback_outbox_dispatched",
            component: "queue",
            operation: "city_delivery_callback_dispatch",
            outcome: "success",
            resourceCount: customerDispatched + dispatched.enqueued + seeded + reconciled.queried + reconciled.resolved,
            durationMs: Date.now() - messageStartedAt,
            queueAttempt: msg.attempts,
          });
          if (reconciled.dead > 0) {
            emitOperationalEvent("error", {
              event: "city_delivery_reconciliation_attention",
              component: "waybill",
              operation: "city_delivery_reconciliation",
              outcome: "failure",
              result: "dead",
              resourceCount: reconciled.dead,
            });
          }
          msg.ack();
        } catch (error) {
          const delaySeconds = Math.min(30 * 2 ** Math.max(msg.attempts - 1, 0), 900);
          emitOperationalEvent("error", {
            event: "city_delivery_callback_dispatch_failed",
            component: "queue",
            operation: "city_delivery_callback_dispatch",
            outcome: "retry",
            durationMs: Date.now() - messageStartedAt,
            queueAttempt: msg.attempts,
            retryDelaySeconds: delaySeconds,
            errorCode: operationalErrorCode(error, "city_delivery_callback_dispatch_failed"),
          });
          msg.retry({ delaySeconds });
        }
        continue;
      }

      if (isCityDeliveryCallbackOutboxMessage(msg.body)) {
        await consumeCityDeliveryCallbackMessage({
          body: msg.body,
          attempts: msg.attempts,
          ack: () => msg.ack(),
          retry: (options) => msg.retry(options),
        }, cityDeliveryCallbacks);
        continue;
      }

      if (isMerchantShipmentCallbackDispatchMessage(msg.body)) {
        try {
          const dispatched = await merchantShipmentCallbacks.dispatchPending(100);
          emitOperationalEvent("info", {
            event: "merchant_shipment_callback_outbox_dispatched",
            component: "queue",
            operation: "merchant_shipment_callback_dispatch",
            outcome: "success",
            resourceCount: dispatched.enqueued,
            durationMs: Date.now() - messageStartedAt,
            queueAttempt: msg.attempts,
          });
          msg.ack();
        } catch (error) {
          const delaySeconds = Math.min(30 * 2 ** Math.max(msg.attempts - 1, 0), 900);
          emitOperationalEvent("error", {
            event: "merchant_shipment_callback_dispatch_failed",
            component: "queue",
            operation: "merchant_shipment_callback_dispatch",
            outcome: "retry",
            durationMs: Date.now() - messageStartedAt,
            queueAttempt: msg.attempts,
            retryDelaySeconds: delaySeconds,
            errorCode: operationalErrorCode(error, "merchant_shipment_callback_dispatch_failed"),
          });
          msg.retry({ delaySeconds });
        }
        continue;
      }

      if (isMerchantShipmentCallbackOutboxMessage(msg.body)) {
        await consumeMerchantShipmentCallbackMessage({
          body: msg.body,
          attempts: msg.attempts,
          ack: () => msg.ack(),
          retry: (options) => msg.retry(options),
        }, merchantShipmentCallbacks);
        continue;
      }

      if (isWechatCallbackDispatchMessage(msg.body)) {
        try {
          const dispatched = await wechatCallbacks.dispatchPending(100);
          emitOperationalEvent("info", {
            event: "wechat_callback_outbox_dispatched",
            component: "queue",
            operation: "wechat_callback_dispatch",
            outcome: "success",
            resourceCount: dispatched.enqueued,
            durationMs: Date.now() - messageStartedAt,
            queueAttempt: msg.attempts,
          });
          msg.ack();
        } catch (error) {
          const delaySeconds = Math.min(30 * 2 ** Math.max(msg.attempts - 1, 0), 900);
          emitOperationalEvent("error", {
            event: "wechat_callback_outbox_dispatch_failed",
            component: "queue",
            operation: "wechat_callback_dispatch",
            outcome: "retry",
            durationMs: Date.now() - messageStartedAt,
            queueAttempt: msg.attempts,
            retryDelaySeconds: delaySeconds,
            errorCode: operationalErrorCode(error, "callback_dispatch_failed"),
          });
          msg.retry({ delaySeconds });
        }
        continue;
      }

      if (isWechatCallbackOutboxMessage(msg.body)) {
        await consumeWechatCallbackMessage({
          body: msg.body,
          attempts: msg.attempts,
          ack: () => msg.ack(),
          retry: (options) => msg.retry(options),
        }, wechatCallbacks);
        continue;
      }

      if (isPaymentReconciliationDispatchMessage(msg.body)) {
        try {
          const dispatched = await paymentReconciliation.dispatchPage(msg.body);
          emitOperationalEvent("info", {
            event: "payment_reconciliation_dispatched",
            component: "payment",
            operation: "payment_reconciliation_dispatch",
            outcome: "success",
            resourceCount: dispatched.enqueued,
            attentionCount: dispatched.attention,
            hasMore: dispatched.hasMore,
            durationMs: Date.now() - messageStartedAt,
            queueAttempt: msg.attempts,
          });
          if (dispatched.attention > 0) {
            emitOperationalEvent("warn", {
              event: "payment_reconciliation_attention",
              component: "payment",
              operation: "payment_reconciliation_dispatch",
              outcome: "failure",
              attentionCount: dispatched.attention,
              queueAttempt: msg.attempts,
            });
          }
          msg.ack();
        } catch (error) {
          const delaySeconds = Math.min(30 * 2 ** Math.max(msg.attempts - 1, 0), 900);
          emitOperationalEvent("error", {
            event: "payment_reconciliation_failed",
            component: "payment",
            operation: "payment_reconciliation_dispatch",
            outcome: "retry",
            durationMs: Date.now() - messageStartedAt,
            queueAttempt: msg.attempts,
            retryDelaySeconds: delaySeconds,
            errorCode: operationalErrorCode(error, "payment_reconciliation_dispatch_failed"),
          });
          msg.retry({ delaySeconds });
        }
        continue;
      }

      if (isPaymentReconciliationMessage(msg.body)) {
        await consumePaymentReconciliationMessage({
          body: msg.body,
          attempts: msg.attempts,
          ack: () => msg.ack(),
          retry: (options) => msg.retry(options),
        }, paymentReconciliation);
        continue;
      }

      if (isPaymentCallbackDispatchMessage(msg.body)) {
        try {
          const dispatched = await paymentCallbacks.dispatchPending(100);
          emitOperationalEvent("info", {
            event: "payment_callback_outbox_dispatched",
            component: "queue",
            operation: "payment_callback",
            outcome: "success",
            resourceCount: dispatched.enqueued,
            durationMs: Date.now() - messageStartedAt,
            queueAttempt: msg.attempts,
          });
          msg.ack();
        } catch (error) {
          const delaySeconds = Math.min(30 * 2 ** Math.max(msg.attempts - 1, 0), 900);
          emitOperationalEvent("error", {
            event: "payment_callback_failed",
            component: "queue",
            operation: "payment_callback_dispatch",
            outcome: "retry",
            durationMs: Date.now() - messageStartedAt,
            queueAttempt: msg.attempts,
            retryDelaySeconds: delaySeconds,
            errorCode: operationalErrorCode(error, "callback_dispatch_failed"),
          });
          msg.retry({ delaySeconds });
        }
        continue;
      }

      if (isPaymentCallbackMessage(msg.body)) {
        await consumePaymentCallbackMessage({
          body: msg.body,
          attempts: msg.attempts,
          ack: () => msg.ack(),
          retry: (options) => msg.retry(options),
        }, paymentCallbacks);
        continue;
      }

      if (isWorkContactActionDispatchMessage(msg.body)) {
        try {
          const [dispatched, redacted] = await Promise.all([
            workContactActions.dispatchPending(50),
            workContactActions.redactCompletedCallbackPayloads(100),
          ]);
          emitOperationalEvent("info", {
            event: "work_contact_actions_dispatched",
            component: "queue",
            operation: "work_contact_actions",
            outcome: "success",
            resourceCount: Number(dispatched.claimed ?? 0) + Number(redacted ?? 0),
            durationMs: Date.now() - messageStartedAt,
            queueAttempt: msg.attempts,
          });
          msg.ack();
        } catch (error) {
          const delaySeconds = Math.min(30 * 2 ** Math.max(msg.attempts - 1, 0), 900);
          emitOperationalEvent("error", {
            event: "work_contact_action_dispatch_failed",
            component: "queue",
            operation: "work_contact_actions",
            outcome: "retry",
            durationMs: Date.now() - messageStartedAt,
            queueAttempt: msg.attempts,
            retryDelaySeconds: delaySeconds,
            errorCode: operationalErrorCode(error, "contact_action_dispatch_failed"),
          });
          msg.retry({ delaySeconds });
        }
        continue;
      }

      if (isWorkContactActionMessage(msg.body)) {
        await consumeWorkContactActionMessage({
          body: msg.body,
          attempts: msg.attempts,
          ack: () => msg.ack(),
          retry: (options) => msg.retry(options),
        }, workContactActions);
        continue;
      }

      if (isWorkCallbackDispatchMessage(msg.body)) {
        try {
          const result = await workCallbacks.dispatchPendingPages(20, 5);
          emitOperationalEvent("info", {
            event: "work_callback_outbox_dispatched",
            component: "queue",
            operation: "work_callback_outbox",
            outcome: "success",
            resourceCount: Number(result.enqueued ?? 0),
            durationMs: Date.now() - messageStartedAt,
            queueAttempt: msg.attempts,
          });
          msg.ack();
        } catch (error) {
          const delaySeconds = Math.min(30 * 2 ** Math.max(msg.attempts - 1, 0), 900);
          emitOperationalEvent("error", {
            event: "work_callback_outbox_dispatch_failed",
            component: "queue",
            operation: "work_callback_outbox",
            outcome: "retry",
            durationMs: Date.now() - messageStartedAt,
            queueAttempt: msg.attempts,
            retryDelaySeconds: delaySeconds,
            errorCode: operationalErrorCode(error, "callback_dispatch_failed"),
          });
          msg.retry({ delaySeconds });
        }
        continue;
      }

      if (isWorkCallbackOutboxMessage(msg.body)) {
        await consumeWorkCallbackQueueMessage({
          body: msg.body,
          attempts: msg.attempts,
          ack: () => msg.ack(),
          retry: (options) => msg.retry(options),
        }, workCallbacks);
        continue;
      }

      if (isPurchasedProductLabelMessage(msg.body) || isPurchasedProductLabelDispatch(msg.body)) {
        await consumePurchasedProductLabelQueueMessage(msg, purchasedLabels);
        continue;
      }

      if (isOrderPaidOutboxMessage(msg.body)) {
        await consumeOrderPaidOutboxQueueMessage(msg, outbox, notificationDeliveries);
        continue;
      }

      if (isPresaleDeliveryOutboxMessage(msg.body)) {
        await consumePresaleDeliveryOutboxQueueMessage(msg, outbox);
        continue;
      }

      if (isOrderNotificationOutboxMessage(msg.body)) {
        await consumeOrderNotificationOutboxQueueMessage(msg, outbox);
        if (msg.body.eventKey.startsWith("withdrawal.applied.notice:")) {
          try { await outbox.dispatchEventKey(msg.body.eventKey.replace("withdrawal.applied.notice:", "withdrawal.staff.refresh:")); }
          catch (error) {
            emitOperationalEvent("error", { event: "staff_notification_dispatch_failed", component: "queue",
              operation: "notification_outbox", outcome: "retry", errorCode: operationalErrorCode(error) });
          }
        }
        try {
          await notificationDeliveries.dispatchPending(10, msg.body.eventKey);
        } catch (error) {
          emitOperationalEvent("error", {
            event: "order_notification_delivery_dispatch_failed",
            component: "queue",
            operation: "notification_delivery",
            outcome: "failure",
            durationMs: Date.now() - messageStartedAt,
            errorCode: operationalErrorCode(error),
          });
        }
        continue;
      }

      if (isOrderNotificationDeliveryMessage(msg.body)) {
        await consumeOrderNotificationDeliveryMessage(msg, notificationDeliveries);
        continue;
      }

      if (isOrderPrintJobMessage(msg.body)) {
        await consumeOrderPrintJobMessage(msg, printJobs);
        continue;
      }

      if (isOrderWaybillJobMessage(msg.body)) {
        await consumeOrderWaybillJobMessage(msg, waybillJobs);
        continue;
      }

      if (isSecondCardReminderMessage(msg.body)) {
        await consumeSecondCardReminderQueueMessage(msg, secondCardReminders);
        continue;
      }

      if (isProductAutoShelfMessage(msg.body) || isProductAutoShelfScanMessage(msg.body)) {
        try {
          const products = new ProductAutoShelfService(container, env);
          const result = isProductAutoShelfScanMessage(msg.body) ? await products.scan(msg.body) : await products.process(msg.body);
          emitOperationalEvent('info', { event: String(result.event), component: 'queue', operation: 'product_auto_shelf', outcome: 'success', durationMs: Date.now() - messageStartedAt, queueAttempt: msg.attempts });
          msg.ack();
        } catch (error) {
          const delaySeconds = scheduledRetryDelaySeconds(msg.attempts);
          emitOperationalEvent('error', { event: 'scheduled_product_shelf_failed', component: 'queue', operation: 'product_auto_shelf', outcome: 'retry', durationMs: Date.now() - messageStartedAt,
            queueAttempt: msg.attempts, retryDelaySeconds: delaySeconds, errorCode: operationalErrorCode(error) });
          msg.retry({ delaySeconds });
        }
        continue;
      }

      if (isScheduledMaintenanceMessage(msg.body) || isScheduledOrderMessage(msg.body)) {
        try {
          const result = isScheduledMaintenanceMessage(msg.body)
            ? await maintenance.processMaintenance(msg.body)
            : await maintenance.processOrder(msg.body);
          const event = typeof result.event === "string" && /^[a-z][a-z0-9_]{0,63}$/.test(result.event)
            ? result.event
            : "scheduled_maintenance_completed";
          emitOperationalEvent("info", {
            event,
            component: scheduledComponent(msg.body.job),
            operation: "scheduled_maintenance",
            outcome: "success",
            durationMs: Date.now() - messageStartedAt,
            queueAttempt: msg.attempts,
          });
          msg.ack();
        } catch (error) {
          const delaySeconds = scheduledRetryDelaySeconds(msg.attempts);
          emitOperationalEvent("error", {
            event: "scheduled_maintenance_failed",
            component: scheduledComponent(msg.body.job),
            operation: "scheduled_maintenance",
            outcome: "retry",
            durationMs: Date.now() - messageStartedAt,
            queueAttempt: msg.attempts,
            retryDelaySeconds: delaySeconds,
            errorCode: operationalErrorCode(error),
          });
          msg.retry({ delaySeconds });
        }
        continue;
      }

      if (isPinkTimeoutMessage(msg.body)) {
        try {
          const result = await maintenance.processPinkTimeout(msg.body);
          emitOperationalEvent("info", {
            event: "scheduled_pink_timeout_processed",
            component: "queue",
            operation: "pink_timeout",
            outcome: "success",
            result: String(result.result ?? "completed"),
            durationMs: Date.now() - messageStartedAt,
            queueAttempt: msg.attempts,
          });
          msg.ack();
        } catch (error) {
          const delaySeconds = scheduledRetryDelaySeconds(msg.attempts);
          emitOperationalEvent("error", {
            event: "scheduled_pink_timeout_failed",
            component: "queue",
            operation: "pink_timeout",
            outcome: "retry",
            durationMs: Date.now() - messageStartedAt,
            queueAttempt: msg.attempts,
            retryDelaySeconds: delaySeconds,
            errorCode: operationalErrorCode(error),
          });
          msg.retry({ delaySeconds });
        }
        continue;
      }

      if (isSignReminderMessage(msg.body)) {
        await consumeSignReminderQueueMessage(msg, signReminders);
        continue;
      }

      if (isAdminProfileSmsMessage(msg.body)) {
        try {
          const result = await adminProfileSms.processMessage(msg.body);
          emitOperationalEvent('info', { event: 'admin_profile_sms_consumed', component: 'queue', operation: 'sms_verification',
            outcome: 'success', result, durationMs: Date.now() - messageStartedAt, queueAttempt: msg.attempts });
          msg.ack();
        } catch (error) {
          if (hasExhaustedOrderQueueRetries(msg.attempts)) {
            await adminProfileSms.abandon(msg.body);
            emitOperationalEvent('error', { event: 'admin_profile_sms_abandoned', component: 'queue', operation: 'sms_verification',
              outcome: 'failure', durationMs: Date.now() - messageStartedAt, queueAttempt: msg.attempts, errorCode: operationalErrorCode(error) });
            msg.ack();
          } else {
            const delaySeconds = Math.min(30 * 2 ** Math.max(msg.attempts - 1, 0), 900);
            emitOperationalEvent('error', { event: 'admin_profile_sms_failed', component: 'queue', operation: 'sms_verification',
              outcome: 'retry', durationMs: Date.now() - messageStartedAt, queueAttempt: msg.attempts,
              retryDelaySeconds: delaySeconds, errorCode: operationalErrorCode(error) });
            msg.retry({ delaySeconds });
          }
        }
        continue;
      }

      if (isSmsVerificationMessage(msg.body)) {
        try {
          const result = await sms.processMessage(msg.body);
          emitOperationalEvent("info", {
            event: "sms_verification_consumed",
            component: "queue",
            operation: "sms_verification",
            outcome: "success",
            result,
            durationMs: Date.now() - messageStartedAt,
            queueAttempt: msg.attempts,
          });
          msg.ack();
        } catch (error) {
          if (hasExhaustedOrderQueueRetries(msg.attempts)) {
            await sms.abandon(msg.body);
            emitOperationalEvent("error", {
              event: "sms_verification_abandoned",
              component: "queue",
              operation: "sms_verification",
              outcome: "failure",
              durationMs: Date.now() - messageStartedAt,
              queueAttempt: msg.attempts,
              errorCode: operationalErrorCode(error),
            });
            msg.ack();
          } else {
            const delaySeconds = Math.min(30 * 2 ** Math.max(msg.attempts - 1, 0), 900);
            emitOperationalEvent("error", {
              event: "sms_verification_failed",
              component: "queue",
              operation: "sms_verification",
              outcome: "retry",
              durationMs: Date.now() - messageStartedAt,
              queueAttempt: msg.attempts,
              retryDelaySeconds: delaySeconds,
              errorCode: operationalErrorCode(error),
            });
            msg.retry({ delaySeconds });
          }
        }
        continue;
      }

      if (isProductVideoGcMessage(msg.body)) {
        try {
          const result = await new ProductVideoGcService(container, env).dispatch(msg.body);
          emitOperationalEvent('info', { event: 'product_video_gc_dispatched', component: 'queue', operation: 'cleanup',
            outcome: 'success', resourceCount: result.enqueued, examined: result.examined,
            durationMs: Date.now() - messageStartedAt, queueAttempt: msg.attempts });
          msg.ack();
        } catch (error) {
          const delaySeconds = Math.min(30 * 2 ** Math.max(msg.attempts - 1, 0), 900);
          emitOperationalEvent('error', { event: 'product_video_gc_failed', component: 'queue', operation: 'cleanup',
            outcome: 'retry', durationMs: Date.now() - messageStartedAt, queueAttempt: msg.attempts,
            retryDelaySeconds: delaySeconds, errorCode: operationalErrorCode(error) });
          msg.retry({ delaySeconds });
        }
        continue;
      }
      if (isSupplierVideoCleanupMessage(msg.body)) {
        try {
          const result = await new SupplierProductVideoUploadService(container, env).cleanup(msg.body);
          emitOperationalEvent('info', { event: 'supplier_video_cleanup_completed', component: 'r2', operation: 'cleanup',
            outcome: 'success', resourceCount: result.deleted, durationMs: Date.now() - messageStartedAt, queueAttempt: msg.attempts });
          msg.ack();
        } catch (error) {
          const delaySeconds = Math.min(30 * 2 ** Math.max(msg.attempts - 1, 0), 900);
          emitOperationalEvent('error', { event: 'supplier_video_cleanup_failed', component: 'r2', operation: 'cleanup',
            outcome: 'retry', durationMs: Date.now() - messageStartedAt, queueAttempt: msg.attempts,
            retryDelaySeconds: delaySeconds, errorCode: operationalErrorCode(error) });
          msg.retry({ delaySeconds });
        }
        continue;
      }
      if (isProductVideoCleanupMessage(msg.body)) {
        try {
          const result = await new AdminProductVideoUploadService(container, env).cleanup(msg.body);
          emitOperationalEvent('info', { event: 'product_video_cleanup_completed', component: 'r2', operation: 'cleanup',
            outcome: 'success', resourceCount: result.deleted, durationMs: Date.now() - messageStartedAt, queueAttempt: msg.attempts });
          msg.ack();
        } catch (error) {
          const delaySeconds = Math.min(30 * 2 ** Math.max(msg.attempts - 1, 0), 900);
          emitOperationalEvent('error', { event: 'product_video_cleanup_failed', component: 'r2', operation: 'cleanup',
            outcome: 'retry', durationMs: Date.now() - messageStartedAt, queueAttempt: msg.attempts,
            retryDelaySeconds: delaySeconds, errorCode: operationalErrorCode(error) });
          msg.retry({ delaySeconds });
        }
        continue;
      }
      if (isAttachmentObjectCleanupMessage(msg.body)) {
        try {
          const result = await attachments.processObjectCleanup(msg.body);
          emitOperationalEvent("info", {
            event: "attachment_objects_deleted",
            component: "r2",
            operation: "delete",
            outcome: "success",
            resourceCount: result.deleted,
            durationMs: Date.now() - messageStartedAt,
            queueAttempt: msg.attempts,
          });
          msg.ack();
        } catch (error) {
          const delaySeconds = Math.min(30 * 2 ** Math.max(msg.attempts - 1, 0), 900);
          emitOperationalEvent("error", {
            event: "attachment_object_cleanup_failed",
            component: "r2",
            operation: "delete",
            outcome: "retry",
            resourceCount: msg.body.keys.length,
            durationMs: Date.now() - messageStartedAt,
            queueAttempt: msg.attempts,
            retryDelaySeconds: delaySeconds,
            errorCode: operationalErrorCode(error),
          });
          msg.retry({ delaySeconds });
        }
        continue;
      }

      if (isOfficialAccountQrcodeMessage(msg.body)) {
        try {
          await officialQrcodes.processProvision(msg.body);
          emitOperationalEvent("info", {
            event: "official_qrcode_provisioned",
            component: "queue",
            operation: "official_qrcode",
            outcome: "success",
            thirdType: msg.body.thirdType,
            resourceCount: 1,
            durationMs: Date.now() - messageStartedAt,
            queueAttempt: msg.attempts,
          });
          msg.ack();
        } catch (error) {
          const delaySeconds = Math.min(30 * 2 ** Math.max(msg.attempts - 1, 0), 900);
          emitOperationalEvent("error", {
            event: "official_qrcode_provision_failed",
            component: "queue",
            operation: "official_qrcode",
            outcome: "retry",
            thirdType: msg.body.thirdType,
            durationMs: Date.now() - messageStartedAt,
            queueAttempt: msg.attempts,
            retryDelaySeconds: delaySeconds,
            errorCode: operationalErrorCode(error),
          });
          msg.retry({ delaySeconds });
        }
        continue;
      }

      emitOperationalEvent("warn", {
        event: "unsupported_order_queue_message",
        component: "queue",
        operation: "unsupported_message",
        outcome: "rejected",
        action: msg.body.action,
      });
      msg.ack();
    }
  },

  // ─── 定时任务 (M4 启用: 自动收货 / 自动评价) ────────────
  async scheduled(
    controller: ScheduledController,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<void> {
    ctx.waitUntil(handleScheduled(env, controller.scheduledTime, controller.cron));
  },
} satisfies ExportedHandler<Env, OrderMessage>;

/** Cron stays off the database critical path and only writes replayable root jobs. */
async function handleScheduled(env: Env, scheduledAt: number, cron: string): Promise<void> {
  const { enqueueScheduledRun, createProductAutoShelfRoot } = await import(
    "./services/order/ScheduledMaintenanceService"
  );
  if (cron === '* * * * *') {
    await env.ORDER_QUEUE.send(createProductAutoShelfRoot(scheduledAt), { contentType: 'json' });
    return;
  }
  const {createRechargeRefundRecoveryRoot}=await import('./services/payment/RechargeRefundRecoveryQueue');
  const {createRechargeRefundNoticeRoot}=await import('./services/payment/RechargeRefundNoticeQueue');
  const { purchasedLabelRuntimeFromEnv } = await import('./services/order/PurchasedProductLabelRuntimeDeclaration');
  const { createSeckillVisitRecoveryRoot, seckillVisitRecoveryEnabled } = await import('./services/activity/SeckillVisitEventService');
  const recoverVisits = cron === '*/5 * * * *' && seckillVisitRecoveryEnabled(env);
  const purchased = purchasedLabelRuntimeFromEnv(env);
  await Promise.all([
    ...(recoverVisits ? [env.ORDER_QUEUE.send(createSeckillVisitRecoveryRoot(scheduledAt), { contentType: 'json' })] : []),
    ...(purchased ? [env.ORDER_QUEUE.send({ action: 'dispatchPurchasedProductLabels' }, { contentType: 'json' })] : []),
    env.ORDER_QUEUE.send(createRechargeRefundRecoveryRoot(scheduledAt),{contentType:'json'}),
    env.ORDER_QUEUE.send(createRechargeRefundNoticeRoot(),{contentType:'json'}),
    env.ORDER_QUEUE.send({ action: 'dispatchProductVideoCleanup', scope: 'admin' }),
    env.ORDER_QUEUE.send({ action: 'dispatchProductVideoCleanup', scope: 'supplier' }),
    env.ORDER_QUEUE.send({
      action: "dispatchPaymentCallbackOutbox",
      scheduledAt,
    }),
    env.ORDER_QUEUE.send({
      action: "dispatchWechatCallbackOutbox",
      scheduledAt,
    }),
    env.ORDER_QUEUE.send({
      action: "dispatchMerchantShipmentCallbackOutbox",
      scheduledAt,
    }),
    env.ORDER_QUEUE.send({
      action: "dispatchCityDeliveryCallbacks",
      scheduledAt,
    }),
    env.ORDER_QUEUE.send({
      action: "dispatchPaymentReconciliation",
      scheduledAt,
      cursor: 0,
    }),
    env.ORDER_QUEUE.send({
      action: "dispatchWorkCallbackOutbox",
      scheduledAt,
    }),
    env.ORDER_QUEUE.send({
      action: "dispatchWorkContactActions",
      scheduledAt,
    }),
    enqueueScheduledRun(env, scheduledAt),
  ]);
}

// ─── Durable Object 导出 (wrangler.toml class_name 指向这些) ─
export { TokenBucketDO, OrderLockDO, SequenceDO, ChatRoomDO, StaffNotificationDO };
