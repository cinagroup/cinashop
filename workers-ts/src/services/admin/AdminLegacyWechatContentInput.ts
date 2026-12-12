import { canonicalizePublishedHtmlAttachmentReferences, sanitizePublishedArticleHtml } from '@/services/content/ArticleContentPolicy';
import { normalizeNewsInput, normalizeReplyInput } from '@/services/wechat/WechatContentService';
import { ValidateException } from '@/utils/errors';

type Body = Record<string, unknown>;
const invalid = () => new ValidateException('图文或回复参数不完整或包含不支持的字段');
function fields(row: unknown, allowed: string[]): asserts row is Body {
  if (!row || typeof row !== 'object' || Array.isArray(row) || Object.keys(row).some(key => !allowed.includes(key))) throw invalid();
}
export function contentId(value: unknown, allowZero = false) {
  if (allowZero && (value === 0 || value === '0')) return 0;
  if ((typeof value !== 'number' && typeof value !== 'string') ||
      !/^[1-9][0-9]{0,9}$/u.test(String(value)) || Number(value) > 2147483647) throw invalid();
  return Number(value);
}
function numbers(body: Body) {
  for (const key of ['id', 'sort', 'status']) {
    if (body[key] === undefined) continue;
    if (contentId(body[key], true) > 1 && key === 'status') throw invalid();
  }
}
function strings(body: Body, names: string[]) {
  for (const key of names) if (body[key] !== undefined && typeof body[key] !== 'string') throw invalid();
}

// This adapter never signs or imports a media reference. In particular reject
// private attachment IDs, query-bearing previews and userinfo in HTTPS URLs.
export function publicWechatReference(value: string) {
  if (!value) return '';
  if (/[\\\s?#%\p{Cc}]/u.test(value) || !/^(?:\/(?!\/)|https:\/\/)/u.test(value)) throw invalid();
  let url: URL;
  try { url = new URL(value, 'https://fixture.invalid'); } catch { throw invalid(); }
  if (url.username || url.password || /^\/(?:api|adminapi|supplierapi|kefuapi|attachments|private)(?:\/|$)/iu.test(url.pathname))
    throw new ValidateException('请使用公开的稳定图文地址');
  return value;
}
export function safeWechatBody(value: string) {
  if (value.length > 200_000) throw invalid();
  const html = sanitizePublishedArticleHtml(value);
  canonicalizePublishedHtmlAttachmentReferences(html, undefined, publicWechatReference);
  if (!html.trim() || html.length > 200_000) throw invalid();
  return html;
}
function cover(row: Body) {
  const source = row.image_input;
  const value = Array.isArray(source) ? source[0] ?? '' : source;
  if ((Array.isArray(source) && (source.length > 1 || source.some(item => typeof item !== 'string')))
    || (value !== undefined && typeof value !== 'string')
    || (row.imageInput !== undefined && value !== undefined && value !== row.imageInput)) throw invalid();
  strings(row, ['imageInput', 'image', 'url']);
  for (const item of [value, row.imageInput, row.image, row.url]) if (typeof item === 'string') publicWechatReference(item);
}

export function newsInput(body: Body) {
  fields(body, ['id', 'sort', 'status', 'list']);
  numbers(body);
  if (!Array.isArray(body.list) || !body.list.length || body.list.length > 8) throw invalid();
  for (const row of body.list) {
    fields(row, ['id', 'sort', 'status', 'title', 'author', 'synopsis', 'image_input', 'imageInput', 'url', 'content']);
    numbers(row);
    if (row.status !== undefined && Number(row.status) !== 1) throw invalid();
    strings(row, ['title', 'author', 'content', 'synopsis']);
    cover(row);
  }
  const normalized = normalizeNewsInput(body);
  for (const article of normalized.articles) {
    publicWechatReference(article.imageInput);
    publicWechatReference(article.url);
    safeWechatBody(article.content);
  }
  return normalized;
}

export function replyInput(body: Body) {
  fields(body, ['key', 'keys', 'type', 'status', 'data']);
  numbers(body);
  if (body.key !== undefined && body.keys !== undefined) throw invalid();
  const raw = body.key === undefined ? body.keys : body.key;
  const keys = typeof raw === 'string' ? raw.split(',') : raw;
  if (!Array.isArray(keys) || keys.length > 20 ||
    keys.some(key => typeof key !== 'string' || !key.trim() || /[,\p{Cc}]/u.test(key))) throw invalid();
  const data = body.data;
  if (body.type === 'text') {
    fields(data, ['content']);
  } else if (body.type === 'news') {
    fields(data, ['id', 'title', 'synopsis', 'image', 'image_input', 'imageInput', 'url']);
    const id = contentId(data.id);
    if (data.url === '/pages/extension/news_details/index?id=' + id) cover({ ...data, url: '' });
    else cover(data);
    strings(data, ['title', 'synopsis']);
  } else if (body.type === 'image' || body.type === 'voice') {
    fields(data, ['src', 'media_id']);
    if (typeof data.src !== 'string' || !data.src || typeof data.media_id !== 'string'
      || !/^[A-Za-z0-9_-]{1,64}$/u.test(data.media_id)) throw invalid();
    publicWechatReference(data.src);
  } else throw invalid();
  return normalizeReplyInput(body);
}

export function newsQuery(params: URLSearchParams) {
  const row = Object.fromEntries(params);
  fields(row, ['page', 'limit', 'status', 'cate_name', 'cateName']);
  if ([...params.keys()].some(name => params.getAll(name).length !== 1) ||
      (row.cate_name !== undefined && row.cateName !== undefined)) throw invalid();
  const page = contentId(row.page ?? '1'), limit = contentId(row.limit ?? '20');
  const status = row.status === undefined || row.status === '' ? undefined : contentId(row.status, true);
  const name = (row.cate_name ?? row.cateName ?? '').trim();
  if ((page - 1) * limit > 10000 || page > 10000 || limit > 100 || name.length > 255 || (status ?? 0) > 1) throw invalid();
  return { page, limit, status, name };
}
