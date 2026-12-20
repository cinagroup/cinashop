import request, { getData } from '@/utils/request';

export type PromotionMode = 1 | 2 | 3;
export type PromotionChannel = 'h5' | 'official' | 'routine';
export interface PromotionPreview {
  type: PromotionMode;
  uid: number;
  channel: PromotionChannel;
  product_id?: number;
  name?: string;
  link?: string;
  cover?: string;
  code?: string;
  scene_expires_at: number;
}
export async function publishedPromotion(type: PromotionMode, uid: number, channel: PromotionChannel,
  productId: number | undefined, signal: AbortSignal) {
  const invalid = () => new Error('推广内容无效或已过期');
  const id = (value?: number) => Number.isInteger(value) && value! > 0 && value! <= 2147483647;
  if (!id(uid) || ![1,2,3].includes(type) || !['h5','official','routine'].includes(channel)
    || (type === 1 && channel !== 'h5') || (type === 3 ? productId !== undefined : !id(productId))) throw invalid();
  const params = type === 3 ? { uid, channel } : { uid, channel, product_id:productId };
  const data = await getData<PromotionPreview>(request.get(`/agent/promoter/mode/${type}`, { params, signal }));
  if (!data || data.uid !== uid || data.type !== type || data.channel !== channel || data.product_id !== productId
    || !Number.isSafeInteger(data.scene_expires_at) || (data.scene_expires_at !== 0 && data.scene_expires_at * 1000 <= Date.now())
    || (type !== 3 && (typeof data.name !== 'string' || !data.name.trim()))) throw invalid();
  if (type === 1) {
    const link = new URL(data.link ?? '');
    if (link.protocol !== 'https:' || link.username || link.password || link.pathname !== '/' || link.search ||
      !/^#\/pages\/share\/landing\?q=[0-9a-f]{24}$/u.test(link.hash) || link.href !== data.link) throw invalid();
  } else if (typeof data.code !== 'string' || !/^data:image\/(?:gif|jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/u.test(data.code)) throw invalid();
  if (type === 2 && (typeof data.cover !== 'string' || /[\s\\]/u.test(data.cover) ||
    !/^(?:\/(?!\/)|https:\/\/)/u.test(data.cover))) throw invalid();
  return data;
}
