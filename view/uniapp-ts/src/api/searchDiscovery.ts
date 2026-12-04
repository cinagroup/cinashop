import { http, API_BASE } from '@/utils/request';
import { parseProductRankRows, type ProductRankType, type RankedProduct } from '@/api/productRank';
import { searchQuery } from '../../../common/searchHotwords';
import { classifyProductMediaReference } from '../../../common/productMediaReference';
import { memberRightResolvedMedia } from '../../../common/memberRightMedia';

export interface SearchSuggestion { id: number; title: string }
export interface SearchRankPreview extends Omit<RankedProduct, 'image'> {
  description: string; preview: string; previewExpiresAt: number | null;
}
export const SEARCH_RANK_PREVIEW_LIMIT = 8;
const badSuggestion = () => Error('关键词联想响应无效');
const badRanking = () => Error('榜单预览响应无效');
const controls = /[\u0000-\u001f\u007f]/u;
const object = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
const id = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= 2147483647;
function title(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim() && [...value].length <= 256 && !controls.test(value);
}
export function searchSuggestionWord(raw: unknown): string | null {
  if (typeof raw !== 'string' || controls.test(raw)) return null;
  try { const word = searchQuery(raw); return word === '%' ? null : word; }
  catch { return null; }
}
export function decodeSearchSuggestions(value: unknown, word: string): SearchSuggestion[] {
  const data = object(value);
  if (!data || data.keyword !== word || !Array.isArray(data.list) || data.list.length > 10) throw badSuggestion();
  const seen = new Set<number>();
  return Array.from(data.list, value => {
    const row = object(value);
    if (!row || !id(row.id) || seen.has(row.id) || !title(row.store_name)) throw badSuggestion();
    // The server owns Unicode/collation-aware literal matching. ASCII is
    // unambiguous across browser and PostgreSQL case-folding; never treat
    // percent/underscore as wildcards or reinterpret non-ASCII collation.
    const ascii = (text: string) => /^[\x20-\x7e]+$/u.test(text);
    if (ascii(word) && ascii(row.store_name) && !row.store_name.toLowerCase().includes(word.toLowerCase())) throw badSuggestion();
    seen.add(row.id); return { id: row.id, title: row.store_name };
  });
}
export async function apiSearchSuggestions(word: string) {
  if (searchSuggestionWord(word) !== word) throw badSuggestion();
  return decodeSearchSuggestions(await http.get<unknown>('/search/keyword', { keyword: word }, { noAuth: true }), word);
}

function previewMedia(value: string): { preview: string; previewExpiresAt: number | null } {
  const empty = { preview: '', previewExpiresAt: null };
  if (!value) return empty;
  const classified = classifyProductMediaReference(value);
  if (classified.kind === 'invalid') return empty;
  if (classified.kind === 'public') return { preview: classified.reference, previewExpiresAt: null };
  // Never turn a bare/foreign/private URL into an image. Only the server's
  // canonical short-lived capability for the published store image is used.
  if (!value.startsWith(classified.reference + '?') || !memberRightResolvedMedia(value)) return empty;
  try {
    const seconds = new URL(value, 'https://search-preview.invalid').searchParams.get('expires');
    const expiry = Number(seconds) * 1000;
    if (!Number.isSafeInteger(expiry) || expiry <= Date.now()) return empty;
    return { preview: value, previewExpiresAt: expiry };
  } catch { return empty; }
}
export function searchRankImage(row: SearchRankPreview, now = Date.now()): string {
  if (row.previewExpiresAt !== null) {
    if (row.previewExpiresAt <= now || !memberRightResolvedMedia(row.preview, now)) return '';
    return API_BASE ? API_BASE + row.preview : row.preview;
  }
  return row.preview;
}
export function decodeSearchRankPreview(value: unknown): SearchRankPreview[] {
  if (!Array.isArray(value) || value.length > SEARCH_RANK_PREVIEW_LIMIT) throw badRanking();
  const rows = Array.from(value, entry => {
    const row = object(entry);
    if (!row || !id(row.id) || !title(row.store_name) || typeof row.store_info !== 'string' || [...row.store_info].length > 256
      || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(row.store_info)
      || typeof row.preview_image !== 'string' || row.preview_image.length > 4096) throw badRanking();
    // Existing full-ranking decoder remains the authority for price, sales,
    // star and versioned activity/navigation. Ignore the raw legacy image.
    return row;
  });
  const ranked = parseProductRankRows(rows.map(row => ({ ...row, image: '' })));
  return ranked.map(({ image: _legacyImage, ...parsed }, index) => ({
    ...parsed, title: String(rows[index].store_name).trim(), description: String(rows[index].store_info).trim(),
    ...previewMedia(String(rows[index].preview_image)),
  }));
}
export async function apiSearchRankPreview(type: ProductRankType) {
  if (![1, 2, 3].includes(type)) throw badRanking();
  return decodeSearchRankPreview(await http.get<unknown>('/search/recommend/' + type, {}, { noAuth: true }));
}
