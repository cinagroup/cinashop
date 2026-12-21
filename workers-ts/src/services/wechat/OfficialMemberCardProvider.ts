import type { Env } from '@/env';
import { buildWechatCard, type Bonus, type WechatCardForm } from '@/services/admin/AdminWechatCardForm';
import { parseLevelActivationJson } from '@/services/admin/AdminLevelActivationInput';
import { readLegacyShareProvider } from '@/services/other/LegacyShareProviderRead';
import { ServiceUnavailableException } from '@/utils/errors';
import type { OfficialAccountCredentials } from './OfficialAccountRuntimeConfig';
import { readOfficialShareAccessToken } from './OfficialAccountShareAccessToken';
import { directoryTokenTransport } from './WechatDirectoryTransport';
import { followRasterMatches } from './WechatFollowPosterService';

export class CardChannelRefused extends Error {}
// Only known credential or account permission refusals before activation
// can rule out a card change. Never infer this from an arbitrary error code.
const denied = new Set([40001, 40013, 40125, 40164, 42001, 48001]);
const unavailable = () => new ServiceUnavailableException('微信公众号未确认会员卡操作，请核对渠道记录');
export const validCardId = (id: unknown): id is string => typeof id === 'string' && /^[a-zA-Z0-9_-]{9,50}$/u.test(id);

async function image(url: string) {
  const response = await readLegacyShareProvider(fetch, url, { method: 'GET' },
    { timeout: 6000, json: 0, image: 1024 * 1024 });
  const type = /\.png$/iu.test(url) ? 'image/png' : 'image/jpeg';
  const bytes = await response.arrayBuffer();
  if (response.status !== 200 || response.headers.get('content-type')?.split(';')[0].toLowerCase() !== type ||
      !followRasterMatches(new Uint8Array(bytes), type)) throw unavailable();
  const body = new FormData();
  body.set('media', new Blob([bytes], { type }), type === 'image/png' ? 'card.png' : 'card.jpg');
  return body;
}

// No retry after any mutation. A missing, contradictory or ambiguous receipt
// leaves the durable reservation in place, including after successful creation.
export async function publishMemberCard(env: Env, credentials: OfficialAccountCredentials, form: WechatCardForm,
  target: { cardId: string; bonus: null } | { cardId: ''; bonus: Bonus }, recheck: () => Promise<void>) {
  const controller = new AbortController(), deadline = Date.now() + 8000;
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const token = await readOfficialShareAccessToken(env, credentials, directoryTokenTransport(controller.signal, deadline));
    if (controller.signal.aborted || !/^[\x21-\x7e]{1,4096}$/u.test(token)) throw unavailable();
    clearTimeout(timer);
    async function submit(path: string, data: FormData | Record<string,unknown>) {
      const url = new URL(path, 'https://api.weixin.qq.com');
      url.searchParams.set('access_token', token);
      const upload = data instanceof FormData;
      const response = await readLegacyShareProvider(fetch, url, {
        method: 'POST', body: upload ? data : JSON.stringify(data),
        headers: upload ? undefined : { 'content-type': 'application/json' },
      }, { timeout: 8000, json: 32768, image: 0 });
      if (!/^(application\/json|text\/plain)(;|$)/iu.test(response.headers.get('content-type') ?? '')) throw unavailable();
      if (response.status !== 200) throw unavailable();
      const value = parseLevelActivationJson(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
        .decode(await response.arrayBuffer()));
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw unavailable();
      const result = value as Record<string,unknown>;
      if ((upload || path === '/card/create' || path === '/card/update') &&
          typeof result.errcode === 'number' && denied.has(result.errcode) &&
          typeof result.errmsg === 'string' && result.errmsg.trim() && result.errmsg.trim().toLowerCase() !== 'ok' &&
          Object.keys(result).every(k => k === 'errcode' || k === 'errmsg')) throw new CardChannelRefused();
      const accepted = result.errcode === 0 || (upload && result.errcode === undefined);
      if (!accepted || (result.errmsg !== undefined && result.errmsg !== 'ok')) throw unavailable();
      return result;
    }
    const logoImage = await image(form.logo);
    const backgroundImage = form.background ? await image(form.background) : null;
    async function upload(body: FormData) {
      await recheck();
      const result = await submit('/cgi-bin/material/add_material?type=image', body);
      if (typeof result.media_id !== 'string' || !/^[A-Za-z0-9_-]{1,256}$/u.test(result.media_id)) throw unavailable();
      return result.media_id;
    }
    const logo = await upload(logoImage);
    const background = backgroundImage ? await upload(backgroundImage) : '';
    const { attributes, stored } = buildWechatCard(form, { logo, background }, target.bonus);
    await recheck();
    let cardId = target.cardId;
    if (target.bonus) {
      const created = await submit('/card/create', { card: { card_type: 'MEMBER_CARD', member_card: attributes } });
      if (!validCardId(created.card_id)) throw unavailable();
      cardId = created.card_id;
      await recheck();
      const activation = await submit('/card/membercard/activateuserform/set', {
        card_id: cardId,
        required_form: { can_modify: false, common_field_id_list: ['USER_FORM_INFO_FLAG_MOBILE'] },
        optional_form: { can_modify: false, common_field_id_list: ['USER_FORM_INFO_FLAG_BIRTHDAY'] },
      });
      if (activation.card_id !== undefined && activation.card_id !== cardId) throw unavailable();
    } else {
      if (!validCardId(cardId)) throw unavailable();
      const updated = await submit('/card/update', { card_id: cardId, member_card: attributes });
      if (updated.card_id !== undefined && updated.card_id !== cardId) throw unavailable();
    }
    return { cardId, especial: stored };
  } catch (error) {
    if (error instanceof CardChannelRefused) throw error;
    throw unavailable();
  } finally { clearTimeout(timer); }
}
