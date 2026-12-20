import type { Env } from '@/env';
import { integralPublicH5Origin } from '@/services/activity/IntegralProductDetailData';
import { readLegacyShareProvider } from '@/services/other/LegacyShareProviderRead';
import { readOfficialShareAccessToken } from '@/services/wechat/OfficialAccountShareAccessToken';
import { directoryTokenTransport, readDirectoryEnvelope } from '@/services/wechat/WechatDirectoryTransport';
import { followImportedImageUrl } from '@/services/wechat/WechatFollowPosterService';
import { ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { parseLevelActivationJson } from './AdminLevelActivationInput';
import type { pushSnapshotInTx } from './AdminWechatPushAudience';

type Snapshot = Awaited<ReturnType<typeof pushSnapshotInTx>>;
export function firstArticle(env: Env, { news }: Snapshot) {
  const first = news.articles[0], origin = integralPublicH5Origin(env.PUBLIC_H5_ORIGIN);
  if (!origin || /\.(?:local|internal|localhost|test|invalid)$/iu.test(origin)) {
    throw new ServiceUnavailableException('请配置商城 H5 地址');
  }
  const title = first.title.trim(), description = first.synopsis ?? '';
  if (!first.content.trim() || title.length > 128 || description.length > 512 ||
      /[\u0000-\u001f\u007f]/u.test(title + description)) throw new ValidateException('请检查首篇图文的标题、摘要和正文');
  let image: string;
  try { image = followImportedImageUrl(first.image_input[0], env); }
  catch { throw new ValidateException('请使用商城上传目录或已配置媒体域名下的公开封面'); }
  return { id: first.id, title, description, image, url: origin + '/#/pages/article/detail?id=' + first.id };
}

export async function preparePush(env: Env, snapshot: Snapshot, index: number) {
  const { openid, unionid, since } = snapshot.audience[index];
  const { title, description, image, url } = firstArticle(env, snapshot);
  const controller = new AbortController(), deadline = Date.now() + 8000;
  const timer = setTimeout(() => controller.abort(), 8000);
  let token: string;
  try {
    token = await readOfficialShareAccessToken(env, snapshot.credentials, directoryTokenTransport(controller.signal, deadline));
    if (!/^[\x21-\x7e]{1,4096}$/u.test(token) || controller.signal.aborted) throw Error();
    const profile = new URL('https://api.weixin.qq.com/cgi-bin/user/info/batchget');
    profile.searchParams.set('access_token', token);
    const response = await fetch(profile, { method: 'POST', signal: controller.signal, redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_list: [{ openid, lang: 'zh_CN' }] }) });
    const { user_info_list: rows } = await readDirectoryEnvelope(response, 65536);
    if (Date.now() >= deadline || !Array.isArray(rows) || rows.length !== 1 || rows[0]?.openid !== openid ||
        rows[0].subscribe !== 1 || rows[0].subscribe_time !== since ||
        (rows[0].unionid === undefined ? '' : rows[0].unionid) !== unionid) throw Error();
  } catch {
    throw new ServiceUnavailableException('微信未能确认当前会员的关注记录，请核对后再试');
  } finally { clearTimeout(timer); }

  // Keep the exact verified account token for this one submission. Never refresh
  // or retry after dispatch, including on timeouts and ambiguous acknowledgements.
  const endpoint = new URL('https://api.weixin.qq.com/cgi-bin/message/custom/send');
  endpoint.searchParams.set('access_token', token);
  const body = JSON.stringify({ msgtype: 'news', touser: openid, news: {
    articles: [{ title, description, url, picurl: image }],
  } });
  return async (): Promise<'accepted' | 'rejected' | 'unknown'> => {
    try {
      const response = await readLegacyShareProvider(fetch, endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
      }, { json: 65536, image: 0, timeout: 8000 });
      const mime = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
      if (response.status !== 200 || (mime !== 'application/json' && mime !== 'text/plain')) return 'unknown';
      const data = parseLevelActivationJson(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await response.arrayBuffer()));
      if (!data || typeof data !== 'object' || Array.isArray(data) || !('errcode' in data)) return 'unknown';
      const message = 'errmsg' in data ? data.errmsg : undefined;
      if (data.errcode === 0 && (message === undefined || message === 'ok')) return 'accepted';
      if (typeof data.errcode === 'number' && Number.isSafeInteger(data.errcode) && data.errcode > 0 &&
          data.errcode <= 2147483647 && !('msgid' in data) &&
          (message === undefined || (typeof message === 'string' && message.trim() && message.trim().toLowerCase() !== 'ok'))) {
        return 'rejected';
      }
    } catch { /* No provider details in errors or audit rows. */ }
    return 'unknown';
  };
}
