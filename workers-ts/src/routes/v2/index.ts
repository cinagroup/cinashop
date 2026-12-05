import { buyerInvoiceView, privateBuyerInvoiceResponse } from '@/controllers/api/v1/BuyerInvoiceController';
import { Hono } from "hono";
import { authMiddleware } from "@/middleware/auth";
import * as CouponCenterController from "@/controllers/api/v1/CouponCenterController";
import * as LotteryController from "@/controllers/api/v1/LotteryController";
import * as AgentLevelController from "@/controllers/api/v1/AgentLevelController";
import * as OrderController from "@/controllers/api/v1/OrderController";
import * as ProductController from "@/controllers/api/v1/ProductController";
import * as ProductCommunityOverviewController from "@/controllers/api/v1/ProductCommunityOverviewController";
import * as PublicController from "@/controllers/api/v1/PublicController";
import * as PublicProductReviews from "@/controllers/api/v1/PublicProductReviewController";
import * as UserBehaviorController from "@/controllers/api/v1/UserBehaviorController";
import * as UserActivityController from "@/controllers/api/v1/UserActivityController";
import * as UserFinanceController from "@/controllers/api/v1/UserFinanceController";
import * as UserMessageController from "@/controllers/api/v1/UserMessageController";
import * as V2UserCompatibilityController from "@/controllers/api/v1/V2UserCompatibilityController";
import * as InviteDashboardController from "@/controllers/api/v1/InviteDashboardController";
import * as MemberSpendingController from "@/controllers/api/v1/MemberSpendingController";
import * as BuyerWalletReadController from "@/controllers/api/v1/BuyerWalletReadController";
import * as WalletRecommendationsController from "@/controllers/api/v1/WalletRecommendationsController";
import * as WalletRecommendationsBadgesController from "@/controllers/api/v1/WalletRecommendationsBadgesController";
import * as WalletRecommendationsLabelIconsController from "@/controllers/api/v1/WalletRecommendationsLabelIconsController";
import * as WalletRecommendationsActivityFrameController from "@/controllers/api/v1/WalletRecommendationsActivityFrameController";
import * as WalletRecommendationsLabelPaletteController from "@/controllers/api/v1/WalletRecommendationsLabelPaletteController";
import * as V2PromotionCompatibilityController from "@/controllers/api/v1/V2PromotionCompatibilityController";
import * as V2WechatAuthController from "@/controllers/api/v1/V2WechatAuthController";
import type { AppVariables, Env } from "@/env";

export const v2Routes = new Hono<{ Bindings: Env; Variables: AppVariables }>();

// PHP v2 WeChat/Mini Program authentication contracts. All provider codes,
// OAuth state, pending identities and SMS proofs are one-time capabilities.
v2Routes.post("/wechat/oauth_state", V2WechatAuthController.oauthState);
v2Routes.get("/routine/auth_type", V2WechatAuthController.routineAuthType);
v2Routes.get("/routine/auth_login", V2WechatAuthController.routineAuthLogin);
v2Routes.post("/routine/auth_binding_phone", V2WechatAuthController.routineAuthBindingPhone);
v2Routes.post("/routine/phone_login", V2WechatAuthController.routinePhoneLogin);
v2Routes.post("/routine/binding_phone", V2WechatAuthController.routineBindingPhone);
v2Routes.get("/wechat/auth_login", V2WechatAuthController.wechatAuthLogin);
v2Routes.post("/wechat/auth_binding_phone", V2WechatAuthController.wechatAuthBindingPhone);
v2Routes.get("/wechat/routine_auth", V2WechatAuthController.routineLegacyAuth);
v2Routes.get("/wechat/silence_auth", V2WechatAuthController.routineSilentNoLogin);
v2Routes.get("/wechat/silence_auth_login", V2WechatAuthController.routineSilentLogin);
v2Routes.post("/auth_bindind_phone", V2WechatAuthController.routineAuthBindingPhone);
v2Routes.post("/phone_silence_auth", V2WechatAuthController.routinePhoneLogin);
v2Routes.get("/wechat/auth", V2WechatAuthController.wechatLegacyAuth);
v2Routes.get("/wechat/wx_silence_auth", V2WechatAuthController.wechatSilentNoLogin);
v2Routes.get("/wechat/wx_silence_auth_login", V2WechatAuthController.wechatSilentLogin);
v2Routes.post("/phone_wx_silence_auth", V2WechatAuthController.wechatAuthBindingPhone);

v2Routes.get("/lottery/info/:factor?", authMiddleware({ force: true }), LotteryController.info);
v2Routes.post("/lottery", authMiddleware({ force: true }), LotteryController.draw);
v2Routes.post("/lottery/receive", authMiddleware({ force: true }), LotteryController.receive);
v2Routes.get("/lottery/record", authMiddleware({ force: true }), LotteryController.records);

// PHP v2 public DIY/configuration and imported-address compatibility contracts.
v2Routes.get("/diy/get_diy/:name?", PublicController.getDiyV2);
v2Routes.get("/bind_status", PublicController.bindPhoneStatusV2);
v2Routes.get("/diy/get_store_status", PublicController.storeStatusV2);
v2Routes.get("/diy/color_change/:name", PublicController.colorChangeV2);
v2Routes.get("/diy/product_detail", PublicController.productDetailDiyV2);
// Explicit anonymous product-community presentation; existing detail and v1 relation preview are unchanged.
v2Routes.get("/product/:id/community_overview", ProductCommunityOverviewController.read);
v2Routes.get("/cityList", PublicController.cityListV2);

// PHP v2 compact homepage and official-account follow status (optional authentication).
v2Routes.get("/index", authMiddleware({ force: false }), PublicController.indexV2);
v2Routes.get("/subscribe", authMiddleware({ force: false }), PublicController.subscribeV2);

// PHP v2 coupon catalogue/popups. These endpoints are read-only; newcomer issuance stayed disabled.
v2Routes.get("/new_coupon", UserActivityController.couponDiscoveryAuthentication(true), UserActivityController.couponNewV2);
v2Routes.get("/get_today_coupon", UserActivityController.couponDiscoveryAuthentication(false), UserActivityController.couponTodayV2);
v2Routes.get("/coupons", authMiddleware({ force: false }), UserActivityController.couponListV2);
// Explicit UniApp centre view uses the same PHP filters with signed media and a durable readback.
v2Routes.get("/coupons/center", authMiddleware({ force: false }), CouponCenterController.list);
v2Routes.get("/coupons/center/:id/receipt", authMiddleware({ force: true }), CouponCenterController.receipt);

// PHP v2 promotion product, gift and authenticated order-collection compatibility contracts.
v2Routes.get("/promotions/productList/:type", V2PromotionCompatibilityController.productList);
v2Routes.get("/promotions/give_info/:id", V2PromotionCompatibilityController.giveInfo);
v2Routes.get("/promotions/collect_order/product", authMiddleware({ force: true }), V2PromotionCompatibilityController.collectOrderProduct);

// PHP v2 user/search and customer-service contracts used by the legacy UniApp.
v2Routes.get("/user/search_list", authMiddleware({ force: false }), UserBehaviorController.searchList);
v2Routes.get("/user/clean_search", authMiddleware({ force: true }), UserBehaviorController.cleanSearch);
v2Routes.get("/user/service/record", authMiddleware({ force: true }), UserMessageController.customerServiceRecord);

// PHP v2 user profile, ledger and referral contracts used by the legacy UniApp.
v2Routes.post("/user/user_update", authMiddleware({ force: true }), V2UserCompatibilityController.updateRoutineProfile);
v2Routes.get("/user/wechat", authMiddleware({ force: true }), V2UserCompatibilityController.refreshWechatProfile);
v2Routes.get("/user/money_list/:type", authMiddleware({ force: true }), V2UserCompatibilityController.moneyList);
v2Routes.get("/user/spending_records", MemberSpendingController.privateMemberSpendingResponse, authMiddleware({ force: true, readOnly: true }), MemberSpendingController.read);
v2Routes.get("/user/wallet_overview", BuyerWalletReadController.privateBuyerWalletResponse, authMiddleware({ force: true, readOnly: true }), BuyerWalletReadController.overview);
v2Routes.get("/user/wallet_history", BuyerWalletReadController.privateBuyerWalletResponse, authMiddleware({ force: true, readOnly: true }), BuyerWalletReadController.history);
// Legacy wallet hot feed was explicitly noAuth; do not attach an actor here.
v2Routes.get("/user/wallet_recommendations", WalletRecommendationsController.read);
// Explicit new version only: keep the strict version 1 response unchanged.
v2Routes.get("/user/wallet_recommendations/v2", WalletRecommendationsBadgesController.read);
// Explicit image-label version, separate from the frozen text badge response.
v2Routes.get("/user/wallet_recommendations/v3", WalletRecommendationsLabelIconsController.read);
// Explicit display-only activity frame version; previous public responses stay frozen.
v2Routes.get("/user/wallet_recommendations/v4", WalletRecommendationsActivityFrameController.read);
// Explicit opaque text-label palette version; prior public responses stay frozen.
v2Routes.get("/user/wallet_recommendations/v5", WalletRecommendationsLabelPaletteController.read);
v2Routes.post("/user/money_list/:type", authMiddleware({ force: true }), V2UserCompatibilityController.distributionLedger);
v2Routes.get("/agent/agent_user_list/:type", authMiddleware({ force: true }), V2UserCompatibilityController.agentUserList);
v2Routes.get("/agent/agent_info", authMiddleware({ force: true }), V2UserCompatibilityController.agentInfo);
v2Routes.get("/agent/invite_dashboard", InviteDashboardController.privateInviteDashboardResponse, authMiddleware({ force: true, readOnly: true }), InviteDashboardController.read);

// PHP v2 invoice endpoints. The mutating GET delete is retained only for client compatibility.
v2Routes.get("/invoice", privateBuyerInvoiceResponse, authMiddleware({ force: true }), buyerInvoiceView('titles', UserFinanceController.invoiceListV2));
v2Routes.get("/invoice/detail/:id", privateBuyerInvoiceResponse, authMiddleware({ force: true }), UserFinanceController.invoiceDetail);
v2Routes.post("/invoice/save", privateBuyerInvoiceResponse, authMiddleware({ force: true }), buyerInvoiceView('save', UserFinanceController.invoiceSaveV2));
v2Routes.post("/invoice/set_default/:id", privateBuyerInvoiceResponse, authMiddleware({ force: true }), buyerInvoiceView('default', UserFinanceController.invoiceSetDefault));
v2Routes.get("/invoice/get_default/:type", privateBuyerInvoiceResponse, authMiddleware({ force: true }), UserFinanceController.invoiceGetDefaultV2);
v2Routes.get("/invoice/del/:id", privateBuyerInvoiceResponse, authMiddleware({ force: true }), buyerInvoiceView('delete', UserFinanceController.invoiceDel));
v2Routes.post("/order/make_up_invoice", privateBuyerInvoiceResponse, authMiddleware({ force: true }), buyerInvoiceView('apply', OrderController.orderMakeUpInvoice));
v2Routes.get("/order/invoice_list", privateBuyerInvoiceResponse, authMiddleware({ force: true }), buyerInvoiceView('records', OrderController.orderInvoiceList));
v2Routes.get("/order/invoice_detail/:uni", privateBuyerInvoiceResponse, authMiddleware({ force: true }), buyerInvoiceView('order', OrderController.orderInvoiceDetail));

v2Routes.get("/agent/level_list", authMiddleware({ force: true }), AgentLevelController.levelList);
v2Routes.get("/agent/level_task_list", authMiddleware({ force: true }), AgentLevelController.levelTaskList);
v2Routes.get("/reply/list/:id", authMiddleware({ force: false }), PublicProductReviews.legacyV2List);

// PHP v2 shopping-cart and SKU-selection contracts used by the old UniApp.
v2Routes.post("/reset_cart", authMiddleware({ force: true }), OrderController.cartResetV2);
v2Routes.get("/cart_list", authMiddleware({ force: true }), OrderController.cartListV2);
v2Routes.get("/get_attr/:id/:type", authMiddleware({ force: true }), ProductController.getProductAttrV2);
v2Routes.post("/set_cart_num", authMiddleware({ force: true }), OrderController.cartSetNumV2);
