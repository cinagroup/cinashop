import { legacyExchangeOrderList } from '../../../../view/common/orderListRoute';
import { publicReviewQuery,publicReviewListPath,publicReviewDetailPath,legacyPublicReviewListPath,legacyPublicReviewDetailPath } from '../../../../view/common/publicProductReviewRoute';
import { buyerReviewLegacyPath,buyerReviewQuery,buyerReviewPageRoute } from '../../../../view/common/buyerReviewRoute';
import { resolveCommunityPageRoute } from "../../../../view/common/communityRoute";
import { resolveCustomerWorkPageRoute } from '../../../../view/common/customerWorkRoute';
import { divisionStaffInviteReturnPath, parseDivisionStaffInviteRoute } from '../../../../view/common/divisionStaff';
import { legacyInviteLotteryPath, resolveLegacyInviteLotteryRoute } from '../../../../view/common/legacyInviteLottery';
export type LegacyRouteCoverage = "candidate_covered" | "partial_replacement";

export interface LegacyRouteRule {
  target: string;
  coverage: LegacyRouteCoverage;
  queryAliases?: Readonly<Record<string, string>>;
}

/**
 * Keep this list in lock-step with pages.json. Runtime links are server-managed
 * content, so accepting an arbitrary /pages/* string only turns stale content
 * into a silent UniApp navigation failure.
 */
export const REGISTERED_PAGE_ROUTES = new Set<string>([
  "/pages/customer-work/index",
  "/pages/share/landing",
  "/pages/customer-work/statistics",
  "/pages/customer-work/cashierRecords",
  "/pages/customer-work/cashierRecord",
  "/pages/customer-work/cashier",
  "/pages/customer-work/ordinaryCashier",
  "/pages/customer-work/orders",
  "/pages/customer-work/orderDetail",
  "/pages/customer-work/refunds",
  "/pages/customer-work/refundDetail",
  "/pages/customer-work/refund",
  "/pages/customer-work/logistics",
  "/pages/customer-work/delivery",
  "/pages/customer-work/products",
  "/pages/customer-work/productSkus",
  "/pages/customer-work/users",
  "/pages/customer-work/userDetail",
  "/pages/customer-work/scanning",
  "/pages/customer-work/writeoff",
  "/pages/customer-work/writeoffRecords",
  "/pages/customer-work/writeoffResult",
  "/pages/delivery/index",
  "/pages/delivery/orderDetail",
  "/pages/delivery/scanning",
  "/pages/delivery/scanDetail",
  "/pages/merchant/statistics",
  "/pages/merchant/orders",
  "/pages/merchant/assignedOrders",
  "/pages/merchant/orderDetail",
  "/pages/merchant/delivery",
  "/pages/merchant/refund",
  "/pages/merchant/logistics",
  "/pages/behalf/record/index",
  "/pages/behalf/user_list/index",
  "/pages/behalf/goods_list/index",
  "/pages/behalf/order_confirm/index",
  "/pages/behalf/order_detail/index",
  "/pages/behalf/cashier/index",
  "/pages/extension/customer_list/feedback",
  "/pages/work/userInfo/index",
  "/pages/work/orderList/index",
  "/pages/work/orderDetail/index",
  "/pages/work/record/index",
  "/pages/work/groupInfo/index",
  "/pages/index/index",
  "/pages/goods/cate",
  "/pages/discover/index",
  "/pages/discoverIndex/index",
  "/pages/discover/workspace",
  "/pages/discover/discoverDetails/index",
  "/pages/discover/discoverUser/index",
  "/pages/discover/discoverFollow/index",
  "/pages/discover/discoverCreate/index",
  "/pages/discover/people",
  "/pages/discover/discoverTopic/index",
  "/pages/discover/discoverSearch/index",
  "/pages/discover/discoverVideo/index",
  "/pages/discover/discoverVideo/app",
  "/pages/cart/index",
  "/pages/user/index",
  "/pages/goods/list",
  "/pages/goods/detail",
  "/pages/goods/productCommunity",
  "/pages/extension/news_list/index",
  "/pages/article/list",
  "/pages/article/detail",
  "/pages/diy/detail",
  "/pages/auth/login",
  "/pages/auth/register",
  "/pages/auth/reset",
  "/pages/auth/smsChallenge",
  "/pages/auth/scanLogin",
  "/pages/user/changePassword",
  "/pages/user/phone",
  "/pages/order/confirm",
  "/pages/order/list",
  "/pages/goods/order_details/index",
  "/pages/order/detail",
  "/pages/order/express",
  "/pages/order/reply",
  "/pages/goods/goods_comment_con/index",
  "/pages/goods/goods_comment_list/index",
  "/pages/goods/goods_comment_con/comment_con",
  "/pages/order/refundApply",
  "/pages/users/user_return_list/index",
  "/pages/order/refundList",
  "/pages/goods/order_after_details/index",
  "/pages/order/refundDetail",
  "/pages/user/points",
  "/pages/user/integral",
  "/pages/user/sign",
  "/pages/users/user_sgin_list/index",
  "/pages/user/signRecords",
  "/pages/user/settings",
  "/pages/user/profile",
  "/pages/user/memberCode",
  "/pages/users/user_agreement_list/index",
  "/pages/user/agreements",
  "/pages/users/privacy/index",
  "/pages/user/legalContent",
  "/pages/user/couponCenter",
  "/pages/user/messageDetail",
  "/pages/users/user_integral_detail/index",
  "/pages/user/integralLogs",
  "/pages/user/kefu",
  "/pages/user/wallet",
  "/pages/users/user_bill/index",
  "/pages/user/balanceLogs",
  "/pages/user/address",
  "/pages/user/collect",
  "/pages/user/visitHistory",
  "/pages/users/user_member_code/index",
  "/pages/user/coupon",
  "/pages/user/couponProducts",
  "/pages/user/finance",
  "/pages/users/user_distribution_info/index",
  "/pages/user/agentExplanation",
  "/pages/users/user_spread_money/index",
  "/pages/user/distributionLedgers",
  "/pages/user/withdrawalApplication",
  "/pages/user/withdrawalReceipt",
  "/pages/users/promoter-list/index",
  "/pages/user/promoterPeople",
  "/pages/users/promoter-order/index",
  "/pages/user/promoterOrders",
  "/pages/users/promoter_rank/index",
  "/pages/user/promoterRank",
  "/pages/users/commission_rank/index",
  "/pages/user/commissionRank",
  "/pages/users/user_distribution_level/index",
  "/pages/user/inviteFriend",
  "/pages/user/spread",
  "/pages/users/distributor/apply",
  "/pages/users/agent/apply",
  "/pages/users/agent/state",
  "/pages/users/agent/record",
  "/pages/users/agent/staff_list",
  '/pages/users/agent/bind',
  "/pages/user/bank",
  "/pages/user/payPassword",
  "/pages/user/vipOpen",
  "/pages/user/memberCoupons",
  "/pages/annex/vip_clause/index",
  "/pages/user/memberClause",
  "/pages/user/levelActivation",
  "/pages/annex/vip_paid_rights/index",
  "/pages/user/vipRights",
  "/pages/annex/vip_active/index",
  "/pages/annex/offline_pay/index",
  "/pages/annex/offline_result/index",
  "/pages/user/invoice",
  "/pages/user/invoiceOrder",
  "/pages/goods/search",
  "/pages/goods/commentList",
  "/pages/goods/commentDetail",
  "/pages/activity/index",
  "/pages/activity/detail",
  "/pages/activity/goods_combination_status/index",
  "/pages/activity/seckillDetail",
  "/pages/activity/bargainDetail",
  "/pages/activity/new_customer/index",
  "/pages/activity/newcomerDetail",
  "/pages/activity/presaleDetail",
  "/pages/activity/integralDetail",
  "/pages/activity/presale",
  "/pages/columnGoods/rank/index",
  "/pages/columnGoods/live_list/index",
  "/pages/order/payResult",
  "/pages/user/level",
  "/pages/annex/record_list/index",
  "/pages/user/spendingRecords",
  "/pages/users/user_vip_areer/index",
  "/pages/user/growthRecords",
  "/pages/user/recharge",
  "/pages/user/message",
  "/pages/activity/lottery",
  "/pages/activity/lotteryRecords",
  "/pages/user/supplierApply",
  "/pages/operator/writeoff",
  "/pages/common/fabWebView",
] as const);

export const TAB_ROUTES = new Set<string>([
  "/pages/index/index",
  "/pages/goods/cate",
  "/pages/discover/index",
  "/pages/cart/index",
  "/pages/user/index",
] as const);

/**
 * Only routes with a real target are listed. A partial replacement deliberately
 * lands on a consolidated screen, but is not counted as full functional parity.
 */
export const LEGACY_ROUTE_RULES: Readonly<Record<string, LegacyRouteRule>> = {
  "/pages/admin/work/index": { target: "/pages/customer-work/index", coverage: "partial_replacement" },
  "/pages/admin/order/index": { target: "/pages/customer-work/statistics", coverage: "partial_replacement" },
  "/pages/admin/orderList/index": { target: "/pages/customer-work/orders", coverage: "partial_replacement", queryAliases: { types: "status" } },
  "/pages/admin/orderDetail/index": { target: "/pages/customer-work/orderDetail", coverage: "partial_replacement", queryAliases: { id: "orderId", types: "status" } },
  "/pages/admin/refundOrderList/index": { target: "/pages/customer-work/refunds", coverage: "partial_replacement" },
  "/pages/admin/refundOrderDetail/index": { target: "/pages/customer-work/refundDetail", coverage: "partial_replacement", queryAliases: { id: "refundOrderId" } },
  "/pages/admin/delivery/index": { target: "/pages/customer-work/delivery", coverage: "partial_replacement", queryAliases: { id: "orderId" } },
  "/pages/admin/goods/index": { target: "/pages/customer-work/products", coverage: "partial_replacement", queryAliases: { store_name: "keyword" } },
  "/pages/admin/user/list": { target: "/pages/customer-work/users", coverage: "partial_replacement", queryAliases: { keyword: "nickname", label_id: "label_ids" } },
  "/pages/admin/user/index": { target: "/pages/customer-work/userDetail", coverage: "partial_replacement" },
  "/pages/admin/goods/specs": { target: "/pages/customer-work/productSkus", coverage: "partial_replacement", queryAliases: { id: "productId" } },
  "/pages/admin/refund/index": { target: "/pages/customer-work/refund", coverage: "partial_replacement", queryAliases: { id: "orderId" } },
  "/pages/admin/logistics/index": { target: "/pages/customer-work/logistics", coverage: "partial_replacement" },
  "/pages/guide/index": { target: "/pages/index/index", coverage: "partial_replacement" },
  "/pages/order_addcart/order_addcart": { target: "/pages/cart/index", coverage: "candidate_covered" },
  "/pages/goods_details/index": { target: "/pages/goods/detail", coverage: "candidate_covered" },
  "/pages/goods_cate/goods_cate": { target: "/pages/goods/cate", coverage: "candidate_covered" },
  "/pages/discoverIndex/index": { target: "/pages/discover/index", coverage: "candidate_covered" },

  "/pages/users/user_vip_areer/index": { target: "/pages/user/growthRecords", coverage: "candidate_covered" },
  "/pages/users/message_center/index": { target: "/pages/user/message", coverage: "candidate_covered" },
  "/pages/users/message_center/messageDetail": { target: "/pages/user/messageDetail", coverage: "candidate_covered" },
  "/pages/users/user_invoice_order/index": { target: "/pages/user/invoiceOrder", coverage: "partial_replacement", queryAliases: { order_id: "orderId" } },
  "/pages/users/scan_login/index": { target: "/pages/auth/scanLogin", coverage: "candidate_covered" },
  "/pages/users/user_invoice_list/index": { target: "/pages/user/invoice", coverage: "candidate_covered" },
  "/pages/users/user_invoice_form/index": { target: "/pages/user/invoice", coverage: "partial_replacement" },
  "/pages/users/wechat_login/index": { target: "/pages/auth/login", coverage: "partial_replacement" },
  "/pages/users/binding_phone/index": { target: "/pages/user/phone", coverage: "candidate_covered" },
  "/pages/users/retrievePassword/index": { target: "/pages/auth/reset", coverage: "candidate_covered" },
  "/pages/users/user_set/index": { target: "/pages/user/settings", coverage: "partial_replacement" },
  "/pages/users/user_info/index": { target: "/pages/user/profile", coverage: "candidate_covered" },
  "/pages/users/privacy/index": { target: "/pages/user/legalContent", coverage: "partial_replacement" },
  "/pages/users/user_agreement_list/index": { target: "/pages/user/agreements", coverage: "candidate_covered" },
  "/pages/users/user_goods_collection/index": { target: "/pages/user/collect", coverage: "candidate_covered" },
  "/pages/users/visit_list/index": { target: "/pages/user/visitHistory", coverage: "partial_replacement" },
  "/pages/users/user_sgin/index": { target: "/pages/user/sign", coverage: "candidate_covered" },
  "/pages/users/user_sgin_list/index": { target: "/pages/user/signRecords", coverage: "candidate_covered" },
  "/pages/users/user_money/index": { target: "/pages/user/wallet", coverage: "partial_replacement" },
  "/pages/users/user_bill/index": { target: "/pages/user/balanceLogs", coverage: "candidate_covered" },
  "/pages/users/user_integral/index": { target: "/pages/user/points", coverage: "candidate_covered" },
  "/pages/users/user_integral_detail/index": { target: "/pages/user/integralLogs", coverage: "candidate_covered" },
  "/pages/users/user_coupon/index": { target: "/pages/user/coupon", coverage: "candidate_covered" },
  "/pages/users/user_spread_user/index": { target: "/pages/user/finance", coverage: "candidate_covered" },
  "/pages/users/user_spread_code/index": { target: "/pages/user/spread", coverage: "candidate_covered" },
  "/pages/users/user_spread_money/index": { target: "/pages/user/distributionLedgers", coverage: "candidate_covered" },
  "/pages/users/user_distribution_info/index": { target: "/pages/user/agentExplanation", coverage: "candidate_covered" },
  "/pages/users/user_cash/index": { target: "/pages/user/withdrawalApplication", coverage: "candidate_covered" },
  "/pages/users/user_cash/status": { target: "/pages/user/withdrawalReceipt", coverage: "candidate_covered" },
  "/pages/users/user_vip/index": { target: "/pages/user/level", coverage: "candidate_covered" },
  "/pages/users/user_distribution_level/index": { target: "/pages/users/user_distribution_level/index", coverage: "candidate_covered" },
  "/pages/users/user_address_list/index": { target: "/pages/user/address", coverage: "candidate_covered" },
  "/pages/users/user_address/index": { target: "/pages/user/address", coverage: "candidate_covered" },
  "/pages/users/user_address/addClient": { target: "/pages/user/address", coverage: "partial_replacement" },
  "/pages/users/user_phone/index": { target: "/pages/user/phone", coverage: "candidate_covered" },
  "/pages/users/user_payment/index": { target: "/pages/user/recharge", coverage: "partial_replacement" },
  "/pages/users/user_pwd_edit/index": { target: "/pages/user/changePassword", coverage: "candidate_covered" },
  "/pages/users/promoter-list/index": { target: "/pages/user/promoterPeople", coverage: "candidate_covered" },
  "/pages/users/promoter-order/index": { target: "/pages/user/promoterOrders", coverage: "candidate_covered" },
  "/pages/users/promoter_rank/index": { target: "/pages/user/promoterRank", coverage: "candidate_covered" },
  "/pages/users/commission_rank/index": { target: "/pages/user/commissionRank", coverage: "candidate_covered" },
  "/pages/users/user_return_list/index": { target: "/pages/order/refundList", coverage: "candidate_covered" },
  "/pages/users/login/index": { target: "/pages/auth/login", coverage: "candidate_covered" },
  "/pages/users/supplier/index": { target: "/pages/user/supplierApply", coverage: "candidate_covered" },
  "/pages/users/supplier/state": { target: "/pages/user/supplierApply", coverage: "candidate_covered" },
  "/pages/users/supplier/record": { target: "/pages/user/supplierApply", coverage: "candidate_covered" },

  "/pages/activity/goods_bargain/index": { target: "/pages/activity/index", coverage: "candidate_covered" },
  "/pages/activity/goods_bargain_details/index": { target: "/pages/activity/bargainDetail", coverage: "candidate_covered" },
  "/pages/activity/goods_combination/index": { target: "/pages/activity/index", coverage: "candidate_covered" },
  "/pages/activity/goods_seckill/index": { target: "/pages/activity/index", coverage: "candidate_covered" },
  // Metadata target is safe if a caller reads this table directly. The actual
  // activity destination is selected by type in resolveLegacyActivityDetail.
  "/pages/activity/goods_details/index": { target: "/pages/activity/index", coverage: "partial_replacement" },
  "/pages/activity/presell/index": { target: "/pages/activity/presale", coverage: "partial_replacement" },
  "/pages/activity/bargain/index": { target: "/pages/activity/index", coverage: "partial_replacement" },
  "/pages/activity/points_mall/index": { target: "/pages/user/integral", coverage: "candidate_covered" },
  "/pages/activity/coupon/index": { target: "/pages/user/couponCenter", coverage: "candidate_covered" },

  "/pages/admin/distribution/index": { target: "/pages/delivery/index", coverage: "partial_replacement" },
  "/pages/admin/distribution/orderDetail/index": { target: "/pages/delivery/orderDetail", coverage: "partial_replacement", queryAliases: { id: "orderId" } },
  "/pages/admin/distribution/scanning/index": { target: "/pages/delivery/scanning", coverage: "partial_replacement" },
  "/pages/admin/distribution/scanning/detail/index": { target: "/pages/delivery/scanDetail", coverage: "partial_replacement", queryAliases: { id: "orderId" } },
  "/pages/admin/writeRecordList/index": { target: "/pages/operator/writeoff", coverage: "partial_replacement" },
  "/pages/admin/offOrderResult/index": { target: "/pages/operator/writeoff", coverage: "partial_replacement" },
  "/pages/admin/writeOffCard/index": { target: "/pages/operator/writeoff", coverage: "candidate_covered" },

  "/pages/annex/vip_paid/index": { target: "/pages/user/vipOpen", coverage: "candidate_covered" },
  "/pages/annex/vip_paid_active/index": { target: "/pages/annex/vip_active/index", coverage: "candidate_covered" },
  "/pages/annex/vip_paid_rights/index": { target: "/pages/user/vipRights", coverage: "candidate_covered" },
  "/pages/annex/vip_grade/index": { target: "/pages/user/level", coverage: "candidate_covered" },
  "/pages/annex/record_list/index": { target: "/pages/user/spendingRecords", coverage: "candidate_covered" },
  "/pages/annex/vip_grade_active/index": { target: "/pages/user/levelActivation", coverage: "candidate_covered" },
  "/pages/annex/vip_coupon/index": { target: "/pages/user/memberCoupons", coverage: "candidate_covered" },
  "/pages/annex/vip_clause/index": { target: "/pages/user/memberClause", coverage: "candidate_covered" },
  "/pages/annex/special/index": { target: "/pages/diy/detail", coverage: "candidate_covered" },

  "/pages/extension/invite_friend/index": { target: "/pages/user/inviteFriend", coverage: "candidate_covered" },
  "/pages/extension/customer_list/chat": { target: "/pages/user/kefu", coverage: "candidate_covered" },
  "/pages/extension/news_list/index": { target: "/pages/article/list", coverage: "candidate_covered" },
  "/pages/extension/news_details/index": { target: "/pages/article/detail", coverage: "candidate_covered" },

  "/pages/goods/goods_list/index": { target: "/pages/goods/list", coverage: "candidate_covered" },
  "/pages/goods/goods_search/index": {
    target: "/pages/goods/search",
    coverage: "candidate_covered",
    queryAliases: { searchVal: "keyword" },
  },
  "/pages/goods/order_pay_status/index": {
    target: "/pages/order/payResult",
    coverage: "partial_replacement",
    queryAliases: { order_id: "orderId", totalPrice: "amount" },
  },
  "/pages/goods/goods_comment_list/index": { target: "/pages/goods/commentList", coverage: "candidate_covered" },
  "/pages/goods/goods_comment_con/index": { target: "/pages/order/reply", coverage: "partial_replacement" },
  "/pages/goods/goods_comment_con/comment_con": { target: "/pages/goods/commentDetail", coverage: "candidate_covered" },
  "/pages/goods/goods_comment_con/lottery_comment": { target: "/pages/order/reply", coverage: "partial_replacement" },
  "/pages/goods/goods_logistics/index": { target: "/pages/order/express", coverage: "candidate_covered" },
  "/pages/goods/goods_return_list/index": { target: "/pages/order/refundList", coverage: "candidate_covered" },
  "/pages/goods/goods_return/index": { target: "/pages/order/refundApply", coverage: "candidate_covered" },
  "/pages/goods/order_details/index": { target: "/pages/goods/order_details/index", coverage: "partial_replacement" },
  "/pages/goods/order_list/index": { target: "/pages/order/list", coverage: "candidate_covered" },
  "/pages/goods/order_refund_goods/index": { target: "/pages/order/refundApply", coverage: "partial_replacement" },
  "/pages/goods/order_confirm/index": { target: "/pages/order/confirm", coverage: "candidate_covered" },
  "/pages/goods/lottery/grids/index": { target: "/pages/activity/lottery", coverage: "candidate_covered" },
  "/pages/goods/lottery/wheel/index": { target: "/pages/activity/lottery", coverage: "candidate_covered" },
  "/pages/goods/lottery/grids/record": { target: "/pages/activity/lotteryRecords", coverage: "candidate_covered" },
  "/pages/goods/order_after_details/index": { target: "/pages/goods/order_after_details/index", coverage: "partial_replacement" },
  "/pages/goods/goodsDiscover/index": { target: "/pages/goods/productCommunity", coverage: "partial_replacement" },

  "/pages/discover/discoverUser/index": { target: "/pages/discover/workspace", coverage: "partial_replacement" },
  "/pages/discover/discoverCreate/index": { target: "/pages/discover/workspace", coverage: "partial_replacement" },
  "/pages/discover/discoverDetails/index": { target: "/pages/discover/workspace", coverage: "partial_replacement" },
  "/pages/discover/discoverFollow/index": { target: "/pages/discover/people", coverage: "partial_replacement" },
} as const;

function aliasQuery(query: string, aliases: Readonly<Record<string, string>> | undefined): string {
  if (!query || !aliases) return query;
  return query.split("&").map((part) => {
    const separator = part.indexOf("=");
    const key = separator < 0 ? part : part.slice(0, separator);
    const targetKey = Object.prototype.hasOwnProperty.call(aliases, key) ? aliases[key] : key;
    return separator < 0 ? targetKey : `${targetKey}${part.slice(separator)}`;
  }).join("&");
}

function canonicalActivityId(value: string): string {
  if (!/^[1-9]\d{0,9}$/.test(value)) return "";
  const number = Number(value);
  return Number.isSafeInteger(number) && number <= 2_147_483_647 ? String(number) : "";
}

/** Old activity `id` is an activity identity, never an ordinary product id. */
function resolveLegacyActivityDetail(query: string): string {
  if (!query || query.length > 2_048) return "";
  const fields = new Map<string, string>();
  const spreadFields: string[] = [];
  try {
    for (const part of query.split("&")) {
      const separator = part.indexOf("=");
      if (separator < 1) return "";
      const key = decodeURIComponent(part.slice(0, separator));
      const value = decodeURIComponent(part.slice(separator + 1));
      if (key === "spid") spreadFields.push(value);
      if (key === "id" || key === "type" || key === "pink_id" || key === "pinkId") {
        if (fields.has(key)) return "";
        fields.set(key, value);
      }
    }
  } catch { return ""; }
  const id = canonicalActivityId(fields.get("id") ?? "");
  const type = fields.get("type");
  if (!id || !type) return "";
  if (type === "7") return `/pages/activity/newcomerDetail?id=${id}`;
  if (type === "1") return `/pages/activity/seckillDetail?id=${id}`;
  if (type === "6") return `/pages/activity/presaleDetail?id=${id}`;
  if (type === "4") {
    if (spreadFields.length > 1) return "";
    const spread = spreadFields.length ? canonicalActivityId(spreadFields[0]!) : "";
    if (spreadFields.length && !spread) return "";
    return `/pages/activity/integralDetail?id=${id}${spread ? `&spid=${spread}` : ""}`;
  }
  if (type === "3") {
    const groupA = fields.get("pink_id"), groupB = fields.get("pinkId");
    if (groupA !== undefined && groupB !== undefined) return "";
    const rawGroup = groupA ?? groupB;
    const group = rawGroup === undefined ? "" : canonicalActivityId(rawGroup);
    if (rawGroup !== undefined && !group) return "";
    return `/pages/activity/detail?id=${id}${group ? `&pinkId=${group}` : ""}`;
  }
  return "";
}

export function resolveRegisteredPageRoute(path: string, query = ""): string {
  if (path === '/pages/users/user_bill/index' || path === '/pages/user/balanceLogs') {
    if (query === '') return '/pages/user/balanceLogs';
    return query.length === 6 && /^type=[012]$/u.test(query) ? '/pages/user/balanceLogs?' + query : '';
  }
  if([publicReviewListPath,publicReviewDetailPath,legacyPublicReviewListPath,legacyPublicReviewDetailPath].includes(path)){
    const detail=path===publicReviewDetailPath||path===legacyPublicReviewDetailPath;
    try{return(detail?publicReviewDetailPath+'?id=':publicReviewListPath+'?productId=')+publicReviewQuery(query,detail);}catch{return '';}
  }
  if(path===buyerReviewLegacyPath||path==='/pages/order/reply'){
    try { const q=buyerReviewQuery(query,path===buyerReviewLegacyPath);return buyerReviewPageRoute(q); } catch { return ''; }
  }
  const exchange = legacyExchangeOrderList(path, query);
  if (exchange !== null) return exchange;
  if (path === '/pages/users/user_set/index' || path === '/pages/user/settings') return query === '' ? '/pages/user/settings' : '';
  if (path === '/pages/goods/goodsDiscover/index' || path === '/pages/goods/productCommunity') {
    const pattern = path === '/pages/goods/goodsDiscover/index' ? /^id=([1-9]\d{0,9})$/u : /^productId=([1-9]\d{0,9})$/u;
    const match = pattern.exec(query);
    return match && match[0] === query && Number(match[1]) <= 2_147_483_647 ? '/pages/goods/productCommunity?productId=' + match[1] : '';
  }
  if (path === '/pages/goods/order_details/index') {
    const match = /^order_id=([A-Za-z0-9_-]{1,32})$/u.exec(query);
    return match && match[0] === query ? path + '?' + query : '';
  }
  if (path === '/pages/goods/order_after_details/index') {
    const match = /^order_id=([A-Za-z0-9_-]{1,50})&isReturen=1$/u.exec(query);
    return match && match[0] === query ? path + '?' + query : '';
  }
  const community = resolveCommunityPageRoute(path, query);
  if (community !== null) return community;
  const work = resolveCustomerWorkPageRoute(path, query);
  if (work !== null) return work;
  if (path === '/pages/users/user_spread_user/index' && query) {
    if (query.length > 1024) return '';
    const values: Record<string, string> = {}; let invitation = false;
    try {
      for (const part of query.split('&')) {
        const offset = part.indexOf('='), key = decodeURIComponent(offset < 0 ? part : part.slice(0, offset));
        if (Object.prototype.hasOwnProperty.call(values, key)) return '';
        values[key] = decodeURIComponent(offset < 0 ? '' : part.slice(offset + 1));
        if (['scene', 'a', 'agent_code', 'agent_id', 'id', 'spid'].includes(key)) invitation = true;
      }
      if (invitation) return divisionStaffInviteReturnPath(parseDivisionStaffInviteRoute(values));
    } catch { return ''; }
  }
  if (path === "/pages/activity/goods_details/index") return resolveLegacyActivityDetail(query);
  if (path === "/pages/activity/integralDetail") return resolveLegacyActivityDetail(`${query}&type=4`);
  if (path === legacyInviteLotteryPath) {
    const invite = resolveLegacyInviteLotteryRoute(query);
    if (invite !== null) return invite;
  }
  const rule = LEGACY_ROUTE_RULES[path];
  const target = rule?.target ?? path;
  if (!REGISTERED_PAGE_ROUTES.has(target)) return "";
  const normalizedQuery = aliasQuery(query, rule?.queryAliases);
  return normalizedQuery ? `${target}?${normalizedQuery}` : target;
}
