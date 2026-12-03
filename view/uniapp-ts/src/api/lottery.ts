import { ordinaryWechatBrowser } from "@/utils/ordinaryWechatShare";
import { http } from "@/utils/request";

export interface LotteryPrize {
  id: number;
  type: number;
  lottery_id: number;
  name: string;
  prompt: string;
  image: string;
}

export interface LotteryInfo {
  id: number;
  type: number;
  name: string;
  desc: string;
  image: string;
  factor: number;
  factor_num: number;
  lottery_num: number;
  todayCount: number;
  totalCount: number;
  content: string;
  prize: LotteryPrize[];
  is_content: number;
  is_all_record: number;
  is_personal_record: number;
  all_record: LotteryWinner[];
  user_record: LotteryWinner[];
  cache_time: number;
}

/** Winner summaries from the current activity's info response. */
export interface LotteryWinner {
  id: number;
  uid: number;
  lottery_id: number;
  add_time: string;
  user: { nickname: string };
  prize: LotteryPrize;
}

export interface LotteryRecord {
  id: number;
  uid: number;
  type: number;
  prize?: LotteryPrize & { product_id?: number };
  prize_info?: LotteryPrize & { product_id?: number };
  isReceive?: number;
  is_receive?: number;
  isDeliver?: number;
  is_deliver?: number;
  receive_time?: string;
  deliver_time?: string;
  receive_info?: unknown;
  deliver_info?: unknown;
  addTime?: number;
  add_time?: number | string;
}

export function apiLotteryInfo(factor = 1): Promise<LotteryInfo | []> {
  return http.get<LotteryInfo | []>(`/v2/lottery/info/${factor}`);
}

type DrawResult = (LotteryPrize & { lottery_record_id: number; is_receive: number }) | { code: "subscribe"; url: string };

export function apiLotteryDraw(id: number, factor: number): Promise<DrawResult> {
  const options = ordinaryWechatBrowser() ? { headers: { "Form-type": "wechat" } } : undefined;
  return http.post("/v2/lottery", { id, type: factor }, options);
}

export function apiLotteryReceive(data: { id: number; name?: string; phone?: string; address?: string; mark?: string }): Promise<null> {
  return http.post<null>("/v2/lottery/receive", data);
}

export function apiLotteryRecords(page = 1, limit = 20): Promise<LotteryRecord[]> {
  return http.get<LotteryRecord[]>("/v2/lottery/record", { page, limit });
}
