import request, { getData } from '@/utils/request';
import { getToken } from '@/utils/auth';

export type WechatMemberCardForm = {
  brand_name: string; title: string; logo_url: string; service_phone: string;
  background_pic_url?: string; color?: string; notice?: string; description?: string;
  center_title?: string; center_sub_title?: string; center_url?: string; prerogative?: string;
  custom_cell?: Array<{ name: string; tips?: string; url: string }>;
};

// The caller owns the confirmation and retains this UUID across uncertain responses.
export async function saveWechatMemberCard(form: WechatMemberCardForm, id: string, signal: AbortSignal) {
  const token = getToken();
  if (!token || signal.aborted || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(id))
    throw Error('请确认会员卡保存请求');
  const body = JSON.stringify(form);
  const headers = { 'Idempotency-Key': id, 'X-Admin-Confirmed': 'wechat-card-save',
    'Cache-Control': 'no-store', 'Content-Type': 'application/json' };
  const options = { headers, signal, transformRequest: [(_: unknown, outgoing: Record<string, unknown>) => {
    if (signal.aborted || token !== getToken() || outgoing['Authori-zation'] !== 'Bearer ' + token) throw Error('登录已过期');
    return body;
  }] };
  const result = await getData<null>(request.post('/app/wechat/card', undefined, options));
  if (signal.aborted || token !== getToken() || result !== null) throw Error('请核对会员卡保存结果');
}
