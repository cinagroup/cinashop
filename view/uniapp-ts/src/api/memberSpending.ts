import { createUserCenterRequests } from '@/api/userCenter';
import { shanghaiDay } from '@/utils/distributionReportFilters';

export const MEMBER_SPENDING_PREVIEW_LIMIT = 5, MEMBER_SPENDING_HISTORY_LIMIT = 15, MEMBER_SPENDING_MAX_PAGE = 1000;
export interface MemberSpendingRange { start: number; stop: number }
export interface MemberSpendingQuery extends MemberSpendingRange { page: number; limit: 5 | 15 }
export interface MemberSpendingRow { id: number; type: 1 | 7; price: string; day: string; add_time: string; title: '商城购物' | '购买会员' }
export interface MemberSpendingPage { owner_uid: number; query: MemberSpendingQuery; list: MemberSpendingRow[]; count: number }
const invalid = (): never => { throw Error('消费记录响应不完整，请重新读取'); };
const object = (v: unknown): Record<string, unknown> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : invalid();
const integer = (v: unknown, min = 0, max = 2147483647): number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max ? v : invalid();
function keys(v: Record<string, unknown>, expected: string) { if (Object.keys(v).sort().join(',') !== expected) invalid(); }
export function validateMemberSpendingRange(range: MemberSpendingRange): MemberSpendingRange {
  const { start, stop } = range;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(stop) || start < 0 || stop < 0 || stop > 2147483647
    || start !== 0 && (start > stop || start % 86400 !== 57600 || stop % 86400 !== 57599)
    || start === 0 && stop !== 0) throw Error('请选择有效的上海日期范围');
  return { start, stop };
}
function validTime(day: unknown, minute: unknown, query: MemberSpendingQuery): { day: string; add_time: string } {
  if (day === '' && minute === '' && query.start === 0) return { day, add_time: minute };
  if (typeof day !== 'string' || day.length !== 10 || !/^\d{4}-\d{2}-\d{2}$/u.test(day) || typeof minute !== 'string'
    || minute.length !== 16 || !/^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}$/u.test(minute)
    || minute.slice(0, 10) !== day.replaceAll('-', '/')) return invalid();
  const time = minute.slice(11), hour = Number(time.slice(0, 2)), min = Number(time.slice(3));
  if (hour > 23 || min > 59) return invalid();
  const stamp = Date.parse(day + 'T' + time + ':00+08:00') / 1000;
  if (!Number.isSafeInteger(stamp) || stamp < 0 || stamp > 2147483647 || shanghaiDay(stamp * 1000) !== day
    || query.start > 0 && (stamp < query.start || stamp > query.stop)) return invalid();
  return { day, add_time: minute };
}
export function memberSpendingAmount(price: string): string {
  // Backend supplies a nonnegative purchase magnitude, never a signed credit.
  // A genuine zero is distinguishable from an unavailable record.
  return (price === '0.00' ? '¥' : '-¥') + price;
}
export function decodeMemberSpending(value: unknown, owner: number, query: MemberSpendingQuery): MemberSpendingPage {
  const v = object(value);
  keys(v, 'count,limit,list,owner_uid,page,start,stop,version');
  if (v.version !== 1 || integer(v.owner_uid, 1) !== owner || integer(query.page, 1, MEMBER_SPENDING_MAX_PAGE) !== query.page
    || query.limit !== MEMBER_SPENDING_PREVIEW_LIMIT && query.limit !== MEMBER_SPENDING_HISTORY_LIMIT
    || !Array.isArray(v.list) || v.page !== query.page || v.limit !== query.limit || v.start !== query.start || v.stop !== query.stop) return invalid();
  validateMemberSpendingRange(query);
  const count = integer(v.count);
  if (v.list.length !== Math.min(query.limit, Math.max(0, count - (query.page - 1) * query.limit))) return invalid();
  const list = Array.from(v.list, (value): MemberSpendingRow => {
    const row = object(value); keys(row, 'add_time,day,id,price,title,type,type_name');
    if (row.type !== 1 && row.type !== 7 || typeof row.price !== 'string' || row.price !== row.price.trim()
      || !/^(?:0|[1-9]\d{0,9})\.\d{2}$/u.test(row.price)) return invalid();
    const title = row.type === 1 ? '商城购物' as const : '购买会员' as const;
    if (row.title !== title || row.type_name !== title) return invalid();
    return { id: integer(row.id, 1), type: row.type, price: row.price, title, ...validTime(row.day, row.add_time, query) };
  });
  if (list.some((row, index) => index > 0 && list[index - 1].id <= row.id)) return invalid();
  return { owner_uid: owner, query: { ...query }, list, count };
}
export function createMemberSpendingRequests(current: () => boolean, query: MemberSpendingQuery) {
  const scope = createUserCenterRequests(current);
  return { ...scope, read: async () => decodeMemberSpending(
    await scope.request('v2/user/spending_records', 'GET', { ...query }, true), scope.owner.uid, query) };
}
export type MemberSpendingRequests = ReturnType<typeof createMemberSpendingRequests>;
