import request, { getData } from '@/utils/request';
import { getAdminSession, getToken } from '@/utils/auth';
import type { serviceMeals } from './onePassMeals';

type Meal = Awaited<ReturnType<typeof serviceMeals>>[number];
type Reply = { request_id: string; code_url: string; display_until: number };
export function mealGrants(type: Meal['type']) {
  return ['express.manage','waybill.manage','serve_account.view','serve_meals.view','serve_meal_code.manage',
    ...(type === 'sms' ? ['notification.manage','sms_account.view'] :
      type === 'copy' ? ['product.manage','product_collect.manage'] : [])];
}

export async function issueMealCode(item: Meal, channel: 'weixin' | 'alipay', signal: AbortSignal) {
  const { type, id: meal_id, price, num } = item;
  const token = getToken(), session = localStorage.getItem('admin_session'), id = crypto.randomUUID();
  const body = JSON.stringify({ type, meal_id, num, price, pay_type: channel });
  const invalid = () => Error('取码申请或登录状态已变化');
  function check() {
    const current = getAdminSession();
    if (!token || signal.aborted || token !== getToken() || session !== localStorage.getItem('admin_session') ||
      current?.userInfo.division_id !== 0 || (current.userInfo.level !== 0 &&
        !mealGrants(type).every(key => current.uniqueAuth.includes(key)))) throw invalid();
  }
  check();
  const data = await getData<Reply>(request.post('/serve/pay_meal', body, {
    signal, headers: { 'Content-Type':'application/json', 'Idempotency-Key':id,
      'X-Admin-Confirmed':['onepass-meal',type,meal_id,num,price,channel,id].join(':') },
    transformRequest:[(_:unknown, headers:Record<string,unknown>) => {
      check();
      if (headers['Authori-zation'] !== 'Bearer ' + token) throw invalid();
      return body;
    }],
  }));
  check();
  const { code_url, display_until } = data;
  const now = Date.now()/1000;
  if (data.request_id !== id || !Number.isSafeInteger(display_until) || display_until <= now || display_until > now + 86400 ||
    typeof code_url !== 'string' || code_url.length > 262144 ||
    !((code_url.length <= 2048 && /^https:\/\/sms\.crmeb\.net\/[A-Za-z0-9_/-][A-Za-z0-9_./-]*(?:\?[A-Za-z0-9_=&-]+)?$/u.test(code_url)
      && new URL(code_url).href === code_url) || /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/u.test(code_url)))
    throw invalid();
  return { code_url, display_until };
}
