import { createHash } from 'node:crypto';
import * as AdminScan from '@/controllers/api/v1/AdminScanUploadController';
import * as AdminPhoneAccess from '@/controllers/api/v1/AdminPhoneAccessController';
import * as AdminController from '@/controllers/api/v1/AdminController';
import * as AdminLoginCaptcha from '@/controllers/api/v1/AdminLoginCaptchaController';
import { privateExactAdminWrite } from '@/middleware/private-exact-admin-write';
import { info as loginInfo } from '@/controllers/api/v1/AdminLoginBrandingController';
import { privateExactAdminRead } from '@/middleware/private-exact-admin-read';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Hono } from 'hono';
import { expect, it, vi } from 'vitest';
import type { AppVariables, Env } from '@/env';
import { errorHandler } from '@/middleware/error';
import { adminapiRoutes } from '@/routes/adminapi';
import { ApiErrorCode } from '@/utils/errors';

const ledger = JSON.parse(readFileSync(resolve(import.meta.dirname, '../audit/legacy-api-continuation-20261211.json'), 'utf8')) as {
  adminSupportingUploads: Record<string, string>;
  adminSupportingReads: Record<string, string>;
  surfaces: { admin: { addedExecutable: Record<string, string> } };
};
const targets = new Map([
  ['/adminapi/order/express/temp', '?com=SF'],
  ['/adminapi/user/member_card/set_status', '?card_batch_id=1&card_id=1&status=1'],
  ['/adminapi/user/member_batch/set_value/:id', '?field=status&value=1'],
  ['/adminapi/user/member_ship/set_ship_status', '?id=1&is_del=0'],
]);
// The anonymous login display and ticket-authenticated phone upload have
// separate exact handler chains. Every other operation requires adminAuth.
const phone = 'POST /adminapi/file/scan/upload';
const branding = 'GET /adminapi/login/info';
const phoneRoutes = new Map([['POST /adminapi/mobile_login','login'],['POST /adminapi/reset_pwd','reset']] as const);
const smsRoutes = new Map([['POST /adminapi/login/secure','loginSecure'],['POST /adminapi/verify','loginVerify']] as const);
const puzzleRoutes = new Set(['GET /adminapi/captcha_pro','GET /adminapi/ajcaptcha','POST /adminapi/ajcheck']);
const additions = Object.entries({ ...ledger.surfaces.admin.addedExecutable, ...ledger.adminSupportingReads, ...ledger.adminSupportingUploads }).filter(([key]) => key !== branding && key !== phone && !puzzleRoutes.has(key) && ![...phoneRoutes.keys(),...smsRoutes.keys()].some(route=>route===key));
it('keeps all 454 protected actions and binds only the exact public login display read', () => {
  const daily = 'GET /adminapi/work/group_chat/statisticsList';
  expect(ledger.surfaces.admin.addedExecutable[daily]).toBe('AdminWorkHistory.statisticsList');
  const delivery = new Map([
    ['GET /adminapi/work/group_template/memberList/:id', 'AdminWorkTemplateHistory.memberList'],
    ['GET /adminapi/work/group_template/clientList/:id', 'AdminWorkTemplateHistory.clientList'],
    ['GET /adminapi/work/group_template_chat/groupChatOwnerList/:id', 'AdminWorkTemplateHistory.groupChatOwnerList'],
    ['GET /adminapi/work/group_template_chat/groupChatList/:id', 'AdminWorkTemplateHistory.groupChatList'],
  ]);
  for (const [key, handler] of delivery) expect(ledger.surfaces.admin.addedExecutable[key]).toBe(handler);
  const groupEdit = 'GET /adminapi/setting/group/:id/edit', groupUpdate = 'PUT /adminapi/setting/group/:id';
  expect(ledger.surfaces.admin.addedExecutable[groupEdit]).toBe('AdminLegacyGroupCatalog.editForm');
  expect(ledger.surfaces.admin.addedExecutable[groupUpdate]).toBe('AdminLegacyGroupCatalog.update');
  const rename = 'PUT /adminapi/setting/system_out/interface/edit_name';
  expect(ledger.surfaces.admin.addedExecutable[rename]).toBe('AdminLegacyOutInterface.rename');
  const save = 'POST /adminapi/setting/system_out/interface/save/:id', remove = 'DELETE /adminapi/setting/system_out/interface/del/:id';
  expect(ledger.surfaces.admin.addedExecutable[save]).toBe('AdminLegacyOutInterface.save');
  expect(ledger.surfaces.admin.addedExecutable[remove]).toBe('AdminLegacyOutInterface.remove');
  const move = 'GET /adminapi/file/file/move';
  expect(ledger.surfaces.admin.addedExecutable[move]).toBe('AdminLegacyDirectory.moveForm');
  const saveInfo = 'POST /adminapi/user/user/save';
  expect(ledger.surfaces.admin.addedExecutable[saveInfo]).toBe('AdminLegacyUserCreate.saveInfo');
  const removeRoutine = 'DELETE /adminapi/app/routine/:id', removeWechat = 'DELETE /adminapi/app/wechat/template/:id';
  expect(ledger.surfaces.admin.addedExecutable[removeRoutine]).toBe('AdminLegacyWechatTemplateWrite.deleteRoutine');
  expect(ledger.surfaces.admin.addedExecutable[removeWechat]).toBe('AdminLegacyWechatTemplateWrite.deleteWechat');
  const home = 'PUT /adminapi/diy/set_status/:id';
  expect(ledger.surfaces.admin.addedExecutable[home]).toBe('AdminLegacyDiyHome.activate');
  const quick = 'PUT /adminapi/product/category/set_category/:id';
  expect(ledger.surfaces.admin.addedExecutable[quick]).toBe('AdminProductCategories.quickEdit');
  const sortProduct = 'PUT /adminapi/product/product/set_product/:id';
  expect(ledger.surfaces.admin.addedExecutable[sortProduct]).toBe('AdminLegacyProductQuick.sort');
  const productGroup = 'GET /adminapi/product/label_cate/:id';
  expect(ledger.surfaces.admin.addedExecutable[productGroup]).toBe('AdminProductLabels.categoryDetail');
  const welcome = 'GET /adminapi/work/welcome/:id';
  expect(ledger.surfaces.admin.addedExecutable[welcome]).toBe('AdminWelcomeRead.detail');
  expect(ledger.adminSupportingReads).toStrictEqual({
    'GET /adminapi/work/welcome/context': 'AdminWelcomeRead.context',
    'GET /adminapi/work/welcome/reservation': 'AdminWelcomeRead.reservation',
  });
  const deleteDiy = 'DELETE /adminapi/diy/del/:id';
  expect(ledger.surfaces.admin.addedExecutable[deleteDiy]).toBe('AdminLegacyDiyDelete.remove');
  const saveDiy = 'POST /adminapi/diy/save/[:id]';
  expect(ledger.surfaces.admin.addedExecutable[saveDiy]).toBe('AdminLegacyDiySave.save');
  const setDefault = 'GET /adminapi/diy/set_default_data/:id', recover = 'GET /adminapi/diy/recovery/:id';
  expect(ledger.surfaces.admin.addedExecutable[setDefault]).toBe('AdminLegacyDiyDefaults.setDefault');
  expect(ledger.surfaces.admin.addedExecutable[recover]).toBe('AdminLegacyDiyDefaults.recover');
  const orderMutations = new Map([
    ['PUT /adminapi/order/take/:id', 'AdminLegacyOrderReceipt.take'],
    ['PUT /adminapi/supplier/order/take/:id', 'AdminLegacyOrderReceipt.takeSupplier'],
    ['DELETE /adminapi/order/del/:id', 'AdminLegacyOrderDeletion.remove'],
    ['POST /adminapi/order/dels', 'AdminLegacyOrderDeletion.batch'],
    ['POST /adminapi/order/batch/del_orders', 'AdminLegacyOrderDeletion.batch'],
    ['DELETE /adminapi/supplier/order/del/:id', 'AdminLegacyOrderDeletion.removeSupplier'],
    ['POST /adminapi/supplier/order/dels', 'AdminLegacyOrderDeletion.supplierBatch'],
  ]);
  for (const [key, handler] of orderMutations) expect(ledger.surfaces.admin.addedExecutable[key]).toBe(handler);
  const shipment = new Map([
    ['GET /adminapi/order/kuaidi_coms', 'AdminLegacyMerchantShipment.catalog'],
    ['POST /adminapi/order/price', 'AdminLegacyMerchantShipment.price'],
  ]);
  for (const [key, handler] of shipment) expect(ledger.surfaces.admin.addedExecutable[key]).toBe(handler);
  const smsForm = 'GET /adminapi/notify/sms/temp/create';
  expect(ledger.surfaces.admin.addedExecutable[smsForm]).toBe('AdminLegacyNotification.smsApplicationForm');
  const channelClients = 'GET /adminapi/work/channel/code/client';
  expect(ledger.surfaces.admin.addedExecutable[channelClients]).toBe('AdminWorkClientCount.channelClients');
  const copyConfig = 'GET /adminapi/product/copy_config';
  expect(ledger.surfaces.admin.addedExecutable[copyConfig]).toBe('AdminLegacyProductCopyConfig.read');
  const approvals = new Map([
    ['PUT /adminapi/refund/refund/:id', 'AdminLegacyRefundDecision.platform'],
    ['PUT /adminapi/supplier/refund/refund/:id', 'AdminLegacyRefundDecision.supplier'],
  ]);
  for (const [key, handler] of approvals) expect(ledger.surfaces.admin.addedExecutable[key]).toBe(handler);
  const reminders = ['PUT /adminapi/order/deliver_remind/:supplier_id/:id', 'PUT /adminapi/supplier/order/deliver_remind/:supplier_id/:id'];
  for (const key of reminders) expect(ledger.surfaces.admin.addedExecutable[key]).toBe('AdminSupplierDeliveryReminder.submit');
  const dispatch = new Map([
    ['PUT /adminapi/user/user_level/set_value/:id', 'AdminLegacyLevelField.save'],
    ['PUT /adminapi/order/refund/:id', 'AdminLegacyRefundForm.platformSubmit'],
    ['PUT /adminapi/supplier/order/refund/:id', 'AdminLegacyRefundForm.supplierSubmit'],
    ['GET /adminapi/refund/agree/:order_id', 'AdminLegacyReturnApproval.platform'],
    ['GET /adminapi/supplier/refund/agree/:order_id', 'AdminLegacyReturnApproval.supplier'],
    ['DELETE /adminapi/user/del_level/:id', 'AdminLegacyUserLevelGrant.remove'],
    ['POST /adminapi/order/write', 'AdminLegacyOrderVerification.scan'],
    ['POST /adminapi/supplier/order/write', 'AdminLegacyOrderVerification.supplierScan'],
    ['PUT /adminapi/order/write_update/:order_id', 'AdminLegacyOrderVerification.self'],
    ['PUT /adminapi/supplier/order/write_update/:order_id', 'AdminLegacyOrderVerification.managed'],
    ['GET /adminapi/order/write/form/:id', 'AdminLegacyCardWriteoff.form'],
    ['POST /adminapi/order/write/form/:id', 'AdminLegacyCardWriteoff.submit'],
    ['GET /adminapi/order/hand/batch_delivery', 'AdminManualBatchDispatch.platform'],
    ['GET /adminapi/supplier/order/hand/batch_delivery', 'AdminManualBatchDispatch.supplier'],
    ['POST /adminapi/order/other/batch_delivery', 'AdminLegacyDispatch.batch'],
    ['PUT /adminapi/order/delivery/:id', 'AdminLegacyDispatch.whole'],
    ['PUT /adminapi/order/split_delivery/:id', 'AdminLegacyDispatch.split'],
    ['PUT /adminapi/supplier/order/delivery/:id', 'AdminLegacyDispatch.supplierWhole'],
    ['PUT /adminapi/supplier/order/split_delivery/:id', 'AdminLegacyDispatch.supplierSplit'],
  ]);
  for (const [key, handler] of dispatch) expect(ledger.surfaces.admin.addedExecutable[key]).toBe(handler);
  const diyCode = 'GET /adminapi/diy/get_routine_code/:id';
  expect(ledger.surfaces.admin.addedExecutable[diyCode]).toBe('AdminLegacyDiyCode.preview');
  const smsRecord = 'GET /adminapi/notify/sms/record';
  expect(ledger.surfaces.admin.addedExecutable[smsRecord]).toBe('AdminLegacyNotification.smsRecords');
  expect(ledger.surfaces.admin.addedExecutable[phone]).toBe('AdminScan.upload');
  const phoneHandlers = adminapiRoutes.routes.filter(row => row.path === '/file/scan/upload');
  expect(phoneHandlers.map(row => [row.method, row.handler])).toStrictEqual([['POST', AdminScan.privacy], ['POST', AdminScan.ticketAuth], ['POST', AdminScan.upload]]);
  const scans = new Map([
    ['GET /adminapi/file/scan/qrcode', 'AdminScan.issue'], ['GET /adminapi/file/remove/qrcode', 'AdminScan.revoke'],
    ['GET /adminapi/file/scan/image/list/:scan_token', 'AdminScan.list'],
  ]);
  for (const [key, name] of scans) expect(ledger.surfaces.admin.addedExecutable[key]).toBe(name);
  const onlineImage = 'POST /adminapi/file/online/upload';
  expect(ledger.surfaces.admin.addedExecutable[onlineImage]).toBe('AdminOnlineImage.upload');
  const configRemoval = 'DELETE /adminapi/setting/config/:id';
  expect(ledger.surfaces.admin.addedExecutable[configRemoval]).toBe('AdminLegacyConfigDefinition.remove');
  const channelWrites = new Map([
    ['PUT /adminapi/work/channel/code/:id', 'AdminWorkHistory.rename'],
    ['DELETE /adminapi/work/channel/code/:id', 'AdminWorkHistory.archive'],
  ]);
  for (const [key, handler] of channelWrites) expect(ledger.surfaces.admin.addedExecutable[key]).toBe(handler);
  const integralRefunds = new Map([
    ['GET /adminapi/order/refund_integral/:id', 'AdminOrderIntegral.form'],
    ['PUT /adminapi/order/refund_integral/:id', 'AdminOrderIntegral.save'],
    ['GET /adminapi/supplier/order/refund_integral/:id', 'AdminOrderIntegral.supplierForm'],
    ['PUT /adminapi/supplier/order/refund_integral/:id', 'AdminOrderIntegral.supplierSave'],
  ]);
  for (const [key, handler] of integralRefunds) expect(ledger.surfaces.admin.addedExecutable[key]).toBe(handler);
  const shops = 'GET /adminapi/store/erp/shop';
  expect(ledger.surfaces.admin.addedExecutable[shops]).toBe('AdminErpShops.list');
  const accounts = new Map([
    ['GET /adminapi/store/store/reset_admin/:id', 'AdminStoreAccount.form'],
    ['POST /adminapi/store/store/reset_admin/:id', 'AdminStoreAccount.reset'],
  ]);
  for (const [key, handler] of accounts) expect(ledger.surfaces.admin.addedExecutable[key]).toBe(handler);
  const cardFile = 'GET /adminapi/product/product/import_card', upload = 'POST /adminapi/product/product/import_card/file';
  expect(ledger.surfaces.admin.addedExecutable[cardFile]).toBe('AdminCardFile.read');
  expect(ledger.adminSupportingUploads).toStrictEqual({ [upload]: 'AdminCardFile.upload' });
  const videoKeys = 'GET /adminapi/product/product/get_temp_keys';
  expect(ledger.surfaces.admin.addedExecutable[videoKeys]).toBe('AdminProductVideo.tempKeys');
  const catalog = new Map([
    ['GET /adminapi/system/backup', 'AdminDatabaseCatalog.list'],
    ['GET /adminapi/system/backup/read', 'AdminDatabaseCatalog.detail'],
  ]);
  for (const [key, handler] of catalog) expect(ledger.surfaces.admin.addedExecutable[key]).toBe(handler);
  const cities = new Map([
    ['GET /adminapi/setting/city/add/:parent_id', 'AdminCityDefinition.add'],
    ['GET /adminapi/setting/city/:id/edit', 'AdminCityDefinition.edit'],
    ['POST /adminapi/setting/city/save', 'AdminCityDefinition.save'],
  ]);
  for (const [key, handler] of cities) expect(ledger.surfaces.admin.addedExecutable[key]).toBe(handler);
  const storage = new Map([
    ['GET /adminapi/setting/config/storage/domain/:id', 'AdminStorageHistory.form'],
    ['POST /adminapi/setting/config/storage/domain/:id', 'AdminStorageHistory.update'],
    ['DELETE /adminapi/setting/config/storage/:id', 'AdminStorageHistory.remove'],
  ]);
  for (const [key, handler] of storage) expect(ledger.surfaces.admin.addedExecutable[key]).toBe(handler);
  const fileHistory = 'GET /adminapi/system/file';
  expect(ledger.surfaces.admin.addedExecutable[fileHistory]).toBe('AdminFileSnapshot.list');
  const configImage = 'POST /adminapi/setting/config/upload';
  expect(ledger.surfaces.admin.addedExecutable[configImage]).toBe('AdminConfigImage.upload');
  const cityRemoval = 'DELETE /adminapi/setting/city/del/:city_id';
  expect(ledger.surfaces.admin.addedExecutable[cityRemoval]).toBe('AdminCityDefinition.remove');
  const groupRemoval = 'DELETE /adminapi/setting/group/:id';
  expect(ledger.surfaces.admin.addedExecutable[groupRemoval]).toBe('AdminLegacyGroupCatalog.remove');
  const directory = new Map([
    ['GET /adminapi/serve/export_all','AdminServeExpress.companies'],
    ['GET /adminapi/serve/export_temp','AdminServeExpress.templates'],
  ]);
  for (const [key, handler] of directory) expect(ledger.surfaces.admin.addedExecutable[key]).toBe(handler);
  const smsReads = new Map([
    ['GET /adminapi/notify/sms/data','AdminOnePassSms.account'],
    ['GET /adminapi/notify/sms/number','AdminOnePassSms.quota'],
    ['GET /adminapi/serve/sms/temps','AdminOnePassSms.templates'],
    ['GET /adminapi/serve/sms/apply_record','AdminOnePassSms.applications'],
  ]);
  for (const [key, handler] of smsReads) expect(ledger.surfaces.admin.addedExecutable[key]).toBe(handler);
  const noticeTemplates = 'GET /adminapi/notify/sms/temp';
  expect(ledger.surfaces.admin.addedExecutable[noticeTemplates]).toBe('AdminOnePassSms.notificationTemplates');
  const archive = 'GET /adminapi/system/backup/file_list';
  expect(ledger.surfaces.admin.addedExecutable[archive]).toBe('AdminDatabaseCatalog.files');
  const collection = 'POST /adminapi/product/copy';
  expect(ledger.surfaces.admin.addedExecutable[collection]).toBe('AdminLegacyProductCopyConfig.collect');
  const imported = 'POST /adminapi/product/crawl/save';
  expect(ledger.surfaces.admin.addedExecutable[imported]).toBe('AdminLegacyProductCopyConfig.save');
  const cache = 'GET /adminapi/system/refresh_cache/cache';
  expect(ledger.surfaces.admin.addedExecutable[cache]).toBe('AdminSystemCache.clear');
  const packageRoutes = new Map([
    ['GET /adminapi/app/routine/info','AdminRoutinePackage.info'],
    ['POST /adminapi/app/routine/download','AdminRoutinePackage.download'],
  ]);
  for (const [key,handler] of packageRoutes) expect(ledger.surfaces.admin.addedExecutable[key]).toBe(handler);
  const smsLogin = 'GET /adminapi/notify/sms/is_login';
  expect(ledger.surfaces.admin.addedExecutable[smsLogin]).toBe('AdminOnePassSms.login');
  const replyCode = 'GET /adminapi/app/wechat/code_reply/:id';
  expect(ledger.surfaces.admin.addedExecutable[replyCode]).toBe('AdminLegacyWechatContent.replyCode');
  const recharge = new Map([
    ['GET /adminapi/finance/recharge/:id/refund_edit','AdminLegacyRechargeRefund.form'],
    ['PUT /adminapi/finance/recharge/:id','AdminLegacyRechargeRefund.submit'],
  ]);
  for(const [key,handler] of recharge)expect(ledger.surfaces.admin.addedExecutable[key]).toBe(handler);
  const batchExport = 'GET /adminapi/export/memberCard/:id';
  expect(ledger.surfaces.admin.addedExecutable[batchExport]).toBe('AdminLegacyMembership.exportCards');
  const cityCache = 'GET /adminapi/setting/city/clean_cache';
  expect(ledger.surfaces.admin.addedExecutable[cityCache]).toBe('AdminSystemCache.clearCity');
  const sync = new Map(['routine','wechat'].map(channel=>['GET /adminapi/app/'+channel+'/syncSubscribe','AdminWechatTemplateSync.'+channel]));
  for (const [key,handler] of sync) expect(ledger.surfaces.admin.addedExecutable[key]).toBe(handler);
  const backupDownload = 'GET /adminapi/backup/download';
  expect(ledger.surfaces.admin.addedExecutable[backupDownload]).toBe('AdminDatabaseCatalog.download');
  const storageStatus = 'PUT /adminapi/setting/config/storage/status/:id';
  expect(ledger.surfaces.admin.addedExecutable[storageStatus]).toBe('AdminStorageHistory.status');
  const review = new Map([['GET /adminapi/live/goods/audit/:id','AdminLiveGoodsReview.audit'],
    ['GET /adminapi/live/goods/resestAudit/:id','AdminLiveGoodsReview.withdraw']]);
  for(const [key,handler] of review) expect(ledger.surfaces.admin.addedExecutable[key]).toBe(handler);
  const liveCatalog = new Map([['DELETE /adminapi/live/goods/del/:id','AdminLiveCatalog.remove'],
    ['POST /adminapi/live/room/add_goods','AdminLiveCatalog.importGoods']]);
  for(const [key,handler] of liveCatalog) expect(ledger.surfaces.admin.addedExecutable[key]).toBe(handler);
  const generated = 'POST /adminapi/live/goods/create';
  expect(ledger.surfaces.admin.addedExecutable[generated]).toBe('AdminLiveCatalog.create');
  const saved = 'POST /adminapi/live/goods/add';
  expect(ledger.surfaces.admin.addedExecutable[saved]).toBe('AdminLiveCatalog.save');
  const room = 'POST /adminapi/live/room/add';
  expect(ledger.surfaces.admin.addedExecutable[room]).toBe('AdminLiveCatalog.createRoom');
  expect(additions).toHaveLength(665);
  const cardSave = 'POST /adminapi/app/wechat/card';
  expect(ledger.surfaces.admin.addedExecutable[cardSave]).toBe('AdminWechatCardSave.save');
  const beforeCardSave = additions.filter(([key])=>key!==cardSave);
  expect(beforeCardSave).toHaveLength(664);
  const smsPay = 'POST /adminapi/notify/sms/pay_code';
  expect(ledger.surfaces.admin.addedExecutable[smsPay]).toBe('AdminLegacySmsPay.issue');
  const beforeSmsPay = beforeCardSave.filter(([key])=>key!==smsPay);
  expect(beforeSmsPay).toHaveLength(663);
  const platformCashier = ['GET /adminapi/supplier/order/scan_list','GET /adminapi/supplier/order/offline_scan'];
  expect(platformCashier.map(key => ledger.surfaces.admin.addedExecutable[key]))
    .toEqual(['AdminOfflineOrder.platformList','AdminOfflineOrder.platformScan']);
  const beforeCashier = beforeSmsPay.filter(([key])=>!platformCashier.includes(key));
  expect(beforeCashier).toHaveLength(661);
  const mealCode = 'POST /adminapi/serve/pay_meal';
  expect(ledger.surfaces.admin.addedExecutable[mealCode]).toBe('AdminOnePassMealCode.issue');
  const beforeMealCode = beforeCashier.filter(([key])=>key!==mealCode);
  expect(beforeMealCode).toHaveLength(660);
  const erpImport = 'POST /adminapi/product/import_erp_product';
  expect(ledger.surfaces.admin.addedExecutable[erpImport]).toBe('AdminErpProductImport.importSheet');
  const beforeErpImport = beforeMealCode.filter(([key])=>key!==erpImport);
  expect(beforeErpImport).toHaveLength(659);
  const clearBin = 'GET /adminapi/system/clear/:type';
  expect(ledger.surfaces.admin.addedExecutable[clearBin]).toBe('AdminRecycleClear.clear');
  const beforeClearBin = beforeErpImport.filter(([key])=>key!==clearBin);
  expect(beforeClearBin).toHaveLength(658);
  const smsReminders = ['GET /adminapi/serve/sms_config/edit_basics','POST /adminapi/serve/sms_config/save_basics'];
  expect(smsReminders.map(key => ledger.surfaces.admin.addedExecutable[key])).toEqual(['AdminSmsReminder.form','AdminSmsReminder.save']);
  const beforeReminders = beforeClearBin.filter(([key]) => !smsReminders.includes(key));
  expect(beforeReminders).toHaveLength(656);
  const levelTasks = new Map([
    ['GET /adminapi/user/user_level/task/:level_id', 'AdminLevelTask.list'],
    ['PUT /adminapi/user/user_level/set_task/:id', 'AdminLevelTask.field'],
    ['PUT /adminapi/user/user_level/set_task_show/:id/:is_show', 'AdminLevelTask.show'],
    ['PUT /adminapi/user/user_level/set_task_must/:id/:is_must', 'AdminLevelTask.must'],
    ['GET /adminapi/user/user_level/create_task', 'AdminLevelTask.form'],
    ['POST /adminapi/user/user_level/save_task', 'AdminLevelTask.save'],
    ['DELETE /adminapi/user/user_level/delete_task/:id', 'AdminLevelTask.remove'],
  ]);
  for (const [key, handler] of levelTasks) expect(ledger.surfaces.admin.addedExecutable[key]).toBe(handler);
  const beforeLevelTasks = beforeReminders.filter(([key]) => !levelTasks.has(key));
  expect(beforeLevelTasks).toHaveLength(649);
  const correctionRoutes = ['GET /adminapi/finance/extract/:id/edit', 'PUT /adminapi/finance/extract/:id'];
  expect(correctionRoutes.map(key => ledger.surfaces.admin.addedExecutable[key])).toEqual([
    'AdminWithdrawalCorrection.form', 'AdminWithdrawalCorrection.update']);
  const beforeCorrections = beforeLevelTasks.filter(([key]) => !correctionRoutes.includes(key));
  expect(beforeCorrections).toHaveLength(647);
  const newsPush = 'POST /adminapi/app/wechat/push';
  expect(ledger.surfaces.admin.addedExecutable[newsPush]).toBe('AdminWechatPush.push');
  const beforeNewsPush = beforeCorrections.filter(([key]) => key !== newsPush);
  expect(beforeNewsPush).toHaveLength(646);
  const changes = ['POST /adminapi/serve/modify','POST /adminapi/serve/update_phone'];
  expect(changes.map(key=>ledger.surfaces.admin.addedExecutable[key])).toStrictEqual([
    'AdminPlatformChange.password','AdminPlatformChange.phone']);
  const beforeChanges = beforeNewsPush.filter(([key]) => !changes.includes(key));
  expect(beforeChanges).toHaveLength(644);
  const serveRegistration = 'POST /adminapi/serve/register';
  expect(ledger.surfaces.admin.addedExecutable[serveRegistration]).toBe('AdminSmsRegistration.platform');
  const beforeServeRegistration = beforeChanges.filter(([key]) => key !== serveRegistration);
  expect(beforeServeRegistration).toHaveLength(643);
  const serveLogin = 'POST /adminapi/serve/login';
  expect(ledger.surfaces.admin.addedExecutable[serveLogin]).toBe('AdminPlatformLogin.login');
  const beforeServeLogin = beforeServeRegistration.filter(([key]) => key !== serveLogin);
  expect(beforeServeLogin).toHaveLength(642);
  const registration = 'POST /adminapi/notify/sms/register';
  expect(ledger.surfaces.admin.addedExecutable[registration]).toBe('AdminSmsRegistration.register');
  const beforeRegistration = beforeServeLogin.filter(([key]) => key !== registration);
  expect(beforeRegistration).toHaveLength(641);
  const connections = ['GET /adminapi/notify/sms/logout','POST /adminapi/notify/sms/config'];
  expect(connections.map(key => ledger.surfaces.admin.addedExecutable[key])).toStrictEqual([
    'AdminSmsConnection.logout','AdminSmsConnection.configure']);
  const beforeConnections = beforeRegistration.filter(([key]) => !connections.includes(key));
  expect(beforeConnections).toHaveLength(639);
  const smsCatalog = ['GET /adminapi/notify/sms/public_temp','GET /adminapi/notify/sms/price'];
  expect(smsCatalog.map(key => ledger.surfaces.admin.addedExecutable[key])).toStrictEqual([
    'AdminOnePassSms.publicTemplates','AdminOnePassSms.price']);
  const beforeSmsCatalog = beforeConnections.filter(([key]) => !smsCatalog.includes(key));
  expect(beforeSmsCatalog).toHaveLength(637);
  const codes = ['POST /adminapi/serve/captcha','POST /adminapi/serve/checkCode','POST /adminapi/notify/sms/captcha'];
  expect(codes.map(key => ledger.surfaces.admin.addedExecutable[key])).toStrictEqual([
    'AdminOnePassCode.send','AdminOnePassCode.check','AdminOnePassCode.sms']);
  const beforeCodes = beforeSmsCatalog.filter(([key]) => !codes.includes(key));
  expect(beforeCodes).toHaveLength(634);
  const expressSetup = 'POST /adminapi/serve/opn_express';
  expect(ledger.surfaces.admin.addedExecutable[expressSetup]).toBe('AdminExpressSetup.setup');
  const beforeExpressSetup = beforeCodes.filter(([key]) => key !== expressSetup);
  expect(beforeExpressSetup).toHaveLength(633);
  const smsSettings = ['GET /adminapi/serve/sms/open','PUT /adminapi/serve/sms/sign'];
  expect(smsSettings.map(key => ledger.surfaces.admin.addedExecutable[key])).toStrictEqual([
    'AdminSmsSettings.open','AdminSmsSettings.sign']);
  const beforeSettings = beforeExpressSetup.filter(([key]) => !smsSettings.includes(key));
  expect(beforeSettings).toHaveLength(631);
  const activationKey = 'GET /adminapi/serve/open';
  expect(ledger.surfaces.admin.addedExecutable[activationKey]).toBe('AdminOnePassActivation.open');
  const beforeActivation = beforeSettings.filter(([key]) => key !== activationKey);
  expect(beforeActivation).toHaveLength(630);
  const mealsKey = 'GET /adminapi/serve/meal_list';
  expect(ledger.surfaces.admin.addedExecutable[mealsKey]).toBe('AdminServeExpress.meals');
  const beforeMeals = beforeActivation.filter(([key]) => key !== mealsKey);
  expect(beforeMeals).toHaveLength(629);
  const smsKeys = ['POST /adminapi/notify/sms/temp', 'POST /adminapi/serve/sms/apply'];
  expect(smsKeys.map(key => ledger.surfaces.admin.addedExecutable[key])).toStrictEqual([
    'AdminSmsApplication.notification', 'AdminSmsApplication.service']);
  const beforeSms = beforeMeals.filter(([key]) => !smsKeys.includes(key));
  expect(beforeSms).toHaveLength(627);
  const onePassKeys = ['GET /adminapi/serve/info', 'GET /adminapi/serve/dump_open'];
  expect(onePassKeys.map(key => ledger.surfaces.admin.addedExecutable[key])).toStrictEqual([
    'AdminServeExpress.account', 'AdminServeExpress.dumpOpen']);
  const beforeAccount = beforeSms.filter(([key]) => !onePassKeys.includes(key));
  expect(beforeAccount).toHaveLength(625);
  const promotionModeKey='GET /adminapi/agent/promoter/mode/:type';
  expect(ledger.surfaces.admin.addedExecutable[promotionModeKey]).toBe('AdminPromotionMode.read');
  const beforeMode=beforeAccount.filter(([key])=>key!==promotionModeKey);
  expect(beforeMode).toHaveLength(624);
  const imageDownloadKey='GET /adminapi/download';
  expect(ledger.surfaces.admin.addedExecutable[imageDownloadKey]).toBe('AdminAttachmentDownload.download');
  const beforeImageDownload=beforeMode.filter(([key])=>key!==imageDownloadKey);
  expect(beforeImageDownload).toHaveLength(623);
  const routeDirectory='GET /adminapi/r';
  expect(ledger.surfaces.admin.addedExecutable[routeDirectory]).toBe('AdminRouteDirectory.list');
  const beforeRouteDirectory=beforeImageDownload.filter(([key])=>key!==routeDirectory);
  expect(beforeRouteDirectory).toHaveLength(622);
  const stopQueue='GET /adminapi/queue/stop/wrong_queue/:id';
  expect(ledger.surfaces.admin.addedExecutable[stopQueue]).toBe('AdminManualQueueRetry.stop');
  const beforeStop=beforeRouteDirectory.filter(([key])=>key!==stopQueue);
  expect(beforeStop).toHaveLength(621);
  const retry='GET /adminapi/queue/again/do_queue/:id/:type';
  expect(ledger.surfaces.admin.addedExecutable[retry]).toBe('AdminManualQueueRetry.retry');
  const beforeRetry=beforeStop.filter(([key])=>key!==retry);
  expect(beforeRetry).toHaveLength(620);
  const inventory='PUT /adminapi/setting/config/storage/synch/:type';
  expect(ledger.surfaces.admin.addedExecutable[inventory]).toBe('AdminStorageInventory.sync');
  const beforeInventory=beforeRetry.filter(([key])=>key!==inventory);
  expect(beforeInventory).toHaveLength(619);
  const cancellation='POST /adminapi/order/delivery_order/cancel/:id';
  expect(ledger.surfaces.admin.addedExecutable[cancellation]).toBe('AdminCityCancelForm.cancel');
  const beforeCancellation=beforeInventory.filter(([key])=>key!==cancellation);
  expect(beforeCancellation).toHaveLength(618);
  const definitions = new Map([['POST /adminapi/system/timer/save','AdminShelfSchedule.save'],
    ['POST /adminapi/system/timer/update/:id','AdminShelfSchedule.update']]);
  for(const [key,handler] of definitions)expect(ledger.surfaces.admin.addedExecutable[key]).toBe(handler);
  const beforeDefinitions=beforeCancellation.filter(([key])=>!definitions.has(key));
  expect(beforeDefinitions).toHaveLength(616);
  const shelf = 'GET /adminapi/system/timer/set_show/:id/:is_show';
  expect(ledger.surfaces.admin.addedExecutable[shelf]).toBe('AdminShelfTimer.setOpen');
  const beforeShelf = beforeDefinitions.filter(([key])=>key!==shelf);
  expect(beforeShelf).toHaveLength(615);
  const warm = 'POST /adminapi/system/hot_product_stock';
  expect(ledger.surfaces.admin.addedExecutable[warm]).toBe('AdminMarketingStock.warm');
  const beforeWarm = beforeShelf.filter(([key])=>key!==warm);
  expect(beforeWarm).toHaveLength(614);
  const storeLogin = 'GET /adminapi/store/store/login/:id';
  expect(ledger.surfaces.admin.addedExecutable[storeLogin]).toBe('PrimaryStoreLogin.entry');
  const beforeStoreLogin = beforeWarm.filter(([key])=>key!==storeLogin);
  expect(beforeStoreLogin).toHaveLength(613);
  const record = 'GET /adminapi/serve/record';
  expect(ledger.surfaces.admin.addedExecutable[record]).toBe('AdminServeExpress.records');
  const beforeRecord = beforeStoreLogin.filter(([key]) => key !== record);
  expect(beforeRecord).toHaveLength(612);
  const directStorage = 'GET /adminapi/setting/config/storage/save_type/:type';
  expect(ledger.surfaces.admin.addedExecutable[directStorage]).toBe('AdminDirectStorage.restore');
  const beforeDirectStorage = beforeRecord.filter(([key]) => key !== directStorage);
  expect(beforeDirectStorage).toHaveLength(611);
  const supplierLogin = 'GET /adminapi/supplier/supplier/login/:id';
  expect(ledger.surfaces.admin.addedExecutable[supplierLogin]).toBe('AdminSupplierLogin.entry');
  const beforeSupplierLogin = beforeDirectStorage.filter(([key]) => key !== supplierLogin);
  expect(beforeSupplierLogin).toHaveLength(610);
  const kefuLogin = 'GET /adminapi/app/wechat/kefu/login/:id';
  expect(ledger.surfaces.admin.addedExecutable[kefuLogin]).toBe('AdminKefuLogin.entry');
  const beforeKefuLogin = beforeSupplierLogin.filter(([key]) => key !== kefuLogin);
  expect(beforeKefuLogin).toHaveLength(609);
  const removeUser = 'DELETE /adminapi/user/user/:id';
  expect(ledger.surfaces.admin.addedExecutable[removeUser]).toBe('AdminUserRemoval.remove');
  const beforeRemoval = beforeKefuLogin.filter(([key]) => key !== removeUser);
  expect(beforeRemoval).toHaveLength(608);
  const purge = 'DELETE /adminapi/product/product/thorough/:id';
  expect(ledger.surfaces.admin.addedExecutable[purge]).toBe('AdminProductPurge.thorough');
  const beforePurge = beforeRemoval.filter(([key]) => key !== purge);
  expect(beforePurge).toHaveLength(607);
  const cancelForm = 'GET /adminapi/order/delivery_order/cancelForm/:id';
  expect(ledger.surfaces.admin.addedExecutable[cancelForm]).toBe('AdminCityCancelForm.form');
  const beforeForm = beforePurge.filter(([key]) => key !== cancelForm);
  expect(beforeForm).toHaveLength(606);
  const itemRefund = 'POST /adminapi/order/open/refund/:id';
  expect(ledger.surfaces.admin.addedExecutable[itemRefund]).toBe('AdminLegacyRefundForm.selected');
  const beforeItemRefund = beforeForm.filter(([key]) => key !== itemRefund);
  expect(beforeItemRefund).toHaveLength(605);
  const points = new Map([
    ['GET /adminapi/marketing/point_record', 'AdminPointRecord.list'],
    ['POST /adminapi/marketing/point_record/remark/:id', 'AdminPointRecord.remark'],
  ]);
  for (const [key, handler] of points) expect(ledger.surfaces.admin.addedExecutable[key]).toBe(handler);
  const beforePoints = beforeItemRefund.filter(([key]) => !points.has(key));
  expect(beforePoints).toHaveLength(603);
  const supervision = new Map([
    ['GET /adminapi/app/wechat/kefu/record/:id', 'AdminServiceConversation.records'],
    ['GET /adminapi/app/wechat/kefu/chat_list', 'AdminServiceConversation.dialogue'],
  ]);
  for (const [key, handler] of supervision) expect(ledger.surfaces.admin.addedExecutable[key]).toBe(handler);
  const beforeSupervision = beforePoints.filter(([key]) => !supervision.has(key));
  expect(beforeSupervision).toHaveLength(601);
  const queueClear='GET /adminapi/queue/del/wrong_queue/:id/:type';
  expect(ledger.surfaces.admin.addedExecutable[queueClear]).toBe('AdminLegacyQueueClear.clear');
  const beforeQueueClear=beforeSupervision.filter(([key])=>key!==queueClear);
  expect(beforeQueueClear).toHaveLength(600);
  const timerDelete='GET /adminapi/system/timer/del/:id';
  expect(ledger.surfaces.admin.addedExecutable[timerDelete]).toBe('AdminLegacyTimerDeletion.remove');
  const beforeTimerDelete=beforeQueueClear.filter(([key])=>key!==timerDelete);
  expect(beforeTimerDelete).toHaveLength(599);
  const cityRecordRemoval='DELETE /adminapi/order/delivery_order/:id';
  expect(ledger.surfaces.admin.addedExecutable[cityRecordRemoval]).toBe('AdminCityDeliveryRemoval.remove');
  const beforeCityRecordRemoval=beforeTimerDelete.filter(([key])=>key!==cityRecordRemoval);
  expect(beforeCityRecordRemoval).toHaveLength(598);
  const shipmentCancel='POST /adminapi/order/shipment_cancel_order/:id';
  expect(ledger.surfaces.admin.addedExecutable[shipmentCancel]).toBe('AdminLegacyMerchantShipment.cancel');
  const beforeShipmentCancel=beforeCityRecordRemoval.filter(([key])=>key!==shipmentCancel);
  expect(beforeShipmentCancel).toHaveLength(597);
  const uploadOrigin='POST /adminapi/system/replace_site_url';
  expect(ledger.surfaces.admin.addedExecutable[uploadOrigin]).toBe('AdminUploadOrigin.replace');
  const beforeUploadOrigin=beforeShipmentCancel.filter(([key])=>key!==uploadOrigin);
  expect(beforeUploadOrigin).toHaveLength(596);
  const logArchive='GET /adminapi/system/refresh_cache/log';
  expect(ledger.surfaces.admin.addedExecutable[logArchive]).toBe('AdminSystemLogArchive.clear');
  const beforeLogArchive=beforeUploadOrigin.filter(([key])=>key!==logArchive);
  expect(beforeLogArchive).toHaveLength(595);
  const rechargeDeletion='DELETE /adminapi/finance/recharge/:id';
  expect(ledger.surfaces.admin.addedExecutable[rechargeDeletion]).toBe('AdminRechargeDeletion.remove');
  const beforeRechargeDeletion=beforeLogArchive.filter(([key])=>key!==rechargeDeletion);
  expect(beforeRechargeDeletion).toHaveLength(594);
  const profileRoutes=['GET /adminapi/setting/config/storage/form/:type','POST /adminapi/setting/config/storage/config'];
  expect(profileRoutes.map(key=>ledger.surfaces.admin.addedExecutable[key])).toEqual([
    'AdminStorageProfile.form','AdminStorageProfile.save',
  ]);
  const beforeStorageProfile=beforeRechargeDeletion.filter(([key])=>!profileRoutes.includes(key));
  expect(beforeStorageProfile).toHaveLength(592);
  const archiveRoutes=['PUT /adminapi/system/backup/backup','POST /adminapi/system/backup/import'];
  expect(archiveRoutes.map(key=>ledger.surfaces.admin.addedExecutable[key])).toEqual([
    'AdminDatabaseCatalog.backup','AdminDatabaseCatalog.restore',
  ]);
  const beforeTableArchive=beforeStorageProfile.filter(([key])=>!archiveRoutes.includes(key));
  expect(beforeTableArchive).toHaveLength(590);
  const maintenance=['optimize','repair'].map(op=>'PUT /adminapi/system/backup/'+op);
  expect(maintenance.map(key=>ledger.surfaces.admin.addedExecutable[key])).toEqual([
    'AdminDatabaseCatalog.optimize','AdminDatabaseCatalog.repair',
  ]);
  const beforeMaintenance=beforeTableArchive.filter(([key])=>!maintenance.includes(key));
  expect(beforeMaintenance).toHaveLength(588);
  const chatCreate = 'POST /adminapi/work/group_template_chat';
  expect(ledger.surfaces.admin.addedExecutable[chatCreate]).toBe('AdminLegacyWorkDirectory.createTemplate');
  const beforeChatCreate = beforeMaintenance.filter(([key])=>key!==chatCreate);
  expect(beforeChatCreate).toHaveLength(587);
  const channelCreate = 'POST /adminapi/work/channel/code';
  expect(ledger.surfaces.admin.addedExecutable[channelCreate]).toBe('AdminLegacyWorkDirectory.createChannel');
  const beforeChannelCreate = beforeChatCreate.filter(([key])=>key!==channelCreate);
  expect(beforeChannelCreate).toHaveLength(586);
  const reminder = 'POST /adminapi/work/group_template/sendMessage';
  expect(ledger.surfaces.admin.addedExecutable[reminder]).toBe('AdminWorkTemplateHistory.remind');
  const beforeReminder = beforeChannelCreate.filter(([key])=>key!==reminder);
  expect(beforeReminder).toHaveLength(585);
  const chatDelete = 'DELETE /adminapi/work/group_template_chat/:id';
  expect(ledger.surfaces.admin.addedExecutable[chatDelete]).toBe('AdminWorkTemplateHistory.remove');
  const beforeChatDelete = beforeReminder.filter(([key])=>key!==chatDelete);
  expect(beforeChatDelete).toHaveLength(584);
  const erase = 'DELETE /adminapi/system/backup/del_file';
  expect(ledger.surfaces.admin.addedExecutable[erase]).toBe('AdminDatabaseCatalog.erase');
  const beforeErase = beforeChatDelete.filter(([key])=>key!==erase);
  expect(beforeErase).toHaveLength(583);
  const followers = 'GET /adminapi/user/user/syncUsers';
  expect(ledger.surfaces.admin.addedExecutable[followers]).toBe('AdminWechatFollowerSync.sync');
  const beforeFollowers = beforeErase.filter(([key])=>key!==followers);
  expect(beforeFollowers).toHaveLength(582);
  const crawl = 'POST /adminapi/product/crawl';
  expect(ledger.surfaces.admin.addedExecutable[crawl]).toBe('AdminLegacyProductCopyConfig.crawl');
  const beforeCrawl = beforeFollowers.filter(([key])=>key!==crawl);
  expect(beforeCrawl).toHaveLength(581);
  const push = new Map([
    ['POST /adminapi/setting/system_out/text_out_url','AdminOutPush.probe'],
    ['PUT /adminapi/setting/system_out/set_up/:id','AdminOutPush.save'],
  ]);
  for (const [key,handler] of push) expect(ledger.surfaces.admin.addedExecutable[key]).toBe(handler);
  const beforePush = beforeCrawl.filter(([key])=>!push.has(key));
  expect(beforePush).toHaveLength(579);
  const storageCreation = new Map([
    ['GET /adminapi/setting/config/storage/create/:type','AdminStorageCreation.form'],
    ['POST /adminapi/setting/config/storage/:type','AdminStorageCreation.save'],
  ]);
  for (const [key,handler] of storageCreation) expect(ledger.surfaces.admin.addedExecutable[key]).toBe(handler);
  const beforeCreation = beforePush.filter(([key])=>!storageCreation.has(key));
  expect(beforeCreation).toHaveLength(577);
  const offline = new Map([
    ['POST /adminapi/order/pay_offline/:id', 'AdminLegacyOfflinePayment.confirm'],
    ['POST /adminapi/supplier/order/pay_offline/:id', 'AdminLegacyOfflinePayment.confirmSupplier'],
  ]);
  for (const [key,handler] of offline) expect(ledger.surfaces.admin.addedExecutable[key]).toBe(handler);
  const beforeOffline = beforeCreation.filter(([key])=>!offline.has(key));
  expect(beforeOffline).toHaveLength(575);
  const beforeRoom = beforeOffline.filter(([key])=>key!==room);
  expect(beforeRoom).toHaveLength(574);
  const beforeSave = beforeRoom.filter(([key])=>key!==saved);
  expect(beforeSave).toHaveLength(573);
  const beforeGeneration = beforeSave.filter(([key])=>key!==generated);
  expect(beforeGeneration).toHaveLength(572);
  const beforeCatalog = beforeGeneration.filter(([key])=>!liveCatalog.has(key));
  expect(beforeCatalog).toHaveLength(570);
  const beforeReview = beforeCatalog.filter(([key])=>!review.has(key));
  expect(beforeReview).toHaveLength(568);
  const beforeStatus = beforeReview.filter(([key])=>key!==storageStatus);
  expect(beforeStatus).toHaveLength(567);
  const beforeDownload = beforeStatus.filter(([key])=>key!==backupDownload);
  expect(beforeDownload).toHaveLength(566);
  const beforeSync = beforeDownload.filter(([key])=>!sync.has(key));
  expect(beforeSync).toHaveLength(564);
  const beforeCityCache = beforeSync.filter(([key])=>key!==cityCache);
  expect(beforeCityCache).toHaveLength(563);
  const beforeCards = beforeCityCache.filter(([key])=>key!==batchExport);
  expect(beforeCards).toHaveLength(562);
  const beforeRecharge=beforeCards.filter(([key])=>!recharge.has(key));
  expect(beforeRecharge).toHaveLength(560);
  const beforeReplyCode = beforeRecharge.filter(([key]) => key !== replyCode);
  expect(beforeReplyCode).toHaveLength(559);
  const beforeLogin = beforeReplyCode.filter(([key]) => key !== smsLogin);
  expect(beforeLogin).toHaveLength(558);
  const beforePackages = beforeLogin.filter(([key]) => !packageRoutes.has(key));
  expect(beforePackages).toHaveLength(556);
  const beforeCache = beforePackages.filter(([key]) => key !== cache);
  expect(beforeCache).toHaveLength(555);
  const beforeImport = beforeCache.filter(([key]) => key !== imported);
  expect(beforeImport).toHaveLength(554);
  const beforeCollection = beforeImport.filter(([key]) => key !== collection);
  expect(beforeCollection).toHaveLength(553);
  const beforeArchive = beforeCollection.filter(([key]) => key !== archive);
  expect(beforeArchive).toHaveLength(552);
  const beforeNoticeTemplates = beforeArchive.filter(([key]) => key !== noticeTemplates);
  expect(beforeNoticeTemplates).toHaveLength(551);
  const beforeSmsReads = beforeNoticeTemplates.filter(([key]) => !smsReads.has(key));
  expect(beforeSmsReads).toHaveLength(547);
  const beforeDirectory = beforeSmsReads.filter(([key]) => !directory.has(key));
  expect(beforeDirectory).toHaveLength(545);
  const beforeGroupRemoval = beforeDirectory.filter(([key]) => key !== groupRemoval);
  expect(beforeGroupRemoval).toHaveLength(544);
  const beforeCityRemoval = beforeGroupRemoval.filter(([key]) => key !== cityRemoval);
  expect(beforeCityRemoval).toHaveLength(543);
  const beforeConfigImage = beforeCityRemoval.filter(([key]) => key !== configImage);
  expect(beforeConfigImage).toHaveLength(542);
  const beforeFiles = beforeConfigImage.filter(([key]) => key !== fileHistory);
  expect(beforeFiles).toHaveLength(541);
  const beforeStorage = beforeFiles.filter(([key]) => !storage.has(key));
  expect(beforeStorage).toHaveLength(538);
  const beforeCities = beforeStorage.filter(([key]) => !cities.has(key));
  expect(beforeCities).toHaveLength(535);
  const previous = beforeCities.filter(([key]) => !catalog.has(key));
  expect(previous).toHaveLength(533);
  const original = previous.filter(([key]) => key !== videoKeys && key !== cardFile && key !== upload && !accounts.has(key) && key !== shops && !integralRefunds.has(key) && !channelWrites.has(key) && key !== configRemoval && key !== onlineImage && !scans.has(key) && key !== smsRecord && key !== diyCode && !dispatch.has(key) && !reminders.includes(key) && !approvals.has(key) && key !== copyConfig && key !== channelClients && key !== smsForm && !shipment.has(key) && !orderMutations.has(key) && key !== daily && !delivery.has(key)
    && key !== groupEdit && key !== groupUpdate && key !== rename && key !== save && key !== remove && key !== move && key !== saveInfo
    && key !== removeRoutine && key !== removeWechat && key !== home && key !== quick && key !== sortProduct && key !== productGroup
    && key !== setDefault && key !== recover && key !== saveDiy && key !== deleteDiy && key !== welcome && !Object.hasOwn(ledger.adminSupportingReads, key));
  expect(original).toHaveLength(454);
  expect(createHash('sha256').update(JSON.stringify([...original].sort())).digest('hex'))
    .toBe('a5232c5b063a7cb1a27a0985185e5b74efd51dc413185a91cf86623be301ae01');
  for (const [key,handler] of phoneRoutes) {
    expect(ledger.surfaces.admin.addedExecutable[key]).toBe('AdminPhoneAccess.'+handler);
    expect(adminapiRoutes.routes.filter(row=>row.path===key.slice('POST /adminapi'.length)).map(row=>[row.method,row.handler]))
      .toStrictEqual([['POST',privateExactAdminWrite],['POST',AdminPhoneAccess[handler]]]);
  }
  for (const [key,handler] of smsRoutes) {
    expect(ledger.surfaces.admin.addedExecutable[key]).toBe('AdminController.'+handler);
    expect(adminapiRoutes.routes.filter(row=>row.path===key.slice('POST /adminapi'.length)).map(row=>[row.method,row.handler]))
      .toStrictEqual([['POST',privateExactAdminWrite],['POST',AdminController[handler]]]);
  }
  for (const [method,path,handler,guard] of [
    ['GET','/captcha_pro','imageCode',privateExactAdminRead],
    ['GET','/ajcaptcha','challenge',privateExactAdminRead],
    ['POST','/ajcheck','verify',privateExactAdminWrite],
    ['POST','/is_captcha','enabled',privateExactAdminWrite],
  ] as const) {
    const key = method + ' /adminapi' + path;
    if (path !== '/is_captcha') expect(ledger.surfaces.admin.addedExecutable[key]).toBe('AdminLoginCaptcha.'+handler);
    expect(adminapiRoutes.routes.filter(row=>row.path===path).map(row=>[row.method,row.handler]))
      .toStrictEqual([[method,guard],[method,AdminLoginCaptcha[handler]]]);
  }
  expect(ledger.surfaces.admin.addedExecutable[branding]).toBe('AdminLoginBranding.info');
  const routes = adminapiRoutes.routes.filter(row => row.path === '/login/info');
  expect(routes.map(row => [row.method, row.handler])).toStrictEqual([['GET',privateExactAdminRead],['GET',loginInfo]]);
});
const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
app.onError(errorHandler);
app.route('/adminapi', adminapiRoutes);
const adminAuth = adminapiRoutes.routes.find(route => route.method === 'GET' && route.path === '/order/list')!.handler;

it('binds each protected operation to the shared authentication middleware followed by a callable handler', () => {
  expect(typeof adminAuth).toBe('function');
  expect(additions.length).toBeGreaterThan(0);
  for (const [key, name] of additions) {
    const [method, template] = key.split(' ');
    const path = template === '/adminapi/diy/save/[:id]' ? '/adminapi/diy/save/:id?' : template;
    const handlers = adminapiRoutes.routes.filter(route => route.method === method && '/adminapi' + route.path === path)
      .map(route => route.handler);
    expect(handlers.length, key).toBeGreaterThanOrEqual(2);
    expect(handlers.filter(handler => handler === adminAuth), key).toHaveLength(1);
    expect(handlers.at(-2), key).toBe(adminAuth);
    for (const handler of handlers) expect(typeof handler, key + ' ' + name).toBe('function');
    expect(handlers.at(-1), key).not.toBe(adminAuth);
  }
});

it('rejects each protected live request without an Admin token before opening any business or network session', async () => {
  const network = vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No network'));
  try {
    const anonymousPhone = await app.request('/adminapi/file/scan/upload', { method: 'POST' }, {} as Env);
    expect(await anonymousPhone.json()).toMatchObject({ status: ApiErrorCode.ERR_LOGIN, data: null });
    for (const [key] of additions) {
      const [method, template] = key.split(' ');
      if (key === 'POST /adminapi/diy/save/[:id]') {
        const create = await app.request('/adminapi/diy/save', { method }, {} as Env);
        expect(await create.json()).toMatchObject({ status: ApiErrorCode.ERR_LOGIN, data: null });
      }
      const path = template.replace('/[:id]', '/:id').replace(/:\w+/gu, param => {
        if (template === '/adminapi/export/batchOrderDelivery/:id/:queueType/:cacheType') {
          if (param === ':queueType') return '7';
          if (param === ':cacheType') return '3';
        }
        if (param === ':type' && template === '/adminapi/system/clear/:type') return 'recycle';
        if (param === ':type' && template === '/adminapi/setting/notification/set_status/:type/:status/:id') return 'is_system';
        if (param === ':type' && template === '/adminapi/setting/config/edit_new_build/:type') return 'city_deliver';
        if (param === ':type' && template === '/adminapi/marketing/promotions/save/:type/:id') return '3';
        if (param === ':type' && template === '/adminapi/queue/again/do_queue/:id/:type') return '7';
        if (param === ':type' && template.startsWith('/adminapi/setting/config/storage/')) return '2';
        if (param === ':type' && template === '/adminapi/setting/config/user/:type') return 'register';
        if (param === ':type' && template === '/adminapi/diy/groom_list/:type') return '1';
        if (param === ':type' && template.includes('/diy/')) return 'color_change';
        return '1';
      });
      const response = await app.request(path + (targets.get(template) ?? ''), { method }, {} as Env);
      const body = await response.json() as { status: number; data: unknown };
      expect(body.status, key + ' ' + JSON.stringify(body)).toBe(ApiErrorCode.ERR_LOGIN);
      expect(body.data, key).toBeNull();
    }
    expect(network).not.toHaveBeenCalled();
  } finally { network.mockRestore(); }
});
