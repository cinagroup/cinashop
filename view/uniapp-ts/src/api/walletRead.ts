import { createUserCenterRequests } from '@/api/userCenter';
import { shanghaiDay } from '@/utils/distributionReportFilters';

export type WalletDirection = 0 | 1 | 2;
export const WALLET_PAGE_SIZE = 15, WALLET_MAX_PAGE = 1000;
export interface WalletOverview {
  owner_uid: number; now_money: string; credited_total: string; debited_total: string;
  balance_enabled: boolean; recharge_enabled: boolean;
}
export interface WalletHistoryQuery { type: WalletDirection; page: number; limit: 15 }
export interface WalletHistoryRow {
  id: number; pm: 0 | 1; title: string; number: string; month: string; day: string; add_time: string; posted: boolean;
}
export interface WalletHistoryPage { owner_uid: number; query: WalletHistoryQuery; list: WalletHistoryRow[]; count: number }
const invalid = (): never => { throw Error('钱包数据响应不完整，请重新读取'); };
const object = (v: unknown): Record<string, unknown> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : invalid();
function keys(v: Record<string, unknown>, expected: string) { if (Object.keys(v).sort().join(',') !== expected) invalid(); }
const integer = (v: unknown, min = 0, max = 2147483647): number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max ? v : invalid();
function cents(v: unknown, total = false, signed = false): string {
  if (typeof v !== 'string' || v !== v.trim() || v === '-0.00'
    || !(total ? /^-?(?:0|[1-9]\d{0,11})\.\d{2}$/u : /^-?(?:0|[1-9]\d{0,9})\.\d{2}$/u).test(v)
    || !signed && v.startsWith('-')) return invalid();
  return v;
}
export function walletMoney(value: string): string { return value.startsWith('-') ? '-¥' + value.slice(1) : '¥' + value; }
export function walletMovement(row: WalletHistoryRow): string {
  return (row.number === '0.00' ? '¥' : row.pm === 1 ? '+¥' : '-¥') + row.number;
}
export function decodeWalletOverview(value: unknown, owner: number): WalletOverview {
  const v = object(value); keys(v, 'balance_enabled,credited_total,debited_total,now_money,owner_uid,recharge_enabled,version');
  if (v.version !== 1 || integer(v.owner_uid, 1) !== owner || typeof v.balance_enabled !== 'boolean'
    || typeof v.recharge_enabled !== 'boolean' || v.recharge_enabled && !v.balance_enabled) return invalid();
  return { owner_uid: owner, now_money: cents(v.now_money, false, true), credited_total: cents(v.credited_total, true, true),
    debited_total: cents(v.debited_total, true, true), balance_enabled: v.balance_enabled, recharge_enabled: v.recharge_enabled };
}
function dateFields(row: Record<string, unknown>): Pick<WalletHistoryRow, 'month' | 'day' | 'add_time'> {
  const { month, day, add_time: minute } = row;
  if (month === '' && day === '' && minute === '') return { month, day, add_time: minute };
  if (typeof month !== 'string' || month.length !== 7 || typeof day !== 'string' || day.length !== 10 || !/^\d{4}-\d{2}-\d{2}$/u.test(day)
    || month !== day.slice(0, 7) || typeof minute !== 'string' || minute.length !== 16 || !/^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}$/u.test(minute)
    || minute.slice(0, 10) !== day.replaceAll('-', '/')) return invalid();
  const time = minute.slice(11);
  if (Number(time.slice(0, 2)) > 23 || Number(time.slice(3)) > 59) return invalid();
  const stamp = Date.parse(day + 'T' + time + ':00+08:00') / 1000;
  if (!Number.isSafeInteger(stamp) || stamp < 0 || stamp > 2147483647 || shanghaiDay(stamp * 1000) !== day) return invalid();
  return { month, day, add_time: minute };
}
export function decodeWalletHistory(value: unknown, owner: number, query: WalletHistoryQuery): WalletHistoryPage {
  const v = object(value); keys(v, 'count,limit,list,owner_uid,page,type,version');
  if (v.version !== 1 || integer(v.owner_uid, 1) !== owner || ![0, 1, 2].includes(query.type)
    || integer(query.page, 1, WALLET_MAX_PAGE) !== query.page || query.limit !== WALLET_PAGE_SIZE
    || v.type !== query.type || v.page !== query.page || v.limit !== query.limit || !Array.isArray(v.list)) return invalid();
  const count = integer(v.count);
  if (v.list.length !== Math.min(query.limit, Math.max(0, count - (query.page - 1) * query.limit))) return invalid();
  const list = Array.from(v.list, (value): WalletHistoryRow => {
    const row = object(value); keys(row, 'add_time,day,id,month,number,pm,posted,title');
    if (row.pm !== 0 && row.pm !== 1 || query.type === 1 && row.pm !== 0 || query.type === 2 && row.pm !== 1
      || typeof row.title !== 'string' || [...row.title].length > 64 || row.title !== row.title.trim()
      || /[\u0000-\u001f\u007f]/u.test(row.title) || typeof row.posted !== 'boolean') return invalid();
    return { id: integer(row.id, 1), pm: row.pm, title: row.title, number: cents(row.number), posted: row.posted, ...dateFields(row) };
  });
  if (list.some((row, index) => index > 0 && list[index - 1].id <= row.id)) return invalid();
  return { owner_uid: owner, query: { ...query }, list, count };
}
export function createWalletRequests(current: () => boolean) {
  const scope = createUserCenterRequests(current);
  return { ...scope,
    overview: async () => decodeWalletOverview(await scope.request('v2/user/wallet_overview', 'GET', {}, true), scope.owner.uid),
    history: async (query: WalletHistoryQuery) => decodeWalletHistory(
      await scope.request('v2/user/wallet_history', 'GET', { ...query }, true), scope.owner.uid, query),
  };
}
export type WalletRequests = ReturnType<typeof createWalletRequests>;
