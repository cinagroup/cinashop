import request, { getData } from '@/utils/request';
import { getToken } from '@/utils/auth';

const invalid = () => Error('一号通账号响应无效');
function current(signal: AbortSignal) {
  const token = getToken();
  if (!token || signal.aborted) throw invalid();
  return () => {
    if (signal.aborted || token !== getToken()) throw invalid();
  };
}
function quota(input: { num: number; surp: number; open: number }) {
  if (![0, 1].includes(input?.open) || ![input.num, input.surp].every(n => Number.isSafeInteger(n) && n >= 0)) throw invalid();
  return { num: input.num, surp: input.surp, open: input.open };
}
type Quota = ReturnType<typeof quota>;
type Account = { account: string; phone: string; consume: string; query: Quota; copy: Quota; dump: Quota; sms: Quota & { sign: string } };

export async function serviceAccount(signal: AbortSignal): Promise<Account> {
  const verify = current(signal);
  const data = await getData<Account>(request.get('/serve/info', { signal }));
  verify();
  if (typeof data?.account !== 'string' || !/^(?:1[3-9]\d\*{4}\d{4}|\*{4}[\w.@-]{4})$/u.test(data.account) ||
    typeof data.phone !== 'string' || (data.phone && !/^1[3-9]\d\*{4}\d{4}$/u.test(data.phone)) ||
    typeof data.consume !== 'string' || !/^(?:0|[1-9]\d{0,13})(?:\.\d{1,2})?$/u.test(data.consume) ||
    typeof data.sms?.sign !== 'string' || data.sms.sign.length > 128 || /[<>\p{Cc}\p{Cf}]|\d{11}/u.test(data.sms.sign)) throw invalid();
  return { account: data.account, phone: data.phone, consume: data.consume, sms: { ...quota(data.sms), sign: data.sms.sign },
    query: quota(data.query), dump: quota(data.dump), copy: quota(data.copy) };
}

export async function serviceDumpOpen(signal: AbortSignal) {
  const verify = current(signal);
  const data = await getData<{ isOpen: boolean }>(request.get('/serve/dump_open', { signal }));
  verify();
  if (typeof data?.isOpen !== 'boolean') throw invalid();
  return data.isOpen;
}
