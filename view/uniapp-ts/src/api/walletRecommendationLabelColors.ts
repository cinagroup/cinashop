import { http } from '@/utils/request';
import { decodeWalletRecommendationsV4, type WalletRecommendationWithActivityFrame } from '@/api/walletRecommendationActivityFrames';
import type { WalletRecommendationIconLabel } from '@/api/walletRecommendationLabelIcons';
import { WALLET_RECOMMENDATION_LIMIT, WALLET_RECOMMENDATION_MAX_PAGE } from '@/api/walletRecommendations';

interface OpaqueRgb { r: number; g: number; b: number }
export interface WalletLabelPalette {
  text: OpaqueRgb; background: OpaqueRgb; border: OpaqueRgb | null;
}
export type WalletLabelPaletteStyle = Readonly<{
  color: string; backgroundColor: string; borderColor: string;
}>;
export interface WalletRecommendationColorLabel extends WalletRecommendationIconLabel {
  palette: WalletLabelPalette | null;
}
export interface WalletRecommendationWithLabelColors extends Omit<WalletRecommendationWithActivityFrame, 'labels'> {
  labels: WalletRecommendationColorLabel[];
}
export interface WalletRecommendationColorPage { page: number; count: number; list: WalletRecommendationWithLabelColors[] }

const invalid = (): never => { throw Error('推荐商品响应无效，请重新读取'); };
const object = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
const exact = (row: Record<string, unknown>, keys: string) => Object.keys(row).sort().join(',') === keys;
const positive = (value: unknown, max = 2147483647): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= max;
const channel = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 255;

function opaqueRgb(value: unknown): OpaqueRgb {
  const rgb = object(value);
  if (!rgb || !exact(rgb, 'b,g,r') || !channel(rgb.r) || !channel(rgb.g) || !channel(rgb.b)) return invalid();
  return { r: rgb.r, g: rgb.g, b: rgb.b };
}
function luminance(rgb: OpaqueRgb): number {
  const linear = (value: number) => {
    const srgb = value / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(rgb.r) + 0.7152 * linear(rgb.g) + 0.0722 * linear(rgb.b);
}
function palette(value: unknown, styleType: unknown): WalletLabelPalette | null {
  if (value === null) return null;
  if (styleType !== 1) return invalid();
  const raw = object(value);
  if (!raw || !exact(raw, 'background,border,text')) return invalid();
  const text = opaqueRgb(raw.text), background = opaqueRgb(raw.background), border = raw.border === null ? null : opaqueRgb(raw.border);
  const textL = luminance(text), backgroundL = luminance(background);
  // Independently enforce an unrounded readable foreground/background pair.
  // A bounded but unreadable pair cannot override the existing safe preset.
  if ((Math.max(textL, backgroundL) + 0.05) / (Math.min(textL, backgroundL) + 0.05) < 4.5) return null;
  return { text, background, border };
}

/** Fixed local style properties; no stored raw CSS, dynamic property names,
 * external resource or arbitrary string enters the rendered text branch. */
export function walletLabelPaletteStyle(value: WalletLabelPalette | null): WalletLabelPaletteStyle | null {
  if (!value) return null;
  const hex = (rgb: OpaqueRgb) => '#' + [rgb.r, rgb.g, rgb.b].map(channel => channel.toString(16).padStart(2, '0')).join('');
  return { color: hex(value.text), backgroundColor: hex(value.background), borderColor: value.border === null ? 'transparent' : hex(value.border) };
}

/** Explicit version 5 enriches only already admitted text labels. Validate
 * all new exact keys and RGB shape, then delegate the previous representation
 * to unchanged v4→v3→v2→v1 decoders and rebind by exact identities/lengths. */
export function decodeWalletRecommendationsV5(value: unknown, page: number): WalletRecommendationColorPage {
  const envelope = object(value);
  if (!positive(page, WALLET_RECOMMENDATION_MAX_PAGE) || !envelope || !exact(envelope, 'count,limit,list,page,version')
      || envelope.version !== 5 || !Array.isArray(envelope.list) || envelope.list.length > WALLET_RECOMMENDATION_LIMIT) return invalid();
  const projected = Array.from(envelope.list, value => {
    const row = object(value);
    if (!row || !exact(row, 'activity_frame,brand,id,image,image_source,labels,price,recommendation_target,title')
        || !Array.isArray(row.labels) || row.labels.length > 100) return invalid();
    const labels = Array.from(row.labels, value => {
      const label = object(value);
      if (!label || !exact(label, 'icon,icon_source,id,name,palette,style_type') || (label.style_type !== 1 && label.style_type !== 2)) return invalid();
      return {
        identity: { id: label.id, name: label.name, style_type: label.style_type, icon_source: label.icon_source, icon: label.icon },
        palette: palette(label.palette, label.style_type),
      };
    });
    return {
      base: { id: row.id, title: row.title, price: row.price, image_source: row.image_source, image: row.image,
        recommendation_target: row.recommendation_target, brand: row.brand, activity_frame: row.activity_frame,
        labels: labels.map(label => label.identity) },
      labels,
    };
  });
  const base = decodeWalletRecommendationsV4({
    version: 4, page: envelope.page, limit: envelope.limit, count: envelope.count, list: projected.map(row => row.base),
  }, page);
  if (base.list.length !== projected.length) return invalid();
  return {
    page: base.page, count: base.count,
    list: base.list.map((row, index) => {
      const original = projected[index];
      if (row.id !== original.base.id || row.labels.length !== original.labels.length) return invalid();
      return { ...row, labels: row.labels.map((label, labelIndex) => {
        const color = original.labels[labelIndex];
        if (label.id !== color.identity.id || label.name !== color.identity.name || label.style_type !== color.identity.style_type) return invalid();
        return { ...label, palette: color.palette };
      }) };
    }),
  };
}

/** Only the exact anonymous current page, never a version retry or per-label
 * request. Earlier versions remain standalone contracts. */
export async function apiWalletRecommendationsV5(page: number): Promise<WalletRecommendationColorPage> {
  if (!positive(page, WALLET_RECOMMENDATION_MAX_PAGE)) return invalid();
  return decodeWalletRecommendationsV5(await http.get<unknown>('/v2/user/wallet_recommendations/v5',
    { page, limit: WALLET_RECOMMENDATION_LIMIT }, { noAuth: true }), page);
}
