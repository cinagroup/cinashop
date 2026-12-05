import { http } from '@/utils/request';

/** An invitation to browse an issue, not an owned coupon or a claim receipt. */
export interface HomeCouponCard {
  id: number; title: string; benefit: string; threshold: string; validity: string;
}
export type HomeCouponKind = 'daily' | 'newcomer';
export interface HomeCouponResult { cards: HomeCouponCard[]; show: boolean }

const invalid = () => Error('优惠券发现资料无效');
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid();
  return value as Record<string, unknown>;
}
function integer(value: unknown, min: number, max = 2147483647): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) throw invalid();
  return value;
}
function cents(value: unknown, positive = false): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw invalid();
  const decimal = String(value);
  if (!/^(0|[1-9]\d{0,9})(?:\.\d{1,2})?$/u.test(decimal)) throw invalid();
  const [whole, fraction = ''] = decimal.split('.');
  const result = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (positive && result <= 0) throw invalid();
  return result;
}
function yuan(c: number): string { return Math.floor(c / 100) + '.' + String(c % 100).padStart(2, '0'); }
function discount(c: number): string {
  // Legacy coupon_price=85 means 8.5折; scale with integer arithmetic.
  if (c > 10_000) throw invalid();
  const fraction = String(c % 1000).padStart(3, '0').replace(/0+$/u, '');
  return Math.floor(c / 1000) + (fraction ? '.' + fraction : '') + '折';
}
function date(value: unknown): string | null {
  if (value === 0) return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) throw invalid();
  const time = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(time.getTime()) || time.toISOString().slice(0, 10) !== value) throw invalid();
  return value;
}
function card(value: unknown): HomeCouponCard {
  const row = object(value), id = integer(row.id, 1), kind = integer(row.coupon_type, 1, 2);
  const title = row.coupon_title;
  if (typeof title !== 'string' || !title.trim() || [...title].length > 255 || /[\u0000-\u001f\u007f]/u.test(title)) throw invalid();
  const amount = cents(row.coupon_price, true), minimum = cents(row.use_min_price);
  const days = integer(row.coupon_time, 0), start = date(row.start_time), end = date(row.end_time);
  if (start && end && start > end) throw invalid();
  return { id, title, benefit: kind === 1 ? '¥' + yuan(amount) : discount(amount),
    threshold: minimum ? '满 ¥' + yuan(minimum) + ' 可用' : '无门槛',
    validity: days ? '领取后 ' + days + ' 天内可用' : start ? '发放期 ' + start + (end ? ' 至 ' + end : ' 起，结束日期未指定') : end ? '发放期截止 ' + end : '发放日期未指定' };
}
export function decodeHomeCouponDiscovery(value: unknown, kind: HomeCouponKind): HomeCouponResult {
  const result = object(value);
  // The current legacy routes emit an image field; intentionally never render
  // it, rule markup, product metadata, or any unvalidated nested fields.
  if (typeof result.image !== 'string' || !Array.isArray(result.list)
    || result.list.length > (kind === 'daily' ? 10 : 1000)) throw invalid();
  const show = kind === 'daily' ? true : integer(result.show, 0, 1) === 1;
  const cards = result.list.map(card);
  if (new Set(cards.map(item => item.id)).size !== cards.length) throw invalid();
  return { cards, show };
}

/** Captured shopper bearer, but advisory failures must not redirect or clear
 * global login state. The homepage owns actor/day/route adoption. */
export async function readHomeCouponDiscovery(kind: HomeCouponKind, currentToken: string): Promise<HomeCouponResult> {
  if (!currentToken) throw invalid();
  const path = kind === 'daily' ? '/v2/get_today_coupon' : '/v2/new_coupon';
  const payload = await http.get<unknown>(path, {}, {
    noAuth: true, headers: { 'Authori-zation': 'Bearer ' + currentToken },
  });
  return decodeHomeCouponDiscovery(payload, kind);
}
