import * as AdminWechatOpen from "@/controllers/api/v1/AdminWechatOpenController";
import * as AdminWechatApp from '@/controllers/api/v1/AdminWechatAppController';
import * as AdminWechatRoutine from '@/controllers/api/v1/AdminWechatRoutineController';
import * as AdminPcBase from '@/controllers/api/v1/AdminPcBaseController';
import * as AdminWechatBasics from "@/controllers/api/v1/AdminWechatBasicsController";
import * as AdminWechatBase from "@/controllers/api/v1/AdminWechatBaseController";
import * as AdminWechatMenu from "@/controllers/api/v1/AdminWechatMenuController";
import * as ProductLabelAuthor from '@/controllers/api/v1/AdminProductLabelAuthorController';
import * as UserLabelAuthor from '@/controllers/api/v1/AdminUserLabelAuthorController';
import * as AdminLevelTask from '@/controllers/api/v1/AdminLevelTaskController';
import * as AdminLegacyLevelField from '@/controllers/api/v1/AdminLegacyLevelFieldController';
import * as AdminLegacyLevelDetail from '@/controllers/api/v1/AdminLegacyLevelDetailController';
import * as LevelAuthor from '@/controllers/api/v1/AdminLevelAuthorController';
import * as LevelAttachment from '@/controllers/api/v1/AdminLevelAttachmentController';
import * as AdminLegacyExpress from '@/controllers/api/v1/AdminLegacyExpressController';
import * as ExpressAuthor from '@/controllers/api/v1/AdminExpressController';
/**
 * Admin 前端兼容路由 (VUE_APP_API_URL 指向 Workers)
 *
 * PHP 原版: baseURL = {origin}/adminapi, 请求路径 = /order/list 等
 * Workers:   已有 /api/admin/order/list 等接口
 *
 * 这个文件把 /adminapi/<module>/<action> 映射到现有的 admin 处理函数,
 * 让 Vue2 前端零改动即可对接。
 *
 * 映射表 (已实现的 admin 端点):
 *   POST /adminapi/login              → adminLogin
 *   GET  /adminapi/home/header        → 首页四项统计卡片
 *   GET  /adminapi/home/order         → 订单金额/数量周期图
 *   GET  /adminapi/home/user          → 30 天新增用户与消费分层
 *   GET  /adminapi/home/rank          → PHP 兼容空排行
 *   GET  /adminapi/product/list       → adminProductList
 *   GET  /adminapi/product/detail/:id → adminProductDetail
 *   POST /adminapi/product/add        → adminProductCreate
 *   POST /adminapi/product/set_show/:id → adminProductSetShow
 *   GET  /adminapi/order/chart        → adminOrderChart
 *   GET  /adminapi/order/list         → adminOrderList
 *   GET  /adminapi/order/detail/:id   → adminOrderDetail
 *   POST /adminapi/order/remark/:id   → adminOrderRemark
 *   GET  /adminapi/user/list          → adminUserList
 *   GET  /adminapi/user/info/:id      → adminUserInfo
 *   GET  /adminapi/setting/config/:menuName → adminConfigGet
 *
 * 未实现端点返回 501, 前端会提示"接口未迁移"。
 */
import { Hono } from "hono";
import { privateRefundOperationResponse, retiredAdminRefundMutation as adminRefundMutationUnavailable } from '@/controllers/api/v1/AdminRefundOperationController';
import * as ShippingCreation from '@/controllers/product/ShippingTemplateCreationController';
import * as AdminLegacyCatalogExport from '@/controllers/api/v1/AdminLegacyCatalogExportController';
import * as AdminLegacyFinanceExport from '@/controllers/api/v1/AdminLegacyFinanceExportController';
import * as AdminDivisionForm from '@/controllers/api/v1/AdminLegacyDivisionFormController';
import * as AdminLegacyIntegralProduct from '@/controllers/api/v1/AdminLegacyIntegralProductController';
import * as AdminPromotionMode from '@/controllers/api/v1/AdminPromotionModeController';
import * as AdminPromoterDirectory from '@/controllers/api/v1/AdminLegacyPromoterDirectoryController';
import * as AdminLegacyDiyDefaults from '@/controllers/api/v1/AdminLegacyDiyDefaultsController';
import * as AdminLegacyDiySave from '@/controllers/api/v1/AdminLegacyDiySaveController';
import * as AdminLegacyDiyDelete from '@/controllers/api/v1/AdminLegacyDiyDeleteController';
import * as AdminLegacyDiyHome from '@/controllers/api/v1/AdminLegacyDiyHomeController';
import * as AdminLegacyDiyRename from '@/controllers/api/v1/AdminLegacyDiyRenameController';
import * as AdminLegacyCouponGrant from '@/controllers/api/v1/AdminLegacyCouponGrantController';
import * as AdminLegacyMembershipDuration from '@/controllers/api/v1/AdminLegacyMembershipDurationController';
import * as AdminLegacyUserCreate from '@/controllers/api/v1/AdminLegacyUserCreateController';
import * as AdminLegacyUserBatch from '@/controllers/api/v1/AdminLegacyUserBatchController';
import * as AdminLegacyUserLevelGrant from '@/controllers/api/v1/AdminLegacyUserLevelGrantController';
import * as AdminLegacyShortVideo from '@/controllers/api/v1/AdminLegacyShortVideoController';
import * as AdminLegacyUserProfile from '@/controllers/api/v1/AdminLegacyUserProfileController';
import * as AdminLegacyNotificationWrite from '@/controllers/api/v1/AdminLegacyNotificationWriteController';
import * as AdminLegacyProductAttributes from '@/controllers/api/v1/AdminLegacyProductAttributesController';
import * as AdminSupplierDelivery from '@/controllers/api/v1/AdminSupplierDeliveryController';
import { createAdminRouteDirectory } from '@/controllers/api/v1/AdminRouteDirectoryController';
import * as AdminManualQueueRetry from '@/controllers/api/v1/AdminManualQueueRetryController';
import * as AdminLegacyQueueClear from '@/controllers/api/v1/AdminLegacyQueueClearController';
import * as AdminShelfSchedule from '@/controllers/api/v1/AdminShelfScheduleController';
import * as AdminShelfTimer from '@/controllers/api/v1/AdminShelfTimerController';
import * as AdminLegacyTimerDeletion from '@/controllers/api/v1/AdminLegacyTimerDeletionController';
import * as AdminCityDeliveryRemoval from '@/controllers/api/v1/AdminCityDeliveryRemovalController';
import * as AdminLegacyMerchantShipment from '@/controllers/api/v1/AdminLegacyMerchantShipmentController';
import * as AdminExpressSetup from '@/controllers/api/v1/AdminExpressSetupController';
import * as AdminOnePassMealCode from '@/controllers/api/v1/AdminOnePassMealCodeController';
import * as AdminOnePassActivation from '@/controllers/api/v1/AdminOnePassActivationController';
import * as AdminServeExpress from '@/controllers/api/v1/AdminServeExpressController';
import * as AdminLegacyWaybill from '@/controllers/api/v1/AdminLegacyWaybillController';
import * as AdminLegacyOrderTracking from '@/controllers/api/v1/AdminLegacyOrderTrackingController';
import * as AdminLegacyDiyCode from '@/controllers/api/v1/AdminLegacyDiyCodeController';
import * as AdminLegacyDiySelector from '@/controllers/api/v1/AdminLegacyDiySelectorController';
import * as AdminLegacyProductCopyConfig from '@/controllers/api/v1/AdminLegacyProductCopyConfigController';
import * as AdminCardFile from '@/controllers/api/v1/AdminVirtualCardFileController';
import * as AdminLegacyProductActivity from '@/controllers/api/v1/AdminLegacyProductActivityController';
import * as AdminServiceConversation from '@/controllers/api/v1/AdminServiceConversationController';
import * as AdminSupplierLogin from '@/controllers/api/v1/AdminSupplierLoginController';
import * as AdminKefuLogin from '@/controllers/api/v1/AdminKefuLoginController';
import * as AdminServiceDirectory from '@/controllers/api/v1/AdminLegacyServiceDirectoryController';
import * as AdminLegacyReturnApproval from '@/controllers/api/v1/AdminLegacyReturnApprovalController';
import * as AdminLegacyRefundDecision from '@/controllers/api/v1/AdminLegacyRefundDecisionController';
import * as AdminLegacyRefundForm from '@/controllers/api/v1/AdminLegacyRefundFormController';
import * as AdminWorkClientCount from '@/controllers/api/v1/AdminLegacyWorkClientCountController';
import * as AdminWorkHistory from '@/controllers/api/v1/AdminLegacyWorkHistoryController';
import * as AdminWorkTemplateHistory from '@/controllers/api/v1/AdminLegacyWorkTemplateHistoryController';
import * as AdminWorkMomentResult from '@/controllers/api/v1/AdminLegacyWorkMomentResultController';
import * as AdminWorkCategory from '@/controllers/api/v1/AdminLegacyWorkChannelCategoryController';
import * as AdminWithdrawalCorrection from '@/controllers/api/v1/AdminWithdrawalCorrectionController';
import * as AdminWithdrawalRemark from '@/controllers/api/v1/AdminLegacyWithdrawalRemarkController';
import * as AdminLegacyWorkDirectory from '@/controllers/api/v1/AdminLegacyWorkDirectoryController';
import * as AdminLegacyProductExport from '@/controllers/api/v1/AdminLegacyProductExportController';
import * as AdminLegacyReferenceExport from '@/controllers/api/v1/AdminLegacyReferenceExportController';
import * as AdminLegacyOrderExport from '@/controllers/api/v1/AdminLegacyOrderExportController';
import * as AdminDivisionOrderExport from '@/controllers/api/v1/AdminDivisionOrderExportController';
import * as AdminLegacyLogout from '@/controllers/api/v1/AdminLegacyLogoutController';
import * as AdminCopyrightSettings from '@/controllers/api/v1/AdminCopyrightSettingsController';
import * as AdminLoginCaptcha from "@/controllers/api/v1/AdminLoginCaptchaController";
import * as AdminLoginBranding from '@/controllers/api/v1/AdminLoginBrandingController';
import * as AdminLegacyHeader from '@/controllers/api/v1/AdminLegacyHeaderController';
import * as AdminConfigImage from '@/controllers/api/v1/AdminConfigImageController';
import * as AdminPresentation from '@/controllers/api/v1/AdminLegacyPresentationController';
import * as AdminLegacyCityDeliveryForm from '@/controllers/api/v1/AdminLegacyCityDeliveryFormController';
import * as AdminLegacyUserSettings from '@/controllers/api/v1/AdminLegacyUserSettingsController';
import * as AdminSupplierOrderEdit from '@/controllers/api/v1/AdminSupplierOrderEditController';
import * as AdminLegacyAgentLevelGift from '@/controllers/api/v1/AdminLegacyAgentLevelGiftController';
import * as AdminLegacyBrokerageRates from '@/controllers/api/v1/AdminLegacyBrokerageRatesController';
import * as AdminLegacyIntegralSettings from '@/controllers/api/v1/AdminLegacyIntegralSettingsController';
import * as AdminLegacyConfigDefinition from '@/controllers/api/v1/AdminLegacyConfigDefinitionController';
import * as AdminLegacyConfigNavigation from '@/controllers/api/v1/AdminLegacyConfigNavigationController';
import * as AdminManualBatchDispatch from '@/controllers/api/v1/AdminManualBatchDispatchController';
import * as AdminLegacyDispatch from '@/controllers/api/v1/AdminLegacyDispatchController';
import * as AdminSupplierDeliveryReminder from '@/controllers/api/v1/AdminSupplierDeliveryReminderController';
import * as AdminLegacyOfflinePayment from '@/controllers/api/v1/AdminLegacyOfflinePaymentController';
import * as AdminLegacyOrderReceipt from '@/controllers/api/v1/AdminLegacyOrderReceiptController';
import * as AdminLegacyOrderDeletion from '@/controllers/api/v1/AdminLegacyOrderDeletionController';
import * as AdminLegacyOrderDistribution from '@/controllers/api/v1/AdminLegacyOrderDistributionController';
import * as AdminOrderIntegral from '@/controllers/api/v1/AdminLegacyOrderIntegralRefundController';
import * as AdminLegacyOrderRefusal from '@/controllers/api/v1/AdminLegacyOrderRefusalController';
import * as AdminLegacyRemark from '@/controllers/api/v1/AdminLegacyRemarkController';
import * as AdminLegacyOrderPickingSheet from '@/controllers/api/v1/AdminLegacyOrderPickingSheetController';
import * as AdminLegacyMarketingForm from '@/controllers/api/v1/AdminLegacyMarketingFormController';
import * as AdminPosterImages from '@/controllers/api/v1/AdminPosterImagesController';
import * as AdminOrderImages from '@/controllers/api/v1/AdminOrderImagesController';
import * as AdminUserMenuGroup from '@/controllers/api/v1/AdminUserMenuGroupController';
import * as AdminSeckillGroup from '@/controllers/api/v1/AdminSeckillGroupController';
import * as AdminGroupHistory from '@/controllers/api/v1/AdminGroupHistoryController';
import * as AdminLegacyGroupCatalog from '@/controllers/api/v1/AdminLegacyGroupCatalogController';
import * as AdminLegacyCmsForm from '@/controllers/api/v1/AdminLegacyCmsFormController';
import * as AdminRoutinePackage from '@/controllers/api/v1/AdminRoutinePackageController';
import * as AdminWechatTemplateSync from '@/controllers/api/v1/AdminWechatTemplateSyncController';
import * as AdminLegacyWechatTemplateWrite from '@/controllers/api/v1/AdminLegacyWechatTemplateWriteController';
import * as AdminLegacyWechatQrcodeInfoController from '@/controllers/api/v1/AdminLegacyWechatQrcodeInfoController';
import * as AdminLegacyWechatTemplate from '@/controllers/api/v1/AdminLegacyWechatTemplateController';
import * as AdminLegacySpeechcraftForm from '@/controllers/api/v1/AdminLegacySpeechcraftFormController';
import * as AdminLegacySupplierDirectoryForm from '@/controllers/api/v1/AdminLegacySupplierDirectoryFormController';
import * as AdminLegacyUploadWay from '@/controllers/api/v1/AdminLegacyUploadWayController';
import * as AdminLegacyOfferStatus from '@/controllers/api/v1/AdminLegacyOfferStatusController';
import * as AdminLegacySignDay from "@/controllers/api/v1/AdminLegacySignDayController";
import * as AdminShippingReadCompatibility from "@/controllers/api/v1/AdminShippingReadCompatibilityController";
import * as AdminLegacyMembershipScan from "@/controllers/api/v1/AdminLegacyMembershipScanController";
import * as AdminLegacyCardWriteoff from "@/controllers/api/v1/AdminLegacyCardWriteoffController";
import * as AdminLegacyOrderVerification from "@/controllers/api/v1/AdminLegacyOrderVerificationController";
import * as AdminLegacyOrderWriteoff from "@/controllers/api/v1/AdminLegacyOrderWriteoffController";
import * as AdminLegacyDirectory from "@/controllers/api/v1/AdminLegacyDirectoryController";
import * as AdminOnePassCode from "@/controllers/api/v1/AdminOnePassCodeController";
import * as AdminSmsReminder from "@/controllers/api/v1/AdminSmsReminderController";
import * as AdminSmsSettings from "@/controllers/api/v1/AdminSmsSettingsController";
import * as AdminSmsApplication from "@/controllers/api/v1/AdminSmsApplicationController";
import * as AdminWechatCardSave from "@/controllers/api/v1/AdminWechatCardSaveController";
import * as AdminWechatPush from "@/controllers/api/v1/AdminWechatPushController";
import * as AdminPlatformChange from "@/controllers/api/v1/AdminPlatformChangeController";
import * as AdminPlatformLogin from "@/controllers/api/v1/AdminPlatformLoginController";
import * as AdminSmsRegistration from "@/controllers/api/v1/AdminSmsRegistrationController";
import * as AdminSmsConnection from "@/controllers/api/v1/AdminSmsConnectionController";
import * as AdminLegacySmsPay from "@/controllers/api/v1/AdminLegacySmsPayController";
import * as AdminOnePassSms from "@/controllers/api/v1/AdminOnePassSmsController";
import * as AdminLegacyNotification from "@/controllers/api/v1/AdminLegacyNotificationController";
import * as AdminLegacySupplierFinanceRead from "@/controllers/api/v1/AdminLegacySupplierFinanceReadController";
import * as AdminFileSnapshot from "@/controllers/api/v1/AdminFileSnapshotController";
import * as AdminUploadOrigin from "@/controllers/api/v1/AdminUploadOriginController";
import * as AdminSystemLogArchive from "@/controllers/api/v1/AdminSystemLogArchiveController";
import * as AdminMarketingStock from '@/controllers/api/v1/AdminMarketingStockController';
import * as AdminSystemCache from "@/controllers/api/v1/AdminSystemCacheController";
import * as AdminDatabaseCatalog from "@/controllers/api/v1/AdminDatabaseCatalogController";
import * as AdminDirectStorage from "@/controllers/api/v1/AdminDirectStorageController";
import * as AdminStorageProfile from "@/controllers/api/v1/AdminStorageProfileController";
import * as AdminStorageInventory from "@/controllers/api/v1/AdminStorageInventoryController";
import * as AdminStorageCreation from "@/controllers/api/v1/AdminStorageCreationController";
import * as AdminStorageHistory from "@/controllers/api/v1/AdminStorageHistoryController";
import * as AdminLegacyStorage from "@/controllers/api/v1/AdminLegacyStorageController";
import * as AdminLegacyMembershipAgreement from "@/controllers/api/v1/AdminLegacyMembershipAgreementController";
import * as AdminLegacyWechatContent from "@/controllers/api/v1/AdminLegacyWechatContentController";
import * as AdminLegacyMembershipRight from "@/controllers/api/v1/AdminLegacyMembershipRightController";
import * as AdminLegacyMembershipStatus from "@/controllers/api/v1/AdminLegacyMembershipStatusController";
import * as AdminLegacyDesignSettings from "@/controllers/api/v1/AdminLegacyDesignSettingsController";
import { privateLegacyTheme } from "@/middleware/private-legacy-theme";
import * as AdminLegacyMemberDesign from "@/controllers/api/v1/AdminLegacyMemberDesignController";
import * as AdminMarketingStatus from "@/controllers/api/v1/AdminLegacyMarketingStatusController";
import * as AdminLegacyUserAccount from "@/controllers/api/v1/AdminLegacyUserAccountController";
import * as AdminOutPush from "@/controllers/api/v1/AdminOutPushController";
import * as AdminLegacyOutAccount from "@/controllers/api/v1/AdminLegacyOutAccountController";
import * as AdminLegacyOutInterface from "@/controllers/api/v1/AdminLegacyOutInterfaceController";
import * as AdminLegacyOutRead from "@/controllers/api/v1/AdminLegacyOutReadController";
import * as AdminLegacyUserAssignment from "@/controllers/api/v1/AdminLegacyUserAssignmentController";
import * as PrimaryStoreLogin from "@/controllers/api/v1/PrimaryStoreLoginController";
import * as AdminStoreAccount from "@/controllers/api/v1/AdminStoreAdministratorController";
import * as AdminErpShops from "@/controllers/api/v1/AdminErpShopController";
import * as AdminLegacyPickupStore from "@/controllers/api/v1/AdminLegacyPickupStoreController";
import * as AdminLegacyShippingTemplate from "@/controllers/api/v1/AdminLegacyShippingTemplateController";
import * as AdminWechatFollowerSync from "@/controllers/api/v1/AdminWechatFollowerSyncController";
import * as AdminLegacyUserRead from "@/controllers/api/v1/AdminLegacyUserReadController";
import * as AdminLegacySystemForm from "@/controllers/api/v1/AdminLegacySystemFormController";
import * as AdminCityDefinition from "@/controllers/api/v1/AdminCityDefinitionController";
import * as AdminGeographicDefinitionCompatibility from "@/controllers/api/v1/AdminGeographicDefinitionCompatibilityController";
import { adminRuntimeAuthMiddleware } from "@/middleware/admin-runtime-auth";
import { privateExactAdminSave, privateExactAdminWrite } from "@/middleware/private-exact-admin-write";
import * as AdminDecorativeWrite from "@/controllers/api/v1/AdminDecorativeWriteController";
import * as AdminBargainWrite from "@/controllers/api/v1/AdminBargainWriteController";
import * as AdminLegacyWechatQrcode from "@/controllers/api/v1/AdminLegacyWechatQrcodeController";
import * as AdminSpeechcraftWrite from "@/controllers/api/v1/AdminSpeechcraftWriteController";
import * as AdminLegacyIntegral from "@/controllers/api/v1/AdminLegacyIntegralController";
import * as AdminPointRecord from "@/controllers/api/v1/AdminPointRecordController";
import * as AdminLegacyLedger from "@/controllers/api/v1/AdminLegacyLedgerController";
import { privateExactAdminRead } from "@/middleware/private-exact-admin-read";
import { upgradeStaffNotification } from "@/services/notification/StaffNotificationGateway";
import * as AdminController from "@/controllers/api/v1/AdminController";
import * as PublicController from "@/controllers/api/v1/PublicController";
import * as AdminCrud from "@/controllers/api/v1/AdminCrudController";
import * as AdminFormDefinitionCompatibility from "@/controllers/api/v1/AdminFormDefinitionCompatibilityController";
import * as AdminConfigClass from "@/controllers/api/v1/AdminConfigClassController";
import * as AdminAuthorityOperation from "@/controllers/api/v1/AdminAuthorityOperationController";
import * as AdminPlatformMenu from '@/controllers/api/v1/AdminPlatformMenuController';
import * as AdminProfile from "@/controllers/api/v1/AdminProfileController";
import * as AdminLegacyRole from "@/controllers/api/v1/AdminLegacyRoleController";
import * as AdminLegacyRoleOperation from "@/controllers/api/v1/AdminLegacyRoleOperationController";
import * as AdminLegacyAdmin from "@/controllers/api/v1/AdminLegacyAdminController";
import * as AdminLegacySystemLog from "@/controllers/api/v1/AdminLegacySystemLogController";
import * as AdminProductLabels from "@/controllers/api/v1/AdminProductLabelController";
import * as AdminProductBrands from "@/controllers/api/v1/AdminProductBrandController";
import * as AdminProductCategories from '@/controllers/api/v1/AdminProductCategoryController';
import * as AdminUserGroups from '@/controllers/api/v1/AdminUserGroupController';
import * as AdminGroupAuthor from '@/controllers/api/v1/AdminGroupAuthorController';
import * as AdminUnitAuthor from '@/controllers/api/v1/AdminUnitAuthorController';
import * as AdminEnsureAuthor from '@/controllers/api/v1/AdminEnsureAuthorController';
import * as AdminRuleAuthor from '@/controllers/api/v1/AdminRuleAuthorController';
import * as AdminParameterAuthor from '@/controllers/api/v1/AdminParameterAuthorController';
import * as AdminHotwordAuthor from '@/controllers/api/v1/AdminHotwordAuthorController';
import * as AdminProductUnits from '@/controllers/api/v1/AdminProductUnitController';
import * as AdminProductSpecs from '@/controllers/api/v1/AdminProductSpecsController';
import * as AdminProductEnsures from '@/controllers/api/v1/AdminProductEnsureController';
import * as AdminProductRules from '@/controllers/api/v1/AdminProductRuleController';
import * as AdminProductReplies from '@/controllers/api/v1/AdminProductReplyController';
import * as AdminProductFictitiousReplies from '@/controllers/api/v1/AdminProductFictitiousReplyController';
import * as AdminProductCatalogRead from '@/controllers/api/v1/AdminProductCatalogReadController';
import * as AdminLegacyProductSave from '@/controllers/api/v1/AdminLegacyProductSaveController';
import * as AdminLegacyProductQuick from "@/controllers/api/v1/AdminLegacyProductQuickController";
import * as AdminLegacyProductSelection from "@/controllers/api/v1/AdminLegacyProductSelectionController";
import * as AdminLegacyProductRead from '@/controllers/api/v1/AdminLegacyProductReadController';
import * as AdminProductShippingTemplateOptions from '@/controllers/api/v1/AdminProductShippingTemplateOptionsController';
import * as AdminLegacyProductGenerate from '@/controllers/api/v1/AdminLegacyProductGenerateController';
import * as AdminProductEditor from '@/controllers/api/v1/AdminProductEditorController';
import * as AdminProductStock from '@/controllers/api/v1/AdminProductStockController';
import * as AdminProductModeration from '@/controllers/api/v1/AdminProductModerationController';
import * as AdminProductRecycle from '@/controllers/api/v1/AdminProductRecycleController';
import * as AdminDistributorLevels from "@/controllers/api/v1/AdminDistributorLevelController";
import * as AdminSupplierFinance from "@/controllers/api/v1/AdminSupplierFinanceController";
import * as AdminLegacyOrderRead from "@/controllers/api/v1/AdminLegacyOrderReadController";
import * as AdminLegacySupplierPickingSheet from '@/controllers/api/v1/AdminLegacySupplierPickingSheetController';
import * as AdminLegacySupplierOrder from "@/controllers/api/v1/AdminLegacySupplierOrderController";
import * as AdminSupplierBillScreen from "@/controllers/api/v1/AdminSupplierBillScreenController";
import * as AdminSupplierCapitalScreen from "@/controllers/api/v1/AdminSupplierCapitalScreenController";
import * as AdminSupplierOrderStatisticsScreen from "@/controllers/api/v1/AdminSupplierOrderStatisticsScreenController";
import * as AdminOrderOutbox from "@/controllers/api/v1/AdminOrderOutboxController";
import * as AdminOfflineOrder from '@/controllers/api/v1/AdminOfflineOrderController';
import * as AdminPaymentReconciliation from "@/controllers/api/v1/AdminPaymentReconciliationController";
import * as AdminNotification from "@/controllers/api/v1/AdminNotificationController";
import * as AdminDivision from "@/controllers/api/v1/AdminDivisionController";
import * as AdminDivisionStatisticsScreen from "@/controllers/api/v1/AdminDivisionStatisticsScreenController";
import * as AdminCapitalFlow from "@/controllers/api/v1/AdminCapitalFlowController";
import * as AdminIntegralLog from "@/controllers/api/v1/AdminIntegralLogController";
import * as AdminIntegralCategory from "@/controllers/api/v1/AdminIntegralCategoryController";
import * as AdminIntegralBatch from "@/controllers/api/v1/AdminIntegralBatchController";
import * as AdminRechargeQuota from "@/controllers/api/v1/AdminRechargeQuotaController";
import * as AdminSignDayConfig from "@/controllers/api/v1/AdminSignDayConfigController";
import * as AdminPcBanner from "@/controllers/api/v1/AdminPcBannerController";
import * as AdminOperationalGroup from '@/controllers/api/v1/AdminOperationalGroupDataController';
import * as ErpController from '@/controllers/erp/ErpController';
import * as AdminFabSettings from "@/controllers/api/v1/AdminFabSettingsController";
import * as AdminThemeSettings from "@/controllers/api/v1/AdminThemeSettingsController";
import * as AdminProductCategoryStyle from '@/controllers/api/v1/AdminProductCategoryStyleController';
import * as AdminProductDetailDesign from '@/controllers/api/v1/AdminProductDetailDesignController';
import * as AdminUserCenterDesign from '@/controllers/api/v1/AdminUserCenterDesignController';
import * as AdminCityDeliverySettings from '@/controllers/api/v1/AdminCityDeliverySettingsController';
import * as AdminFabLinkCatalog from "@/controllers/api/v1/AdminFabLinkCatalogController";
import * as AdminDiyAuthorOptions from "@/controllers/api/v1/AdminDiyAuthorOptionsController";
import * as AdminShippingSettings from "@/controllers/api/v1/AdminShippingSettingsController";
import * as AdminCityDeliveryRecords from "@/controllers/api/v1/AdminCityDeliveryRecordController";
import * as AdminRechargeDeletion from "@/controllers/api/v1/AdminRechargeDeletionController";
import * as AdminLegacyRechargeRefund from "@/controllers/api/v1/AdminLegacyRechargeRefundController";
import * as AdminRechargeOrder from "@/controllers/api/v1/AdminRechargeOrderController";
import * as AdminCommissionRead from "@/controllers/api/v1/AdminCommissionReadController";
import * as AdminWithdrawalDirectory from "@/controllers/api/v1/AdminWithdrawalDirectoryController";
import * as AdminUserMoneyLedger from "@/controllers/api/v1/AdminUserMoneyLedgerController";
import * as AdminSeckillTime from "@/controllers/api/v1/AdminSeckillTimeController";
import * as AdminSeckillActivity from "@/controllers/api/v1/AdminSeckillActivityController";
import * as AdminCombination from "@/controllers/api/v1/AdminCombinationController";
import * as AdminCombinationStatistics from "@/controllers/api/v1/AdminCombinationStatisticsController";
import * as AdminBargainRecords from "@/controllers/api/v1/AdminBargainRecordsController";
import * as AdminPointStatistic from "@/controllers/api/v1/AdminPointStatisticController";
import * as AdminLegacyPromotion from "@/controllers/api/v1/AdminLegacyPromotionController";
import * as AdminLegacyCoupon from "@/controllers/api/v1/AdminLegacyCouponController";
import * as AdminCouponRecords from "@/controllers/api/v1/AdminCouponRecordController";
import * as AdminCouponTemplate from "@/controllers/api/v1/AdminCouponTemplateController";
import * as AdminCouponIssue from "@/controllers/api/v1/AdminCouponIssueController";
import * as AdminInvoice from "@/controllers/api/v1/AdminInvoiceController";
import * as AdminInvoiceRedNote from "@/controllers/api/v1/AdminInvoiceRedNoteController";
import * as AdminSeckillStatistics from "@/controllers/api/v1/AdminSeckillStatisticsController";
import * as AdminStore from "@/controllers/api/v1/AdminStoreController";
import * as StoreAuthor from "@/controllers/api/v1/AdminStoreAuthorController";
import * as StaffAuthor from '@/controllers/api/v1/AdminStaffAuthorController';
import * as DeliveryAuthor from '@/controllers/api/v1/AdminDeliveryAuthorController';
import * as AdminWriteoffOrderRead from "@/controllers/api/v1/AdminWriteoffOrderReadController";
import * as StoreOrderWriteoff from "@/controllers/api/v1/StoreOrderWriteoffController";
import * as AdminProductWords from "@/controllers/api/v1/AdminProductWordsController";
import * as CustomerServiceCatalogController from "@/controllers/api/v1/CustomerServiceCatalogController";
import * as PromoterApplicationController from "@/controllers/api/v1/PromoterApplicationController";
import * as SupplierApplicationController from "@/controllers/api/v1/SupplierApplicationController";
import * as AdminSupplierDirectoryController from "@/controllers/api/v1/AdminSupplierDirectoryController";
import * as AdminSupplierMenuRuleController from "@/controllers/api/v1/AdminSupplierMenuRuleController";
import * as AdminAgentAgreementController from "@/controllers/api/v1/AdminAgentAgreementController";
import * as PageNavigationController from "@/controllers/api/v1/PageNavigationController";
import * as AdminLotteryController from "@/controllers/api/v1/AdminLotteryController";
import * as AdminActivityFrame from "@/controllers/api/v1/AdminActivityFrameController";
import * as AdminActivityBackground from "@/controllers/api/v1/AdminActivityBackgroundController";
import * as AdminDecorativeReadCompatibility from "@/controllers/api/v1/AdminDecorativeReadCompatibilityController";
import * as AdminTimeDiscount from "@/controllers/api/v1/AdminTimeDiscountController";
import * as AdminFullDiscount from "@/controllers/api/v1/AdminFullDiscountController";
import * as AdminNthDiscount from "@/controllers/api/v1/AdminNthDiscountController";
import * as AdminFullGift from "@/controllers/api/v1/AdminFullGiftController";
import * as AdminWechatContentController from "@/controllers/api/v1/AdminWechatContentController";
import * as AdminWechatQrcodeController from "@/controllers/api/v1/AdminWechatQrcodeController";
import * as AdminLegacyRuntimeController from "@/controllers/api/v1/AdminLegacyRuntimeController";
import * as AdminPhoneAccess from '@/controllers/api/v1/AdminPhoneAccessController';
import * as AdminLiveCatalog from '@/controllers/api/v1/AdminLiveCatalogController';
import * as AdminLiveGoodsReview from '@/controllers/api/v1/AdminLiveGoodsReviewController';
import * as WechatLiveController from "@/controllers/api/v1/WechatLiveController";
import * as AdminOutApiController from "@/controllers/api/v1/AdminOutApiController";
import * as AdminWelcomeRead from "@/controllers/api/v1/AdminWelcomeReadController";
import * as AdminEnterpriseWechat from "@/controllers/api/v1/AdminEnterpriseWechatController";
import * as AdminWechatMemberCard from "@/controllers/api/v1/AdminWechatMemberCardController";
import * as AdminLegacyMembership from "@/controllers/api/v1/AdminLegacyMembershipController";
import * as AdminPaidMembership from "@/controllers/api/v1/AdminPaidMembershipController";
import * as AdminPaidMembershipDefinitionCompatibility from "@/controllers/api/v1/AdminPaidMembershipDefinitionCompatibilityController";
import * as AdminRefundReasonDefinitionCompatibility from "@/controllers/api/v1/AdminRefundReasonDefinitionCompatibilityController";
import * as AdminPickupFeatureGateCompatibility from "@/controllers/api/v1/AdminPickupFeatureGateCompatibilityController";
import * as AdminNewcomer from "@/controllers/api/v1/AdminNewcomerController";
import * as AdminLevelActivation from '@/controllers/api/v1/AdminLevelActivationController';
import * as AdminPaidMembershipConfig from '@/controllers/api/v1/AdminPaidMembershipConfigController';
import * as AdminCommerceSettings from "@/controllers/api/v1/AdminCommerceSettingsController";
import * as AdminDiscountPackage from "@/controllers/api/v1/AdminDiscountPackageController";
import * as AdminLegacyDiscountPackage from "@/controllers/api/v1/AdminLegacyDiscountPackageController";
import * as AdminIntegralDiscountReadCompatibility from "@/controllers/api/v1/AdminIntegralDiscountReadCompatibilityController";
import * as AdminIntegralCouponDefinitionRead from "@/controllers/api/v1/AdminIntegralCouponDefinitionReadCompatibilityController";
import * as AdminSeckillWechatReadCompatibility from "@/controllers/api/v1/AdminSeckillWechatReadCompatibilityController";
import * as AdminSpeechcraftCategoryReadCompatibility from "@/controllers/api/v1/AdminSpeechcraftCategoryReadCompatibilityController";
import * as AdminCombinationBargainReadCompatibility from "@/controllers/api/v1/AdminCombinationBargainReadCompatibilityController";
import * as AdminLegacyContent from "@/controllers/api/v1/AdminLegacyContentController";
import * as AdminCommunity from "@/controllers/api/v1/AdminCommunityController";
import * as AdminArticle from "@/controllers/api/v1/AdminArticleController";
import * as AdminCmsReadCompatibility from "@/controllers/api/v1/AdminCmsReadCompatibilityController";
import * as VirtualProductInventory from "@/controllers/api/v1/VirtualProductInventoryController";
import * as PrintDocumentController from "@/controllers/system/PrintDocumentController";
import * as AdminIssuedWaybill from '@/controllers/api/v1/AdminIssuedWaybillController';
import * as AdminLegacyOrderPrint from '@/controllers/api/v1/AdminLegacyOrderPrintController';
import * as PrintJobController from "@/controllers/system/PrintJobController";
import * as WaybillJobController from "@/controllers/system/WaybillJobController";
import * as AdminOnlineImage from '@/controllers/api/v1/AdminOnlineImageController';
import * as AdminScan from '@/controllers/api/v1/AdminScanUploadController';
import * as AdminAttachmentDownload from '@/controllers/api/v1/AdminAttachmentDownloadController';
import * as AttachmentController from "@/controllers/system/AttachmentController";
import * as AdminProductVideo from '@/controllers/system/AdminProductVideoController';
import type { AppVariables, Env } from "@/env";

export const adminapiRoutes = new Hono<{
  Bindings: Env;
  Variables: AppVariables;
}>();
const adminAuth = adminRuntimeAuthMiddleware();
const AdminRouteDirectory = createAdminRouteDirectory(() => adminapiRoutes.routes, adminAuth);
for (const path of ['/product/generate_attr/*', '/product/product/:id', '/product/del/:id', '/product/product/verify/*', '/product/product/remove/*', '/product/product/get_verify/*', '/product/product/set_verify/*', '/product/brand', '/product/brand/*', '/brand/*', '/product/category', '/product/category/*', '/category/*',
  '/setting/group_data', '/setting/group_data/*', '/setting/operational_group_data', '/setting/operational_group_data/*', '/erp/connections', '/erp/connections/*',
  '/freight/express', '/freight/express/*',
  '/config/storage', '/config/storage/config',
  '/config_class', '/config_class/*', '/setting/config_class', '/setting/config_class/*']) {
  adminapiRoutes.use(path, async (c, next) => {
    c.header('Cache-Control', 'private, no-store');
    c.header('Pragma', 'no-cache');
    await next();
  });
}
// ─── 登录 (无 auth) ─────────────────────────────────────────
adminapiRoutes.post("/login", AdminController.adminLogin);
adminapiRoutes.post("/mobile_login", privateExactAdminWrite, AdminPhoneAccess.login);
adminapiRoutes.post("/reset_pwd", privateExactAdminWrite, AdminPhoneAccess.reset);
adminapiRoutes.post("/login/secure", privateExactAdminWrite, AdminController.loginSecure);
adminapiRoutes.post("/verify", privateExactAdminWrite, AdminController.loginVerify);
adminapiRoutes.get("/login/info", privateExactAdminRead, AdminLoginBranding.info);
adminapiRoutes.post("/is_captcha", privateExactAdminWrite, AdminLoginCaptcha.enabled);
adminapiRoutes.get("/captcha_pro", privateExactAdminRead, AdminLoginCaptcha.imageCode);
adminapiRoutes.get("/ajcaptcha", privateExactAdminRead, AdminLoginCaptcha.challenge);
adminapiRoutes.post("/ajcheck", privateExactAdminWrite, AdminLoginCaptcha.verify);

// ─── Dashboard (admin auth) ─────────────────────────────────
adminapiRoutes.get("/home/header", adminAuth, AdminController.adminHomeHeader);
adminapiRoutes.get("/home/order", adminAuth, AdminController.adminOrderChart);
adminapiRoutes.get("/home/user", adminAuth, AdminController.adminUserChart);
adminapiRoutes.get("/home/rank", adminAuth, AdminController.adminPurchaseRanking);
adminapiRoutes.get("/menus", privateExactAdminRead, adminAuth, AdminLegacyHeader.menus);
adminapiRoutes.get("/menusList", privateExactAdminRead, adminAuth, AdminLegacyHeader.searchMenus);
adminapiRoutes.get("/jnotice", privateExactAdminRead, adminAuth, AdminLegacyHeader.notices);
adminapiRoutes.get("/erp/config", privateExactAdminRead, adminAuth, AdminLegacyHeader.erp);
adminapiRoutes.get("/copyright", privateExactAdminRead, adminAuth, AdminLegacyHeader.copyright);
adminapiRoutes.get("/logo", privateExactAdminRead, adminAuth, AdminLegacyHeader.logo);
adminapiRoutes.get("/new_push", adminAuth, AdminController.adminNewPush);
adminapiRoutes.get("/extract/notifications/socket", adminAuth, (c) => upgradeStaffNotification(c, "admin"));

// Direct runtime table grants remain read-only. Their PHP executors
// depended on Redis/ThinkPHP Jobs and are not Cloudflare runtime authorities.
adminapiRoutes.get("/r", privateExactAdminRead, adminAuth, AdminRouteDirectory.list);
adminapiRoutes.get("/system/file", privateExactAdminRead, adminAuth, AdminFileSnapshot.list);
adminapiRoutes.post("/system/hot_product_stock", privateExactAdminWrite, adminAuth, AdminMarketingStock.warm);
adminapiRoutes.post("/system/replace_site_url", privateExactAdminWrite, adminAuth, AdminUploadOrigin.replace);
import * as AdminErpProductImport from '@/controllers/api/v1/AdminErpProductImportController';
import * as AdminRecycleClear from '@/controllers/api/v1/AdminRecycleClearController';
adminapiRoutes.get("/system/clear/:type", AdminRecycleClear.confirm, adminAuth, AdminRecycleClear.clear);
adminapiRoutes.get("/system/refresh_cache/log", AdminSystemLogArchive.confirm, adminAuth, AdminSystemLogArchive.clear);
adminapiRoutes.get("/system/refresh_cache/cache", AdminSystemCache.confirm, adminAuth, AdminSystemCache.clear);
adminapiRoutes.get("/system/backup", privateExactAdminRead, adminAuth, AdminDatabaseCatalog.list);
adminapiRoutes.put("/system/backup/backup", privateExactAdminWrite, adminAuth, AdminDatabaseCatalog.backup);
adminapiRoutes.post("/system/backup/import", privateExactAdminWrite, adminAuth, AdminDatabaseCatalog.restore);
adminapiRoutes.put("/system/backup/optimize", privateExactAdminWrite, adminAuth, AdminDatabaseCatalog.optimize);
adminapiRoutes.put("/system/backup/repair", privateExactAdminWrite, adminAuth, AdminDatabaseCatalog.repair);
adminapiRoutes.delete("/system/backup/del_file", privateExactAdminWrite, adminAuth, AdminDatabaseCatalog.erase);
adminapiRoutes.get("/backup/download", privateExactAdminRead, adminAuth, AdminDatabaseCatalog.download);
adminapiRoutes.get("/system/backup/file_list", privateExactAdminRead, adminAuth, AdminDatabaseCatalog.files);
adminapiRoutes.get("/system/backup/read", privateExactAdminRead, adminAuth, AdminDatabaseCatalog.detail);
adminapiRoutes.post("/system/timer/save", privateExactAdminWrite, adminAuth, AdminShelfSchedule.save);
adminapiRoutes.post("/system/timer/update/:id", privateExactAdminWrite, adminAuth, AdminShelfSchedule.update);
adminapiRoutes.get("/system/timer/set_show/:id/:is_show", AdminShelfTimer.confirm, adminAuth, AdminShelfTimer.setOpen);
adminapiRoutes.get("/system/timer/del/:id", AdminLegacyTimerDeletion.confirm, adminAuth, AdminLegacyTimerDeletion.remove);
adminapiRoutes.get("/system/timer/task", adminAuth, AdminLegacyRuntimeController.timerTasks);
adminapiRoutes.get("/system/timer/index", adminAuth, AdminLegacyRuntimeController.timerList);
adminapiRoutes.get("/system/timer/one/:id", adminAuth, AdminLegacyRuntimeController.timerDetail);
adminapiRoutes.get("/queue/stop/wrong_queue/:id", AdminManualQueueRetry.confirm, adminAuth, AdminManualQueueRetry.stop);
adminapiRoutes.get("/queue/again/do_queue/:id/:type", AdminManualQueueRetry.confirm, adminAuth, AdminManualQueueRetry.retry);
adminapiRoutes.get("/queue/del/wrong_queue/:id/:type", AdminLegacyQueueClear.confirm, adminAuth, AdminLegacyQueueClear.clear);
adminapiRoutes.get("/queue/index", adminAuth, AdminLegacyRuntimeController.queueList);
adminapiRoutes.get(
  "/queue/delivery/log/:id/:type",
  adminAuth,
  AdminLegacyRuntimeController.queueDeliveryLog,
);

// Mini-program live catalogs are readable; remote status synchronization only
// performs WeChat GET/status reads and is dispatched through Cloudflare Queue.
adminapiRoutes.get("/live/room/list", adminAuth, WechatLiveController.adminRooms);
adminapiRoutes.get("/live/room/detail/:id", adminAuth, WechatLiveController.adminRoomDetail);
adminapiRoutes.get("/live/room/set_show/:id/:is_show", adminAuth, WechatLiveController.adminRoomShow);
adminapiRoutes.delete("/live/room/del/:id", adminAuth, WechatLiveController.adminRoomDelete);
adminapiRoutes.delete("/live/goods/del/:id", privateExactAdminWrite, adminAuth, AdminLiveCatalog.remove);
adminapiRoutes.post("/live/room/add", privateExactAdminWrite, adminAuth, AdminLiveCatalog.createRoom);
adminapiRoutes.post("/live/goods/add", privateExactAdminWrite, adminAuth, AdminLiveCatalog.save);
adminapiRoutes.post("/live/goods/create", privateExactAdminWrite, adminAuth, AdminLiveCatalog.create);
adminapiRoutes.post("/live/room/add_goods", privateExactAdminWrite, adminAuth, AdminLiveCatalog.importGoods);
adminapiRoutes.get("/live/goods/audit/:id", AdminLiveGoodsReview.confirmAudit, adminAuth, AdminLiveGoodsReview.audit);
adminapiRoutes.get("/live/goods/resestAudit/:id", AdminLiveGoodsReview.confirmWithdrawal, adminAuth, AdminLiveGoodsReview.withdraw);
adminapiRoutes.get("/live/goods/list", adminAuth, WechatLiveController.adminGoods);
adminapiRoutes.get("/live/goods/detail/:id", adminAuth, WechatLiveController.adminGoodsDetail);
adminapiRoutes.get("/live/goods/set_show/:id/:is_show", adminAuth, WechatLiveController.adminGoodsShow);
adminapiRoutes.get("/live/anchor/list", adminAuth, WechatLiveController.adminAnchors);
adminapiRoutes.get("/live/anchor/add/:id", adminAuth, WechatLiveController.adminAnchorForm);
adminapiRoutes.post("/live/anchor/save", adminAuth, WechatLiveController.adminAnchorSave);
adminapiRoutes.delete("/live/anchor/del/:id", adminAuth, WechatLiveController.adminAnchorDelete);
adminapiRoutes.get("/live/anchor/set_show/:id/:is_show", adminAuth, WechatLiveController.adminAnchorShow);
adminapiRoutes.post("/live/sync", adminAuth, WechatLiveController.adminSync);
adminapiRoutes.get("/live/room/syncRoom", adminAuth, WechatLiveController.adminSync);
adminapiRoutes.get("/live/goods/syncGoods", adminAuth, WechatLiveController.adminSync);
adminapiRoutes.get("/live/anchor/syncAnchor", adminAuth, WechatLiveController.adminSync);

// Third-party API accounts use hashed secrets only. The legacy interface
// documentation remains read-only and arbitrary outbound push tests stay disabled.
adminapiRoutes.get("/system_out/index", adminAuth, AdminOutApiController.accountList);
adminapiRoutes.get("/system_out/info/:id", adminAuth, AdminOutApiController.accountInfo);
adminapiRoutes.post("/system_out/save", adminAuth, AdminOutApiController.accountCreate);
adminapiRoutes.post("/system_out/update/:id", adminAuth, AdminOutApiController.accountUpdate);
adminapiRoutes.put(
  "/system_out/set_status/:id/:status",
  adminAuth,
  AdminOutApiController.accountStatus,
);
adminapiRoutes.delete("/system_out/delete/:id", adminAuth, AdminOutApiController.accountDelete);
adminapiRoutes.put("/system_out/set_up/:id", adminAuth, AdminOutApiController.pushUnavailable);
adminapiRoutes.post("/system_out/text_out_url", adminAuth, AdminOutApiController.pushUnavailable);
adminapiRoutes.get("/system_out/interface/list", adminAuth, AdminOutApiController.interfaceList);
adminapiRoutes.get("/system_out/interface/info/:id", adminAuth, AdminOutApiController.interfaceInfo);
adminapiRoutes.get("/system_out/audit", adminAuth, AdminOutApiController.auditList);
adminapiRoutes.post(
  "/system_out/interface/save/:id",
  adminAuth,
  AdminOutApiController.interfaceWriteUnavailable,
);
adminapiRoutes.put(
  "/system_out/interface/edit_name",
  adminAuth,
  AdminOutApiController.interfaceWriteUnavailable,
);
adminapiRoutes.delete(
  "/system_out/interface/del/:id",
  adminAuth,
  AdminOutApiController.interfaceWriteUnavailable,
);

// Enterprise WeChat source-compatible read catalog. These endpoints only read
// imported PostgreSQL history; remote sync/send/tag/contact-way writes remain 501.
adminapiRoutes.get("/work/department", privateExactAdminRead, adminAuth, AdminLegacyWorkDirectory.departments);
adminapiRoutes.get("/work/group_chat/statistics", privateExactAdminRead, adminAuth, AdminWorkHistory.statistics);
adminapiRoutes.get("/work/group_chat/statisticsList", privateExactAdminRead, adminAuth, AdminWorkHistory.statisticsList);
adminapiRoutes.get("/work/group_chat/member", privateExactAdminRead, adminAuth, AdminLegacyWorkDirectory.members);
adminapiRoutes.get("/work/channel/code/client", privateExactAdminRead, adminAuth, AdminWorkClientCount.channelClients);
adminapiRoutes.put("/work/channel/code/:id", privateExactAdminWrite, adminAuth, AdminWorkHistory.rename);
adminapiRoutes.delete("/work/channel/code/:id", privateExactAdminWrite, adminAuth, AdminWorkHistory.archive);
adminapiRoutes.get("/work/channel/code/:id", privateExactAdminRead, adminAuth, AdminWorkHistory.channel);
adminapiRoutes.get("/work/group_chat_auth/:id", privateExactAdminRead, adminAuth, AdminWorkHistory.groupAuth);
adminapiRoutes.get("/work/group_template/memberList/:id", privateExactAdminRead, adminAuth, AdminWorkTemplateHistory.memberList);
adminapiRoutes.get("/work/group_template/clientList/:id", privateExactAdminRead, adminAuth, AdminWorkTemplateHistory.clientList);
adminapiRoutes.get("/work/group_template_chat/groupChatOwnerList/:id", privateExactAdminRead, adminAuth, AdminWorkTemplateHistory.groupChatOwnerList);
adminapiRoutes.get("/work/group_template_chat/groupChatList/:id", privateExactAdminRead, adminAuth, AdminWorkTemplateHistory.groupChatList);
adminapiRoutes.post("/work/group_template/sendMessage", privateExactAdminWrite, adminAuth, AdminWorkTemplateHistory.remind);
adminapiRoutes.get("/work/group_template/:id", privateExactAdminRead, adminAuth, AdminWorkTemplateHistory.client);
adminapiRoutes.get("/work/group_template_chat/getOwnerChatList", privateExactAdminRead, adminAuth, AdminWorkTemplateHistory.groupsByOwner);
adminapiRoutes.delete("/work/group_template_chat/:id", privateExactAdminWrite, adminAuth, AdminWorkTemplateHistory.remove);
adminapiRoutes.get("/work/group_template_chat/:id", privateExactAdminRead, adminAuth, AdminWorkTemplateHistory.chat);
adminapiRoutes.get("/work/moment_list", privateExactAdminRead, adminAuth, AdminWorkMomentResult.list);
adminapiRoutes.post("/work/channel/code", privateExactAdminWrite, adminAuth, AdminLegacyWorkDirectory.createChannel);
adminapiRoutes.get("/work/channel/code", privateExactAdminRead, adminAuth, AdminLegacyWorkDirectory.channels);
adminapiRoutes.post("/work/group_template_chat", privateExactAdminWrite, adminAuth, AdminLegacyWorkDirectory.createTemplate);
adminapiRoutes.get("/work/group_template_chat", privateExactAdminRead, adminAuth, AdminLegacyWorkDirectory.templates);
adminapiRoutes.get("/work/summary", adminAuth, AdminEnterpriseWechat.summary);
adminapiRoutes.get("/work/tree", adminAuth, AdminEnterpriseWechat.departments);
adminapiRoutes.get("/work/member", adminAuth, AdminEnterpriseWechat.members);
adminapiRoutes.post('/work/client/count', privateExactAdminWrite, adminAuth, AdminWorkClientCount.count);
adminapiRoutes.get("/work/client", adminAuth, AdminEnterpriseWechat.clients);
adminapiRoutes.get("/work/group_chat", adminAuth, AdminEnterpriseWechat.groups);
adminapiRoutes.get("/work/group_chat/member/:id", adminAuth, AdminEnterpriseWechat.groupMembers);
adminapiRoutes.get("/work/channel_code", adminAuth, AdminEnterpriseWechat.channels);
adminapiRoutes.get("/work/group_chat_auth", adminAuth, AdminEnterpriseWechat.groupAuths);
adminapiRoutes.get("/work/label", adminAuth, AdminEnterpriseWechat.labels);
adminapiRoutes.get("/work/group_template", adminAuth, AdminEnterpriseWechat.templates);
adminapiRoutes.get("/work/moment", adminAuth, AdminEnterpriseWechat.moments);
adminapiRoutes.get("/work/moment/:id", adminAuth, AdminEnterpriseWechat.momentDetail);
adminapiRoutes.get("/work/welcome", adminAuth, AdminEnterpriseWechat.welcomes);
adminapiRoutes.get("/work/welcome/context", privateExactAdminRead, adminAuth, AdminWelcomeRead.context);
adminapiRoutes.get("/work/welcome/reservation", privateExactAdminRead, adminAuth, AdminWelcomeRead.reservation);
adminapiRoutes.get("/work/welcome/:id", privateExactAdminRead, adminAuth, AdminWelcomeRead.detail);
adminapiRoutes.get("/work/contact_action", adminAuth, AdminEnterpriseWechat.contactActions);
adminapiRoutes.post("/work/contact_action/:id/decision", adminAuth, AdminEnterpriseWechat.decideContactAction);
adminapiRoutes.get("/work/channel/cate/create", privateExactAdminRead, adminAuth, AdminWorkCategory.form);
adminapiRoutes.get("/work/channel/cate/:id/edit", privateExactAdminRead, adminAuth, AdminWorkCategory.form);
adminapiRoutes.post("/work/channel/cate", privateExactAdminWrite, adminAuth, AdminWorkCategory.add);
adminapiRoutes.put("/work/channel/cate/:id", privateExactAdminWrite, adminAuth, AdminWorkCategory.edit);
adminapiRoutes.delete("/work/channel/cate/:id", privateExactAdminWrite, adminAuth, AdminWorkCategory.remove);
adminapiRoutes.post("/work/channel/code/bactch/cate", privateExactAdminWrite, adminAuth, AdminWorkCategory.move);
adminapiRoutes.get("/work/channel/cate", adminAuth, AdminEnterpriseWechat.channelCategories);
adminapiRoutes.get("/work/client/synch", adminAuth, AdminEnterpriseWechat.remoteWriteUnavailable);
adminapiRoutes.post("/work/synchMember", adminAuth, AdminEnterpriseWechat.remoteWriteUnavailable);
adminapiRoutes.post("/work/client/batchLabel", adminAuth, AdminEnterpriseWechat.remoteWriteUnavailable);
adminapiRoutes.put("/work/client/:id", adminAuth, AdminEnterpriseWechat.remoteWriteUnavailable);
adminapiRoutes.post("/work/group_chat/synch", adminAuth, AdminEnterpriseWechat.remoteWriteUnavailable);
adminapiRoutes.post("/work/channel_code", adminAuth, AdminEnterpriseWechat.remoteWriteUnavailable);
adminapiRoutes.put("/work/channel_code/:id", adminAuth, AdminEnterpriseWechat.remoteWriteUnavailable);
adminapiRoutes.delete("/work/channel_code/:id", adminAuth, AdminEnterpriseWechat.remoteWriteUnavailable);
adminapiRoutes.post("/work/group_chat_auth", adminAuth, AdminEnterpriseWechat.remoteWriteUnavailable);
adminapiRoutes.put("/work/group_chat_auth/:id", adminAuth, AdminEnterpriseWechat.remoteWriteUnavailable);
adminapiRoutes.delete("/work/group_chat_auth/:id", adminAuth, AdminEnterpriseWechat.remoteWriteUnavailable);
adminapiRoutes.post("/work/group_template", adminAuth, AdminEnterpriseWechat.remoteWriteUnavailable);
adminapiRoutes.put("/work/group_template/:id", adminAuth, AdminEnterpriseWechat.remoteWriteUnavailable);
adminapiRoutes.delete("/work/group_template/:id", adminAuth, AdminEnterpriseWechat.remoteWriteUnavailable);
adminapiRoutes.post("/work/moment", adminAuth, AdminEnterpriseWechat.remoteWriteUnavailable);
adminapiRoutes.delete("/work/moment/:id", adminAuth, AdminEnterpriseWechat.remoteWriteUnavailable);
adminapiRoutes.post("/work/welcome", adminAuth, AdminEnterpriseWechat.remoteWriteUnavailable);
adminapiRoutes.put("/work/welcome/:id", adminAuth, AdminEnterpriseWechat.remoteWriteUnavailable);
adminapiRoutes.delete("/work/welcome/:id", adminAuth, AdminEnterpriseWechat.remoteWriteUnavailable);

// Platform-owned receipt printers (supplier_id = 0).
adminapiRoutes.get("/print/list", adminAuth, PrintDocumentController.adminList);
adminapiRoutes.get("/print/form/:id", adminAuth, PrintDocumentController.adminDetail);
adminapiRoutes.post("/print/save/:id", adminAuth, PrintDocumentController.adminSave);
adminapiRoutes.post("/print/set_status/:id/:status", adminAuth, PrintDocumentController.adminSetStatus);
adminapiRoutes.put("/print/set_status/:id/:status", adminAuth, PrintDocumentController.adminSetStatus);
adminapiRoutes.delete("/print/del/:id", adminAuth, PrintDocumentController.adminDelete);
adminapiRoutes.get("/print/content/:id", adminAuth, PrintDocumentController.adminContent);
adminapiRoutes.post("/print/save_content/:id", adminAuth, PrintDocumentController.adminSaveContent);
adminapiRoutes.get("/print/jobs", adminAuth, PrintJobController.adminJobs);
adminapiRoutes.get("/print/jobs/:id/actions", adminAuth, PrintJobController.adminActions);
adminapiRoutes.post("/print/jobs/:id/confirm-sent", adminAuth, PrintJobController.adminConfirmSent);
adminapiRoutes.post("/print/jobs/:id/confirm-retry", adminAuth, PrintJobController.adminConfirmRetry);
adminapiRoutes.post("/print/jobs/:id/close", adminAuth, PrintJobController.adminClose);
adminapiRoutes.get("/waybill/jobs", adminAuth, WaybillJobController.adminJobs);
adminapiRoutes.get("/waybill/jobs/:id/actions", adminAuth, WaybillJobController.adminActions);
adminapiRoutes.post("/waybill/jobs/:id/apply-existing", adminAuth, WaybillJobController.adminApplyExisting);
adminapiRoutes.post("/waybill/jobs/:id/confirm-issued", adminAuth, WaybillJobController.adminConfirmIssued);
adminapiRoutes.post("/waybill/jobs/:id/confirm-retry", adminAuth, WaybillJobController.adminConfirmRetry);
adminapiRoutes.post("/waybill/jobs/:id/close", adminAuth, WaybillJobController.adminClose);

// ─── 商品管理 ───────────────────────────────────────────────
adminapiRoutes.get("/product/list", adminAuth, AdminCrud.adminProductList);
adminapiRoutes.get("/product/user_label", privateExactAdminRead, adminAuth, AdminLegacyProductSelection.labels);
adminapiRoutes.put("/product/product/set_product/:id", privateExactAdminWrite, adminAuth, AdminLegacyProductQuick.sort);
adminapiRoutes.put("/product/product/set_show/:id/:is_show", privateExactAdminWrite, adminAuth, AdminLegacyProductSelection.setShow);
adminapiRoutes.put("/product/product/product_show", privateExactAdminWrite, adminAuth, AdminLegacyProductSelection.show);
adminapiRoutes.put("/product/product/product_unshow", privateExactAdminWrite, adminAuth, AdminLegacyProductSelection.hide);
adminapiRoutes.put("/product/product/setDeliveryType", privateExactAdminWrite, adminAuth, AdminLegacyProductSelection.delivery);
adminapiRoutes.get('/product/product/list', adminAuth, AdminProductFictitiousReplies.products);
adminapiRoutes.get('/product/product', adminAuth, AdminProductCatalogRead.list);
adminapiRoutes.post('/product/crawl', privateExactAdminWrite, adminAuth, AdminLegacyProductCopyConfig.crawl);
adminapiRoutes.post('/product/crawl/save', privateExactAdminWrite, adminAuth, AdminLegacyProductCopyConfig.save);
adminapiRoutes.post('/product/copy', privateExactAdminWrite, adminAuth, AdminLegacyProductCopyConfig.collect);
adminapiRoutes.get('/product/copy_config', privateExactAdminRead, adminAuth, AdminLegacyProductCopyConfig.read);
adminapiRoutes.get('/product/product/get_temp_keys', privateExactAdminRead, adminAuth, AdminProductVideo.tempKeys);
adminapiRoutes.post("/product/import_erp_product", privateExactAdminWrite, adminAuth, AdminErpProductImport.importSheet);
adminapiRoutes.post("/product/product/import_card/file", privateExactAdminWrite, adminAuth, AdminCardFile.upload);
adminapiRoutes.get("/product/product/import_card", privateExactAdminRead, adminAuth, AdminCardFile.read);
adminapiRoutes.get('/product/product/check_activity/:id', privateExactAdminRead, adminAuth, AdminLegacyProductActivity.check);
adminapiRoutes.get('/product/product/type_header', adminAuth, AdminProductCatalogRead.header);
adminapiRoutes.get('/supplier/list', adminAuth, AdminProductCatalogRead.supplierOptions);
adminapiRoutes.get('/product/product/attrs/:id/:type', AdminLegacyProductAttributes.privateRead, adminAuth, AdminLegacyProductAttributes.typed);
adminapiRoutes.get('/product/product/attrs/:id', adminAuth, AdminProductStock.attrs);
adminapiRoutes.put('/product/product/saveStocks/:id', adminAuth, AdminProductStock.save);
adminapiRoutes.get('/product/product/verify/:id', adminAuth, AdminProductModeration.verifyForm);
adminapiRoutes.get('/product/product/remove/:id', adminAuth, AdminProductModeration.removeForm);
adminapiRoutes.get('/product/product/get_verify/:id', adminAuth, AdminProductModeration.getVerify);
adminapiRoutes.post('/product/product/set_verify/:id', adminAuth, AdminProductModeration.save);
import * as AdminProductPurge from '@/controllers/api/v1/AdminProductPurgeController';
adminapiRoutes.delete('/product/product/thorough/:id', privateExactAdminWrite, adminAuth, AdminProductPurge.thorough);
adminapiRoutes.delete('/product/product/:id', adminAuth, AdminProductRecycle.toggle);
adminapiRoutes.post('/product/product/:id', adminAuth, AdminLegacyProductSave.save);
adminapiRoutes.get('/product/editor/detail/:id', adminAuth, AdminProductEditor.detail);
adminapiRoutes.post('/product/editor/save/:id', adminAuth, AdminProductEditor.save);
adminapiRoutes.get('/product/editor/copy/:id', adminAuth, AdminProductEditor.copyDetail);
adminapiRoutes.post('/product/editor/copy/:id', adminAuth, AdminProductEditor.copySave);
adminapiRoutes.get('/product/editor/operations/:operationId', adminAuth, AdminProductEditor.receipt);
adminapiRoutes.post('/product/editor/operations/:operationId/resolve', adminAuth, AdminProductEditor.resolve);
adminapiRoutes.post('/product/generate_attr/:id/:type', adminAuth, AdminLegacyProductGenerate.generate);
// Target-only stock stream; its namespace and product.view scope are independent of withdrawals.
adminapiRoutes.get('/product/stock/notifications/socket', adminAuth, (c) => upgradeStaffNotification(c, 'admin', 'product_stock'));
adminapiRoutes.get('/product/category', adminAuth, AdminProductCategories.list);
adminapiRoutes.get('/product/category/tree/:type', adminAuth, AdminProductCategories.tree);
adminapiRoutes.get('/product/category/cascader_list', adminAuth, AdminProductCategories.cascader);
adminapiRoutes.get('/product/category/cascader_list/:type', adminAuth, AdminProductCategories.cascader);
adminapiRoutes.get('/product/category/create', adminAuth, AdminProductCategories.createForm);
adminapiRoutes.post('/product/category', adminAuth, AdminProductCategories.create);
adminapiRoutes.put('/product/category/set_category/:id', privateExactAdminWrite, adminAuth, AdminProductCategories.quickEdit);
adminapiRoutes.put('/product/category/set_show/:id/:is_show', adminAuth, AdminProductCategories.setShow);
adminapiRoutes.get('/product/category/:id', adminAuth, AdminProductCategories.editForm);
adminapiRoutes.put('/product/category/:id', adminAuth, AdminProductCategories.update);
adminapiRoutes.delete('/product/category/:id', adminAuth, AdminProductCategories.remove);
adminapiRoutes.get("/product/label/author/catalog", adminAuth, ProductLabelAuthor.catalog);
adminapiRoutes.post("/product/label/author/commit", adminAuth, ProductLabelAuthor.commit);
adminapiRoutes.get("/product/label/author/receipt/:operationId", adminAuth, ProductLabelAuthor.receipt);
adminapiRoutes.post("/product/label/author/resolve", adminAuth, ProductLabelAuthor.resolve);
adminapiRoutes.get("/product/label/author/attachments/categories", adminAuth, ProductLabelAuthor.categories);
adminapiRoutes.get("/product/label/author/attachments/options", adminAuth, ProductLabelAuthor.options);
adminapiRoutes.get("/product/label_cate", adminAuth, AdminProductLabels.categoryList);
adminapiRoutes.get("/product/label_cate/create", adminAuth, AdminProductLabels.categoryCreateForm);
adminapiRoutes.get("/product/label_cate/:id/edit", adminAuth, AdminProductLabels.categoryEditForm);
adminapiRoutes.get("/product/label_cate/:id", privateExactAdminRead, adminAuth, AdminProductLabels.categoryDetail);
adminapiRoutes.post("/product/label_cate", adminAuth, AdminProductLabels.categoryCreate);
adminapiRoutes.put("/product/label_cate/:id", adminAuth, AdminProductLabels.categoryUpdate);
adminapiRoutes.delete("/product/label_cate/:id", adminAuth, AdminProductLabels.categoryDelete);
adminapiRoutes.get("/product/label", adminAuth, AdminProductLabels.list);
adminapiRoutes.get("/product/product_label", adminAuth, AdminProductLabels.tree);
adminapiRoutes.get('/product/brand', adminAuth, AdminProductBrands.list);
adminapiRoutes.get('/product/brand/cascader_list', adminAuth, AdminProductBrands.cascader);
adminapiRoutes.get('/product/brand/cascader_list/:type', adminAuth, AdminProductBrands.cascader);
adminapiRoutes.post('/product/brand', adminAuth, AdminProductBrands.create);
adminapiRoutes.put('/product/brand/set_show/:id/:is_show', adminAuth, AdminProductBrands.setShow);
adminapiRoutes.put('/product/brand/:id', adminAuth, AdminProductBrands.update);
adminapiRoutes.delete('/product/brand/:id', adminAuth, AdminProductBrands.remove);
adminapiRoutes.get("/product/all_label", adminAuth, AdminProductLabels.all);
adminapiRoutes.get("/product/label/form", adminAuth, AdminProductLabels.form);
adminapiRoutes.post("/product/label/:id", adminAuth, AdminProductLabels.save);
adminapiRoutes.put("/product/label/set_status/:id/:status", adminAuth, AdminProductLabels.setStatus);
adminapiRoutes.put("/product/label/set_show/:id/:show", adminAuth, AdminProductLabels.setShow);
adminapiRoutes.put("/product/label/dels", adminAuth, AdminProductLabels.batchDelete);
adminapiRoutes.delete("/product/label/:id", adminAuth, AdminProductLabels.deleteLabel);
adminapiRoutes.get("/product/editor/options", adminAuth, AdminCrud.adminProductEditorOptions);
adminapiRoutes.get("/product/detail/:id", adminAuth, AdminCrud.adminProductDetail);
adminapiRoutes.get("/product/virtual-alerts", adminAuth, VirtualProductInventory.adminAlerts);
adminapiRoutes.get("/product/virtual/:id", adminAuth, VirtualProductInventory.adminInventory);
adminapiRoutes.post("/product/virtual/:id/import", adminAuth, VirtualProductInventory.adminImport);
adminapiRoutes.post(
  "/product/virtual/:id/export-ticket",
  adminAuth,
  VirtualProductInventory.adminCreateExportTicket,
);
adminapiRoutes.post(
  "/product/virtual/:id/export",
  adminAuth,
  VirtualProductInventory.adminConsumeExportTicket,
);
adminapiRoutes.get("/product/coupons/:id", adminAuth, AdminCrud.adminProductCoupons);
adminapiRoutes.put("/product/coupons/:id", adminAuth, AdminCrud.adminProductCouponsReplace);
adminapiRoutes.post("/product/add", adminAuth, AdminCrud.adminProductCreate);
adminapiRoutes.post("/product/edit/:id", adminAuth, AdminCrud.adminProductUpdate);
adminapiRoutes.post("/product/sku/retire", adminAuth, AdminCrud.adminProductSkuRetire);
adminapiRoutes.post("/product/sku/restore", adminAuth, AdminCrud.adminProductSkuRestore);
adminapiRoutes.post("/product/set_show", adminAuth, AdminCrud.adminMobileProductSetShow);
adminapiRoutes.post("/product/set_show/:id", adminAuth, AdminCrud.adminProductSetShow);
adminapiRoutes.post("/product/batch_process", adminAuth, AdminCrud.adminMobileProductBatchProcess);
adminapiRoutes.delete("/product/del/:id", adminAuth, AdminCrud.adminProductDel);
adminapiRoutes.get("/product/cache", adminAuth, AdminLegacyContent.getProductDraft);
adminapiRoutes.post("/product/cache", adminAuth, AdminLegacyContent.saveProductDraft);
adminapiRoutes.delete("/product/cache", adminAuth, AdminLegacyContent.deleteProductDraft);
adminapiRoutes.get("/product/all_ensure", adminAuth, AdminProductEnsures.all);
adminapiRoutes.get("/product/ensure", adminAuth, AdminProductEnsures.list);
adminapiRoutes.get('/product/ensure/create', adminAuth, AdminProductEnsures.createForm);
adminapiRoutes.get('/product/ensure/:id/edit', adminAuth, AdminProductEnsures.editForm);
adminapiRoutes.post("/product/ensure", adminAuth, AdminProductEnsures.create);
adminapiRoutes.put(
  "/product/ensure/set_show/:id/:is_show",
  adminAuth,
  AdminProductEnsures.setStatus,
);

// Source-compatible attachment center backed by the private ASSETS_BUCKET R2 binding.
adminapiRoutes.post("/file/online/upload", privateExactAdminWrite, adminAuth, AdminOnlineImage.upload);
adminapiRoutes.get("/file/scan/qrcode", AdminScan.privacy, AdminScan.confirmIssue, adminAuth, AdminScan.issue);
adminapiRoutes.get("/file/remove/qrcode", AdminScan.privacy, AdminScan.confirmRevoke, adminAuth, AdminScan.revoke);
adminapiRoutes.get("/file/scan/image/list/:scan_token", AdminScan.privacy, adminAuth, AdminScan.list);
// The phone has only a short-lived upload capability and uses the application connection.
adminapiRoutes.post("/file/scan/upload", AdminScan.privacy, AdminScan.ticketAuth, AdminScan.upload);
adminapiRoutes.get("/download", privateExactAdminRead, adminAuth, AdminAttachmentDownload.download);
adminapiRoutes.get("/file/file", adminAuth, AttachmentController.adminList);
adminapiRoutes.post("/file/file/delete", adminAuth, AttachmentController.adminDelete);
adminapiRoutes.get("/file/file/move", privateExactAdminRead, adminAuth, AdminLegacyDirectory.moveForm);
adminapiRoutes.put("/file/file/do_move", adminAuth, AttachmentController.adminMove);
adminapiRoutes.put("/file/file/update/:id", adminAuth, AttachmentController.adminRename);
adminapiRoutes.post("/file/upload", adminAuth, AttachmentController.adminUploadImage);
adminapiRoutes.post("/file/upload/:upload_type", adminAuth, AttachmentController.adminUploadImage);
adminapiRoutes.post('/file/video_upload', adminAuth, AdminProductVideo.legacyUpload);
adminapiRoutes.post('/file/video_attachment', adminAuth, AdminProductVideo.registerExternal);
adminapiRoutes.post('/file/video_uploads/:uploadId', adminAuth, AdminProductVideo.initialize);
adminapiRoutes.get('/file/video_uploads/:uploadId', adminAuth, AdminProductVideo.query);
adminapiRoutes.put('/file/video_uploads/:uploadId/parts/:part', adminAuth, AdminProductVideo.part);
adminapiRoutes.post('/file/video_uploads/:uploadId/complete', adminAuth, AdminProductVideo.complete);
adminapiRoutes.post('/file/video_uploads/:uploadId/cancel', adminAuth, AdminProductVideo.cancel);
adminapiRoutes.get('/file/video_uploads/:uploadId/preview', adminAuth, AdminProductVideo.preview);
adminapiRoutes.get("/file/upload_type", adminAuth, AttachmentController.uploadType);
adminapiRoutes.get("/file/category", adminAuth, AttachmentController.adminCategories);
adminapiRoutes.get("/file/set/way_data/:is_way", AdminLegacyUploadWay.confirm, adminAuth, AdminLegacyUploadWay.save);
adminapiRoutes.get("/file/get/way_data", privateExactAdminRead, adminAuth, AdminLegacyDirectory.uploadWay);
adminapiRoutes.get("/file/category/create", adminAuth, AttachmentController.adminCategoryCreateForm);
adminapiRoutes.get("/file/category/create/:parentId", adminAuth, AttachmentController.adminCategoryCreateForm);
adminapiRoutes.post("/file/category", adminAuth, AttachmentController.adminCategorySave);
adminapiRoutes.get("/file/category/:id/edit", adminAuth, AttachmentController.adminCategoryEditForm);
adminapiRoutes.get("/file/category/:id", privateExactAdminRead, adminAuth, AdminLegacyDirectory.fileCategory);
adminapiRoutes.put("/file/category/:id", adminAuth, AttachmentController.adminCategoryUpdate);
adminapiRoutes.delete("/file/category/:id", adminAuth, AttachmentController.adminCategoryDelete);
adminapiRoutes.get("/config/storage", adminAuth, AttachmentController.adminStorage);
adminapiRoutes.get("/config/storage/config", adminAuth, AttachmentController.adminStorageConfig);
adminapiRoutes.put("/setting/config/storage/synch/:type", AdminStorageInventory.exact, adminAuth, AdminStorageInventory.sync);
adminapiRoutes.get("/setting/config/storage/create/:type", privateExactAdminRead, adminAuth, AdminStorageCreation.form);
adminapiRoutes.get("/setting/config/storage/save_type/:type", AdminDirectStorage.confirm, adminAuth, AdminDirectStorage.restore);
adminapiRoutes.get("/setting/config/storage/form/:type", privateExactAdminRead, adminAuth, AdminStorageProfile.form);
adminapiRoutes.post("/setting/config/storage/config", privateExactAdminWrite, adminAuth, AdminStorageProfile.save);
adminapiRoutes.post("/setting/config/storage/:type", AdminStorageCreation.privateSave, adminAuth, AdminStorageCreation.save);
adminapiRoutes.get("/setting/config/storage/domain/:id", privateExactAdminRead, adminAuth, AdminStorageHistory.form);
adminapiRoutes.post("/setting/config/storage/domain/:id", privateExactAdminWrite, adminAuth, AdminStorageHistory.update);
adminapiRoutes.put("/setting/config/storage/status/:id", privateExactAdminWrite, adminAuth, AdminStorageHistory.status);
adminapiRoutes.delete("/setting/config/storage/:id", privateExactAdminWrite, adminAuth, AdminStorageHistory.remove);
adminapiRoutes.get("/setting/config/storage", privateExactAdminRead, adminAuth, AdminLegacyStorage.list);
adminapiRoutes.get("/setting/config/storage/config", privateExactAdminRead, adminAuth, AdminLegacyStorage.config);
adminapiRoutes.get("/product/ensure/:id", adminAuth, AdminProductEnsures.detail);
adminapiRoutes.put("/product/ensure/:id", adminAuth, AdminProductEnsures.update);
adminapiRoutes.delete("/product/ensure/:id", adminAuth, AdminProductEnsures.remove);
adminapiRoutes.get('/all_ensure', adminAuth, AdminProductEnsures.modernAll);
adminapiRoutes.get('/ensure', adminAuth, AdminProductEnsures.modernList);
adminapiRoutes.get('/ensure/:id', adminAuth, AdminProductEnsures.modernDetail);
adminapiRoutes.post('/ensure', adminAuth, AdminProductEnsures.modernCreate);
adminapiRoutes.put('/ensure/:id', adminAuth, AdminProductEnsures.modernUpdate);
adminapiRoutes.put('/ensure/set_show/:id/:is_show', adminAuth, AdminProductEnsures.modernSetStatus);
adminapiRoutes.delete('/ensure/:id', adminAuth, AdminProductEnsures.modernRemove);
adminapiRoutes.get('/product/get_all_unit', adminAuth, AdminProductUnits.all);
adminapiRoutes.get("/product/unit/author/catalog", adminAuth, AdminUnitAuthor.catalog);
adminapiRoutes.post("/product/unit/author/commit", adminAuth, AdminUnitAuthor.commit);
adminapiRoutes.get("/product/unit/author/receipt/:operationId", adminAuth, AdminUnitAuthor.receipt);
adminapiRoutes.post("/product/unit/author/resolve", adminAuth, AdminUnitAuthor.resolve);

adminapiRoutes.get("/product/ensure/author/catalog", adminAuth, AdminEnsureAuthor.catalog);
adminapiRoutes.post("/product/ensure/author/commit", adminAuth, AdminEnsureAuthor.commit);
adminapiRoutes.get("/product/ensure/author/receipt/:operationId", adminAuth, AdminEnsureAuthor.receipt);
adminapiRoutes.post("/product/ensure/author/resolve", adminAuth, AdminEnsureAuthor.resolve);
adminapiRoutes.get("/product/ensure/author/attachments/categories", adminAuth, AdminEnsureAuthor.categories);
adminapiRoutes.get("/product/ensure/author/attachments/options", adminAuth, AdminEnsureAuthor.options);
adminapiRoutes.get('/product/unit', adminAuth, AdminProductUnits.list);
adminapiRoutes.get('/product/unit/create', adminAuth, AdminProductUnits.createForm);
adminapiRoutes.post('/product/unit', adminAuth, AdminProductUnits.create);
adminapiRoutes.get('/product/unit/:id/edit', adminAuth, AdminProductUnits.editForm);
adminapiRoutes.get('/product/unit/:id', adminAuth, AdminProductUnits.detail);
adminapiRoutes.put('/product/unit/:id', adminAuth, AdminProductUnits.update);
adminapiRoutes.delete('/product/unit/:id', adminAuth, AdminProductUnits.remove);
adminapiRoutes.get('/get_all_unit', adminAuth, AdminProductUnits.all);
adminapiRoutes.get('/unit', adminAuth, AdminProductUnits.list);
adminapiRoutes.post('/unit', adminAuth, AdminProductUnits.create);
adminapiRoutes.get('/unit/:id', adminAuth, AdminProductUnits.detail);
adminapiRoutes.put('/unit/:id', adminAuth, AdminProductUnits.update);
adminapiRoutes.delete('/unit/:id', adminAuth, AdminProductUnits.remove);
adminapiRoutes.get("/product/rule/author/catalog", adminAuth, AdminRuleAuthor.catalog);
adminapiRoutes.post("/product/rule/author/commit", adminAuth, AdminRuleAuthor.commit);
adminapiRoutes.get("/product/rule/author/receipt/:operationId", adminAuth, AdminRuleAuthor.receipt);
adminapiRoutes.post("/product/rule/author/resolve", adminAuth, AdminRuleAuthor.resolve);
adminapiRoutes.get('/product/product/get_rule', adminAuth, AdminProductRules.templates);
adminapiRoutes.get('/product/product/rule', adminAuth, AdminProductRules.list);
adminapiRoutes.post('/product/product/rule/:id', adminAuth, AdminProductRules.save);
adminapiRoutes.get('/product/product/rule/:id', adminAuth, AdminProductRules.detail);
adminapiRoutes.get('/product/product/get_template', adminAuth, AdminProductShippingTemplateOptions.legacy);
// Keep literal get_rule/rule selectors ahead of the legacy resource wildcard.
adminapiRoutes.get('/product/product/:id', adminAuth, AdminLegacyProductRead.detail);
adminapiRoutes.delete('/product/product/rule/delete/:id', adminAuth, AdminProductRules.remove);
adminapiRoutes.get("/product/get_rule", adminAuth, AdminProductRules.modernTemplates);
adminapiRoutes.get("/product/rule", adminAuth, AdminProductRules.modernList);
adminapiRoutes.post("/product/rule/:id", adminAuth, AdminProductRules.modernSave);
adminapiRoutes.get("/product/rule/:id", adminAuth, AdminProductRules.modernDetail);
adminapiRoutes.delete(
  "/product/rule/delete/:id",
  adminAuth,
  AdminProductRules.modernRemove,
);
adminapiRoutes.get('/product/all_specs', adminAuth, AdminProductSpecs.all);
adminapiRoutes.get("/product/specs/author/catalog", adminAuth, AdminParameterAuthor.catalog);
adminapiRoutes.post("/product/specs/author/commit", adminAuth, AdminParameterAuthor.commit);
adminapiRoutes.get("/product/specs/author/receipt/:operationId", adminAuth, AdminParameterAuthor.receipt);
adminapiRoutes.post("/product/specs/author/resolve", adminAuth, AdminParameterAuthor.resolve);
adminapiRoutes.get('/product/specs', adminAuth, AdminProductSpecs.list);
adminapiRoutes.get('/product/specs/:id', adminAuth, AdminProductSpecs.detail);
adminapiRoutes.post('/product/specs/:id', adminAuth, AdminProductSpecs.save);
adminapiRoutes.delete('/product/specs/:id', adminAuth, AdminProductSpecs.remove);
adminapiRoutes.get("/all_specs", adminAuth, AdminProductSpecs.modernAll);
adminapiRoutes.get("/specs", adminAuth, AdminProductSpecs.modernList);
adminapiRoutes.get("/specs/:id", adminAuth, AdminProductSpecs.modernDetail);
adminapiRoutes.post("/specs/:id", adminAuth, AdminProductSpecs.modernSave);
adminapiRoutes.delete("/specs/:id", adminAuth, AdminProductSpecs.modernRemove);
adminapiRoutes.get("/product/words/author/catalog", adminAuth, AdminHotwordAuthor.catalog);
adminapiRoutes.post("/product/words/author/commit", adminAuth, AdminHotwordAuthor.commit);
adminapiRoutes.get("/product/words/author/receipt/:operationId", adminAuth, AdminHotwordAuthor.receipt);
adminapiRoutes.post("/product/words/author/resolve", adminAuth, AdminHotwordAuthor.resolve);
adminapiRoutes.get("/product/words/author/attachments/categories", adminAuth, AdminHotwordAuthor.categories);
adminapiRoutes.get("/product/words/author/attachments/options", adminAuth, AdminHotwordAuthor.options);
adminapiRoutes.get("/product/words", adminAuth, AdminProductWords.list);
adminapiRoutes.get("/product/words/get_all", adminAuth, AdminProductWords.all);
adminapiRoutes.get("/product/words/:id", adminAuth, AdminProductWords.detail);
adminapiRoutes.post("/product/words/:id", adminAuth, AdminProductWords.save);
adminapiRoutes.put(
  "/product/words/set_show/:id/:is_show",
  adminAuth,
  AdminProductWords.setShow,
);
adminapiRoutes.delete("/product/words/:id", adminAuth, AdminProductWords.remove);

// ─── 订单管理 ───────────────────────────────────────────────
// Modern readonly type=3 contract; never a merchandise order or staff payment.
adminapiRoutes.get('/supplier/order/scan_list', privateExactAdminRead, adminAuth, AdminOfflineOrder.platformList);
adminapiRoutes.get('/supplier/order/offline_scan', privateExactAdminRead, adminAuth, AdminOfflineOrder.platformScan);
adminapiRoutes.get('/order/scan_list', AdminOfflineOrder.privateResponse, adminAuth, AdminOfflineOrder.list);
adminapiRoutes.get('/order/offline_scan', AdminOfflineOrder.privateResponse, adminAuth, AdminOfflineOrder.scan);
adminapiRoutes.get('/order/scan_detail/:id', AdminOfflineOrder.privateResponse, adminAuth, AdminOfflineOrder.detail);
adminapiRoutes.get("/order/chart", adminAuth, AdminCrud.adminOrderChart);
adminapiRoutes.get("/order/distribution_info", privateExactAdminRead, adminAuth, AdminLegacyOrderPickingSheet.preview);
adminapiRoutes.get("/order/list", adminAuth, AdminCrud.adminOrderList);
adminapiRoutes.get("/order/hand/batch_delivery", AdminManualBatchDispatch.privateResponse, adminAuth, AdminManualBatchDispatch.platform);
adminapiRoutes.get("/supplier/order/hand/batch_delivery", AdminManualBatchDispatch.privateResponse, adminAuth, AdminManualBatchDispatch.supplier);
adminapiRoutes.post("/order/other/batch_delivery", privateExactAdminWrite, adminAuth, AdminLegacyDispatch.batch);
adminapiRoutes.put("/order/delivery/:id", privateExactAdminWrite, adminAuth, AdminLegacyDispatch.whole);
adminapiRoutes.put("/order/split_delivery/:id", privateExactAdminWrite, adminAuth, AdminLegacyDispatch.split);
adminapiRoutes.put("/supplier/order/delivery/:id", privateExactAdminWrite, adminAuth, AdminLegacyDispatch.supplierWhole);
adminapiRoutes.put("/supplier/order/split_delivery/:id", privateExactAdminWrite, adminAuth, AdminLegacyDispatch.supplierSplit);
adminapiRoutes.put("/order/deliver_remind/:supplier_id/:id", privateExactAdminWrite, adminAuth, AdminSupplierDeliveryReminder.submit);
adminapiRoutes.put("/supplier/order/deliver_remind/:supplier_id/:id", privateExactAdminWrite, adminAuth, AdminSupplierDeliveryReminder.submit);
adminapiRoutes.post("/order/pay_offline/:id", privateExactAdminWrite, adminAuth, AdminLegacyOfflinePayment.confirm);
adminapiRoutes.post("/supplier/order/pay_offline/:id", privateExactAdminWrite, adminAuth, AdminLegacyOfflinePayment.confirmSupplier);
adminapiRoutes.put("/order/take/:id", privateExactAdminWrite, adminAuth, AdminLegacyOrderReceipt.take);
adminapiRoutes.put("/supplier/order/take/:id", privateExactAdminWrite, adminAuth, AdminLegacyOrderReceipt.takeSupplier);
adminapiRoutes.delete("/order/del/:id", privateExactAdminWrite, adminAuth, AdminLegacyOrderDeletion.remove);
adminapiRoutes.post("/order/dels", privateExactAdminWrite, adminAuth, AdminLegacyOrderDeletion.batch);
adminapiRoutes.post("/order/batch/del_orders", privateExactAdminWrite, adminAuth, AdminLegacyOrderDeletion.batch);
adminapiRoutes.delete("/supplier/order/del/:id", privateExactAdminWrite, adminAuth, AdminLegacyOrderDeletion.removeSupplier);
adminapiRoutes.post("/supplier/order/dels", privateExactAdminWrite, adminAuth, AdminLegacyOrderDeletion.supplierBatch);
adminapiRoutes.get("/order/detail/:id", adminAuth, AdminCrud.adminOrderDetail);
adminapiRoutes.get("/order/info/:id", privateExactAdminRead, adminAuth, AdminLegacyOrderRead.info);
adminapiRoutes.get("/order/split_order/:id", privateExactAdminRead, adminAuth, AdminLegacyOrderRead.split);
adminapiRoutes.get("/order/split_cart_info/:id", privateExactAdminRead, adminAuth, AdminLegacyOrderRead.splitCart);
adminapiRoutes.get("/order/kuaidi_coms", privateExactAdminRead, adminAuth, AdminLegacyMerchantShipment.catalog);
adminapiRoutes.post("/order/shipment_cancel_order/:id", privateExactAdminWrite, adminAuth, AdminLegacyMerchantShipment.cancel);
adminapiRoutes.post("/order/price", privateExactAdminWrite, adminAuth, AdminLegacyMerchantShipment.price);
adminapiRoutes.post("/serve/opn_express", privateExactAdminWrite, adminAuth, AdminExpressSetup.setup);
adminapiRoutes.get("/serve/open", privateExactAdminRead, AdminOnePassActivation.getOnly, adminAuth, AdminOnePassActivation.open);
adminapiRoutes.post("/serve/pay_meal", privateExactAdminWrite, adminAuth, AdminOnePassMealCode.issue);
adminapiRoutes.get("/serve/meal_list", privateExactAdminRead, adminAuth, AdminServeExpress.meals);
adminapiRoutes.get("/serve/info", privateExactAdminRead, adminAuth, AdminServeExpress.account);
adminapiRoutes.get("/serve/dump_open", privateExactAdminRead, adminAuth, AdminServeExpress.dumpOpen);
adminapiRoutes.get("/serve/record", privateExactAdminRead, adminAuth, AdminServeExpress.records);
adminapiRoutes.get("/serve/export_all", privateExactAdminRead, adminAuth, AdminServeExpress.companies);
adminapiRoutes.get("/serve/export_temp", privateExactAdminRead, adminAuth, AdminServeExpress.templates);
adminapiRoutes.get("/order/sheet_info", privateExactAdminRead, adminAuth, AdminLegacyWaybill.sheetInfo);
adminapiRoutes.get("/order/expr/temp", privateExactAdminRead, adminAuth, AdminLegacyWaybill.expr);
adminapiRoutes.get("/order/express/temp", privateExactAdminRead, AdminLegacyWaybill.requireCompany, adminAuth, AdminLegacyWaybill.templates);
adminapiRoutes.get("/order/order_dump/:order_id", AdminIssuedWaybill.privateResponse, adminAuth, AdminIssuedWaybill.self);
adminapiRoutes.get("/supplier/order/order_dump/:order_id", AdminIssuedWaybill.privateResponse, adminAuth, AdminIssuedWaybill.managed);
adminapiRoutes.get("/order/express/:id", privateExactAdminRead, adminAuth, AdminLegacyOrderTracking.express);
adminapiRoutes.get("/order/express_list", privateExactAdminRead, adminAuth, AdminLegacyOrderRead.expressList);
adminapiRoutes.get("/order/write/form/:id", privateExactAdminRead, adminAuth, AdminLegacyCardWriteoff.form);
adminapiRoutes.post("/order/write/form/:id", privateExactAdminWrite, adminAuth, AdminLegacyCardWriteoff.submit);
adminapiRoutes.post("/order/write", privateExactAdminWrite, adminAuth, AdminLegacyOrderVerification.scan);
adminapiRoutes.post("/supplier/order/write", privateExactAdminWrite, adminAuth, AdminLegacyOrderVerification.supplierScan);
adminapiRoutes.put("/order/write_update/:order_id", AdminLegacyOrderVerification.privateResponse, adminAuth, AdminLegacyOrderVerification.self);
adminapiRoutes.put("/supplier/order/write_update/:order_id", AdminLegacyOrderVerification.privateResponse, adminAuth, AdminLegacyOrderVerification.managed);
adminapiRoutes.get("/order/writeoff/records/:id", privateExactAdminRead, adminAuth, AdminLegacyOrderWriteoff.records);
adminapiRoutes.get("/order/writeOff/cartInfo", privateExactAdminRead, adminAuth, AdminLegacyOrderWriteoff.cartInfo);
adminapiRoutes.get("/order/edit/:id", AdminCrud.privateAdminOrderRemarkResponse, adminAuth, AdminCrud.adminLegacyOrderEdit);
adminapiRoutes.get('/order/status/:id', AdminCrud.privateAdminOrderRemarkResponse, adminAuth, AdminCrud.adminLegacyOrderStatus);
adminapiRoutes.get('/order/history/:id', AdminCrud.privateAdminOrderRemarkResponse, adminAuth, AdminCrud.adminOrderHistory);
adminapiRoutes.put("/order/update/:id", AdminCrud.privateAdminOrderRemarkResponse, adminAuth, AdminCrud.adminLegacyOrderUpdate);
adminapiRoutes.post("/order/remark/:id", AdminCrud.privateAdminOrderRemarkResponse, adminAuth, AdminCrud.adminOrderRemark);
adminapiRoutes.put("/order/remark/:id", AdminCrud.privateAdminOrderRemarkResponse, adminAuth, AdminCrud.adminLegacyOrderRemark);
adminapiRoutes.get("/supplier/order/print/:id", AdminLegacyOrderPrint.confirmSupplier, adminAuth, AdminLegacyOrderPrint.submitSupplier);
adminapiRoutes.get("/order/print/:id", AdminLegacyOrderPrint.confirm, adminAuth, AdminLegacyOrderPrint.submit);
adminapiRoutes.post("/order/print/:id", adminAuth, PrintJobController.adminManual);
adminapiRoutes.post("/order/waybill/:id", adminAuth, WaybillJobController.adminCreate);
adminapiRoutes.get("/order/delivery/author/catalog", adminAuth, DeliveryAuthor.catalog);
adminapiRoutes.post("/order/delivery/author/commit", adminAuth, DeliveryAuthor.commit);
adminapiRoutes.get("/order/delivery/author/receipt/:operationId", adminAuth, DeliveryAuthor.receipt);
adminapiRoutes.post("/order/delivery/author/resolve", adminAuth, DeliveryAuthor.resolve);
adminapiRoutes.get("/order/delivery/author/users", adminAuth, DeliveryAuthor.users);
adminapiRoutes.get("/order/delivery/author/attachment-categories", adminAuth, DeliveryAuthor.attachmentCategories);
adminapiRoutes.get("/order/delivery/author/attachment-options", adminAuth, DeliveryAuthor.attachmentOptions);
adminapiRoutes.get("/order/delivery/add", adminAuth, DeliveryAuthor.legacyForm);
adminapiRoutes.get("/order/delivery/set_status/:id/:status", adminAuth, DeliveryAuthor.legacyStatus);
adminapiRoutes.get("/order/delivery/index", adminAuth, AdminStore.deliveryList);
adminapiRoutes.get("/order/delivery/create", adminAuth, AdminStore.deliveryCandidates);
adminapiRoutes.post("/order/delivery/save", adminAuth, AdminStore.deliverySave);
adminapiRoutes.get("/order/delivery/:id/edit", adminAuth, AdminStore.deliveryDetail);
adminapiRoutes.put("/order/delivery/update/:id", adminAuth, AdminStore.deliveryUpdate);
adminapiRoutes.delete("/order/delivery/del/:id", adminAuth, AdminStore.deliveryDelete);
adminapiRoutes.put(
  "/order/delivery/set_status/:id/:status",
  adminAuth,
  AdminStore.deliveryStatus,
);
adminapiRoutes.get("/order/delivery/list", adminAuth, AdminStore.deliverySelectList);
adminapiRoutes.post("/order/delivery/:id", adminAuth, AdminCrud.adminOrderDelivery);
adminapiRoutes.post("/order/writeoff_info", adminAuth, StoreOrderWriteoff.adminInfo);
adminapiRoutes.post("/order/writeoff", adminAuth, StoreOrderWriteoff.adminExecute);
adminapiRoutes.get("/order/outbox", adminAuth, AdminOrderOutbox.orderOutboxList);
adminapiRoutes.post("/order/outbox/:id/replay", adminAuth, AdminOrderOutbox.orderOutboxReplay);
adminapiRoutes.get(
  "/order/payment-reconciliation",
  adminAuth,
  AdminPaymentReconciliation.list,
);
adminapiRoutes.post(
  "/order/payment-reconciliation/:id/decision",
  adminAuth,
  AdminPaymentReconciliation.decide,
);
adminapiRoutes.get(
  "/order/outbox/dead-letter",
  adminAuth,
  AdminOrderOutbox.orderQueueDeadLetterList,
);
adminapiRoutes.post(
  "/order/outbox/dead-letter/:id/replay",
  adminAuth,
  AdminOrderOutbox.orderQueueDeadLetterReplay,
);
adminapiRoutes.post(
  "/order/outbox/dead-letter/:id/resolve",
  adminAuth,
  AdminOrderOutbox.orderQueueDeadLetterResolve,
);
adminapiRoutes.get("/integral/order/list", adminAuth, AdminCrud.adminIntegralOrderList);
adminapiRoutes.get("/integral/order/chart", adminAuth, AdminCrud.adminIntegralOrderChart);
adminapiRoutes.get("/merchant/store/author/catalog", adminAuth, StoreAuthor.catalog);
adminapiRoutes.post("/merchant/store/author/commit", adminAuth, StoreAuthor.commit);
adminapiRoutes.get("/merchant/store/author/receipt/:operationId", adminAuth, StoreAuthor.receipt);
adminapiRoutes.post("/merchant/store/author/resolve", adminAuth, StoreAuthor.resolve);
adminapiRoutes.get("/merchant/store/author/attachment-categories", adminAuth, StoreAuthor.attachmentCategories);
adminapiRoutes.get("/merchant/store/author/attachment-options", adminAuth, StoreAuthor.attachmentOptions);
adminapiRoutes.get("/merchant/store/author/regions", adminAuth, StoreAuthor.regions);
adminapiRoutes.get("/merchant/store/author/map-config", adminAuth, StoreAuthor.mapConfig);
adminapiRoutes.get("/merchant/store/address", adminAuth, StoreAuthor.legacyAddress);
adminapiRoutes.get("/store/store/login/:id", privateExactAdminRead, adminAuth, PrimaryStoreLogin.entry);
adminapiRoutes.get("/store/store/reset_admin/:id", privateExactAdminRead, adminAuth, AdminStoreAccount.form);
adminapiRoutes.post("/store/store/reset_admin/:id", privateExactAdminWrite, adminAuth, AdminStoreAccount.reset);
adminapiRoutes.get("/store/erp/shop", privateExactAdminRead, adminAuth, AdminErpShops.list);
adminapiRoutes.get("/store/store", privateExactAdminRead, adminAuth, AdminLegacyPickupStore.list);
adminapiRoutes.get("/store/store/get_info/:id", privateExactAdminRead, adminAuth, AdminLegacyPickupStore.detail);
adminapiRoutes.get("/store/store/address", privateExactAdminRead, adminAuth, StoreAuthor.legacyAddress);
adminapiRoutes.put("/store/store/set_show/:id/:is_show", privateExactAdminWrite, adminAuth, AdminLegacyPickupStore.show);
adminapiRoutes.delete("/store/store/del/:id", privateExactAdminWrite, adminAuth, AdminLegacyPickupStore.recycle);
adminapiRoutes.post("/store/store/:id", privateExactAdminSave, adminAuth, AdminLegacyPickupStore.save);
adminapiRoutes.get("/merchant/store", adminAuth, AdminStore.storeList);
adminapiRoutes.get("/merchant/store/get_header", adminAuth, AdminStore.storeHeader);
adminapiRoutes.get("/merchant/store/get_info/:id", adminAuth, AdminStore.storeDetail);
adminapiRoutes.put(
  "/merchant/store/set_show/:id/:isShow",
  adminAuth,
  AdminStore.storeVisibility,
);
adminapiRoutes.delete("/merchant/store/del/:id", adminAuth, AdminStore.storeDelete);
adminapiRoutes.post("/merchant/store/:id", adminAuth, AdminStore.storeSave);
adminapiRoutes.get("/merchant/store_list", adminAuth, AdminStore.storeOptions);
adminapiRoutes.get("/merchant/verify_order", adminAuth, AdminWriteoffOrderRead.list);
adminapiRoutes.get("/merchant/verify_order/stores", adminAuth, AdminWriteoffOrderRead.stores);
adminapiRoutes.get("/merchant/verify/spread_info/:uid", adminAuth, AdminWriteoffOrderRead.spreadInfo);
adminapiRoutes.get("/merchant/verify_badge", adminAuth, AdminWriteoffOrderRead.badge);
adminapiRoutes.get("/merchant/store_staff/author/catalog", adminAuth, StaffAuthor.catalog);
adminapiRoutes.post("/merchant/store_staff/author/commit", adminAuth, StaffAuthor.commit);
adminapiRoutes.get("/merchant/store_staff/author/receipt/:operationId", adminAuth, StaffAuthor.receipt);
adminapiRoutes.post("/merchant/store_staff/author/resolve", adminAuth, StaffAuthor.resolve);
adminapiRoutes.get("/merchant/store_staff/author/users", adminAuth, StaffAuthor.users);
adminapiRoutes.get("/merchant/store_staff/author/attachment-categories", adminAuth, StaffAuthor.attachmentCategories);
adminapiRoutes.get("/merchant/store_staff/author/attachment-options", adminAuth, StaffAuthor.attachmentOptions);
adminapiRoutes.get("/merchant/store_staff", adminAuth, AdminStore.staffList);
adminapiRoutes.get("/merchant/store_staff/create", adminAuth, AdminStore.staffForm);
adminapiRoutes.get("/merchant/store_staff/:id/edit", adminAuth, AdminStore.staffForm);
adminapiRoutes.post("/merchant/store_staff/save/:id", adminAuth, AdminStore.staffSave);
adminapiRoutes.put(
  "/merchant/store_staff/set_show/:id/:status",
  adminAuth,
  AdminStore.staffStatus,
);
adminapiRoutes.delete("/merchant/store_staff/del/:id", adminAuth, AdminStore.staffDelete);

// ─── 用户管理 ───────────────────────────────────────────────
adminapiRoutes.get("/user/list", adminAuth, AdminCrud.adminUserList);
adminapiRoutes.get("/user/user", privateExactAdminRead, adminAuth, AdminCrud.adminUserList);
adminapiRoutes.get("/user/user/syncUsers", AdminWechatFollowerSync.confirm, adminAuth, AdminWechatFollowerSync.sync);
adminapiRoutes.get("/user/user/type_header", privateExactAdminRead, adminAuth, AdminLegacyUserRead.sourceHeader);
adminapiRoutes.get("/user/give_level_time/:id", privateExactAdminRead, adminAuth, AdminLegacyMembershipDuration.form);
adminapiRoutes.put("/user/save_give_level_time/:id", privateExactAdminWrite, adminAuth, AdminLegacyMembershipDuration.save);
adminapiRoutes.get("/user/user/create", privateExactAdminRead, adminAuth, AdminLegacyUserCreate.form);
adminapiRoutes.post("/user/user", privateExactAdminWrite, adminAuth, AdminLegacyUserCreate.save);
adminapiRoutes.post("/user/user/save", privateExactAdminWrite, adminAuth, AdminLegacyUserCreate.saveInfo);
adminapiRoutes.post("/user/batch_process", privateExactAdminWrite, adminAuth, AdminLegacyUserBatch.processSelection);
adminapiRoutes.get("/user/give_level/:id", privateExactAdminRead, adminAuth, AdminLegacyUserLevelGrant.form);
adminapiRoutes.delete("/user/del_level/:id", privateExactAdminWrite, adminAuth, AdminLegacyUserLevelGrant.remove);
adminapiRoutes.put("/user/save_give_level/:id", privateExactAdminWrite, adminAuth, AdminLegacyUserLevelGrant.save);
adminapiRoutes.get("/user/user/extend_info/:id", privateExactAdminRead, adminAuth, AdminLegacyUserProfile.choices);
adminapiRoutes.post("/user/user/extend_info/:id", privateExactAdminWrite, adminAuth, AdminLegacyUserProfile.saveChoices);
adminapiRoutes.get("/user/user/:id/edit", privateExactAdminRead, adminAuth, AdminLegacyUserProfile.edit);
import * as AdminUserRemoval from '@/controllers/api/v1/AdminUserRemovalController';
adminapiRoutes.delete("/user/user/:id", privateExactAdminWrite, adminAuth, AdminUserRemoval.remove);
adminapiRoutes.put("/user/user/:id", privateExactAdminWrite, adminAuth, AdminLegacyUserProfile.update);
adminapiRoutes.get("/user/user/:id", privateExactAdminRead, adminAuth, AdminLegacyUserRead.detail);
adminapiRoutes.get("/user/one_info/:id", privateExactAdminRead, adminAuth, AdminLegacyUserRead.one);
adminapiRoutes.get("/user/label/:uid", privateExactAdminRead, adminAuth, AdminLegacyUserRead.labels);
adminapiRoutes.get("/user/visit_list/:id", privateExactAdminRead, adminAuth, AdminLegacyUserRead.visits);
adminapiRoutes.post("/user/set_group", privateExactAdminWrite, adminAuth, AdminLegacyUserAssignment.groupForm);
adminapiRoutes.post("/user/set_label", privateExactAdminWrite, adminAuth, AdminLegacyUserAssignment.labelForm);
adminapiRoutes.put("/user/save_set_group", privateExactAdminWrite, adminAuth, AdminLegacyUserAssignment.group);
adminapiRoutes.put("/user/save_set_label", privateExactAdminWrite, adminAuth, AdminLegacyUserAssignment.addLabels);
adminapiRoutes.post("/user/label/:uid", privateExactAdminWrite, adminAuth, AdminLegacyUserAssignment.labels);
adminapiRoutes.put("/user/set_status/:status/:id", privateExactAdminWrite, adminAuth, AdminLegacyUserAccount.status);
adminapiRoutes.get("/user/edit_other/:id", privateExactAdminRead, adminAuth, AdminLegacyUserAccount.editOther);
adminapiRoutes.put("/user/update_other/:id", privateExactAdminWrite, adminAuth, AdminLegacyUserAccount.updateOther);
adminapiRoutes.get("/user/filter_options", adminAuth, AdminCrud.adminUserOptions);
adminapiRoutes.get("/user/filter_regions", adminAuth, AdminCrud.adminUserRegions);
adminapiRoutes.get("/user/info/:id", adminAuth, AdminCrud.adminUserInfo);
adminapiRoutes.post("/user/set_user_grade/:id", adminAuth, AdminCrud.adminUserUpdate);
adminapiRoutes.post("/user/set_other/:uid", adminAuth, AdminCrud.adminMobileUserUpdateOther);
adminapiRoutes.post("/user/update_other/:uid", adminAuth, AdminCrud.adminMobileUserUpdateOther);

// ─── 付费会员运营 ───────────────────────────────────────────
// 新批次的卡密只在 save 响应中返回一次；后续列表不回显密码。
adminapiRoutes.get("/member_batch/index", adminAuth, AdminPaidMembership.batches);
adminapiRoutes.post("/member_batch/save/:id", adminAuth, AdminPaidMembership.saveBatch);
adminapiRoutes.get("/member_batch/set_value/:id", adminAuth, AdminPaidMembership.setBatchValue);
adminapiRoutes.post("/member_batch/set_value/:id", adminAuth, AdminPaidMembership.setBatchValue);
adminapiRoutes.get(
  "/member_card/index/:card_batch_id",
  adminAuth,
  AdminPaidMembership.cards,
);
adminapiRoutes.get("/member_card/set_status", adminAuth, AdminPaidMembership.setCardStatus);
adminapiRoutes.post("/member_card/set_status", adminAuth, AdminPaidMembership.setCardStatus);
adminapiRoutes.get("/member/ship", adminAuth, AdminPaidMembership.plans);
adminapiRoutes.post("/member_ship/save/:id", adminAuth, AdminPaidMembership.savePlan);
adminapiRoutes.delete("/member_ship/delete/:id", adminAuth, AdminPaidMembership.deletePlan);
adminapiRoutes.get(
  "/member_ship/set_ship_status",
  adminAuth,
  AdminPaidMembership.setPlanStatus,
);
adminapiRoutes.post(
  "/member_ship/set_ship_status",
  adminAuth,
  AdminPaidMembership.setPlanStatus,
);
adminapiRoutes.get("/member/ship_select", adminAuth, AdminPaidMembership.planSelect);
adminapiRoutes.get("/member/record", adminAuth, AdminPaidMembership.records);
adminapiRoutes.get("/member/right", adminAuth, AdminPaidMembership.rights);
adminapiRoutes.post("/member_right/save/:id", adminAuth, AdminPaidMembership.saveRight);
adminapiRoutes.post(
  "/member/save/content/:id",
  adminAuth,
  AdminPaidMembership.saveRightContent,
);
adminapiRoutes.get("/member/agreement", adminAuth, AdminPaidMembership.membershipAgreement);
adminapiRoutes.post(
  "/member_agreement/save/:id",
  adminAuth,
  AdminPaidMembership.saveAgreement,
);
adminapiRoutes.get("/member_scan", adminAuth, AdminPaidMembership.memberScan);
// Historical paid membership operations. Historic GET commands require explicit, target-bound confirmation.
adminapiRoutes.get("/user/member_batch/index", privateExactAdminRead, adminAuth, AdminLegacyMembership.batches);
adminapiRoutes.get("/user/member_card/index/:card_batch_id", privateExactAdminRead, adminAuth, AdminLegacyMembership.cards);
adminapiRoutes.get("/user/member/record", privateExactAdminRead, adminAuth, AdminLegacyMembership.records);
adminapiRoutes.post("/user/member_batch/save/:id", privateExactAdminSave, adminAuth, AdminLegacyMembership.batch);
adminapiRoutes.post("/user/member_ship/save/:id", privateExactAdminSave, adminAuth, AdminLegacyMembership.plan);
adminapiRoutes.delete("/user/member_ship/delete/:id", privateExactAdminWrite, adminAuth, AdminLegacyMembership.removePlan);
adminapiRoutes.get("/user/member_card/set_status", AdminLegacyMembershipStatus.privateCard, adminAuth, AdminLegacyMembershipStatus.card);
adminapiRoutes.get("/user/member_batch/set_value/:id", AdminLegacyMembershipStatus.privateBatch, adminAuth, AdminLegacyMembershipStatus.batch);
adminapiRoutes.get("/user/member_ship/set_ship_status", AdminLegacyMembershipStatus.privatePlan, adminAuth, AdminLegacyMembershipStatus.plan);
adminapiRoutes.post("/user/member_right/save/:id", privateExactAdminSave, adminAuth, AdminLegacyMembershipRight.save);
adminapiRoutes.post("/user/member/save/content/:id", privateExactAdminWrite, adminAuth, AdminLegacyMembershipRight.saveContent);
adminapiRoutes.post("/user/member_agreement/save/:id", privateExactAdminSave, adminAuth, AdminLegacyMembershipAgreement.save);
adminapiRoutes.get("/user/member_scan", privateExactAdminRead, adminAuth, AdminLegacyMembershipScan.activation);
adminapiRoutes.get("/user/member/ship", AdminPaidMembershipDefinitionCompatibility.privateResponse, adminAuth, AdminPaidMembershipDefinitionCompatibility.plans);
adminapiRoutes.get("/user/member/ship_select", AdminPaidMembershipDefinitionCompatibility.privateResponse, adminAuth, AdminPaidMembershipDefinitionCompatibility.planSelect);
adminapiRoutes.get("/user/member/agreement", AdminPaidMembershipDefinitionCompatibility.privateResponse, adminAuth, AdminPaidMembershipDefinitionCompatibility.membershipAgreement);
adminapiRoutes.get("/user/member/right", AdminPaidMembershipDefinitionCompatibility.privateResponse, adminAuth, AdminPaidMembershipDefinitionCompatibility.rights);
adminapiRoutes.get("/user/user_group/list", adminAuth, AdminUserGroups.list);
adminapiRoutes.get("/user/user_group/add/:id", adminAuth, AdminUserGroups.form);
adminapiRoutes.post("/user/user_group/save", adminAuth, AdminUserGroups.save);
adminapiRoutes.delete("/user/user_group/del/:id", adminAuth, AdminUserGroups.remove);
adminapiRoutes.get("/user/group/author/catalog", adminAuth, AdminGroupAuthor.catalog);
adminapiRoutes.post("/user/group/author/commit", adminAuth, AdminGroupAuthor.commit);
adminapiRoutes.get("/user/group/author/receipt/:operationId", adminAuth, AdminGroupAuthor.receipt);
adminapiRoutes.post("/user/group/author/resolve", adminAuth, AdminGroupAuthor.resolve);
adminapiRoutes.get("/user_group/list", adminAuth, AdminUserGroups.modernList);
adminapiRoutes.post("/user_group/save", adminAuth, AdminUserGroups.modernSave);
adminapiRoutes.delete("/user_group/del/:id", adminAuth, AdminUserGroups.modernRemove);
adminapiRoutes.get("/label/:id", adminAuth, AdminCrud.adminUserLabels);
adminapiRoutes.post("/label/:id", adminAuth, AdminCrud.adminUserLabelsSet);
adminapiRoutes.put("/save_set_group", adminAuth, AdminCrud.adminUsersSetGroup);
adminapiRoutes.put("/save_set_label", adminAuth, AdminCrud.adminUsersSetLabel);

// ─── 退款审核 ───────────────────────────────────────────────
adminapiRoutes.get("/order/distribution/:id", privateExactAdminRead, adminAuth, AdminLegacyOrderDistribution.form);
adminapiRoutes.put("/order/distribution/:id", privateExactAdminWrite, adminAuth, AdminLegacyOrderDistribution.save);
adminapiRoutes.post('/order/open/refund/:id', privateExactAdminWrite, adminAuth, AdminLegacyRefundForm.selected);
adminapiRoutes.get('/order/refund/:id', privateExactAdminRead, adminAuth, AdminLegacyRefundForm.platform);
adminapiRoutes.put('/order/refund/:id', privateExactAdminWrite, adminAuth, AdminLegacyRefundForm.platformSubmit);
adminapiRoutes.get("/order/refund_integral/:id", privateExactAdminRead, adminAuth, AdminOrderIntegral.form);
adminapiRoutes.put("/order/refund_integral/:id", privateExactAdminWrite, adminAuth, AdminOrderIntegral.save);
adminapiRoutes.get("/order/no_refund/:id", privateExactAdminRead, adminAuth, AdminLegacyOrderRefusal.form);
adminapiRoutes.put("/order/no_refund/:id", privateExactAdminWrite, adminAuth, AdminLegacyOrderRefusal.save);
adminapiRoutes.put("/refund/remark/:id", privateExactAdminWrite, adminAuth, AdminLegacyRemark.refund);
adminapiRoutes.get("/refund/list", adminAuth, AdminCrud.adminRefundList);
// Fixed platform reason strings only; no refund state or financial operations.
adminapiRoutes.get("/refund/reason", AdminRefundReasonDefinitionCompatibility.privateResponse, adminAuth, AdminRefundReasonDefinitionCompatibility.reasons);
adminapiRoutes.get("/refund/detail/:id", adminAuth, AdminCrud.adminRefundDetail);
adminapiRoutes.get("/refund/settlement/:id", adminAuth, AdminCrud.adminRefundSettlement);
adminapiRoutes.get("/refund/agree/:order_id", AdminLegacyReturnApproval.privateResponse, adminAuth, AdminLegacyReturnApproval.platform);
adminapiRoutes.get("/refund/refund/:id", privateExactAdminRead, adminAuth, AdminLegacyRefundForm.platformReview);
adminapiRoutes.put("/refund/refund/:id", privateExactAdminWrite, adminAuth, AdminLegacyRefundDecision.platform);
// Explicit Unavailable handler keeps route-parity from counting HTTP410 as a
// functional PHP migration. Old controller exports also fail closed.
adminapiRoutes.post("/refund/refund/:id", privateRefundOperationResponse, adminAuth, adminRefundMutationUnavailable);
adminapiRoutes.post("/refund/refuse/:id", privateRefundOperationResponse, adminAuth, adminRefundMutationUnavailable);

// ─── 系统配置 ───────────────────────────────────────────────
// PHP-compatible newcomer/register operations use an explicit key whitelist
// and one transaction for configuration, catalog and agreement replacement.
adminapiRoutes.get(
  "/config/user/register/products",
  adminAuth,
  AdminNewcomer.productOptions,
);
adminapiRoutes.get(
  "/config/user/register/coupons",
  adminAuth,
  AdminNewcomer.couponOptions,
);
adminapiRoutes.get("/config/user/register", adminAuth, AdminNewcomer.registerConfig);
adminapiRoutes.post("/config/user/register", adminAuth, AdminNewcomer.saveRegisterConfig);
// Ordinary level activation: only the nine-key domain, not the generic config editor.
adminapiRoutes.get('/config/level-activation/coupons', adminAuth, AdminLevelActivation.coupons);
adminapiRoutes.get('/config/level-activation', adminAuth, AdminLevelActivation.get);
adminapiRoutes.post('/config/level-activation', adminAuth, AdminLevelActivation.save);
adminapiRoutes.get('/config/paid-membership', adminAuth, AdminPaidMembershipConfig.get);
adminapiRoutes.post('/config/paid-membership', adminAuth, AdminPaidMembershipConfig.save);
adminapiRoutes.get("/config/commerce", adminAuth, AdminCommerceSettings.settings);
adminapiRoutes.get("/config/shipping", adminAuth, AdminShippingSettings.settings);
adminapiRoutes.get("/config/shipping/cities", adminAuth, AdminShippingSettings.cities);
adminapiRoutes.get("/config/shipping/receipts/:requestId", adminAuth, AdminShippingSettings.receipt);
adminapiRoutes.post("/config/shipping", adminAuth, AdminShippingSettings.save);
adminapiRoutes.get("/city_delivery/records", adminAuth, AdminCityDeliveryRecords.records);
adminapiRoutes.get("/city_delivery/records/:id", adminAuth, AdminCityDeliveryRecords.detail);
adminapiRoutes.get("/city_delivery/stores", adminAuth, AdminCityDeliveryRecords.stores);
import * as AdminCityCancelForm from '@/controllers/api/v1/AdminCityCancelFormController';
adminapiRoutes.get("/order/delivery_order/cancelForm/:id", privateExactAdminRead, adminAuth, AdminCityCancelForm.form);
adminapiRoutes.post("/order/delivery_order/cancel/:id", privateExactAdminWrite, adminAuth, AdminCityCancelForm.cancel);
adminapiRoutes.delete("/order/delivery_order/:id", privateExactAdminWrite, adminAuth, AdminCityDeliveryRemoval.remove);
adminapiRoutes.get("/order/delivery_order/list", privateExactAdminRead, adminAuth, AdminCityDeliveryRecords.records);
adminapiRoutes.get("/order/delivery_order/info/:id", privateExactAdminRead, adminAuth, AdminCityDeliveryRecords.detail);
adminapiRoutes.post("/config/commerce", adminAuth, AdminCommerceSettings.save);
adminapiRoutes.get("/config/runtime_content", adminAuth, AdminLegacyContent.runtimeContent);
adminapiRoutes.post("/config/runtime_content", adminAuth, AdminLegacyContent.saveRuntimeContent);
adminapiRoutes.get("/setting/get_kf_adv", adminAuth, AdminLegacyContent.getKfAdv);
adminapiRoutes.post("/setting/set_kf_adv", adminAuth, AdminLegacyContent.setKfAdv);
adminapiRoutes.get("/setting/get_user_agreement/:type", adminAuth, AdminLegacyContent.getAgreement);
adminapiRoutes.post("/setting/set_user_agreement/:type", adminAuth, AdminLegacyContent.setAgreement);
adminapiRoutes.get('/setting/config', privateExactAdminRead, adminAuth, AdminLegacyConfigDefinition.list);
adminapiRoutes.get('/setting/config/edit_basics', privateExactAdminRead, adminAuth, AdminLegacyConfigDefinition.basics);
adminapiRoutes.get('/setting/config/create', privateExactAdminRead, adminAuth, AdminLegacyConfigDefinition.createForm);
adminapiRoutes.post('/setting/config', privateExactAdminWrite, adminAuth, AdminLegacyConfigDefinition.create);
adminapiRoutes.get('/setting/config/:id/edit', privateExactAdminRead, adminAuth, AdminLegacyConfigDefinition.edit);
adminapiRoutes.delete('/setting/config/:id', privateExactAdminWrite, adminAuth, AdminLegacyConfigDefinition.remove);
adminapiRoutes.put('/setting/config/:id', privateExactAdminWrite, adminAuth, AdminLegacyConfigDefinition.update);
adminapiRoutes.put('/setting/config/set_status/:id/:status', privateExactAdminWrite, adminAuth, AdminLegacyConfigDefinition.status);
adminapiRoutes.get('/setting/config/header_basics', privateExactAdminRead, adminAuth, AdminLegacyConfigNavigation.header);
adminapiRoutes.get("/setting/config/user/:type", AdminLegacyUserSettings.privateSettings, adminAuth, AdminLegacyUserSettings.read);
adminapiRoutes.post("/setting/config/user/:type", AdminLegacyUserSettings.privateSettings, adminAuth, AdminLegacyUserSettings.save);
adminapiRoutes.get("/setting/get_version", privateExactAdminRead, adminAuth, AdminCopyrightSettings.settings);
adminapiRoutes.post("/setting/config/upload", privateExactAdminWrite, adminAuth, AdminConfigImage.upload);
adminapiRoutes.get("/setting/config/image", privateExactAdminRead, adminAuth, AdminPresentation.image);
adminapiRoutes.get("/setting/config/get_system/:name", privateExactAdminRead, adminAuth, AdminPresentation.logo);
adminapiRoutes.get("/setting/config/:menuName", adminAuth, AdminCrud.adminConfigGet);
adminapiRoutes.get('/config/city-delivery', adminAuth, AdminCityDeliverySettings.read);
adminapiRoutes.post('/config/city-delivery/intent', adminAuth, AdminCityDeliverySettings.prepare);
adminapiRoutes.get('/config/city-delivery/intent/:requestId', adminAuth, AdminCityDeliverySettings.intent);
adminapiRoutes.post('/config/city-delivery/confirm', adminAuth, AdminCityDeliverySettings.confirm);
adminapiRoutes.get('/config/city-delivery/request/:requestId', adminAuth, AdminCityDeliverySettings.receipt);
adminapiRoutes.get('/config_class/catalog', adminAuth, AdminConfigClass.catalog);
adminapiRoutes.get('/config_class/receipt/:requestId', adminAuth, AdminConfigClass.receipt);
adminapiRoutes.get('/config_class/:id/detail', adminAuth, AdminConfigClass.detail);
adminapiRoutes.get('/setting/config_class/create', adminAuth, AdminConfigClass.createForm);
adminapiRoutes.get('/setting/config_class/:id/edit', adminAuth, AdminConfigClass.editForm);
adminapiRoutes.get('/setting/config_class/:id', privateExactAdminRead, adminAuth, AdminConfigClass.detail);
adminapiRoutes.get('/setting/config_class', adminAuth, AdminCrud.adminConfigTabList);
adminapiRoutes.post('/setting/config_class', adminAuth, AdminCrud.adminConfigTabSave);
adminapiRoutes.put('/setting/config_class/set_status/:id/:status', adminAuth, AdminCrud.adminConfigTabStatus);
adminapiRoutes.put('/setting/config_class/:id', adminAuth, AdminCrud.adminConfigTabUpdate);
adminapiRoutes.delete('/setting/config_class/:id', adminAuth, AdminCrud.adminConfigTabDelete);
adminapiRoutes.get("/config_class", adminAuth, AdminCrud.adminConfigTabList);
adminapiRoutes.get("/config_class/list", adminAuth, AdminCrud.adminConfigTabList);
adminapiRoutes.post("/config_class", adminAuth, AdminCrud.adminConfigTabSave);
adminapiRoutes.put("/config_class/:id", adminAuth, AdminCrud.adminConfigTabUpdate);
adminapiRoutes.delete("/config_class/:id", adminAuth, AdminCrud.adminConfigTabDelete);
adminapiRoutes.put(
  "/config_class/set_status/:id/:status",
  adminAuth,
  AdminCrud.adminConfigTabStatus,
);
adminapiRoutes.get("/form/index", adminAuth, AdminCrud.adminSystemFormList);
adminapiRoutes.post("/form/update_name/:id", adminAuth, AdminCrud.adminSystemFormRename);
adminapiRoutes.post("/form/save/:id", adminAuth, AdminCrud.adminSystemFormSave);
adminapiRoutes.delete("/form/del/:id", adminAuth, AdminCrud.adminSystemFormDelete);
adminapiRoutes.get("/form/set_show/:id/:is_show", adminAuth, AdminCrud.adminSystemFormStatus);
adminapiRoutes.put("/form/set_show/:id/:is_show", adminAuth, AdminCrud.adminSystemFormStatus);
adminapiRoutes.get("/form/info/:id", adminAuth, AdminCrud.adminSystemFormInfo);
adminapiRoutes.get("/form/all_system_form", adminAuth, AdminCrud.adminSystemFormAll);
adminapiRoutes.get("/form/data/:id", adminAuth, AdminCrud.adminSystemFormData);
// Exact legacy definition reads only; no submission data or mutation aliases.
adminapiRoutes.get("/system/form/index", AdminFormDefinitionCompatibility.privateResponse, adminAuth, AdminFormDefinitionCompatibility.list);
adminapiRoutes.get("/system/form/info/:id", AdminFormDefinitionCompatibility.privateResponse, adminAuth, AdminFormDefinitionCompatibility.info);
adminapiRoutes.get("/system/form/all_system_form", AdminFormDefinitionCompatibility.privateResponse, adminAuth, AdminFormDefinitionCompatibility.all);
adminapiRoutes.post("/system/form/update_name/:id", privateExactAdminWrite, adminAuth, AdminLegacySystemForm.rename);
adminapiRoutes.post("/system/form/save/:id", privateExactAdminSave, adminAuth, AdminLegacySystemForm.save);
adminapiRoutes.delete("/system/form/del/:id", privateExactAdminWrite, adminAuth, AdminLegacySystemForm.remove);
adminapiRoutes.get("/system/form/data/:id", privateExactAdminRead, adminAuth, AdminLegacySystemForm.data);
adminapiRoutes.get("/system/form/set_show/:id/:is_show", AdminLegacySystemForm.privateStatus, adminAuth, AdminLegacySystemForm.status);
adminapiRoutes.put("/setting/system_out/set_up/:id", privateExactAdminWrite, adminAuth, AdminOutPush.save);
adminapiRoutes.post("/setting/system_out/text_out_url", privateExactAdminWrite, adminAuth, AdminOutPush.probe);
adminapiRoutes.post("/setting/system_out/save", AdminLegacyOutAccount.privateWrite, adminAuth, AdminLegacyOutAccount.create);
adminapiRoutes.post("/setting/system_out/update/:id", AdminLegacyOutAccount.privateWrite, adminAuth, AdminLegacyOutAccount.update);
adminapiRoutes.put("/setting/system_out/set_status/:id/:status", AdminLegacyOutAccount.privateWrite, adminAuth, AdminLegacyOutAccount.status);
adminapiRoutes.delete("/setting/system_out/delete/:id", AdminLegacyOutAccount.privateWrite, adminAuth, AdminLegacyOutAccount.remove);
adminapiRoutes.post("/setting/system_out/interface/save/:id", privateExactAdminSave, adminAuth, AdminLegacyOutInterface.save);
adminapiRoutes.delete("/setting/system_out/interface/del/:id", privateExactAdminWrite, adminAuth, AdminLegacyOutInterface.remove);
adminapiRoutes.put("/setting/system_out/interface/edit_name", privateExactAdminWrite, adminAuth, AdminLegacyOutInterface.rename);
adminapiRoutes.get("/setting/system_out/index", privateExactAdminRead, adminAuth, AdminLegacyOutRead.accountList);
adminapiRoutes.get("/setting/system_out/info/:id", privateExactAdminRead, adminAuth, AdminLegacyOutRead.accountInfo);
adminapiRoutes.get("/setting/system_out/interface/list", privateExactAdminRead, adminAuth, AdminLegacyOutRead.interfaceList);
adminapiRoutes.get("/setting/system_out/interface/info/:id", privateExactAdminRead, adminAuth, AdminLegacyOutRead.interfaceInfo);
adminapiRoutes.get("/setting/sign/rewards", adminAuth, AdminCrud.adminSignRewardList);
adminapiRoutes.get("/setting/sign/add_rewards", adminAuth, AdminCrud.adminSignRewardAdd);
adminapiRoutes.get("/setting/sign/edit_rewards/:id", adminAuth, AdminCrud.adminSignRewardEdit);
adminapiRoutes.post("/setting/sign/save_rewards/:id", adminAuth, AdminCrud.adminSignRewardSave);
adminapiRoutes.delete("/setting/sign/del_rewards/:id", adminAuth, AdminCrud.adminSignRewardDelete);
adminapiRoutes.get("/agent/levels", adminAuth, AdminDistributorLevels.levelsList);
adminapiRoutes.get("/agent/levels/request/:requestId", adminAuth, AdminDistributorLevels.levelsReceipt);
adminapiRoutes.get("/agent/levels/:id", adminAuth, AdminDistributorLevels.levelsDetail);
adminapiRoutes.post("/agent/levels", adminAuth, AdminDistributorLevels.levelsCreate);
adminapiRoutes.put("/agent/levels/:id", adminAuth, AdminDistributorLevels.levelsUpdate);
adminapiRoutes.patch("/agent/levels/:id/status", adminAuth, AdminDistributorLevels.levelsStatus);
adminapiRoutes.delete("/agent/levels/:id", adminAuth, AdminDistributorLevels.levelsDelete);
adminapiRoutes.get("/agent/level-tasks", adminAuth, AdminDistributorLevels.tasksList);
adminapiRoutes.get("/agent/level-tasks/parents", adminAuth, AdminDistributorLevels.tasksParents);
adminapiRoutes.get("/agent/level-tasks/request/:requestId", adminAuth, AdminDistributorLevels.tasksReceipt);
adminapiRoutes.get("/agent/level-tasks/:id", adminAuth, AdminDistributorLevels.tasksDetail);
adminapiRoutes.post("/agent/level-tasks", adminAuth, AdminDistributorLevels.tasksCreate);
adminapiRoutes.put("/agent/level-tasks/:id", adminAuth, AdminDistributorLevels.tasksUpdate);
adminapiRoutes.patch("/agent/level-tasks/:id/status", adminAuth, AdminDistributorLevels.tasksStatus);
adminapiRoutes.delete("/agent/level-tasks/:id", adminAuth, AdminDistributorLevels.tasksDelete);
adminapiRoutes.get("/agent/level", adminAuth, AdminDistributorLevels.levelsList);
adminapiRoutes.get("/agent/level/create", adminAuth, AdminDistributorLevels.levelsCreateForm);
adminapiRoutes.post("/agent/level", adminAuth, AdminDistributorLevels.levelsCreate);
adminapiRoutes.get("/agent/level/:id/edit", adminAuth, AdminDistributorLevels.levelsDetail);
adminapiRoutes.put("/agent/level/:id", adminAuth, AdminDistributorLevels.levelsUpdate);
adminapiRoutes.delete("/agent/level/:id", adminAuth, AdminDistributorLevels.levelsDelete);
adminapiRoutes.put("/agent/level/set_status/:id/:status", adminAuth, AdminDistributorLevels.legacyLevelsStatus);
adminapiRoutes.get("/agent/level_task", adminAuth, AdminCrud.adminAgentLevelTaskList);
adminapiRoutes.get(
  "/agent/level_task/create",
  adminAuth,
  AdminCrud.adminAgentLevelTaskCreateForm,
);
adminapiRoutes.get("/agent/level/:id", privateExactAdminRead, adminAuth, AdminDistributorLevels.levelsDetail);
adminapiRoutes.get("/agent/level_task/:id", privateExactAdminRead, adminAuth, AdminDistributorLevels.tasksDetail);
adminapiRoutes.post("/agent/level_task", adminAuth, AdminCrud.adminAgentLevelTaskCreate);
adminapiRoutes.get(
  "/agent/level_task/:id/edit",
  adminAuth,
  AdminCrud.adminAgentLevelTaskEditForm,
);
adminapiRoutes.put("/agent/level_task/:id", adminAuth, AdminCrud.adminAgentLevelTaskUpdate);
adminapiRoutes.delete("/agent/level_task/:id", adminAuth, AdminCrud.adminAgentLevelTaskDelete);
adminapiRoutes.put(
  "/agent/level_task/set_status/:id/:status",
  adminAuth,
  AdminCrud.adminAgentLevelTaskStatus,
);

// ─── 分类管理 (M9) ──────────────────────────────────────────
adminapiRoutes.get("/category/list", adminAuth, AdminCrud.adminCategoryList);
adminapiRoutes.post("/category/save", adminAuth, AdminCrud.adminCategorySave);
adminapiRoutes.delete("/category/del/:id", adminAuth, AdminCrud.adminCategoryDel);

// ─── 优惠券管理 (M9) ────────────────────────────────────────
adminapiRoutes.get("/coupon/list", adminAuth, AdminCrud.adminCouponList);
adminapiRoutes.post("/coupon/save", adminAuth, AdminCrud.adminCouponSave);
adminapiRoutes.post("/coupon/status/:id", adminAuth, AdminCrud.adminCouponStatus);
adminapiRoutes.delete("/coupon/del/:id", adminAuth, AdminCrud.adminCouponDel);

// ─── 数据统计 (M9) ──────────────────────────────────────────
adminapiRoutes.get("/statistic/overview", adminAuth, AdminController.adminStatisticOverview);
adminapiRoutes.get("/statistic/order/get_basic", adminAuth, AdminController.adminStatisticOrderBasic);
adminapiRoutes.get("/statistic/order/get_trend", adminAuth, AdminController.adminStatisticOrderTrend);
adminapiRoutes.get("/statistic/order/get_channel", adminAuth, AdminController.adminStatisticOrderChannel);
adminapiRoutes.get("/statistic/order/get_type", adminAuth, AdminController.adminStatisticOrderType);
adminapiRoutes.get("/statistic/product/get_basic", adminAuth, AdminController.adminStatisticProductBasic);
adminapiRoutes.get("/statistic/product/get_trend", adminAuth, AdminController.adminStatisticProductTrend);
adminapiRoutes.get("/statistic/product/get_product_ranking", adminAuth, AdminController.adminStatisticProductRanking);
adminapiRoutes.get("/statistic/product/get_excel", adminAuth, AdminController.adminStatisticProductExport);
adminapiRoutes.get("/statistic/user/get_basic", adminAuth, AdminController.adminStatisticUserBasic);
adminapiRoutes.get("/statistic/user/get_trend", adminAuth, AdminController.adminStatisticUserTrend);
adminapiRoutes.get("/statistic/user/get_wechat", adminAuth, AdminController.adminStatisticUserWechat);
adminapiRoutes.get("/statistic/user/get_wechat_trend", adminAuth, AdminController.adminStatisticUserWechatTrend);
adminapiRoutes.get("/statistic/user/get_region", adminAuth, AdminController.adminStatisticUserRegion);
adminapiRoutes.get("/statistic/user/get_sex", adminAuth, AdminController.adminStatisticUserSex);
adminapiRoutes.get("/statistic/user/get_excel", adminAuth, AdminController.adminStatisticUserExport);
adminapiRoutes.get("/statistic/trade/top_trade", adminAuth, AdminController.adminStatisticTradeTop);
adminapiRoutes.get("/statistic/trade/bottom_trade", adminAuth, AdminController.adminStatisticTradeBottom);
adminapiRoutes.get("/statistic/balance/get_basic", adminAuth, AdminController.adminStatisticBalanceBasic);
adminapiRoutes.get("/statistic/balance/get_trend", adminAuth, AdminController.adminStatisticBalanceTrend);
adminapiRoutes.get("/statistic/balance/get_channel", adminAuth, AdminController.adminStatisticBalanceChannel);
adminapiRoutes.get("/statistic/balance/get_type", adminAuth, AdminController.adminStatisticBalanceType);

// ─── 营销活动管理 (M10) ─────────────────────────────────────
adminapiRoutes.get("/activity/seckill", adminAuth, AdminCrud.adminSeckillList);
adminapiRoutes.get("/marketing/integral-categories", adminAuth, AdminIntegralCategory.list);
adminapiRoutes.get("/marketing/recharge-quotas", adminAuth, AdminRechargeQuota.list);
adminapiRoutes.get("/marketing/integral-categories/:id", adminAuth, AdminIntegralCategory.detail);
adminapiRoutes.get("/marketing/integral_config/edit_basics", privateExactAdminRead, adminAuth, AdminLegacyIntegralSettings.form);
adminapiRoutes.post("/marketing/integral_config/save_basics", privateExactAdminWrite, adminAuth, AdminLegacyIntegralSettings.save);
adminapiRoutes.get("/marketing/point_record", privateExactAdminRead, adminAuth, AdminPointRecord.list);
adminapiRoutes.post("/marketing/point_record/remark/:id", privateExactAdminWrite, adminAuth, AdminPointRecord.remark);
adminapiRoutes.get("/marketing/integral", privateExactAdminRead, adminAuth, AdminLegacyLedger.points);
adminapiRoutes.get("/marketing/integral/statistics", privateExactAdminRead, adminAuth, AdminLegacyLedger.pointStatistics);
adminapiRoutes.get("/marketing/integral/order/list", privateExactAdminRead, adminAuth, AdminLegacyIntegral.orders);
adminapiRoutes.get("/marketing/integral/order/chart", privateExactAdminRead, adminAuth, AdminLegacyIntegral.chart);
adminapiRoutes.post("/marketing/integral/batch", privateExactAdminWrite, adminAuth, AdminLegacyIntegral.batch);
adminapiRoutes.get("/marketing/integral/category", AdminIntegralDiscountReadCompatibility.privateResponse, adminAuth, AdminIntegralDiscountReadCompatibility.integralList);
adminapiRoutes.get("/marketing/integral/category/create", privateExactAdminRead, adminAuth, AdminLegacyMarketingForm.integralCategory);
adminapiRoutes.get("/marketing/integral/category/:id", AdminIntegralDiscountReadCompatibility.privateResponse, adminAuth, AdminIntegralDiscountReadCompatibility.integralDetail);
adminapiRoutes.post("/marketing/integral/category", privateExactAdminWrite, adminAuth, AdminLegacyIntegral.create);
adminapiRoutes.post("/marketing/integral/category/:id", privateExactAdminWrite, adminAuth, AdminLegacyIntegral.update);
adminapiRoutes.delete("/marketing/integral/category/:id", privateExactAdminWrite, adminAuth, AdminLegacyIntegral.remove);
adminapiRoutes.put("/marketing/integral/category/set_show/:id/:is_show", privateExactAdminWrite, adminAuth, AdminLegacyIntegral.visibility);
adminapiRoutes.get("/marketing/recharge-quotas/:id", adminAuth, AdminRechargeQuota.detail);
adminapiRoutes.post("/marketing/integral-categories", adminAuth, AdminIntegralCategory.create);
adminapiRoutes.post("/marketing/recharge-quotas", adminAuth, AdminRechargeQuota.create);
adminapiRoutes.put("/marketing/integral-categories/:id", adminAuth, AdminIntegralCategory.update);
adminapiRoutes.put("/marketing/recharge-quotas/:id", adminAuth, AdminRechargeQuota.update);
adminapiRoutes.put("/marketing/integral-categories/:id/status", adminAuth, AdminIntegralCategory.status);
adminapiRoutes.put("/marketing/recharge-quotas/:id/status", adminAuth, AdminRechargeQuota.status);
adminapiRoutes.delete("/marketing/integral-categories/:id", adminAuth, AdminIntegralCategory.remove);
adminapiRoutes.delete("/marketing/recharge-quotas/:id", adminAuth, AdminRechargeQuota.remove);

// Fixed legacy sign_day_num management; real sign rewards remain separate.
adminapiRoutes.get('/setting/order_data/header', privateExactAdminRead, adminAuth, AdminGroupHistory.order);
adminapiRoutes.get('/setting/order_data', privateExactAdminRead, adminAuth, AdminGroupHistory.order);
adminapiRoutes.get('/setting/order_data/create', privateExactAdminRead, adminAuth, AdminOrderImages.createForm);
adminapiRoutes.get('/setting/order_data/:id/edit', privateExactAdminRead, adminAuth, AdminOrderImages.editForm);
adminapiRoutes.post('/setting/order_data', privateExactAdminWrite, adminAuth, AdminOrderImages.create);
adminapiRoutes.put('/setting/order_data/set_status/:id/:status', privateExactAdminWrite, adminAuth, AdminOrderImages.status);
adminapiRoutes.put('/setting/order_data/:id', privateExactAdminWrite, adminAuth, AdminOrderImages.update);
adminapiRoutes.delete('/setting/order_data/:id', privateExactAdminWrite, adminAuth, AdminOrderImages.remove);
adminapiRoutes.get('/setting/poster_data/header', privateExactAdminRead, adminAuth, AdminGroupHistory.poster);
adminapiRoutes.get('/setting/poster_data', privateExactAdminRead, adminAuth, AdminGroupHistory.poster);
adminapiRoutes.get('/setting/poster_data/create', privateExactAdminRead, adminAuth, AdminPosterImages.createForm);
adminapiRoutes.get('/setting/poster_data/:id/edit', privateExactAdminRead, adminAuth, AdminPosterImages.editForm);
adminapiRoutes.post('/setting/poster_data', privateExactAdminWrite, adminAuth, AdminPosterImages.create);
adminapiRoutes.put('/setting/poster_data/set_status/:id/:status', privateExactAdminWrite, adminAuth, AdminPosterImages.status);
adminapiRoutes.put('/setting/poster_data/:id', privateExactAdminWrite, adminAuth, AdminPosterImages.update);
adminapiRoutes.delete('/setting/poster_data/:id', privateExactAdminWrite, adminAuth, AdminPosterImages.remove);
adminapiRoutes.get('/setting/seckill_data/create', privateExactAdminRead, adminAuth, AdminSeckillGroup.createForm);
adminapiRoutes.get('/setting/seckill_data/:id/edit', privateExactAdminRead, adminAuth, AdminSeckillGroup.editForm);
adminapiRoutes.post('/setting/seckill_data', privateExactAdminWrite, adminAuth, AdminSeckillGroup.create);
adminapiRoutes.put('/setting/seckill_data/set_status/:id/:status', privateExactAdminWrite, adminAuth, AdminSeckillGroup.status);
adminapiRoutes.put('/setting/seckill_data/:id', privateExactAdminWrite, adminAuth, AdminSeckillGroup.update);
adminapiRoutes.delete('/setting/seckill_data/:id', privateExactAdminWrite, adminAuth, AdminSeckillGroup.remove);
adminapiRoutes.get('/setting/seckill_data/header', privateExactAdminRead, adminAuth, AdminGroupHistory.seckill);
adminapiRoutes.get('/setting/seckill_data', privateExactAdminRead, adminAuth, AdminGroupHistory.seckill);
adminapiRoutes.get('/setting/usermenu_data/create', privateExactAdminRead, adminAuth, AdminUserMenuGroup.createForm);
adminapiRoutes.get('/setting/usermenu_data/:id/edit', privateExactAdminRead, adminAuth, AdminUserMenuGroup.editForm);
adminapiRoutes.post('/setting/usermenu_data', privateExactAdminWrite, adminAuth, AdminUserMenuGroup.create);
adminapiRoutes.put('/setting/usermenu_data/set_status/:id/:status', privateExactAdminWrite, adminAuth, AdminUserMenuGroup.status);
adminapiRoutes.put('/setting/usermenu_data/:id', privateExactAdminWrite, adminAuth, AdminUserMenuGroup.update);
adminapiRoutes.delete('/setting/usermenu_data/:id', privateExactAdminWrite, adminAuth, AdminUserMenuGroup.remove);
adminapiRoutes.get('/setting/usermenu_data/header', privateExactAdminRead, adminAuth, AdminGroupHistory.usermenu);
adminapiRoutes.get('/setting/usermenu_data', privateExactAdminRead, adminAuth, AdminGroupHistory.usermenu);
adminapiRoutes.get("/setting/sign_data/header", privateExactAdminRead, adminAuth, AdminLegacySignDay.header);
adminapiRoutes.get("/setting/sign_data/create", privateExactAdminRead, adminAuth, AdminLegacySignDay.createForm);
adminapiRoutes.get("/setting/sign_data", privateExactAdminRead, adminAuth, AdminLegacySignDay.list);
adminapiRoutes.get("/setting/sign_data/:id/edit", privateExactAdminRead, adminAuth, AdminLegacySignDay.editForm);
adminapiRoutes.post("/setting/sign_data", privateExactAdminWrite, adminAuth, AdminLegacySignDay.create);
adminapiRoutes.put("/setting/sign_data/:id", privateExactAdminWrite, adminAuth, AdminLegacySignDay.update);
adminapiRoutes.delete("/setting/sign_data/:id", privateExactAdminWrite, adminAuth, AdminLegacySignDay.remove);
adminapiRoutes.put("/setting/sign_data/set_status/:id/:status", privateExactAdminWrite, adminAuth, AdminLegacySignDay.status);
adminapiRoutes.get("/marketing/sign-day-config", adminAuth, AdminSignDayConfig.adminSignDayConfigList);
adminapiRoutes.get("/marketing/sign-day-config/receipts/:requestId", adminAuth, AdminSignDayConfig.adminSignDayConfigReceipt);
adminapiRoutes.get("/marketing/sign-day-config/:id", adminAuth, AdminSignDayConfig.adminSignDayConfigDetail);
adminapiRoutes.post("/marketing/sign-day-config", adminAuth, AdminSignDayConfig.adminSignDayConfigCreate);
adminapiRoutes.put("/marketing/sign-day-config/:id", adminAuth, AdminSignDayConfig.adminSignDayConfigUpdate);
adminapiRoutes.patch("/marketing/sign-day-config/:id/status", adminAuth, AdminSignDayConfig.adminSignDayConfigStatus);
adminapiRoutes.delete("/marketing/sign-day-config/:id", adminAuth, AdminSignDayConfig.adminSignDayConfigDelete);

// Dedicated PC home group editor; generic setting grants cannot authorize it.
adminapiRoutes.get("/setting/pc-banners", adminAuth, AdminPcBanner.list);
adminapiRoutes.get('/setting/group_all', privateExactAdminRead, adminAuth, AdminLegacyGroupCatalog.options);
adminapiRoutes.get('/setting/group', privateExactAdminRead, adminAuth, AdminLegacyGroupCatalog.list);
adminapiRoutes.get('/setting/group/create', privateExactAdminRead, adminAuth, AdminLegacyGroupCatalog.createForm);
adminapiRoutes.post('/setting/group', privateExactAdminWrite, adminAuth, AdminLegacyGroupCatalog.create);
adminapiRoutes.get('/setting/group/:id/edit', privateExactAdminRead, adminAuth, AdminLegacyGroupCatalog.editForm);
adminapiRoutes.put('/setting/group/:id', privateExactAdminWrite, adminAuth, AdminLegacyGroupCatalog.update);
adminapiRoutes.delete('/setting/group/:id', privateExactAdminWrite, adminAuth, AdminLegacyGroupCatalog.remove);
adminapiRoutes.get('/setting/group/:id', privateExactAdminRead, adminAuth, AdminLegacyGroupCatalog.detail);
adminapiRoutes.get('/setting/group_data/header', adminAuth, AdminOperationalGroup.header);
adminapiRoutes.get('/setting/group_data/create', adminAuth, AdminOperationalGroup.createForm);
adminapiRoutes.get('/setting/group_data', adminAuth, AdminOperationalGroup.list);
adminapiRoutes.post('/setting/group_data', adminAuth, AdminOperationalGroup.create);
adminapiRoutes.post('/setting/group_data/save_all', adminAuth, AdminOperationalGroup.saveAll);
adminapiRoutes.get('/setting/group_data/:id/edit', adminAuth, AdminOperationalGroup.editForm);
adminapiRoutes.put('/setting/group_data/set_status/:id/:status', adminAuth, AdminOperationalGroup.setStatus);
adminapiRoutes.put('/setting/group_data/:id', adminAuth, AdminOperationalGroup.update);
adminapiRoutes.delete('/setting/group_data/:id', adminAuth, AdminOperationalGroup.remove);
adminapiRoutes.get('/setting/operational_group_data/options', adminAuth, AdminOperationalGroup.options);
adminapiRoutes.get('/setting/operational_group_data/detail/:id', adminAuth, AdminOperationalGroup.detail);
adminapiRoutes.get('/setting/operational_group_data/receipt/:configName/:requestId', adminAuth, AdminOperationalGroup.receipt);
adminapiRoutes.get('/erp/connections', adminAuth, ErpController.erpConnections);
adminapiRoutes.post('/erp/connections', adminAuth, ErpController.erpConnectionCreate);
adminapiRoutes.put('/erp/connections/:id/bindings', adminAuth, ErpController.erpConnectionBind);
adminapiRoutes.post('/erp/connections/:id/rotate', adminAuth, ErpController.erpConnectionRotate);
adminapiRoutes.post('/erp/connections/:id/disable', adminAuth, ErpController.erpConnectionDisable);
adminapiRoutes.post('/erp/connections/:id/revoke', adminAuth, ErpController.erpConnectionRevoke);
adminapiRoutes.post('/erp/connections/:id/auth', adminAuth, ErpController.erpConnectionAuth);
adminapiRoutes.get("/setting/pc-banners/request/:requestId", adminAuth, AdminPcBanner.receipt);
adminapiRoutes.get("/setting/pc-banners/:id", adminAuth, AdminPcBanner.detail);
adminapiRoutes.post("/setting/pc-banners", adminAuth, AdminPcBanner.create);
adminapiRoutes.put("/setting/pc-banners/:id", adminAuth, AdminPcBanner.update);
adminapiRoutes.patch("/setting/pc-banners/:id/status", adminAuth, AdminPcBanner.status);
adminapiRoutes.delete("/setting/pc-banners/:id", adminAuth, AdminPcBanner.remove);
adminapiRoutes.get("/setting/fab", adminAuth, AdminFabSettings.read);
adminapiRoutes.get("/setting/theme-style", adminAuth, AdminThemeSettings.read);
adminapiRoutes.get("/setting/theme-style/request/:requestId", adminAuth, AdminThemeSettings.receipt);
adminapiRoutes.post("/setting/theme-style", adminAuth, AdminThemeSettings.save);
adminapiRoutes.get('/config/product-category-style', adminAuth, AdminProductCategoryStyle.read);
adminapiRoutes.get("/diy/get_category", privateExactAdminRead, adminAuth, AdminLegacyDiySelector.categories);
adminapiRoutes.get("/diy/groom_list/:type", privateExactAdminRead, adminAuth, AdminLegacyDiySelector.recommendations);
adminapiRoutes.get("/diy/get_product", privateExactAdminRead, adminAuth, AdminLegacyDiySelector.products);
adminapiRoutes.get("/diy/get_by_category", privateExactAdminRead, adminAuth, AdminLegacyDiySelector.byCategory);
adminapiRoutes.get("/diy/newcomer_list", privateExactAdminRead, adminAuth, AdminLegacyDiySelector.newcomers);
adminapiRoutes.get("/diy/set_default_data/:id", AdminLegacyDiyDefaults.confirmSet, adminAuth, AdminLegacyDiyDefaults.setDefault);
adminapiRoutes.get("/diy/recovery/:id", AdminLegacyDiyDefaults.confirmRecovery, adminAuth, AdminLegacyDiyDefaults.recover);
adminapiRoutes.post("/diy/save/:id?", AdminLegacyDiySave.exact, adminAuth, AdminLegacyDiySave.save);
adminapiRoutes.delete("/diy/del/:id", privateExactAdminWrite, adminAuth, AdminLegacyDiyDelete.remove);
adminapiRoutes.put("/diy/set_status/:id", privateExactAdminWrite, adminAuth, AdminLegacyDiyHome.activate);
adminapiRoutes.post("/diy/update/name/:id", privateExactAdminWrite, adminAuth, AdminLegacyDiyRename.rename);
adminapiRoutes.get("/diy/get_routine_code/:id", privateExactAdminRead, adminAuth, AdminLegacyDiyCode.preview);
adminapiRoutes.get("/diy/get_info/:id", privateExactAdminRead, adminAuth, AdminLegacyDiySelector.draft);
adminapiRoutes.get("/diy/get_list", privateExactAdminRead, adminAuth, AdminLegacyDiySelector.pages);
adminapiRoutes.get('/diy/get_product_category', AdminProductCategoryStyle.privateLegacyReadResponse, adminAuth, AdminProductCategoryStyle.legacyRead);
adminapiRoutes.post("/diy/save_product_category", privateExactAdminWrite, adminAuth, AdminProductCategoryStyle.legacySave);
adminapiRoutes.get('/config/product-detail-design', adminAuth, AdminProductDetailDesign.read);
adminapiRoutes.get('/diy/get_product_detail', AdminProductDetailDesign.privateLegacyReadResponse, adminAuth, AdminProductDetailDesign.legacyRead);
adminapiRoutes.post("/diy/save_product_detail", privateExactAdminWrite, adminAuth, AdminProductDetailDesign.legacySave);
adminapiRoutes.post('/config/product-detail-design/save', adminAuth, AdminProductDetailDesign.save);
adminapiRoutes.get('/config/product-detail-design/receipt/:operationId', adminAuth, AdminProductDetailDesign.receipt);
adminapiRoutes.get('/config/user-center-design', adminAuth, AdminUserCenterDesign.read);
adminapiRoutes.get("/diy/get_member", privateExactAdminRead, adminAuth, AdminLegacyMemberDesign.read);
adminapiRoutes.post("/diy/member_save", privateExactAdminWrite, adminAuth, AdminLegacyMemberDesign.save);
adminapiRoutes.get("/diy/get_color_change/:type", privateLegacyTheme, adminAuth, AdminLegacyDesignSettings.theme);
adminapiRoutes.put("/diy/color_change/:status/:type", privateLegacyTheme, adminAuth, AdminLegacyDesignSettings.saveTheme);
adminapiRoutes.get("/diy/get_suspended_window", privateExactAdminRead, adminAuth, AdminLegacyDesignSettings.fab);
adminapiRoutes.post("/diy/save_suspended_window", privateExactAdminWrite, adminAuth, AdminLegacyDesignSettings.saveFab);
adminapiRoutes.post('/config/user-center-design/save', adminAuth, AdminUserCenterDesign.save);
adminapiRoutes.get('/config/user-center-design/receipt/:operationId', adminAuth, AdminUserCenterDesign.receipt);
adminapiRoutes.get('/config/user-center-design/assets', adminAuth, AdminUserCenterDesign.assets);
adminapiRoutes.get('/config/user-center-design/link-categories', adminAuth, AdminUserCenterDesign.categories);
adminapiRoutes.get('/config/user-center-design/link-targets', adminAuth, AdminUserCenterDesign.targets);
adminapiRoutes.post('/config/product-category-style/save', adminAuth, AdminProductCategoryStyle.save);
adminapiRoutes.get('/config/product-category-style/receipt/:operationId', adminAuth, AdminProductCategoryStyle.receipt);
adminapiRoutes.get("/setting/fab/request/:requestId", adminAuth, AdminFabSettings.receipt);
adminapiRoutes.post("/setting/fab", adminAuth, AdminFabSettings.save);
adminapiRoutes.get("/setting/fab/link-categories", adminAuth, AdminFabLinkCatalog.categories);
adminapiRoutes.get("/setting/fab/link-targets", adminAuth, AdminFabLinkCatalog.targets);
adminapiRoutes.get("/activity/seckill-statistics/:id/head", adminAuth, AdminSeckillStatistics.head);
adminapiRoutes.get("/activity/seckill-statistics/:id/people", adminAuth, AdminSeckillStatistics.people);
adminapiRoutes.get("/activity/seckill-statistics/:id/orders", adminAuth, AdminSeckillStatistics.orders);
adminapiRoutes.get("/activity/combination", adminAuth, AdminCrud.adminCombinationList);
adminapiRoutes.get("/activity/bargain", adminAuth, AdminCrud.adminBargainList);
adminapiRoutes.get("/activity/bargain/sku-options", adminAuth, AdminCrud.adminBargainSkuOptions);
adminapiRoutes.get("/activity/integral", adminAuth, AdminCrud.adminIntegralList);
adminapiRoutes.get("/marketing/integral_product", AdminIntegralCouponDefinitionRead.privateResponse, adminAuth, AdminIntegralCouponDefinitionRead.integralList);
adminapiRoutes.get("/marketing/integral/:id{[0-9]+}", AdminIntegralCouponDefinitionRead.privateResponse, adminAuth, AdminIntegralCouponDefinitionRead.integralDetail);
adminapiRoutes.post("/marketing/integral/:id", privateExactAdminSave, adminAuth, AdminLegacyIntegralProduct.save);
adminapiRoutes.put("/marketing/integral/set_show/:id/:is_show", privateExactAdminWrite, adminAuth, AdminLegacyIntegralProduct.visibility);
adminapiRoutes.delete("/marketing/integral/:id", privateExactAdminWrite, adminAuth, AdminLegacyIntegralProduct.remove);
adminapiRoutes.get("/activity/integral-batch/products", adminAuth, AdminIntegralBatch.products);
adminapiRoutes.get("/activity/integral-batch/products/:productId", adminAuth, AdminIntegralBatch.product);
adminapiRoutes.post("/activity/integral-batch", adminAuth, AdminIntegralBatch.create);
adminapiRoutes.get("/activity/integral-batch/receipts/:requestId", adminAuth, AdminIntegralBatch.receipt);
adminapiRoutes.post("/activity/status", adminAuth, AdminCrud.adminActivityStatus);
// PHP-compatible discount-package administration. The legacy status mutation
// remains available on GET, but the permission resolver classifies it as manage.
adminapiRoutes.get("/discounts/products", adminAuth, AdminDiscountPackage.productOptions);
adminapiRoutes.get("/discounts/labels", adminAuth, AdminDiscountPackage.labelOptions);
adminapiRoutes.get("/discounts/list", adminAuth, AdminDiscountPackage.list);
adminapiRoutes.get("/discounts/info/:id", adminAuth, AdminDiscountPackage.detail);
adminapiRoutes.get("/marketing/discounts/list", AdminIntegralDiscountReadCompatibility.privateResponse, adminAuth, AdminIntegralDiscountReadCompatibility.discountList);
adminapiRoutes.get("/marketing/discounts/info/:id", AdminIntegralDiscountReadCompatibility.privateResponse, adminAuth, AdminIntegralDiscountReadCompatibility.discountDetail);
adminapiRoutes.post("/marketing/discounts/save", privateExactAdminWrite, adminAuth, AdminLegacyDiscountPackage.save);
adminapiRoutes.delete("/marketing/discounts/del/:id", privateExactAdminWrite, adminAuth, AdminLegacyDiscountPackage.remove);
adminapiRoutes.get("/marketing/discounts/set_status/:id/:status", AdminMarketingStatus.privateDiscounts, adminAuth, AdminMarketingStatus.discounts);
adminapiRoutes.post("/discounts/save", adminAuth, AdminDiscountPackage.save);
adminapiRoutes.get(
  "/discounts/set_status/:id/:status",
  adminAuth,
  AdminDiscountPackage.setStatus,
);
adminapiRoutes.put(
  "/discounts/set_status/:id/:status",
  adminAuth,
  AdminDiscountPackage.setStatus,
);
adminapiRoutes.delete("/discounts/del/:id", adminAuth, AdminDiscountPackage.remove);
adminapiRoutes.get("/lottery/list", adminAuth, AdminLotteryController.list);
adminapiRoutes.get("/lottery/detail/:id", adminAuth, AdminLotteryController.detail);
adminapiRoutes.get("/lottery/factor_info/:factor", adminAuth, AdminLotteryController.factorInfo);
adminapiRoutes.post("/lottery/add", adminAuth, AdminLotteryController.add);
adminapiRoutes.put("/lottery/edit/:id", adminAuth, AdminLotteryController.edit);
adminapiRoutes.delete("/lottery/del/:id", adminAuth, AdminLotteryController.remove);
adminapiRoutes.post("/lottery/set_status/:id/:status", adminAuth, AdminLotteryController.setStatus);
adminapiRoutes.get("/lottery/record/list", adminAuth, AdminLotteryController.records);
adminapiRoutes.get("/lottery/record/list/:id", adminAuth, AdminLotteryController.activityRecords);
adminapiRoutes.get("/lottery/record/detail/:id", adminAuth, AdminLotteryController.recordDetail);
adminapiRoutes.post("/lottery/record/deliver", adminAuth, AdminLotteryController.deliver);
adminapiRoutes.post("/lottery/record/deliver/:id", adminAuth, AdminLotteryController.deliver);

// ─── 客服 (M10) ─────────────────────────────────────────────
adminapiRoutes.get("/app/wechat/kefu", privateExactAdminRead, adminAuth, AdminServiceDirectory.list);
adminapiRoutes.get("/app/wechat/kefu/login/:id", privateExactAdminRead, adminAuth, AdminKefuLogin.entry);
adminapiRoutes.get("/app/wechat/kefu/record/:id", privateExactAdminRead, adminAuth, AdminServiceConversation.records);
adminapiRoutes.get("/app/wechat/kefu/chat_list", privateExactAdminRead, adminAuth, AdminServiceConversation.dialogue);
adminapiRoutes.get("/app/wechat/kefu/add", privateExactAdminRead, adminAuth, AdminServiceDirectory.add);
adminapiRoutes.post("/app/wechat/kefu", privateExactAdminWrite, adminAuth, AdminServiceDirectory.create);
adminapiRoutes.get("/app/wechat/kefu/create", privateExactAdminRead, adminAuth, AdminServiceDirectory.candidates);
adminapiRoutes.get("/app/wechat/kefu/:id/edit", privateExactAdminRead, adminAuth, AdminServiceDirectory.edit);
adminapiRoutes.delete("/app/wechat/kefu/:id", privateExactAdminWrite, adminAuth, AdminServiceDirectory.remove);
adminapiRoutes.put("/app/wechat/kefu/:id", privateExactAdminWrite, adminAuth, AdminServiceDirectory.update);
adminapiRoutes.put("/app/wechat/kefu/set_status/:id/:status", privateExactAdminWrite, adminAuth, AdminServiceDirectory.disable);
adminapiRoutes.get("/service/sessions", adminAuth, AdminController.chatSessions);
adminapiRoutes.get("/service/chat", adminAuth, AdminController.chatHistory);
adminapiRoutes.get("/feedback", adminAuth, CustomerServiceCatalogController.adminFeedbackList);
adminapiRoutes.get("/feedback/:id", adminAuth, CustomerServiceCatalogController.adminFeedbackDetail);
adminapiRoutes.put("/feedback/:id", adminAuth, CustomerServiceCatalogController.adminFeedbackUpdate);
adminapiRoutes.delete("/feedback/:id", adminAuth, CustomerServiceCatalogController.adminFeedbackDelete);
adminapiRoutes.get("/app/routine/syncSubscribe", AdminWechatTemplateSync.confirmRoutine, adminAuth, AdminWechatTemplateSync.routine);
adminapiRoutes.get("/app/wechat/syncSubscribe", AdminWechatTemplateSync.confirmWechat, adminAuth, AdminWechatTemplateSync.wechat);
adminapiRoutes.post("/app/routine", privateExactAdminWrite, adminAuth, AdminLegacyWechatTemplateWrite.createRoutine);
adminapiRoutes.put("/app/routine/set_status/:id/:status", privateExactAdminWrite, adminAuth, AdminLegacyWechatTemplateWrite.routineStatus);
adminapiRoutes.get("/app/routine", privateExactAdminRead, adminAuth, AdminLegacyWechatTemplate.routineList);
adminapiRoutes.get("/app/routine/info", privateExactAdminRead, adminAuth, AdminRoutinePackage.info);
adminapiRoutes.post("/app/routine/download", privateExactAdminWrite, adminAuth, AdminRoutinePackage.download);
adminapiRoutes.get("/app/routine/create", privateExactAdminRead, adminAuth, AdminLegacyWechatTemplate.routineCreate);
adminapiRoutes.get("/app/routine/:id/edit", privateExactAdminRead, adminAuth, AdminLegacyWechatTemplate.routineEdit);
adminapiRoutes.delete("/app/routine/:id", privateExactAdminWrite, adminAuth, AdminLegacyWechatTemplateWrite.deleteRoutine);
adminapiRoutes.put("/app/routine/:id", privateExactAdminWrite, adminAuth, AdminLegacyWechatTemplateWrite.updateRoutine);
adminapiRoutes.get("/app/routine/:id", privateExactAdminRead, adminAuth, AdminLegacyWechatTemplate.routineDetail);
adminapiRoutes.post("/app/wechat/template", privateExactAdminWrite, adminAuth, AdminLegacyWechatTemplateWrite.createWechat);
adminapiRoutes.put("/app/wechat/template/set_status/:id/:status", privateExactAdminWrite, adminAuth, AdminLegacyWechatTemplateWrite.wechatStatus);
adminapiRoutes.get("/app/wechat/template", privateExactAdminRead, adminAuth, AdminLegacyWechatTemplate.wechatList);
adminapiRoutes.get("/app/wechat/template/create", privateExactAdminRead, adminAuth, AdminLegacyWechatTemplate.wechatCreate);
adminapiRoutes.get("/app/wechat/template/:id/edit", privateExactAdminRead, adminAuth, AdminLegacyWechatTemplate.wechatEdit);
adminapiRoutes.delete("/app/wechat/template/:id", privateExactAdminWrite, adminAuth, AdminLegacyWechatTemplateWrite.deleteWechat);
adminapiRoutes.put("/app/wechat/template/:id", privateExactAdminWrite, adminAuth, AdminLegacyWechatTemplateWrite.updateWechat);
adminapiRoutes.get("/app/wechat/template/:id", privateExactAdminRead, adminAuth, AdminLegacyWechatTemplate.wechatDetail);
adminapiRoutes.get("/app/feedback", privateExactAdminRead, adminAuth, CustomerServiceCatalogController.legacyFeedbackList);
adminapiRoutes.get("/app/feedback/:id/edit", privateExactAdminRead, adminAuth, CustomerServiceCatalogController.legacyFeedbackEdit);
adminapiRoutes.put("/app/feedback/:id", privateExactAdminWrite, adminAuth, CustomerServiceCatalogController.legacyFeedbackUpdate);
adminapiRoutes.delete("/app/feedback/:id", privateExactAdminWrite, adminAuth, CustomerServiceCatalogController.legacyFeedbackDelete);
adminapiRoutes.get("/wechat/speechcraft", adminAuth, CustomerServiceCatalogController.adminSpeechcraftList);
adminapiRoutes.get("/wechat/speechcraft/categories", adminAuth, CustomerServiceCatalogController.adminSpeechcraftCategories);
adminapiRoutes.post("/wechat/speechcraft/categories", adminAuth, CustomerServiceCatalogController.adminSpeechcraftCategoryCreate);
adminapiRoutes.put("/wechat/speechcraft/categories/:id", adminAuth, CustomerServiceCatalogController.adminSpeechcraftCategoryUpdate);
adminapiRoutes.delete("/wechat/speechcraft/categories/:id", adminAuth, CustomerServiceCatalogController.adminSpeechcraftCategoryDelete);
adminapiRoutes.post("/wechat/speechcraft", adminAuth, CustomerServiceCatalogController.adminSpeechcraftCreate);
adminapiRoutes.get("/wechat/speechcraft/:id", adminAuth, CustomerServiceCatalogController.adminSpeechcraftDetail);
adminapiRoutes.get("/app/wechat/speechcraft", AdminSpeechcraftCategoryReadCompatibility.privateResponse, adminAuth, AdminSpeechcraftCategoryReadCompatibility.speechList);
adminapiRoutes.get("/app/wechat/speechcraft/create", privateExactAdminRead, adminAuth, AdminLegacySpeechcraftForm.speechCreate);
adminapiRoutes.get("/app/wechat/speechcraft/:id", AdminSpeechcraftCategoryReadCompatibility.privateResponse, adminAuth, AdminSpeechcraftCategoryReadCompatibility.speechDetail);
adminapiRoutes.get("/app/wechat/speechcraft/:id/edit", AdminSpeechcraftCategoryReadCompatibility.privateResponse, adminAuth, AdminSpeechcraftCategoryReadCompatibility.speechEditDetail);
adminapiRoutes.get("/app/wechat/speechcraftcate", AdminSpeechcraftCategoryReadCompatibility.privateResponse, adminAuth, AdminSpeechcraftCategoryReadCompatibility.categoryList);
adminapiRoutes.get("/app/wechat/speechcraftcate/create", privateExactAdminRead, adminAuth, AdminLegacySpeechcraftForm.categoryCreate);
adminapiRoutes.get("/app/wechat/speechcraftcate/:id/edit", privateExactAdminRead, adminAuth, AdminLegacySpeechcraftForm.categoryEdit);
adminapiRoutes.get("/app/wechat/speechcraftcate/:id", AdminSpeechcraftCategoryReadCompatibility.privateResponse, adminAuth, AdminSpeechcraftCategoryReadCompatibility.categoryDetail);
adminapiRoutes.post("/app/wechat/speechcraft", privateExactAdminWrite, adminAuth, AdminSpeechcraftWrite.speechCreate);
adminapiRoutes.put("/app/wechat/speechcraft/:id", privateExactAdminWrite, adminAuth, AdminSpeechcraftWrite.speechUpdate);
adminapiRoutes.delete("/app/wechat/speechcraft/:id", privateExactAdminWrite, adminAuth, AdminSpeechcraftWrite.speechDelete);
adminapiRoutes.post("/app/wechat/speechcraftcate", privateExactAdminWrite, adminAuth, AdminSpeechcraftWrite.categoryCreate);
adminapiRoutes.put("/app/wechat/speechcraftcate/:id", privateExactAdminWrite, adminAuth, AdminSpeechcraftWrite.categoryUpdate);
adminapiRoutes.delete("/app/wechat/speechcraftcate/:id", privateExactAdminWrite, adminAuth, AdminSpeechcraftWrite.categoryDelete);
adminapiRoutes.put("/wechat/speechcraft/:id", adminAuth, CustomerServiceCatalogController.adminSpeechcraftUpdate);
adminapiRoutes.delete("/wechat/speechcraft/:id", adminAuth, CustomerServiceCatalogController.adminSpeechcraftDelete);

// Official-account reply/content administration. External callback delivery,
// Bulk push stays unavailable; reply and channel QR generation run asynchronously in batch 0072.
adminapiRoutes.get('/config/pc/attachment-categories', adminAuth, AdminPcBase.categories);
adminapiRoutes.get('/config/pc/attachment-options', adminAuth, AdminPcBase.options);
adminapiRoutes.get('/config/pc', adminAuth, AdminPcBase.read);
adminapiRoutes.post('/config/pc', adminAuth, AdminPcBase.save);
adminapiRoutes.get('/setting/config/edit_new_build/pc', adminAuth, AdminPcBase.read);
adminapiRoutes.get('/config/pc/operations/:operationId', adminAuth, AdminPcBase.receipt);
adminapiRoutes.post('/config/pc/operations/:operationId/resolve', adminAuth, AdminPcBase.resolve);
adminapiRoutes.get('/wechat/routine', adminAuth, AdminWechatRoutine.read);
adminapiRoutes.post('/wechat/routine', adminAuth, AdminWechatRoutine.save);
adminapiRoutes.get('/setting/config/edit_new_build/routine', adminAuth, AdminWechatRoutine.read);
adminapiRoutes.get('/wechat/routine/operations/:operationId', adminAuth, AdminWechatRoutine.receipt);
adminapiRoutes.post('/wechat/routine/operations/:operationId/resolve', adminAuth, AdminWechatRoutine.resolve);
adminapiRoutes.get('/wechat/app', adminAuth, AdminWechatApp.read);
adminapiRoutes.post('/wechat/app', adminAuth, AdminWechatApp.save);
adminapiRoutes.get('/setting/config/edit_new_build/app', adminAuth, AdminWechatApp.read);
adminapiRoutes.get('/wechat/app/operations/:operationId', adminAuth, AdminWechatApp.receipt);
adminapiRoutes.post('/wechat/app/operations/:operationId/resolve', adminAuth, AdminWechatApp.resolve);
adminapiRoutes.get("/wechat/open", adminAuth, AdminWechatOpen.read);
adminapiRoutes.post("/wechat/open", adminAuth, AdminWechatOpen.save);
adminapiRoutes.get("/setting/config/edit_new_build/wxopen", adminAuth, AdminWechatOpen.read);
adminapiRoutes.get("/wechat/open/operations/:operationId", adminAuth, AdminWechatOpen.receipt);
adminapiRoutes.post("/wechat/open/operations/:operationId/resolve", adminAuth, AdminWechatOpen.resolve);
adminapiRoutes.get("/wechat/base", adminAuth, AdminWechatBase.read);
adminapiRoutes.post("/wechat/base", adminAuth, AdminWechatBase.save);
adminapiRoutes.get("/setting/config/edit_new_build/wechat", adminAuth, AdminWechatBase.read);
adminapiRoutes.get('/setting/config/edit_new_build/:type', AdminLegacyCityDeliveryForm.privateForm, adminAuth, AdminLegacyCityDeliveryForm.read);
adminapiRoutes.post("/setting/config/save_basics", adminAuth, AdminWechatBasics.save);
adminapiRoutes.get("/wechat/base/operations/:operationId", adminAuth, AdminWechatBase.receipt);
adminapiRoutes.post("/wechat/base/operations/:operationId/resolve", adminAuth, AdminWechatBase.resolve);
adminapiRoutes.get("/wechat/base/attachment-categories", adminAuth, AdminWechatBase.categories);
adminapiRoutes.get("/wechat/base/attachment-options", adminAuth, AdminWechatBase.options);
adminapiRoutes.get("/wechat/menu", adminAuth, AdminWechatMenu.read);
adminapiRoutes.post("/wechat/menu", adminAuth, AdminWechatMenu.publish);
adminapiRoutes.get("/app/wechat/menu", adminAuth, AdminWechatMenu.read);
adminapiRoutes.post("/app/wechat/menu", adminAuth, AdminWechatMenu.legacyPublish);
adminapiRoutes.get("/wechat/menu/operations/:operationId", adminAuth, AdminWechatMenu.receipt);
adminapiRoutes.post("/wechat/menu/operations/:operationId/observe", adminAuth, AdminWechatMenu.observe);
adminapiRoutes.post("/wechat/menu/operations/:operationId/confirm-observation", adminAuth, AdminWechatMenu.confirmObservation);
adminapiRoutes.post("/wechat/menu/operations/:operationId/resolve-missing", adminAuth, AdminWechatMenu.resolveMissing);
adminapiRoutes.get("/wechat/reply", adminAuth, AdminWechatContentController.reservedReply);
adminapiRoutes.get("/wechat/code_reply/:id", adminAuth, AdminWechatQrcodeController.replyCodeStatus);
adminapiRoutes.post("/wechat/code_reply/:id/provision", adminAuth, AdminWechatQrcodeController.provisionReplyCode);
adminapiRoutes.get("/wechat/keyword", adminAuth, AdminWechatContentController.replyList);
adminapiRoutes.get("/wechat/keyword/:id", adminAuth, AdminWechatContentController.replyDetail);
adminapiRoutes.get("/app/wechat/reply", AdminSeckillWechatReadCompatibility.privateResponse, adminAuth, AdminSeckillWechatReadCompatibility.reservedReply);
adminapiRoutes.get("/app/wechat/keyword", AdminSeckillWechatReadCompatibility.privateResponse, adminAuth, AdminSeckillWechatReadCompatibility.replyList);
adminapiRoutes.get("/app/wechat/keyword/:id", AdminSeckillWechatReadCompatibility.privateResponse, adminAuth, AdminSeckillWechatReadCompatibility.replyDetail);
adminapiRoutes.get("/app/wechat/code_reply/:id", privateExactAdminRead, adminAuth, AdminLegacyWechatContent.replyCode);
adminapiRoutes.get("/app/wechat/card", privateExactAdminRead, adminAuth, AdminLegacyWechatContent.cards);
adminapiRoutes.get("/app/wechat/news", privateExactAdminRead, adminAuth, AdminLegacyWechatContent.newsList);
adminapiRoutes.get("/app/wechat/news/:id", privateExactAdminRead, adminAuth, AdminLegacyWechatContent.newsDetail);
adminapiRoutes.post("/app/wechat/news", privateExactAdminWrite, adminAuth, AdminLegacyWechatContent.saveNews);
adminapiRoutes.delete("/app/wechat/news/:id", privateExactAdminWrite, adminAuth, AdminLegacyWechatContent.deleteNews);
adminapiRoutes.delete("/app/wechat/keyword/:id", privateExactAdminWrite, adminAuth, AdminLegacyWechatContent.deleteReply);
adminapiRoutes.put("/app/wechat/keyword/set_status/:id/:status", privateExactAdminWrite, adminAuth, AdminLegacyWechatContent.setReplyStatus);
adminapiRoutes.post("/app/wechat/keyword/:id", privateExactAdminSave, adminAuth, AdminLegacyWechatContent.saveReply);
adminapiRoutes.post("/wechat/keyword/:id", adminAuth, AdminWechatContentController.saveReply);
adminapiRoutes.delete("/wechat/keyword/:id", adminAuth, AdminWechatContentController.deleteReply);
adminapiRoutes.put(
  "/wechat/keyword/set_status/:id/:status",
  adminAuth,
  AdminWechatContentController.setReplyStatus,
);
adminapiRoutes.get("/wechat/media", adminAuth, AdminWechatContentController.mediaList);
adminapiRoutes.get("/wechat/news", adminAuth, AdminWechatContentController.newsList);
adminapiRoutes.get("/wechat/news/:id", adminAuth, AdminWechatContentController.newsDetail);
adminapiRoutes.post("/wechat/news", adminAuth, AdminWechatContentController.saveNews);
adminapiRoutes.delete("/wechat/news/:id", adminAuth, AdminWechatContentController.deleteNews);
adminapiRoutes.get("/wechat/message", adminAuth, AdminWechatContentController.messageList);
adminapiRoutes.get("/wechat/message/operate", adminAuth, AdminWechatContentController.messageTypes);
adminapiRoutes.post("/wechat/push", adminAuth, AdminWechatContentController.pushUnavailable);

// Official-account member-card data is an imported, masked catalog. The PHP
// save flow and /wechat/serve callback graph are intentionally not replayed.
adminapiRoutes.get("/wechat/card", adminAuth, AdminWechatMemberCard.cards);
adminapiRoutes.get("/wechat/card/summary", adminAuth, AdminWechatMemberCard.summary);
adminapiRoutes.get("/wechat/card/users", adminAuth, AdminWechatMemberCard.claims);
adminapiRoutes.post("/wechat/card", adminAuth, AdminWechatMemberCard.remoteWriteUnavailable);

adminapiRoutes.get("/wechat_qrcode/cate/list", adminAuth, AdminWechatQrcodeController.categoryList);
adminapiRoutes.get("/wechat_qrcode/cate/create/:id", adminAuth, AdminWechatQrcodeController.categoryDetail);
adminapiRoutes.get("/app/wechat_qrcode/cate/list", AdminSpeechcraftCategoryReadCompatibility.privateResponse, adminAuth, AdminSpeechcraftCategoryReadCompatibility.qrCategoryList);
adminapiRoutes.get("/app/wechat_qrcode/cate/create/:id", AdminSpeechcraftCategoryReadCompatibility.privateResponse, adminAuth, AdminSpeechcraftCategoryReadCompatibility.qrCategoryDetail);
adminapiRoutes.post("/app/wechat_qrcode/cate/save", privateExactAdminWrite, adminAuth, AdminLegacyWechatQrcode.saveCategory);
adminapiRoutes.delete("/app/wechat_qrcode/cate/del/:id", privateExactAdminWrite, adminAuth, AdminLegacyWechatQrcode.deleteCategory);
adminapiRoutes.post("/app/wechat_qrcode/save/:id", privateExactAdminWrite, adminAuth, AdminLegacyWechatQrcodeInfoController.save);
adminapiRoutes.get("/app/wechat_qrcode/info/:id", privateExactAdminRead, adminAuth, AdminLegacyWechatQrcodeInfoController.info);
adminapiRoutes.get("/app/wechat_qrcode/list", privateExactAdminRead, adminAuth, AdminLegacyWechatQrcode.channelList);
adminapiRoutes.get("/app/wechat_qrcode/user_list/:qid", privateExactAdminRead, adminAuth, AdminLegacyWechatQrcode.channelUsers);
adminapiRoutes.get("/app/wechat_qrcode/statistic/:qid", privateExactAdminRead, adminAuth, AdminLegacyWechatQrcode.statistics);
adminapiRoutes.delete("/app/wechat_qrcode/del/:id", privateExactAdminWrite, adminAuth, AdminLegacyWechatQrcode.deleteChannel);
adminapiRoutes.put("/app/wechat_qrcode/set_status/:id/:status", privateExactAdminWrite, adminAuth, AdminLegacyWechatQrcode.setChannelStatus);
adminapiRoutes.post("/wechat_qrcode/cate/save", adminAuth, AdminWechatQrcodeController.saveCategory);
adminapiRoutes.delete("/wechat_qrcode/cate/del/:id", adminAuth, AdminWechatQrcodeController.deleteCategory);
adminapiRoutes.post("/wechat_qrcode/save/:id", adminAuth, AdminWechatQrcodeController.saveChannel);
adminapiRoutes.get("/wechat_qrcode/info/:id", adminAuth, AdminWechatQrcodeController.channelDetail);
adminapiRoutes.get("/wechat_qrcode/list", adminAuth, AdminWechatQrcodeController.channelList);
adminapiRoutes.delete("/wechat_qrcode/del/:id", adminAuth, AdminWechatQrcodeController.deleteChannel);
adminapiRoutes.put("/wechat_qrcode/set_status/:id/:status", adminAuth, AdminWechatQrcodeController.setChannelStatus);
adminapiRoutes.post("/wechat_qrcode/provision/:id", adminAuth, AdminWechatQrcodeController.provisionChannel);
adminapiRoutes.get("/wechat_qrcode/user_list/:qid", adminAuth, AdminWechatQrcodeController.channelUsers);
adminapiRoutes.get("/wechat_qrcode/statistic/:qid", adminAuth, AdminWechatQrcodeController.channelStatistics);

// ─── 商品评价管理 (M11) ─────────────────────────────────────
adminapiRoutes.get('/product/reply', adminAuth, AdminProductReplies.list);
adminapiRoutes.get('/product/reply/fictitious_reply/:product_id', adminAuth, AdminProductFictitiousReplies.form);
adminapiRoutes.post('/product/reply/save_fictitious_reply', adminAuth, AdminProductFictitiousReplies.create);
adminapiRoutes.put('/product/reply/set_reply/:id', adminAuth, AdminProductReplies.setReply);
adminapiRoutes.get('/product/reply/comment/:id', adminAuth, AdminProductReplies.comments);
adminapiRoutes.get('/product/reply/get_reply/:id', adminAuth, AdminProductReplies.getReply);
adminapiRoutes.post('/product/reply/save_comment/:replyId/:id', adminAuth, AdminProductReplies.saveComment);
adminapiRoutes.delete('/product/reply/delete_comment/:id', adminAuth, AdminProductReplies.removeComment);
adminapiRoutes.delete('/product/reply/:id', adminAuth, AdminProductReplies.remove);

adminapiRoutes.get("/reply/list", adminAuth, AdminProductReplies.modernList);
adminapiRoutes.post("/reply/status/:id", adminAuth, AdminProductReplies.modernStatus);
adminapiRoutes.delete("/reply/del/:id", adminAuth, AdminProductReplies.modernRemove);
adminapiRoutes.get("/activity/pink/:combinationId", adminAuth, AdminCrud.adminPinkList);

// ─── 营销细分 (M13) ─────────────────────────────────────────
adminapiRoutes.get("/activity/bargain_users/:bargainId", adminAuth, AdminCrud.adminBargainUsers);
adminapiRoutes.get("/activity/seckill_times", adminAuth, AdminCrud.adminSeckillTimes);
adminapiRoutes.get("/activity/seckill-times", adminAuth, AdminSeckillTime.list);
adminapiRoutes.get("/activity/seckill-times/:id", adminAuth, AdminSeckillTime.detail);
adminapiRoutes.get("/marketing/seckill/time", AdminSeckillWechatReadCompatibility.privateResponse, adminAuth, AdminSeckillWechatReadCompatibility.slotList);
adminapiRoutes.get("/marketing/seckill/time/create/:id", AdminSeckillWechatReadCompatibility.privateResponse, adminAuth, AdminSeckillWechatReadCompatibility.slotDetail);
adminapiRoutes.post("/activity/seckill-times", adminAuth, AdminSeckillTime.create);
adminapiRoutes.put("/activity/seckill-times/:id", adminAuth, AdminSeckillTime.update);
adminapiRoutes.put("/activity/seckill-times/:id/status", adminAuth, AdminSeckillTime.status);
adminapiRoutes.delete("/activity/seckill-times/:id", adminAuth, AdminSeckillTime.remove);
adminapiRoutes.get("/activity/seckill-activities", adminAuth, AdminSeckillActivity.list);
adminapiRoutes.get("/activity/combinations", adminAuth, AdminCombination.list);
adminapiRoutes.get("/activity/combinations/export", adminAuth, AdminCombinationStatistics.exportManifest);
adminapiRoutes.get("/export/userAgent", privateExactAdminRead, adminAuth, AdminPromoterDirectory.exportRoster);
adminapiRoutes.get('/export/batchOrderDelivery/:id/:queueType/:cacheType', privateExactAdminRead, adminAuth, AdminLegacyOrderExport.delivery);
adminapiRoutes.get('/export/storeOrder', privateExactAdminRead, adminAuth, AdminLegacyOrderExport.manifest);
adminapiRoutes.get("/export/divisionOrderExport", privateExactAdminRead, adminAuth, AdminDivisionOrderExport.manifest);
adminapiRoutes.get("/export/memberCard/:id", privateExactAdminRead, adminAuth, AdminLegacyMembership.exportCards);
adminapiRoutes.get("/export/storeProductCardTemplate", privateExactAdminRead, adminAuth, AdminLegacyProductExport.storeProductCardTemplate);
adminapiRoutes.get("/export/storeProduct", privateExactAdminRead, adminAuth, AdminLegacyProductExport.storeProduct);
adminapiRoutes.get("/export/wechatUser", privateExactAdminRead, adminAuth, AdminLegacyReferenceExport.wechatUsers);
adminapiRoutes.get("/export/storeMerchant", privateExactAdminRead, adminAuth, AdminLegacyReferenceExport.pickupStores);
adminapiRoutes.get("/export/expressList", privateExactAdminRead, adminAuth, AdminLegacyReferenceExport.expressList);
adminapiRoutes.get("/export/systemFormDataExport/:id", privateExactAdminRead, adminAuth, AdminLegacyReferenceExport.formData);
adminapiRoutes.get("/export/storeSeckill", privateExactAdminRead, adminAuth, AdminLegacyCatalogExport.seckill);
adminapiRoutes.get("/export/storeBargain", privateExactAdminRead, adminAuth, AdminLegacyCatalogExport.bargain);
adminapiRoutes.get("/export/storeIntegralOrder", privateExactAdminRead, adminAuth, AdminLegacyCatalogExport.integralOrders);
adminapiRoutes.get("/export/storeCombination", privateExactAdminRead, adminAuth, AdminCombinationStatistics.exportManifest);
adminapiRoutes.get("/activity/bargain-records", adminAuth, AdminBargainRecords.records);
adminapiRoutes.get("/activity/bargain-records/:recordId/helpers", adminAuth, AdminBargainRecords.helpers);
adminapiRoutes.get("/activity/bargain-statistics/:id/head", adminAuth, AdminBargainRecords.head);
adminapiRoutes.get("/activity/bargain-statistics/:id/records", adminAuth, AdminBargainRecords.activityRecords);
adminapiRoutes.get("/activity/bargain-statistics/:id/records/:recordId/helpers", adminAuth, AdminBargainRecords.activityHelpers);
adminapiRoutes.get("/activity/bargain-statistics/:id/orders", adminAuth, AdminBargainRecords.orders);
adminapiRoutes.get("/marketing/bargain_list", adminAuth, AdminBargainRecords.legacyRecords);
adminapiRoutes.get("/marketing/bargain_list_info/:id", adminAuth, AdminBargainRecords.legacyHelpers);
adminapiRoutes.get("/marketing/bargain/statistics/head/:id", adminAuth, AdminBargainRecords.head);
adminapiRoutes.get("/marketing/bargain/statistics/list/:id", adminAuth, AdminBargainRecords.legacyActivityRecords);
adminapiRoutes.get("/marketing/bargain/statistics/order/:id", adminAuth, AdminBargainRecords.legacyOrders);
adminapiRoutes.get("/marketing/bargain", AdminCombinationBargainReadCompatibility.privateResponse, adminAuth, AdminCombinationBargainReadCompatibility.bargainList);
adminapiRoutes.get("/marketing/bargain/:id", AdminCombinationBargainReadCompatibility.privateResponse, adminAuth, AdminCombinationBargainReadCompatibility.bargainDetail);
adminapiRoutes.get("/marketing/combination", AdminCombinationBargainReadCompatibility.privateResponse, adminAuth, AdminCombinationBargainReadCompatibility.combinationList);
adminapiRoutes.get("/marketing/combination/statistics", privateExactAdminRead, adminAuth, AdminCombinationStatistics.globalHead);
adminapiRoutes.get("/marketing/combination/combine/list", privateExactAdminRead, adminAuth, AdminCombinationStatistics.groups);
adminapiRoutes.get("/marketing/combination/order_pink/:id", privateExactAdminRead, adminAuth, AdminCombinationStatistics.legacyMembers);
adminapiRoutes.get("/marketing/combination/statistics/head/:id", privateExactAdminRead, adminAuth, AdminCombinationStatistics.head);
adminapiRoutes.get("/marketing/combination/statistics/list/:id", privateExactAdminRead, adminAuth, AdminCombinationStatistics.activityGroups);
adminapiRoutes.get("/marketing/combination/statistics/order/:id", privateExactAdminRead, adminAuth, AdminCombinationStatistics.orders);
adminapiRoutes.get("/marketing/combination/:id", AdminCombinationBargainReadCompatibility.privateResponse, adminAuth, AdminCombinationBargainReadCompatibility.combinationDetail);
adminapiRoutes.post("/marketing/combination/:id", privateExactAdminSave, adminAuth, AdminCombination.legacySave);
adminapiRoutes.delete("/marketing/combination/:id", privateExactAdminWrite, adminAuth, AdminCombination.legacyRemove);
adminapiRoutes.put("/marketing/combination/set_status/:id/:status", privateExactAdminWrite, adminAuth, AdminCombination.legacyStatus);
adminapiRoutes.post("/marketing/bargain/:id", privateExactAdminSave, adminAuth, AdminBargainWrite.save);
adminapiRoutes.delete("/marketing/bargain/:id", privateExactAdminWrite, adminAuth, AdminBargainWrite.remove);
adminapiRoutes.put("/marketing/bargain/set_status/:id/:status", privateExactAdminWrite, adminAuth, AdminBargainWrite.status);
adminapiRoutes.get("/activity/combination-groups/head", adminAuth, AdminCombinationStatistics.globalHead);
adminapiRoutes.get("/activity/combination-groups", adminAuth, AdminCombinationStatistics.groups);
adminapiRoutes.get("/activity/combination-groups/:groupId/members", adminAuth, AdminCombinationStatistics.members);
adminapiRoutes.get("/activity/combination-statistics/:id/head", adminAuth, AdminCombinationStatistics.head);
adminapiRoutes.get("/activity/combination-statistics/:id/groups", adminAuth, AdminCombinationStatistics.activityGroups);
adminapiRoutes.get("/activity/combination-statistics/:id/groups/:groupId/members", adminAuth, AdminCombinationStatistics.activityMembers);
adminapiRoutes.get("/activity/combination-statistics/:id/orders", adminAuth, AdminCombinationStatistics.orders);
adminapiRoutes.get("/activity/combinations/options", adminAuth, AdminCombination.options);
adminapiRoutes.get("/activity/combinations/products", adminAuth, AdminCombination.products);
adminapiRoutes.get("/activity/combinations/products/:productId", adminAuth, AdminCombination.product);
adminapiRoutes.get("/activity/combinations/:id", adminAuth, AdminCombination.detail);
adminapiRoutes.post("/activity/combinations", adminAuth, AdminCombination.create);
adminapiRoutes.put("/activity/combinations/:id", adminAuth, AdminCombination.update);
adminapiRoutes.put("/activity/combinations/:id/status", adminAuth, AdminCombination.status);
adminapiRoutes.delete("/activity/combinations/:id", adminAuth, AdminCombination.remove);
adminapiRoutes.get("/activity/seckill-activities/options", adminAuth, AdminSeckillActivity.options);
adminapiRoutes.get("/activity/seckill-activities/products", adminAuth, AdminSeckillActivity.products);
adminapiRoutes.get("/activity/seckill-activities/products/:productId", adminAuth, AdminSeckillActivity.product);
adminapiRoutes.get("/activity/seckill-activities/:id", adminAuth, AdminSeckillActivity.detail);
adminapiRoutes.get("/marketing/seckill", AdminSeckillWechatReadCompatibility.privateResponse, adminAuth, AdminSeckillWechatReadCompatibility.activityList);
adminapiRoutes.get("/marketing/seckill/time_list", privateExactAdminRead, adminAuth, AdminSeckillActivity.timeList);
adminapiRoutes.get("/marketing/seckill/product", privateExactAdminRead, adminAuth, AdminSeckillWechatReadCompatibility.productList);
adminapiRoutes.get("/marketing/seckill/statistics/head/:id", privateExactAdminRead, adminAuth, AdminSeckillStatistics.head);
adminapiRoutes.get("/marketing/seckill/statistics/people/:id", privateExactAdminRead, adminAuth, AdminSeckillStatistics.people);
adminapiRoutes.get("/marketing/seckill/statistics/order/:id", privateExactAdminRead, adminAuth, AdminSeckillStatistics.orders);
adminapiRoutes.get("/marketing/seckill/:id", AdminSeckillWechatReadCompatibility.privateResponse, adminAuth, AdminSeckillWechatReadCompatibility.activityDetail);
adminapiRoutes.post("/marketing/seckill/time/:id", privateExactAdminSave, adminAuth, AdminSeckillTime.legacySave);
adminapiRoutes.delete("/marketing/seckill/time/:id", privateExactAdminWrite, adminAuth, AdminSeckillTime.legacyRemove);
adminapiRoutes.put("/marketing/seckill/time/set_status/:id/:status", privateExactAdminWrite, adminAuth, AdminSeckillTime.legacyStatus);
adminapiRoutes.post("/marketing/seckill/:id", privateExactAdminSave, adminAuth, AdminSeckillActivity.legacySave);
adminapiRoutes.delete("/marketing/seckill/:id", privateExactAdminWrite, adminAuth, AdminSeckillActivity.legacyRemove);
adminapiRoutes.put("/marketing/seckill/set_status/:id/:status", privateExactAdminWrite, adminAuth, AdminSeckillActivity.legacyStatus);
adminapiRoutes.post("/activity/seckill-activities", adminAuth, AdminSeckillActivity.create);
adminapiRoutes.put("/activity/seckill-activities/:id", adminAuth, AdminSeckillActivity.update);
adminapiRoutes.put("/activity/seckill-activities/:id/status", adminAuth, AdminSeckillActivity.status);
adminapiRoutes.delete("/activity/seckill-activities/:id", adminAuth, AdminSeckillActivity.remove);

// 客服回复 (M14)
adminapiRoutes.post("/service/send", adminAuth, AdminController.serviceReply);

// ─── 品牌管理 (M15) ─────────────────────────────────────────
adminapiRoutes.get("/brand/list", adminAuth, AdminCrud.adminBrandList);
adminapiRoutes.post("/brand/save", adminAuth, AdminCrud.adminBrandSave);
adminapiRoutes.delete("/brand/del/:id", adminAuth, AdminCrud.adminBrandDel);

// ─── 系统管理员/角色 (M16) ──────────────────────────────────
adminapiRoutes.get("/setting/admin", adminAuth, AdminCrud.adminLegacySystemAdminList);
adminapiRoutes.get("/setting/admin/logout", AdminLegacyLogout.confirm, adminAuth, AdminLegacyLogout.logout);
adminapiRoutes.get("/setting/admin/create", adminAuth, AdminLegacyAdmin.adminLegacyAdminCreateForm);
adminapiRoutes.get("/setting/admin/:id/edit", adminAuth, AdminLegacyAdmin.adminLegacyAdminEditForm);
adminapiRoutes.post("/setting/admin", adminAuth, AdminLegacyAdmin.adminLegacyAdminCreate);
adminapiRoutes.put("/setting/admin/:id", adminAuth, AdminLegacyAdmin.adminLegacyAdminUpdate);
adminapiRoutes.put("/setting/set_status/:id/:status", adminAuth, AdminLegacyAdmin.adminLegacyAdminStatus);
adminapiRoutes.delete("/setting/admin/:id", adminAuth, AdminLegacyAdmin.adminLegacyAdminDelete);
adminapiRoutes.post("/setting/admin-authority/preview", adminAuth, AdminLegacyAdmin.adminLegacyAdminPreview);
adminapiRoutes.get("/setting/admin-authority/receipt/:operationId", adminAuth, AdminLegacyAdmin.adminLegacyAdminReceipt);
adminapiRoutes.post("/setting/admin-authority/resolve", adminAuth, AdminLegacyAdmin.adminLegacyAdminResolve);
adminapiRoutes.get("/setting/role", adminAuth, AdminCrud.adminLegacySystemRoleList);
adminapiRoutes.get("/setting/role/create", adminAuth, AdminLegacyRole.adminLegacyRoleCreateForm);
adminapiRoutes.get("/setting/role/:id/edit", adminAuth, AdminLegacyRole.adminLegacyRoleEditForm);
adminapiRoutes.post("/setting/role/:id", adminAuth, AdminLegacyRole.adminLegacyRoleSave);
adminapiRoutes.put("/setting/role/set_status/:id/:status", adminAuth, AdminLegacyRoleOperation.adminLegacyRoleStatus);
adminapiRoutes.delete("/setting/role/:id", adminAuth, AdminLegacyRoleOperation.adminLegacyRoleDelete);
adminapiRoutes.post("/setting/role-authority/preview", adminAuth, AdminLegacyRoleOperation.adminLegacyRolePreview);
adminapiRoutes.get("/setting/role-authority/receipt/:operationId", adminAuth, AdminLegacyRoleOperation.adminLegacyRoleReceipt);
adminapiRoutes.post("/setting/role-authority/resolve", adminAuth, AdminLegacyRoleOperation.adminLegacyRoleResolve);
adminapiRoutes.get("/system_admin/list", adminAuth, AdminCrud.adminSystemAdminList);
adminapiRoutes.get("/system_admin/directory", adminAuth, AdminCrud.adminSystemAdminDirectory);
adminapiRoutes.post("/system_admin/save", adminAuth, AdminCrud.adminSystemAdminSave);

// Admin self profile: exact actor-only routes, no staff-management capability.
adminapiRoutes.get("/setting/info", adminAuth, AdminProfile.adminProfileInfo);
adminapiRoutes.put("/setting/update_admin", adminAuth, AdminProfile.adminProfileLegacy);
adminapiRoutes.post("/system/profile/commit", adminAuth, AdminProfile.adminProfileCommit);
adminapiRoutes.get("/system/profile/receipt/:operationId", adminAuth, AdminProfile.adminProfileReceipt);
adminapiRoutes.post("/system/profile/resolve", adminAuth, AdminProfile.adminProfileResolve);
adminapiRoutes.put("/system/profile/avatar/:avatarId", adminAuth, AdminProfile.adminProfileUpload);
adminapiRoutes.get("/system/profile/avatar/:avatarId", adminAuth, AdminProfile.adminProfileAvatar);
adminapiRoutes.post("/system/profile/challenge", adminAuth, AdminProfile.adminProfileChallenge);
adminapiRoutes.get("/system/profile/challenge/status", adminAuth, AdminProfile.adminProfileChallengeStatus);
adminapiRoutes.post("/system/profile/sms", adminAuth, AdminProfile.adminProfileSend);

adminapiRoutes.post("/system/authority/preview", adminAuth, AdminAuthorityOperation.adminAuthorityPreview);
adminapiRoutes.post("/system/authority/commit", adminAuth, AdminAuthorityOperation.adminAuthorityCommit);
adminapiRoutes.get("/system/authority/receipt/:operationId", adminAuth, AdminAuthorityOperation.adminAuthorityReceipt);
adminapiRoutes.post("/system/authority/resolve", adminAuth, AdminAuthorityOperation.adminAuthorityResolve);
adminapiRoutes.get("/system_role/list", adminAuth, AdminCrud.adminSystemRoleList);
adminapiRoutes.get("/system_role/directory", adminAuth, AdminCrud.adminSystemRoleDirectory);
adminapiRoutes.post("/system_role/save", adminAuth, AdminCrud.adminSystemRoleSave);
adminapiRoutes.delete("/system_role/del/:id", adminAuth, AdminCrud.adminSystemRoleDel);
// Platform type=1 author; fixed navigation remains independent.
adminapiRoutes.get("/system/menu-rules/catalog", adminAuth, AdminPlatformMenu.catalog);
adminapiRoutes.get("/system/menu-rules/receipt/:requestId", adminAuth, AdminPlatformMenu.receipt);
adminapiRoutes.get("/setting/ruleList", adminAuth, AdminPlatformMenu.ruleList);
adminapiRoutes.get("/setting/menus", adminAuth, AdminPlatformMenu.list);
adminapiRoutes.get("/setting/menus/create", adminAuth, AdminPlatformMenu.createForm);
adminapiRoutes.get("/setting/menus/:id/edit", adminAuth, AdminPlatformMenu.editForm);
adminapiRoutes.get("/setting/menus/:id", adminAuth, AdminPlatformMenu.detail);
adminapiRoutes.post("/setting/menus", adminAuth, AdminPlatformMenu.create);
adminapiRoutes.put("/setting/menus/show/:id", adminAuth, AdminPlatformMenu.show);
adminapiRoutes.put("/setting/menus/:id", adminAuth, AdminPlatformMenu.update);
adminapiRoutes.delete("/setting/menus/:id", adminAuth, AdminPlatformMenu.remove);
adminapiRoutes.get("/system_menus/tree", adminAuth, AdminCrud.adminSystemPermissionTree);

// ─── 提现审核 (M17) ─────────────────────────────────────────
adminapiRoutes.get("/extract/list", adminAuth, AdminCrud.adminExtractList);
adminapiRoutes.get("/finance/extract/:id/edit", privateExactAdminRead, adminAuth, AdminWithdrawalCorrection.form);
adminapiRoutes.put("/finance/extract/:id", privateExactAdminWrite, adminAuth, AdminWithdrawalCorrection.update);
adminapiRoutes.get("/finance/extract/remark/:id", privateExactAdminRead, adminAuth, AdminWithdrawalRemark.form);
adminapiRoutes.put("/finance/extract/remark/:id", privateExactAdminWrite, adminAuth, AdminWithdrawalRemark.save);
adminapiRoutes.get("/finance/extract", privateExactAdminRead, adminAuth, AdminWithdrawalDirectory.directory);
adminapiRoutes.put("/finance/extract/refuse/:id", privateExactAdminWrite, adminAuth, AdminWithdrawalDirectory.refuse);
adminapiRoutes.put("/finance/extract/adopt/:id", privateExactAdminWrite, adminAuth, AdminWithdrawalDirectory.adopt);
adminapiRoutes.get("/extract/directory", adminAuth, AdminWithdrawalDirectory.directory);
adminapiRoutes.get("/extract/directory/:id/media", adminAuth, AdminWithdrawalDirectory.media);
adminapiRoutes.post("/extract/status/:id", adminAuth, AdminCrud.adminExtractStatus);

// ─── 供应商提现审核/转账 ────────────────────────────────────
adminapiRoutes.get("/supplier/extract/suppliers", adminAuth, AdminSupplierFinance.supplierExtractSuppliers);
adminapiRoutes.get("/supplier/extract/list", adminAuth, AdminSupplierFinance.supplierExtractList);
adminapiRoutes.post("/supplier/extract/verify/:id", adminAuth, AdminSupplierFinance.supplierExtractReview);
adminapiRoutes.get("/supplier/extract/transfer/:id", privateExactAdminRead, adminAuth, AdminSupplierFinance.supplierExtractTransferForm);
adminapiRoutes.post("/supplier/extract/save_transfer/:id", adminAuth, AdminSupplierFinance.supplierExtractTransfer);
adminapiRoutes.post("/supplier/extract/mark/:id", adminAuth, AdminSupplierFinance.supplierExtractMark);

// Independent read contract for legacy supplier bill / settled bill screens.
adminapiRoutes.get("/supplier/flowing_water/fund_record", privateExactAdminRead, adminAuth, AdminSupplierBillScreen.legacyGroups);
adminapiRoutes.get("/supplier/flowing_water/fund_record_info", privateExactAdminRead, adminAuth, AdminSupplierBillScreen.legacyDetails);
adminapiRoutes.get("/export/supplierWaterRecord", privateExactAdminRead, adminAuth, AdminSupplierBillScreen.legacyExport);
adminapiRoutes.put("/supplier/order/remark/:id", privateExactAdminWrite, adminAuth, AdminLegacyRemark.supplierOrder);
adminapiRoutes.get("/supplier/order/list", privateExactAdminRead, adminAuth, AdminLegacySupplierOrder.list);
adminapiRoutes.get("/supplier/order/info/:id", privateExactAdminRead, adminAuth, AdminLegacySupplierOrder.info);
adminapiRoutes.get("/supplier/order/status/:id", privateExactAdminRead, adminAuth, AdminLegacySupplierOrder.status);
adminapiRoutes.get("/supplier/order/split_order/:id", privateExactAdminRead, adminAuth, AdminLegacySupplierOrder.split);
adminapiRoutes.get("/supplier/order/distribution_info", privateExactAdminRead, adminAuth, AdminLegacySupplierPickingSheet.preview);
adminapiRoutes.get("/supplier/order/edit/:id", privateExactAdminRead, adminAuth, AdminSupplierOrderEdit.form);
adminapiRoutes.put("/supplier/order/update/:id", privateExactAdminWrite, adminAuth, AdminSupplierOrderEdit.update);
adminapiRoutes.get('/supplier/order/refund/:id', privateExactAdminRead, adminAuth, AdminLegacyRefundForm.supplier);
adminapiRoutes.put('/supplier/order/refund/:id', privateExactAdminWrite, adminAuth, AdminLegacyRefundForm.supplierSubmit);
adminapiRoutes.get("/supplier/order/refund_integral/:id", privateExactAdminRead, adminAuth, AdminOrderIntegral.supplierForm);
adminapiRoutes.put("/supplier/order/refund_integral/:id", privateExactAdminWrite, adminAuth, AdminOrderIntegral.supplierSave);
adminapiRoutes.get("/supplier/order/no_refund/:id", privateExactAdminRead, adminAuth, AdminLegacyOrderRefusal.supplierForm);
adminapiRoutes.put("/supplier/order/no_refund/:id", privateExactAdminWrite, adminAuth, AdminLegacyOrderRefusal.supplierSave);
adminapiRoutes.get("/supplier/order/distribution/:id", privateExactAdminRead, adminAuth, AdminLegacyOrderDistribution.supplierForm);
adminapiRoutes.put("/supplier/order/distribution/:id", privateExactAdminWrite, adminAuth, AdminLegacyOrderDistribution.supplierSave);
adminapiRoutes.get("/supplier/order/delivery/list", privateExactAdminRead, adminAuth, AdminSupplierDelivery.list);
adminapiRoutes.get("/supplier/order/sheet_info", privateExactAdminRead, adminAuth, AdminLegacyWaybill.supplierDefaults);
adminapiRoutes.get("/supplier/order/expr/temp", privateExactAdminRead, adminAuth, AdminLegacyWaybill.supplierExpr);
adminapiRoutes.get("/supplier/order/express/temp", privateExactAdminRead, adminAuth, AdminLegacyWaybill.supplierTemplates);
adminapiRoutes.get("/supplier/order/express/:id", privateExactAdminRead, adminAuth, AdminLegacyOrderTracking.supplierExpress);
adminapiRoutes.get("/supplier/order/express_list", privateExactAdminRead, adminAuth, AdminLegacySupplierOrder.expressList);
adminapiRoutes.get("/supplier/order/split_cart_info/:id", privateExactAdminRead, adminAuth, AdminLegacySupplierOrder.splitCart);
adminapiRoutes.post("/supplier/order/invoice/set/:id", privateExactAdminWrite, adminAuth, AdminLegacySupplierFinanceRead.processInvoice);
adminapiRoutes.get("/supplier/order/invoice/chart", privateExactAdminRead, adminAuth, AdminLegacySupplierFinanceRead.invoiceChart);
adminapiRoutes.get("/supplier/order/invoice/list", privateExactAdminRead, adminAuth, AdminLegacySupplierFinanceRead.invoiceList);
adminapiRoutes.get("/supplier/order/invoice_order_info/:id", privateExactAdminRead, adminAuth, AdminLegacySupplierFinanceRead.invoiceOrder);
adminapiRoutes.put("/supplier/refund/remark/:id", privateExactAdminWrite, adminAuth, AdminLegacyRemark.supplierRefund);
adminapiRoutes.get("/supplier/refund/list", privateExactAdminRead, adminAuth, AdminLegacySupplierFinanceRead.refundList);
adminapiRoutes.get("/supplier/refund/agree/:order_id", AdminLegacyReturnApproval.privateResponse, adminAuth, AdminLegacyReturnApproval.supplier);
adminapiRoutes.get("/supplier/refund/refund/:id", privateExactAdminRead, adminAuth, AdminLegacyRefundForm.supplierReview);
adminapiRoutes.put("/supplier/refund/refund/:id", privateExactAdminWrite, adminAuth, AdminLegacyRefundDecision.supplier);
adminapiRoutes.get("/supplier/refund/detail/:id", privateExactAdminRead, adminAuth, AdminLegacySupplierFinanceRead.refundDetail);
adminapiRoutes.get("/supplier/bill-screen/suppliers", adminAuth, AdminSupplierBillScreen.suppliers);
adminapiRoutes.get("/supplier/bill-screen/groups", adminAuth, AdminSupplierBillScreen.groups);
adminapiRoutes.get("/supplier/bill-screen/details", adminAuth, AdminSupplierBillScreen.details);
adminapiRoutes.get("/supplier/bill-screen/export", adminAuth, AdminSupplierBillScreen.exportBill);

// Independent Admin supplier flowing-water screen, including guarded remarks.
adminapiRoutes.get("/supplier/home/header", privateExactAdminRead, adminAuth, AdminSupplierOrderStatisticsScreen.summary);
adminapiRoutes.get("/supplier/home/order", privateExactAdminRead, adminAuth, AdminSupplierOrderStatisticsScreen.trend);
adminapiRoutes.get("/supplier/home/order_channel", privateExactAdminRead, adminAuth, AdminSupplierOrderStatisticsScreen.channel);
adminapiRoutes.get("/supplier/home/order_type", privateExactAdminRead, adminAuth, AdminSupplierOrderStatisticsScreen.type);
adminapiRoutes.get("/supplier/home/supplier", privateExactAdminRead, adminAuth, AdminSupplierOrderStatisticsScreen.supplierTable);
adminapiRoutes.get("/supplier/flowing_water/list", privateExactAdminRead, adminAuth, AdminSupplierCapitalScreen.list);
adminapiRoutes.get("/export/supplierWaterExport", privateExactAdminRead, adminAuth, AdminSupplierCapitalScreen.legacyExport);
adminapiRoutes.put("/supplier/flowing_water/mark/:id", privateExactAdminWrite, adminAuth, AdminSupplierCapitalScreen.legacyRemark);
adminapiRoutes.get("/supplier/capital-screen/suppliers", adminAuth, AdminSupplierCapitalScreen.suppliers);
adminapiRoutes.get("/supplier/capital-screen/list", adminAuth, AdminSupplierCapitalScreen.list);
adminapiRoutes.get("/supplier/capital-screen/export", adminAuth, AdminSupplierCapitalScreen.exportCapital);
adminapiRoutes.put("/supplier/capital-screen/remark/:id", adminAuth, AdminSupplierCapitalScreen.remark);
adminapiRoutes.get("/supplier/order-statistics-screen/suppliers", adminAuth, AdminSupplierOrderStatisticsScreen.suppliers);
adminapiRoutes.get("/supplier/order-statistics-screen/summary", adminAuth, AdminSupplierOrderStatisticsScreen.summary);
adminapiRoutes.get("/supplier/order-statistics-screen/trend", adminAuth, AdminSupplierOrderStatisticsScreen.trend);
adminapiRoutes.get("/supplier/order-statistics-screen/channel", adminAuth, AdminSupplierOrderStatisticsScreen.channel);
adminapiRoutes.get("/supplier/order-statistics-screen/type", adminAuth, AdminSupplierOrderStatisticsScreen.type);
adminapiRoutes.get("/supplier/order-statistics-screen/supplier-table", adminAuth, AdminSupplierOrderStatisticsScreen.supplierTable);

// ─── 财务流水 (M18) ─────────────────────────────────────────
adminapiRoutes.get("/bill/list", adminAuth, AdminCrud.adminBillList);
adminapiRoutes.get("/flow/get_list", adminAuth, AdminCapitalFlow.list);
adminapiRoutes.post("/flow/set_mark/:id", adminAuth, AdminCapitalFlow.setMark);

// ─── 会员等级 (M18) ─────────────────────────────────────────
adminapiRoutes.get("/level/list", adminAuth, AdminCrud.adminLevelList);
adminapiRoutes.post("/level/save", adminAuth, AdminCrud.adminLevelSave);
adminapiRoutes.delete("/level/del/:id", adminAuth, AdminCrud.adminLevelDel);
adminapiRoutes.get("/level/catalog", adminAuth, LevelAuthor.catalog);
adminapiRoutes.get("/level/:id/edit", adminAuth, LevelAuthor.detail);
adminapiRoutes.post("/level/author/commit", adminAuth, LevelAuthor.commit);
adminapiRoutes.post("/level/author/resolve", adminAuth, LevelAuthor.resolve);
adminapiRoutes.get("/level/author/receipt/:operationId", adminAuth, LevelAuthor.receipt);
adminapiRoutes.get("/level/attachment-options", adminAuth, LevelAttachment.options);
adminapiRoutes.get("/level/attachment-categories", adminAuth, LevelAttachment.categories);
adminapiRoutes.get("/user/user_level/task/:level_id", AdminLevelTask.guard, adminAuth, AdminLevelTask.list);
adminapiRoutes.put("/user/user_level/set_task/:id", AdminLevelTask.guard, adminAuth, AdminLevelTask.field);
adminapiRoutes.put("/user/user_level/set_task_show/:id/:is_show", AdminLevelTask.guard, adminAuth, AdminLevelTask.show);
adminapiRoutes.put("/user/user_level/set_task_must/:id/:is_must", AdminLevelTask.guard, adminAuth, AdminLevelTask.must);
adminapiRoutes.get("/user/user_level/create_task", AdminLevelTask.guard, adminAuth, AdminLevelTask.form);
adminapiRoutes.post("/user/user_level/save_task", AdminLevelTask.guard, adminAuth, AdminLevelTask.save);
adminapiRoutes.delete("/user/user_level/delete_task/:id", AdminLevelTask.guard, adminAuth, AdminLevelTask.remove);
adminapiRoutes.put("/user/user_level/set_value/:id", privateExactAdminWrite, adminAuth, AdminLegacyLevelField.save);
adminapiRoutes.get("/user/user_level/read/:id", privateExactAdminRead, adminAuth, AdminLegacyLevelDetail.read);
adminapiRoutes.get("/user/user_level/create", adminAuth, LevelAuthor.form);
adminapiRoutes.get("/user/user_level/vip_list", adminAuth, LevelAuthor.legacyList);
adminapiRoutes.post("/user/user_level", adminAuth, LevelAuthor.save);
adminapiRoutes.put("/user/user_level/delete/:id", adminAuth, LevelAuthor.remove);
adminapiRoutes.put("/user/user_level/set_show/:id/:is_show", adminAuth, LevelAuthor.show);

// ─── 运费模板 + 快递公司 (M19) ─────────────────────────────
adminapiRoutes.get("/shipping_template/list", adminAuth, AdminCrud.adminShippingTemplateList);
adminapiRoutes.get("/shipping_template/city_list", adminAuth, AdminCrud.adminShippingTemplateCities);
adminapiRoutes.get("/shipping_template/:id/edit", adminAuth, AdminCrud.adminShippingTemplateDetail);
adminapiRoutes.get("/setting/shipping_templates/list", AdminShippingReadCompatibility.privateResponse, adminAuth, AdminShippingReadCompatibility.list);
adminapiRoutes.get("/setting/shipping_templates/:id/edit", AdminShippingReadCompatibility.privateResponse, adminAuth, AdminShippingReadCompatibility.detail);
adminapiRoutes.get("/setting/shipping_templates/city_list", AdminShippingReadCompatibility.privateResponse, adminAuth, AdminShippingReadCompatibility.cities);
adminapiRoutes.post("/setting/shipping_templates/save/:id", privateExactAdminSave, adminAuth, AdminLegacyShippingTemplate.save);
adminapiRoutes.delete("/setting/shipping_templates/del/:id", privateExactAdminWrite, adminAuth, AdminLegacyShippingTemplate.remove);
// Separate city_area child definitions and address picker cache, never the system_city shipping tree.
adminapiRoutes.get("/setting/city/clean_cache", AdminSystemCache.confirmCity, adminAuth, AdminSystemCache.clearCity);
adminapiRoutes.get("/setting/city/add/:parent_id", AdminCityDefinition.privateRead, adminAuth, AdminCityDefinition.add);
adminapiRoutes.get("/setting/city/:id/edit", AdminCityDefinition.privateRead, adminAuth, AdminCityDefinition.edit);
adminapiRoutes.post("/setting/city/save", privateExactAdminWrite, adminAuth, AdminCityDefinition.save);
adminapiRoutes.delete("/setting/city/del/:city_id", privateExactAdminWrite, adminAuth, AdminCityDefinition.remove);
adminapiRoutes.get("/setting/city/list/:parent_id", AdminGeographicDefinitionCompatibility.privateResponse, adminAuth, AdminGeographicDefinitionCompatibility.children);
adminapiRoutes.get("/city", privateExactAdminRead, adminAuth, AdminLegacyDirectory.city);
adminapiRoutes.post("/shipping_template/save", ShippingCreation.privateResponse, adminAuth, ShippingCreation.adminSave);
adminapiRoutes.post("/shipping_template/creation-receipt", ShippingCreation.privateResponse, adminAuth, ShippingCreation.adminReceipt);
adminapiRoutes.delete("/shipping_template/del/:id", adminAuth, AdminCrud.adminShippingTemplateDel);
adminapiRoutes.get("/express/list", adminAuth, AdminCrud.adminExpressList);
adminapiRoutes.post("/express/save", adminAuth, AdminCrud.adminExpressSave);
adminapiRoutes.delete("/express/del/:id", adminAuth, AdminCrud.adminExpressDel);
adminapiRoutes.get("/express/catalog", adminAuth, ExpressAuthor.catalog);
adminapiRoutes.get("/express/:id/edit", adminAuth, ExpressAuthor.detail);
adminapiRoutes.post("/express/author/prepare", adminAuth, ExpressAuthor.prepare);
adminapiRoutes.post("/express/author/commit", adminAuth, ExpressAuthor.commit);
adminapiRoutes.post("/express/author/resolve", adminAuth, ExpressAuthor.resolve);
adminapiRoutes.get("/express/author/receipt/:operationId", adminAuth, ExpressAuthor.receipt);
adminapiRoutes.get("/freight/express", adminAuth, ExpressAuthor.legacyList);
adminapiRoutes.get("/freight/express/sync_express", adminAuth, ExpressAuthor.sync);
adminapiRoutes.get("/freight/express/create", privateExactAdminRead, adminAuth, AdminLegacyExpress.createForm);
adminapiRoutes.get("/freight/express/:id", privateExactAdminRead, adminAuth, AdminLegacyExpress.detail);
adminapiRoutes.get("/freight/express/:id/edit", adminAuth, ExpressAuthor.form);
adminapiRoutes.put("/freight/express/set_status/:id/:status", adminAuth, ExpressAuthor.show);
adminapiRoutes.post("/freight/express", adminAuth, ExpressAuthor.save);
adminapiRoutes.put("/freight/express/:id", adminAuth, ExpressAuthor.save);
adminapiRoutes.delete("/freight/express/:id", adminAuth, ExpressAuthor.remove);

// ─── 营销活动创建/编辑/删除 (M20) ─────────────────────────
adminapiRoutes.post("/activity/save", adminAuth, AdminCrud.adminActivitySave);
adminapiRoutes.delete("/activity/del/:type/:id", adminAuth, AdminCrud.adminActivityDel);

// ─── 统计趋势 + 标签 (M21) ─────────────────────────────────
adminapiRoutes.get("/statistic/trend", adminAuth, AdminController.adminStatisticTrend);
adminapiRoutes.get("/statistic/rank", adminAuth, AdminController.adminStatisticRank);
adminapiRoutes.get("/product_label/list", adminAuth, AdminCrud.adminProductLabelList);
adminapiRoutes.post("/product_label/save", adminAuth, AdminCrud.adminProductLabelSave);
adminapiRoutes.delete("/product_label/del/:id", adminAuth, AdminCrud.adminProductLabelDel);
adminapiRoutes.get("/user_label/list", adminAuth, AdminCrud.adminUserLabelList);
adminapiRoutes.post("/user_label/save", adminAuth, AdminCrud.adminUserLabelSave);
adminapiRoutes.delete("/user_label/del/:id", adminAuth, AdminCrud.adminUserLabelDel);

adminapiRoutes.get("/user_label/catalog", adminAuth, UserLabelAuthor.catalog);
adminapiRoutes.post("/user_label/author/commit", adminAuth, UserLabelAuthor.commit);
adminapiRoutes.get("/user_label/author/receipt/:operationId", adminAuth, UserLabelAuthor.receipt);
adminapiRoutes.post("/user_label/author/resolve", adminAuth, UserLabelAuthor.resolve);
adminapiRoutes.post("/user_label/sync/advance", adminAuth, UserLabelAuthor.advance);
adminapiRoutes.get("/user/user_label", adminAuth, UserLabelAuthor.legacyList);
adminapiRoutes.get("/user/user_label/add/:id", adminAuth, UserLabelAuthor.form);
adminapiRoutes.post("/user/user_label/save", adminAuth, UserLabelAuthor.save);
adminapiRoutes.delete("/user/user_label/del/:id", adminAuth, UserLabelAuthor.remove);
adminapiRoutes.get("/user/user_label_cate/all", adminAuth, UserLabelAuthor.categoryAll);
adminapiRoutes.get("/user/user_label_cate/create", adminAuth, UserLabelAuthor.form);
adminapiRoutes.get("/user/user_label_cate/:id/edit", adminAuth, UserLabelAuthor.form);
adminapiRoutes.get("/user/user_label_cate/:id", privateExactAdminRead, adminAuth, AdminLegacyDirectory.userLabelCategory);
adminapiRoutes.get("/user/user_label_cate", adminAuth, UserLabelAuthor.categoryList);
adminapiRoutes.post("/user/user_label_cate", adminAuth, UserLabelAuthor.categorySave);
adminapiRoutes.put("/user/user_label_cate/:id", adminAuth, UserLabelAuthor.categorySave);
adminapiRoutes.delete("/user/user_label_cate/:id", adminAuth, UserLabelAuthor.categoryRemove);
adminapiRoutes.get("/user/synchro/work/label", adminAuth, UserLabelAuthor.legacySync);

// ─── DIY + CMS + 系统工具 (M22) ──────────────────────────────
adminapiRoutes.get("/dise/author-options/hot-words", adminAuth, AdminDiyAuthorOptions.hotWords);
adminapiRoutes.get("/dise/author-options/link-categories", adminAuth, AdminDiyAuthorOptions.linkCategories);
adminapiRoutes.get("/dise/author-options/link-targets", adminAuth, AdminDiyAuthorOptions.linkTargets);
adminapiRoutes.get("/dise/author-options/tab-categories", adminAuth, AdminDiyAuthorOptions.tabCategories);
adminapiRoutes.get("/dise/author-options/tab-targets", adminAuth, AdminDiyAuthorOptions.tabTargets);
adminapiRoutes.get("/dise/author-options/list-products", adminAuth, AdminDiyAuthorOptions.listProducts);
adminapiRoutes.get("/dise/author-options/list-brands", adminAuth, AdminDiyAuthorOptions.listBrands);
adminapiRoutes.get("/dise/author-options/list-labels", adminAuth, AdminDiyAuthorOptions.listLabels);
adminapiRoutes.get("/dise/author-options/list-article-categories", adminAuth, AdminDiyAuthorOptions.listArticleCategories);
adminapiRoutes.get("/dise/list", adminAuth, AdminCrud.adminDiseList);
adminapiRoutes.post("/dise/save", adminAuth, AdminCrud.adminDiseSave);
adminapiRoutes.delete("/dise/del/:id", adminAuth, AdminCrud.adminDiseDel);
// Fixed platform pickup flags only; no store directory, checkout or author state.
adminapiRoutes.get("/diy/get_store_status", AdminPickupFeatureGateCompatibility.privateResponse, adminAuth, AdminPickupFeatureGateCompatibility.status);
adminapiRoutes.get("/diy/get_page_category", adminAuth, PageNavigationController.getPageCategory);
adminapiRoutes.get("/diy/get_page_link/:cate_id", adminAuth, PageNavigationController.getPageLinks);
adminapiRoutes.post("/diy/save_link/:cate_id", adminAuth, PageNavigationController.savePageLink);
adminapiRoutes.delete("/diy/del_link/:id", adminAuth, PageNavigationController.deletePageLink);
adminapiRoutes.get("/diy/get_url", adminAuth, AdminLegacyContent.getUniAppUrls);
adminapiRoutes.get("/diy/open_adv/info", adminAuth, AdminLegacyContent.getOpenAdv);
adminapiRoutes.post("/diy/open_adv/add", adminAuth, AdminLegacyContent.setOpenAdv);
adminapiRoutes.get("/article/list", adminAuth, AdminArticle.list);
adminapiRoutes.get("/article/detail/:id", adminAuth, AdminArticle.detail);
adminapiRoutes.post("/article/save", adminAuth, AdminArticle.save);
adminapiRoutes.delete("/article/del/:id", adminAuth, AdminArticle.remove);
adminapiRoutes.get("/article/category", adminAuth, AdminArticle.categoryList);
adminapiRoutes.get("/cms/cms", AdminCmsReadCompatibility.privateResponse, adminAuth, AdminCmsReadCompatibility.list);
adminapiRoutes.get("/cms/cms/create", privateExactAdminRead, adminAuth, AdminLegacyCmsForm.createArticle);
adminapiRoutes.get("/cms/cms/:id/edit", privateExactAdminRead, adminAuth, AdminLegacyCmsForm.editArticle);
adminapiRoutes.get("/cms/cms/:id", AdminCmsReadCompatibility.privateResponse, adminAuth, AdminCmsReadCompatibility.detail);
adminapiRoutes.get("/cms/category_list", privateExactAdminRead, adminAuth, AdminLegacyCmsForm.options);
adminapiRoutes.get("/cms/category", AdminCmsReadCompatibility.privateResponse, adminAuth, AdminCmsReadCompatibility.category);
adminapiRoutes.get("/cms/category/create", privateExactAdminRead, adminAuth, AdminLegacyCmsForm.createCategory);
adminapiRoutes.get("/cms/category/:id/edit", privateExactAdminRead, adminAuth, AdminLegacyCmsForm.editCategory);
adminapiRoutes.get("/cms/category/:id", privateExactAdminRead, adminAuth, AdminArticle.legacyCategoryDetail);
adminapiRoutes.post("/cms/category", privateExactAdminWrite, adminAuth, AdminArticle.legacyCreateCategory);
adminapiRoutes.put("/cms/category/:id", privateExactAdminWrite, adminAuth, AdminArticle.legacyUpdateCategory);
adminapiRoutes.put("/cms/category/set_status/:id/:status", privateExactAdminWrite, adminAuth, AdminArticle.legacyCategoryStatus);
adminapiRoutes.delete("/cms/category/:id", privateExactAdminWrite, adminAuth, AdminArticle.legacyRemoveCategory);
adminapiRoutes.post("/cms/cms", privateExactAdminWrite, adminAuth, AdminArticle.legacyCreate);
adminapiRoutes.put("/cms/cms/:id", privateExactAdminWrite, adminAuth, AdminArticle.legacyUpdate);
adminapiRoutes.delete("/cms/cms/:id", privateExactAdminWrite, adminAuth, AdminArticle.legacyRemove);
adminapiRoutes.put("/cms/cms/relation/:id", privateExactAdminWrite, adminAuth, AdminArticle.legacyRelation);
adminapiRoutes.put("/cms/cms/unrelation/:id", privateExactAdminWrite, adminAuth, AdminArticle.legacyUnrelation);
adminapiRoutes.post("/article/category", adminAuth, AdminArticle.createCategory);
adminapiRoutes.put("/article/category/:id", adminAuth, AdminArticle.updateCategory);
adminapiRoutes.put("/article/category/:id/status", adminAuth, AdminArticle.categoryStatus);
adminapiRoutes.delete("/article/category/:id", adminAuth, AdminArticle.removeCategory);
adminapiRoutes.get("/article/product-options", adminAuth, AdminArticle.productOptions);
adminapiRoutes.get("/article/attachment-options", adminAuth, AdminArticle.attachmentOptions);
adminapiRoutes.get("/article/attachment-categories", adminAuth, AdminArticle.attachmentCategories);
adminapiRoutes.get("/log/list", adminAuth, AdminCrud.adminLogList);
adminapiRoutes.get("/log/admin-options", adminAuth, AdminCrud.adminLogOptions);
adminapiRoutes.get("/system/log", adminAuth, AdminLegacySystemLog.list);
adminapiRoutes.get("/system/log/search_admin", adminAuth, AdminLegacySystemLog.adminOptions);

// ─── 分销管理 + 通知模板 + 短信配置 (M24) ─────────────────
adminapiRoutes.get("/spread/list", adminAuth, AdminCrud.adminSpreadList);
adminapiRoutes.get("/brokerage/list", adminAuth, AdminCrud.adminBrokerageList);
adminapiRoutes.get("/promoter/apply/list", adminAuth, PromoterApplicationController.adminList);
adminapiRoutes.get("/agent/look_code", privateExactAdminRead, adminAuth, AdminPromoterDirectory.officialCode);
adminapiRoutes.get("/agent/look_h5_code", privateExactAdminRead, adminAuth, AdminPromoterDirectory.h5Code);
adminapiRoutes.get("/agent/look_xcx_code", privateExactAdminRead, adminAuth, AdminPromoterDirectory.routineCode);
adminapiRoutes.get("/agent/index", privateExactAdminRead, adminAuth, AdminPromoterDirectory.index);
adminapiRoutes.get("/agent/statistics", privateExactAdminRead, adminAuth, AdminPromoterDirectory.statistics);
adminapiRoutes.put("/agent/spread", privateExactAdminWrite, adminAuth, AdminPromoterDirectory.setParent);
adminapiRoutes.put("/agent/stair/delete_spread/:uid", privateExactAdminWrite, adminAuth, AdminPromoterDirectory.unlink);
adminapiRoutes.put("/agent/stair/delete_system_spread/:uid", privateExactAdminWrite, adminAuth, AdminPromoterDirectory.revoke);
adminapiRoutes.get("/agent/stair", privateExactAdminRead, adminAuth, AdminPromoterDirectory.stair);
adminapiRoutes.get("/agent/stair/order", privateExactAdminRead, adminAuth, AdminPromoterDirectory.orders);
adminapiRoutes.get("/agent/stair/order/statistics", privateExactAdminRead, adminAuth, AdminPromoterDirectory.orderStatistics);
adminapiRoutes.get("/agent/stair/statistics", privateExactAdminRead, adminAuth, AdminPromoterDirectory.stairStatistics);
adminapiRoutes.get("/user/spread_list/:id", privateExactAdminRead, adminAuth, AdminPromoterDirectory.spread);
adminapiRoutes.get("/agent/get_level_form", privateExactAdminRead, adminAuth, AdminLegacyAgentLevelGift.form);
adminapiRoutes.post("/agent/give_level", privateExactAdminWrite, adminAuth, AdminLegacyAgentLevelGift.save);
adminapiRoutes.get("/agent/config/edit_basics", privateExactAdminRead, adminAuth, AdminLegacyBrokerageRates.form);
adminapiRoutes.post("/agent/config/save_basics", privateExactAdminWrite, adminAuth, AdminLegacyBrokerageRates.save);
adminapiRoutes.get("/agent/promoter/mode/:type", privateExactAdminRead, adminAuth, AdminPromotionMode.read);
adminapiRoutes.get("/agent/promoter/apply/list", privateExactAdminRead, adminAuth, PromoterApplicationController.adminList);
adminapiRoutes.get("/agent/promoter/apply/examine/:id/:uid/:status", PromoterApplicationController.privateLegacyReview, adminAuth, PromoterApplicationController.adminExamine);
adminapiRoutes.delete("/agent/promoter/apply/del/:id", privateExactAdminWrite, adminAuth, PromoterApplicationController.legacyDelete);
adminapiRoutes.post(
  "/promoter/apply/examine/:id/:uid/:status",
  adminAuth,
  PromoterApplicationController.adminExamine,
);
adminapiRoutes.get(
  "/promoter/apply/examine/:id/:uid/:status",
  adminAuth,
  PromoterApplicationController.adminExamine,
);
adminapiRoutes.delete(
  "/promoter/apply/del/:id",
  adminAuth,
  PromoterApplicationController.adminDelete,
);
// Supplier onboarding keeps the PHP route contract but closes the legacy IDOR
// and replaces predictable default passwords with user-driven SMS activation.
adminapiRoutes.get("/supplier/apply/list", adminAuth, SupplierApplicationController.adminList);
adminapiRoutes.get("/supplier/apply/info/:id", adminAuth, SupplierApplicationController.adminDetail);
adminapiRoutes.get("/supplier/apply/verify/form/:id", adminAuth, SupplierApplicationController.adminReviewForm);
adminapiRoutes.post("/supplier/apply/verify/:id", adminAuth, SupplierApplicationController.adminReview);
adminapiRoutes.get("/supplier/apply/mark/form/:id", adminAuth, SupplierApplicationController.adminMarkForm);
adminapiRoutes.post("/supplier/apply/mark/:id", adminAuth, SupplierApplicationController.adminMark);
adminapiRoutes.delete("/supplier/apply/del/:id", adminAuth, SupplierApplicationController.adminDelete);
adminapiRoutes.get("/supplier/supplier", adminAuth, AdminSupplierDirectoryController.list);
adminapiRoutes.get("/supplier/menu-rules", adminAuth, AdminSupplierMenuRuleController.list);
adminapiRoutes.post("/supplier/menu-rules", adminAuth, AdminSupplierMenuRuleController.create);
adminapiRoutes.get("/supplier/menu-rules/catalog", adminAuth, AdminSupplierMenuRuleController.catalog);
adminapiRoutes.get("/supplier/menu-rules/:id", adminAuth, AdminSupplierMenuRuleController.detail);
adminapiRoutes.put("/supplier/menu-rules/:id", adminAuth, AdminSupplierMenuRuleController.update);
adminapiRoutes.put("/supplier/menu-rules/:id/visibility", adminAuth, AdminSupplierMenuRuleController.visibility);
adminapiRoutes.delete("/supplier/menu-rules/:id", adminAuth, AdminSupplierMenuRuleController.remove);
adminapiRoutes.post("/supplier/supplier", adminAuth, AdminSupplierDirectoryController.create);
adminapiRoutes.get("/supplier/supplier/cities", adminAuth, PublicController.city);
adminapiRoutes.get("/supplier/supplier/create", privateExactAdminRead, adminAuth, AdminLegacySupplierDirectoryForm.createForm);
adminapiRoutes.get("/supplier/supplier/login/:id", privateExactAdminRead, adminAuth, AdminSupplierLogin.entry);
adminapiRoutes.get("/supplier/supplier/:id/edit", privateExactAdminRead, adminAuth, AdminLegacySupplierDirectoryForm.editForm);
adminapiRoutes.get("/supplier/supplier/:id", adminAuth, AdminSupplierDirectoryController.detail);
adminapiRoutes.put("/supplier/supplier/:id", adminAuth, AdminSupplierDirectoryController.update);
adminapiRoutes.put("/supplier/supplier/set_status/:id/:status", adminAuth, AdminSupplierDirectoryController.setStatus);
adminapiRoutes.delete("/supplier/supplier/:id", adminAuth, AdminSupplierDirectoryController.remove);
adminapiRoutes.get("/agent/get_agent_agreement", adminAuth, AdminAgentAgreementController.getAgentAgreement);
adminapiRoutes.post("/agent/set_agent_agreement/:id", adminAuth, AdminAgentAgreementController.setAgentAgreement);
// 事业部/代理商/员工层级管理与报表
adminapiRoutes.get("/agent/division/form/:uid", privateExactAdminRead, adminAuth, AdminDivisionForm.division);
adminapiRoutes.get("/agent/division_agent/form/:uid", privateExactAdminRead, adminAuth, AdminDivisionForm.agent);
adminapiRoutes.get("/agent/division_staff/form/:uid", privateExactAdminRead, adminAuth, AdminDivisionForm.staff);
adminapiRoutes.get("/agent/division/list", adminAuth, AdminDivision.divisionList);
adminapiRoutes.get("/agent/division/down_list", adminAuth, AdminDivision.divisionList);
adminapiRoutes.get("/agent/division/detail/:uid", adminAuth, AdminDivision.divisionDetail);
adminapiRoutes.post("/agent/division/save", adminAuth, AdminDivision.saveDivision);
adminapiRoutes.post("/agent/division_agent/save", adminAuth, AdminDivision.saveAgent);
adminapiRoutes.post("/agent/division_staff/save", adminAuth, AdminDivision.saveStaff);
adminapiRoutes.delete("/agent/division/del/:uid", adminAuth, AdminDivision.deleteDivisionRole);
adminapiRoutes.put("/agent/division/status/:uid/:status", adminAuth, AdminDivision.setDivisionStatus);
adminapiRoutes.get("/agent/division/order/list", adminAuth, AdminDivision.divisionOrders);
adminapiRoutes.get("/agent/division/option", adminAuth, AdminDivision.divisionOptions);
adminapiRoutes.get("/agent/division/agent_option/:divisionId", adminAuth, AdminDivision.agentOptions);
adminapiRoutes.get("/agent/division/statistics", adminAuth, AdminDivision.divisionStatistics);
adminapiRoutes.get("/agent/division/statistics-screen/summary", adminAuth, AdminDivisionStatisticsScreen.summary);
adminapiRoutes.get("/agent/division/statistics-screen/trend", adminAuth, AdminDivisionStatisticsScreen.trend);
adminapiRoutes.get("/agent/division/statistics-screen/ranking", adminAuth, AdminDivisionStatisticsScreen.ranking);
adminapiRoutes.get("/agent/division/trend", adminAuth, AdminDivision.divisionTrend);
adminapiRoutes.get("/agent/division/ranking", adminAuth, AdminDivision.divisionRanking);
adminapiRoutes.get("/agent/division/apply/list", adminAuth, AdminDivision.applicationList);
adminapiRoutes.get("/agent/division/apply/examine/:id/:type", privateExactAdminRead, adminAuth, AdminDivisionForm.review);
adminapiRoutes.post("/agent/division/apply/examine/save", adminAuth, AdminDivision.applicationReview);
adminapiRoutes.delete("/agent/division/apply/del/:id", adminAuth, AdminDivision.applicationDelete);
adminapiRoutes.get("/notify/sms/logout", privateExactAdminRead, AdminOnePassActivation.getOnly, adminAuth, AdminSmsConnection.logout);
adminapiRoutes.post("/notify/sms/register", privateExactAdminWrite, adminAuth, AdminSmsRegistration.register);
adminapiRoutes.post("/notify/sms/config", privateExactAdminWrite, adminAuth, AdminSmsConnection.configure);
adminapiRoutes.get("/notify/sms/public_temp", privateExactAdminRead, adminAuth, AdminOnePassSms.publicTemplates);
adminapiRoutes.post("/notify/sms/pay_code", privateExactAdminWrite, adminAuth, AdminLegacySmsPay.issue);
adminapiRoutes.get("/notify/sms/price", privateExactAdminRead, adminAuth, AdminOnePassSms.price);
adminapiRoutes.get("/notify/sms/is_login", privateExactAdminRead, adminAuth, AdminOnePassSms.login);
adminapiRoutes.get("/notify/sms/data", privateExactAdminRead, adminAuth, AdminOnePassSms.account);
adminapiRoutes.get("/notify/sms/number", privateExactAdminRead, adminAuth, AdminOnePassSms.quota);
adminapiRoutes.get("/serve/sms/temps", privateExactAdminRead, adminAuth, AdminOnePassSms.templates);
adminapiRoutes.post("/serve/register", privateExactAdminWrite, adminAuth, AdminSmsRegistration.platform);
adminapiRoutes.post("/app/wechat/card", privateExactAdminWrite, adminAuth, AdminWechatCardSave.save);
adminapiRoutes.post("/app/wechat/push", privateExactAdminWrite, adminAuth, AdminWechatPush.push);
adminapiRoutes.post("/serve/modify", privateExactAdminWrite, adminAuth, AdminPlatformChange.password);
adminapiRoutes.post("/serve/update_phone", privateExactAdminWrite, adminAuth, AdminPlatformChange.phone);
adminapiRoutes.post("/serve/login", privateExactAdminWrite, adminAuth, AdminPlatformLogin.login);
adminapiRoutes.post("/serve/captcha", privateExactAdminWrite, adminAuth, AdminOnePassCode.send);
adminapiRoutes.post("/serve/checkCode", privateExactAdminWrite, adminAuth, AdminOnePassCode.check);
adminapiRoutes.post("/notify/sms/captcha", privateExactAdminWrite, adminAuth, AdminOnePassCode.sms);
adminapiRoutes.get("/serve/sms_config/edit_basics", privateExactAdminRead, adminAuth, AdminSmsReminder.form);
adminapiRoutes.post("/serve/sms_config/save_basics", privateExactAdminWrite, adminAuth, AdminSmsReminder.save);
adminapiRoutes.get("/serve/sms/open", privateExactAdminRead, AdminOnePassActivation.getOnly, adminAuth, AdminSmsSettings.open);
adminapiRoutes.put("/serve/sms/sign", privateExactAdminWrite, adminAuth, AdminSmsSettings.sign);
adminapiRoutes.get("/serve/sms/apply_record", privateExactAdminRead, adminAuth, AdminOnePassSms.applications);
adminapiRoutes.get("/notify/sms/record", privateExactAdminRead, adminAuth, AdminLegacyNotification.smsRecords);
adminapiRoutes.post("/notify/sms/temp", privateExactAdminWrite, adminAuth, AdminSmsApplication.notification);
adminapiRoutes.post("/serve/sms/apply", privateExactAdminWrite, adminAuth, AdminSmsApplication.service);
adminapiRoutes.get("/notify/sms/temp", privateExactAdminRead, adminAuth, AdminOnePassSms.notificationTemplates);
adminapiRoutes.get("/notify/sms/temp/create", privateExactAdminRead, adminAuth, AdminLegacyNotification.smsApplicationForm);
adminapiRoutes.get("/notification/list", adminAuth, AdminNotification.templateList);
adminapiRoutes.post("/setting/notification/save", privateExactAdminWrite, adminAuth, AdminLegacyNotificationWrite.save);
adminapiRoutes.put("/setting/notification/set_status/:type/:status/:id", AdminLegacyNotificationWrite.privateStatus, adminAuth, AdminLegacyNotificationWrite.setStatus);
adminapiRoutes.get("/setting/notification/index", privateExactAdminRead, adminAuth, AdminLegacyNotification.index);
adminapiRoutes.get("/setting/notification/info", privateExactAdminRead, adminAuth, AdminLegacyNotification.info);
adminapiRoutes.post("/notification/save", adminAuth, AdminNotification.templateSave);
adminapiRoutes.get("/notification/order-config", adminAuth, AdminNotification.orderConfigList);
adminapiRoutes.put("/notification/order-config/:mark", adminAuth, AdminNotification.orderConfigSave);
adminapiRoutes.put("/notification/shipping", adminAuth, AdminNotification.shippingConfigSave);
adminapiRoutes.get("/notification/readiness", adminAuth, AdminNotification.readiness);
adminapiRoutes.get("/notification/deliveries", adminAuth, AdminNotification.deliveryList);
adminapiRoutes.get("/notification/deliveries/:id/actions", adminAuth, AdminNotification.deliveryActions);
adminapiRoutes.post("/notification/deliveries/:id/confirm-sent", adminAuth, AdminNotification.deliveryConfirmSent);
adminapiRoutes.post("/notification/deliveries/:id/confirm-retry", adminAuth, AdminNotification.deliveryConfirmRetry);
adminapiRoutes.post("/notification/deliveries/:id/close", adminAuth, AdminNotification.deliveryClose);
adminapiRoutes.get("/sms/config", adminAuth, AdminNotification.smsConfig);
adminapiRoutes.post("/sms/config", adminAuth, AdminNotification.smsConfigSave);

// ─── 社区内容、话题与评论运营 ───────────────────────────────
adminapiRoutes.get("/community/settings", adminAuth, AdminCommunity.communitySettings);
adminapiRoutes.post("/community/settings", adminAuth, AdminCommunity.saveCommunitySettings);
adminapiRoutes.get("/community/all_topic", adminAuth, AdminCommunity.allTopics);
adminapiRoutes.get("/community/topic/list", adminAuth, AdminCommunity.topicList);
adminapiRoutes.get("/community/topic/save_form/:id", adminAuth, AdminCommunity.topicForm);
adminapiRoutes.post("/community/topic/save/:id", adminAuth, AdminCommunity.topicSave);
// PHP kept these two mutations on GET; permission resolution explicitly maps
// them to community.manage so a view-only operator cannot change state.
adminapiRoutes.get("/community/topic/set_status/:id/:status", adminAuth, AdminCommunity.topicStatus);
adminapiRoutes.get("/community/topic/set_hot/:id/:hot", adminAuth, AdminCommunity.topicRecommend);
adminapiRoutes.delete("/community/topic/del/:id", adminAuth, AdminCommunity.topicDelete);

adminapiRoutes.get("/community/community/header", adminAuth, AdminCommunity.postHeader);
adminapiRoutes.get("/community/community/list", adminAuth, AdminCommunity.postList);
adminapiRoutes.get("/community/community/info/:id", adminAuth, AdminCommunity.postInfo);
adminapiRoutes.post("/community/community/save/:id", adminAuth, AdminCommunity.postSave);
adminapiRoutes.post("/community/community/set_status/:id/:status", adminAuth, AdminCommunity.postStatus);
adminapiRoutes.get("/community/community/star/form/:id", adminAuth, AdminCommunity.postStarForm);
adminapiRoutes.post("/community/community/star/:id", adminAuth, AdminCommunity.postStar);
adminapiRoutes.post(
  "/community/community/set_recommend/:id/:recommend",
  adminAuth,
  AdminCommunity.postRecommend,
);
adminapiRoutes.get("/community/community/verify/form/:id", adminAuth, AdminCommunity.postVerifyForm);
adminapiRoutes.get("/community/community/take_down/form/:id", adminAuth, AdminCommunity.postTakeDownForm);
adminapiRoutes.post("/community/community/set_verify/:id", adminAuth, AdminCommunity.postVerify);
adminapiRoutes.delete("/community/community/del/:id", adminAuth, AdminCommunity.postDelete);

adminapiRoutes.get("/community/comment/list", adminAuth, AdminCommunity.commentList);
adminapiRoutes.get("/community/comment/reply/:id", adminAuth, AdminCommunity.commentReplies);
adminapiRoutes.get("/community/comment/reply/form/:id", adminAuth, AdminCommunity.commentReplyForm);
adminapiRoutes.post("/community/comment/reply/:id", adminAuth, AdminCommunity.commentReply);
adminapiRoutes.delete("/community/comment/del/:id", adminAuth, AdminCommunity.commentDelete);
adminapiRoutes.get("/community/comment/verify/form/:id", adminAuth, AdminCommunity.commentVerifyForm);
adminapiRoutes.get("/community/comment/take_down/form/:id", adminAuth, AdminCommunity.commentTakeDownForm);
adminapiRoutes.put("/community/comment/set_status/:id/:status", adminAuth, AdminCommunity.commentStatus);
adminapiRoutes.post("/community/comment/set_verify/:id", adminAuth, AdminCommunity.commentVerify);
adminapiRoutes.get("/community/comment/fictitious/:id", adminAuth, AdminCommunity.fictitiousCommentForm);
adminapiRoutes.post(
  "/community/comment/save_fictitious",
  adminAuth,
  AdminCommunity.saveFictitiousComment,
);

// ─── Admin 积分日志（独立只读权限）──────────────────────────
adminapiRoutes.get("/marketing/user-point/logs", adminAuth, AdminIntegralLog.list);
adminapiRoutes.get("/marketing/user-point/statistics", adminAuth, AdminIntegralLog.statistics);
adminapiRoutes.get("/marketing/user-point/export", adminAuth, AdminIntegralLog.exportManifest);

// ─── 旧 Admin 积分统计（独立只读权限）──────────────────────
adminapiRoutes.get("/marketing/point/get_basic", adminAuth, AdminPointStatistic.basic);
adminapiRoutes.get("/marketing/point/get_trend", adminAuth, AdminPointStatistic.trend);
adminapiRoutes.get("/marketing/point/get_channel", adminAuth, AdminPointStatistic.channel);
adminapiRoutes.get("/marketing/point/get_type", adminAuth, AdminPointStatistic.type);

// ─── 用户领取记录（独立只读权限）────────────────────────────
adminapiRoutes.get("/marketing/coupon-records/list", adminAuth, AdminCouponRecords.list);

// Independent template catalog and publication; issue CRUD remains /coupon.
adminapiRoutes.get("/marketing/coupon-templates", adminAuth, AdminCouponTemplate.list);
adminapiRoutes.get("/marketing/coupon/list", AdminIntegralCouponDefinitionRead.privateResponse, adminAuth, AdminIntegralCouponDefinitionRead.templateList);
adminapiRoutes.get("/marketing/coupon-templates/options", adminAuth, AdminCouponTemplate.options);
adminapiRoutes.get("/marketing/coupon-templates/products", adminAuth, AdminCouponTemplate.products);
adminapiRoutes.get("/marketing/coupon-templates/:id/issues", adminAuth, AdminCouponTemplate.issues);
adminapiRoutes.get("/marketing/coupon-templates/:id", adminAuth, AdminCouponTemplate.detail);
adminapiRoutes.post("/marketing/coupon-templates", adminAuth, AdminCouponTemplate.create);
adminapiRoutes.post("/marketing/coupon-templates/:id/invalidate", adminAuth, AdminCouponTemplate.invalidate);
adminapiRoutes.delete("/marketing/coupon-templates/:id", adminAuth, AdminCouponTemplate.remove);
adminapiRoutes.post("/marketing/coupon-template-issues", adminAuth, AdminCouponTemplate.publish);

// Independent issuers: copying creates a new definition, never edits the source.
adminapiRoutes.get("/order/invoice/chart", privateExactAdminRead, adminAuth, AdminInvoice.chart);
adminapiRoutes.get("/order/invoice/list", privateExactAdminRead, adminAuth, AdminInvoice.list);
adminapiRoutes.post("/order/invoice/set/:id", privateExactAdminWrite, adminAuth, AdminInvoice.legacyProcess);
adminapiRoutes.get("/order/invoice_order_info/:id", privateExactAdminRead, adminAuth, AdminInvoice.orderInfo);
adminapiRoutes.get("/order/invoices", adminAuth, AdminInvoice.list);
adminapiRoutes.get('/order/invoices/:id/red-notes',adminAuth,AdminInvoiceRedNote.list);
adminapiRoutes.post('/order/invoices/:id/red-notes',adminAuth,AdminInvoiceRedNote.record);
adminapiRoutes.post('/order/invoices/:id/red-notes/:recordId/review',adminAuth,AdminInvoiceRedNote.review);
adminapiRoutes.get('/order/invoices/:id/red-notes/operations/:requestId',adminAuth,AdminInvoiceRedNote.operation);
adminapiRoutes.get("/finance/finance/list", privateExactAdminRead, adminAuth, AdminLegacyLedger.money);
adminapiRoutes.get("/finance/finance/bill_type", privateExactAdminRead, adminAuth, AdminUserMoneyLedger.types);
adminapiRoutes.get("/finance/finance/commission_list", privateExactAdminRead, adminAuth, AdminCommissionRead.list);
adminapiRoutes.get("/finance/finance/user_info/:id", privateExactAdminRead, adminAuth, AdminLegacyLedger.commissionUser);
adminapiRoutes.get("/finance/finance/extract_list/:id", privateExactAdminRead, adminAuth, AdminLegacyLedger.commissionRecords);
adminapiRoutes.get("/finance/flow/get_list", privateExactAdminRead, adminAuth, AdminLegacyLedger.flow);
adminapiRoutes.post("/finance/flow/set_mark/:id", privateExactAdminWrite, adminAuth, AdminLegacyLedger.mark);
adminapiRoutes.get("/export/userRecharge", privateExactAdminRead, adminAuth, AdminLegacyFinanceExport.userRecharge);
adminapiRoutes.get("/export/userCommission", privateExactAdminRead, adminAuth, AdminLegacyFinanceExport.userCommission);
adminapiRoutes.get("/export/invoiceExport", privateExactAdminRead, adminAuth, AdminLegacyFinanceExport.invoiceExport);
adminapiRoutes.get("/export/userFinance", privateExactAdminRead, adminAuth, AdminUserMoneyLedger.exportManifest);
adminapiRoutes.get("/export/userPoint", privateExactAdminRead, adminAuth, AdminIntegralLog.exportManifest);
adminapiRoutes.get("/finance/recharge", privateExactAdminRead, adminAuth, AdminRechargeOrder.list);
adminapiRoutes.get("/finance/recharge/user_recharge", privateExactAdminRead, adminAuth, AdminRechargeOrder.stats);
adminapiRoutes.get("/finance/recharge/:id/refund_edit", privateExactAdminRead, AdminLegacyRechargeRefund.boundary, adminAuth, AdminLegacyRechargeRefund.form);
adminapiRoutes.delete("/finance/recharge/:id", AdminRechargeDeletion.boundary, adminAuth, AdminRechargeDeletion.remove);
adminapiRoutes.put("/finance/recharge/:id", AdminLegacyRechargeRefund.exactSubmit, AdminLegacyRechargeRefund.boundary, adminAuth, AdminLegacyRechargeRefund.submit);
adminapiRoutes.get("/finance/recharge-orders", adminAuth, AdminRechargeOrder.list);
adminapiRoutes.get("/finance/recharge-orders/stats", adminAuth, AdminRechargeOrder.stats);
adminapiRoutes.get("/finance/recharge-orders/:id", adminAuth, AdminRechargeOrder.detail);
adminapiRoutes.get("/finance/commissions", adminAuth, AdminCommissionRead.list);
adminapiRoutes.get("/finance/commissions/:uid/records", adminAuth, AdminCommissionRead.records);
adminapiRoutes.get("/finance/commissions/:uid", adminAuth, AdminCommissionRead.detail);
adminapiRoutes.get("/finance/user-money-ledger", adminAuth, AdminUserMoneyLedger.list);
adminapiRoutes.get("/finance/user-money-ledger/types", adminAuth, AdminUserMoneyLedger.types);
adminapiRoutes.get("/finance/user-money-ledger/export", adminAuth, AdminUserMoneyLedger.exportManifest);
adminapiRoutes.get("/order/invoices/:id/order-info", adminAuth, AdminInvoice.orderInfo);
adminapiRoutes.get("/order/invoices/:id", adminAuth, AdminInvoice.detail);
adminapiRoutes.post("/order/invoices/:id/process", adminAuth, AdminInvoice.process);

// Platform activity-frame catalog and its product, brand, and label scopes.
adminapiRoutes.get("/marketing/activity-frame/products", adminAuth, AdminActivityFrame.products);
adminapiRoutes.get("/marketing/activity-frame/brands", adminAuth, AdminActivityFrame.brands);
adminapiRoutes.get("/marketing/activity-frame/labels", adminAuth, AdminActivityFrame.labels);
adminapiRoutes.get("/marketing/activity-frame", adminAuth, AdminActivityFrame.list);
adminapiRoutes.get("/marketing/activity-frame/:id", adminAuth, AdminActivityFrame.detail);
adminapiRoutes.get("/marketing/activity_frame/list", AdminDecorativeReadCompatibility.privateResponse, adminAuth, AdminDecorativeReadCompatibility.frameList);
adminapiRoutes.get("/marketing/activity_frame/info/:id", AdminDecorativeReadCompatibility.privateResponse, adminAuth, AdminDecorativeReadCompatibility.frameDetail);
adminapiRoutes.post("/marketing/activity_frame/save/:id", privateExactAdminSave, adminAuth, AdminDecorativeWrite.frameSave);
adminapiRoutes.delete("/marketing/activity_frame/del/:id", privateExactAdminWrite, adminAuth, AdminDecorativeWrite.frameDelete);
adminapiRoutes.get("/marketing/activity_frame/set_status/:id/:status", AdminMarketingStatus.privateFrame, adminAuth, AdminMarketingStatus.frame);
adminapiRoutes.post("/marketing/activity-frame", adminAuth, AdminActivityFrame.create);
adminapiRoutes.put("/marketing/activity-frame/:id", adminAuth, AdminActivityFrame.update);
adminapiRoutes.patch("/marketing/activity-frame/:id/status", adminAuth, AdminActivityFrame.status);
adminapiRoutes.delete("/marketing/activity-frame/:id", adminAuth, AdminActivityFrame.remove);

adminapiRoutes.get("/marketing/activity-background/products", adminAuth, AdminActivityBackground.products);
adminapiRoutes.get("/marketing/activity-background/brands", adminAuth, AdminActivityBackground.brands);
adminapiRoutes.get("/marketing/activity-background/labels", adminAuth, AdminActivityBackground.labels);
adminapiRoutes.get("/marketing/activity-background", adminAuth, AdminActivityBackground.list);
adminapiRoutes.get("/marketing/activity-background/:id", adminAuth, AdminActivityBackground.detail);
adminapiRoutes.get("/marketing/activity_background/list", AdminDecorativeReadCompatibility.privateResponse, adminAuth, AdminDecorativeReadCompatibility.backgroundList);
adminapiRoutes.get("/marketing/activity_background/info/:id", AdminDecorativeReadCompatibility.privateResponse, adminAuth, AdminDecorativeReadCompatibility.backgroundDetail);
adminapiRoutes.post("/marketing/activity_background/save/:id", privateExactAdminSave, adminAuth, AdminDecorativeWrite.backgroundSave);
adminapiRoutes.delete("/marketing/activity_background/del/:id", privateExactAdminWrite, adminAuth, AdminDecorativeWrite.backgroundDelete);
adminapiRoutes.get("/marketing/activity_background/set_status/:id/:status", AdminMarketingStatus.privateBackground, adminAuth, AdminMarketingStatus.background);
adminapiRoutes.post("/marketing/activity-background", adminAuth, AdminActivityBackground.create);
adminapiRoutes.put("/marketing/activity-background/:id", adminAuth, AdminActivityBackground.update);
adminapiRoutes.patch("/marketing/activity-background/:id/status", adminAuth, AdminActivityBackground.status);
adminapiRoutes.delete("/marketing/activity-background/:id", adminAuth, AdminActivityBackground.remove);
adminapiRoutes.get("/marketing/promotions/list/:type", AdminLegacyPromotion.privateResponse, adminAuth, AdminLegacyPromotion.list);
adminapiRoutes.get("/marketing/promotions/info/:id", AdminLegacyPromotion.privateResponse, adminAuth, AdminLegacyPromotion.detail);
adminapiRoutes.get("/marketing/promotions/set_status/:id/:status", AdminLegacyOfferStatus.privatePromotion, adminAuth, AdminLegacyOfferStatus.promotion);
adminapiRoutes.post('/marketing/promotions/save_discount/:type/:id', AdminLegacyPromotion.privateSave, adminAuth, AdminLegacyPromotion.saveDiscount);
adminapiRoutes.post('/marketing/promotions/save/:type/:id', AdminLegacyPromotion.privateSave, adminAuth, AdminLegacyPromotion.saveFull);
adminapiRoutes.delete("/marketing/promotions/del/:id", privateExactAdminWrite, adminAuth, AdminLegacyPromotion.remove);
adminapiRoutes.get("/marketing/time-discounts/products", adminAuth, AdminTimeDiscount.products);
adminapiRoutes.get("/marketing/time-discounts/brands", adminAuth, AdminTimeDiscount.brands);
adminapiRoutes.get("/marketing/time-discounts/labels", adminAuth, AdminTimeDiscount.labels);
adminapiRoutes.get("/marketing/time-discounts/user-labels", adminAuth, AdminTimeDiscount.userLabels);
adminapiRoutes.get("/marketing/time-discounts", adminAuth, AdminTimeDiscount.list);
adminapiRoutes.get("/marketing/time-discounts/:id", adminAuth, AdminTimeDiscount.detail);
adminapiRoutes.post("/marketing/time-discounts", adminAuth, AdminTimeDiscount.create);
adminapiRoutes.put("/marketing/time-discounts/:id", adminAuth, AdminTimeDiscount.update);
adminapiRoutes.patch("/marketing/time-discounts/:id/status", adminAuth, AdminTimeDiscount.status);
adminapiRoutes.delete("/marketing/time-discounts/:id", adminAuth, AdminTimeDiscount.remove);

adminapiRoutes.get("/marketing/full-discounts/products", adminAuth, AdminFullDiscount.products);
adminapiRoutes.get("/marketing/full-discounts/brands", adminAuth, AdminFullDiscount.brands);
adminapiRoutes.get("/marketing/full-discounts/labels", adminAuth, AdminFullDiscount.labels);
adminapiRoutes.get("/marketing/full-discounts/user-labels", adminAuth, AdminFullDiscount.userLabels);
adminapiRoutes.get("/marketing/full-discounts", adminAuth, AdminFullDiscount.list);
adminapiRoutes.get("/marketing/full-discounts/:id", adminAuth, AdminFullDiscount.detail);
adminapiRoutes.post("/marketing/full-discounts", adminAuth, AdminFullDiscount.create);
adminapiRoutes.put("/marketing/full-discounts/:id", adminAuth, AdminFullDiscount.update);
adminapiRoutes.patch("/marketing/full-discounts/:id/status", adminAuth, AdminFullDiscount.status);
adminapiRoutes.delete("/marketing/full-discounts/:id", adminAuth, AdminFullDiscount.remove);

adminapiRoutes.get("/marketing/nth-discounts/products", adminAuth, AdminNthDiscount.products);
adminapiRoutes.get("/marketing/nth-discounts/brands", adminAuth, AdminNthDiscount.brands);
adminapiRoutes.get("/marketing/nth-discounts/labels", adminAuth, AdminNthDiscount.labels);
adminapiRoutes.get("/marketing/nth-discounts/user-labels", adminAuth, AdminNthDiscount.userLabels);
adminapiRoutes.get("/marketing/nth-discounts", adminAuth, AdminNthDiscount.list);
adminapiRoutes.get("/marketing/nth-discounts/:id", adminAuth, AdminNthDiscount.detail);
adminapiRoutes.post("/marketing/nth-discounts", adminAuth, AdminNthDiscount.create);
adminapiRoutes.put("/marketing/nth-discounts/:id", adminAuth, AdminNthDiscount.update);
adminapiRoutes.patch("/marketing/nth-discounts/:id/status", adminAuth, AdminNthDiscount.status);
adminapiRoutes.delete("/marketing/nth-discounts/:id", adminAuth, AdminNthDiscount.remove);

adminapiRoutes.get("/marketing/full-gifts/products", adminAuth, AdminFullGift.products);
adminapiRoutes.get("/marketing/full-gifts/coupons", adminAuth, AdminFullGift.coupons);
adminapiRoutes.get("/marketing/full-gifts/brands", adminAuth, AdminFullGift.brands);
adminapiRoutes.get("/marketing/full-gifts/labels", adminAuth, AdminFullGift.labels);
adminapiRoutes.get("/marketing/full-gifts/user-labels", adminAuth, AdminFullGift.userLabels);
adminapiRoutes.get("/marketing/full-gifts", adminAuth, AdminFullGift.list);
adminapiRoutes.get("/marketing/full-gifts/:id", adminAuth, AdminFullGift.detail);
adminapiRoutes.post("/marketing/full-gifts", adminAuth, AdminFullGift.create);
adminapiRoutes.put("/marketing/full-gifts/:id", adminAuth, AdminFullGift.update);
adminapiRoutes.patch("/marketing/full-gifts/:id/status", adminAuth, AdminFullGift.status);
adminapiRoutes.delete("/marketing/full-gifts/:id", adminAuth, AdminFullGift.remove);

// Independent issuers: copying creates a new definition, never edits the source.
adminapiRoutes.get("/marketing/coupon-issues", adminAuth, AdminCouponIssue.list);
adminapiRoutes.get("/marketing/video/verify/:id/:verify", AdminLegacyShortVideo.confirmReview, adminAuth, AdminLegacyShortVideo.approve);
adminapiRoutes.get("/marketing/video/set_recommend/:id/:recommend", AdminLegacyShortVideo.confirmRecommendation, adminAuth, AdminLegacyShortVideo.recommend);
adminapiRoutes.get("/marketing/video/set_status/:id/:status", AdminLegacyShortVideo.confirmVisibility, adminAuth, AdminLegacyShortVideo.status);
adminapiRoutes.post("/marketing/video/save/:id", privateExactAdminWrite, adminAuth, AdminLegacyShortVideo.save);
adminapiRoutes.get("/marketing/video/take_down/:id", AdminLegacyShortVideo.confirmTakeDown, adminAuth, AdminLegacyShortVideo.takeDown);
adminapiRoutes.delete("/marketing/video/del/:id", privateExactAdminWrite, adminAuth, AdminLegacyShortVideo.deleteVideo);
adminapiRoutes.get("/marketing/video/index", privateExactAdminRead, adminAuth, AdminLegacyShortVideo.list);
adminapiRoutes.get("/marketing/video/info/:id", privateExactAdminRead, adminAuth, AdminLegacyShortVideo.info);
adminapiRoutes.delete("/marketing/video/comment/:id", privateExactAdminWrite, adminAuth, AdminLegacyShortVideo.deleteComment);
adminapiRoutes.get("/marketing/video/comment", privateExactAdminRead, adminAuth, AdminLegacyShortVideo.comments);
adminapiRoutes.get("/marketing/video/comment/get_reply/:id", privateExactAdminRead, adminAuth, AdminLegacyShortVideo.currentReply);
adminapiRoutes.post("/marketing/video/comment/reply/:id", privateExactAdminWrite, adminAuth, AdminLegacyShortVideo.publishReply);
adminapiRoutes.get("/marketing/video/comment/fictitious/:video_id", privateExactAdminRead, adminAuth, AdminLegacyShortVideo.sampleForm);
adminapiRoutes.post("/marketing/video/comment/save_fictitious", privateExactAdminWrite, adminAuth, AdminLegacyShortVideo.publishSample);
adminapiRoutes.get("/marketing/video/comment/reply/:id", privateExactAdminRead, adminAuth, AdminLegacyShortVideo.replies);
adminapiRoutes.get("/marketing/coupon/create/:type", privateExactAdminRead, adminAuth, AdminLegacyMarketingForm.createTemplate);
adminapiRoutes.get("/marketing/coupon/issue/:id", privateExactAdminRead, adminAuth, AdminLegacyMarketingForm.publishTemplate);
adminapiRoutes.get("/marketing/coupon/released/:id/status", privateExactAdminRead, adminAuth, AdminLegacyMarketingForm.issueStatus);
adminapiRoutes.get("/marketing/coupon/released", AdminIntegralCouponDefinitionRead.privateResponse, adminAuth, AdminIntegralCouponDefinitionRead.issueList);
adminapiRoutes.post("/marketing/coupon/user/grant", privateExactAdminWrite, adminAuth, AdminLegacyCouponGrant.grant);
adminapiRoutes.get("/marketing/coupon/grant", privateExactAdminRead, adminAuth, AdminCouponIssue.list);
adminapiRoutes.get("/marketing/coupon/copy/:id", privateExactAdminRead, adminAuth, AdminCouponIssue.copy);
adminapiRoutes.get("/marketing/coupon/released/issue_log/:id", privateExactAdminRead, adminAuth, AdminCouponIssue.claims);
adminapiRoutes.get("/marketing/coupon/user", privateExactAdminRead, adminAuth, AdminLegacyCoupon.records);
adminapiRoutes.post("/marketing/coupon/save_coupon", privateExactAdminWrite, adminAuth, AdminLegacyCoupon.createIssue);
adminapiRoutes.put("/marketing/coupon/released/status/:id", privateExactAdminWrite, adminAuth, AdminLegacyCoupon.issueStatus);
adminapiRoutes.delete("/marketing/coupon/released/:id", privateExactAdminWrite, adminAuth, AdminLegacyCoupon.removeIssue);
adminapiRoutes.post("/marketing/coupon/save", privateExactAdminWrite, adminAuth, AdminLegacyCoupon.createTemplate);
adminapiRoutes.get("/marketing/coupon/status/:id/:status", AdminLegacyOfferStatus.privateCoupon, adminAuth, AdminLegacyOfferStatus.coupon);
adminapiRoutes.put("/marketing/coupon/status/:id", privateExactAdminWrite, adminAuth, AdminLegacyCoupon.invalidateTemplate);
adminapiRoutes.delete("/marketing/coupon/del/:id", privateExactAdminWrite, adminAuth, AdminLegacyCoupon.removeTemplate);
adminapiRoutes.post("/marketing/coupon/issue/:id", privateExactAdminWrite, adminAuth, AdminLegacyCoupon.publishTemplate);
adminapiRoutes.get("/marketing/coupon-issues/options", adminAuth, AdminCouponIssue.options);
adminapiRoutes.get("/marketing/coupon-issues/products", adminAuth, AdminCouponIssue.products);
adminapiRoutes.get("/marketing/coupon-issues/:id/claims", adminAuth, AdminCouponIssue.claims);
adminapiRoutes.get("/marketing/coupon-issues/:id/copy", adminAuth, AdminCouponIssue.copy);
adminapiRoutes.get("/marketing/coupon-issues/:id", adminAuth, AdminCouponIssue.detail);
adminapiRoutes.post("/marketing/coupon-issues", adminAuth, AdminCouponIssue.create);
adminapiRoutes.post("/marketing/coupon-issues/:id/status", adminAuth, AdminCouponIssue.status);
adminapiRoutes.delete("/marketing/coupon-issues/:id", adminAuth, AdminCouponIssue.remove);

adminapiRoutes.get("/order/product-label-tasks", adminAuth, AdminOrderOutbox.orderPurchasedLabelList);
adminapiRoutes.post("/order/product-label-tasks/:id/replay", adminAuth, AdminOrderOutbox.orderPurchasedLabelReplay);

// ─── 未实现端点兜底 (必须最后注册, 否则吞掉后续路由) ─────────
adminapiRoutes.all("/*", (c) =>
  c.json({ status: 501, msg: `接口 ${c.req.path} 尚未迁移到 Workers`, data: null }),
);
