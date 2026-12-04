import { LEGACY_ROUTE_RULES, REGISTERED_PAGE_ROUTES, TAB_ROUTES, resolveRegisteredPageRoute } from '@/config/navigation';
import { catalogueRoute, catalogueRouteKeys } from '../../../common/ordinaryCatalogue';

export interface OpeningAdCard {
  /** Zero-based position in the normalized Worker array; IDs may be zero/duplicates. */
  readonly position: number;
  readonly source: string;
  /** Exact admitted local route, or empty for a display-only card. */
  readonly target: string;
}
interface OpeningAdTiming { readonly durationMs: number; readonly intervalMs: number }
export type OpenAdvPresentationConfig =
  | OpeningAdTiming & { readonly kind: 'pic'; readonly cards: readonly OpeningAdCard[] }
  | OpeningAdTiming & { readonly kind: 'video'; readonly source: string };

const MAX_URL = 2048, MAX_ID = 2147483647;
const unsafe = /[\u0000-\u001f\u007f\\\uD800-\uDFFF]/u;
const rawSpace = /\s/u;
function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
const exact = (row: Record<string, unknown>, keys: string) => Object.keys(row).sort().join(',') === keys;
const int = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max;
const boundedNumber = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const flag = (v: unknown): v is 0 | 1 => v === 0 || v === 1;
const string = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
function urlText(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= MAX_URL
    && value === value.trim() && !unsafe.test(value) && !rawSpace.test(value);
}

/** Conventional DNS HTTPS authority only. No credentials, IP literals,
 * mixed-scheme, unusual ports, or URL/browser globals in native clients. */
function safeHttpsOrigin(value: string): boolean {
  const match = /^https:\/\/([a-z0-9.-]+)(?::443)?$/iu.exec(value);
  if (!match) return false;
  const labels = match[1]!.toLowerCase().split('.');
  return match[1]!.length <= 253 && labels.length >= 2
    && labels.every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u.test(label))
    && /[a-z]/u.test(labels.at(-1)!)
    && !['localhost', 'local', 'internal', 'lan', 'home'].includes(labels.at(-1)!);
}

/** A path is inspected without URL normalization: no dot/empty segments,
 * encoded separators or nested encoding can turn a public path into an API. */
function mediaPath(raw: string): string | null {
  if (!raw.startsWith('/') || raw.endsWith('/') || /\/{2,}/u.test(raw)
    || !/^\/[\p{L}\p{M}\p{N}A-Za-z0-9._~!$&'()+,=@/%-]+$/u.test(raw)
    || /%(?:2f|5c|3f|23|25|2e|3b)/iu.test(raw)) return null;
  let decoded: string;
  try { decoded = decodeURIComponent(raw); } catch { return null; }
  if (unsafe.test(decoded) || rawSpace.test(decoded) || /[%?#:;]/u.test(decoded)
    || decoded.split('/').slice(1).some(part => !part || part === '.' || part === '..')) return null;
  if (decoded.split('/').some(part => /^(?:api|kefuapi|adminapi|supplierapi|upload)$/iu.test(part))) return null;
  return decoded;
}
const publicMediaQueryKeys = new Set(['v', 'version', 't', '_', 'w', 'h', 'width', 'height', 'q', 'quality', 'format', 'size', 'cache']);
/** Cached config is not a signed-media issuer. Admit only simple public image
 * transforms/cache keys, not bearer, signature, expiry or other credentials. */
function mediaQuery(query: string): boolean {
  if (!query || query.length > 512) return false;
  const seen = new Set<string>();
  for (const part of query.split('&')) {
    const m = /^([A-Za-z_][A-Za-z0-9_]{0,31})=([A-Za-z0-9._~-]{1,64})$/u.exec(part);
    if (!m) return false;
    const key = m[1]!.toLowerCase();
    if (seen.has(key) || !publicMediaQueryKeys.has(key)) return false;
    seen.add(key);
  }
  return true;
}

/** Configured media is public, not an attachment capability. Root-relative
 * images/video may use packaged /static or the documented PHP public
 * /statics and /uploads trees. The latter use the known API base on native. */
export function openingAdMedia(value: unknown, kind: 'pic' | 'video', apiBase = ''): string {
  if (!urlText(value) || value.includes('#')) return '';
  const question = value.indexOf('?');
  if (question >= 0 && (value.indexOf('?', question + 1) >= 0 || !mediaQuery(value.slice(question + 1)))) return '';
  const bare = question < 0 ? value : value.slice(0, question);
  let path = bare, origin = '';
  if (/^https:\/\//iu.test(bare)) {
    const firstPath = bare.indexOf('/', 8);
    if (firstPath < 0) return '';
    origin = bare.slice(0, firstPath); path = bare.slice(firstPath);
    if (!safeHttpsOrigin(origin)) return '';
  } else if (!bare.startsWith('/') || bare.startsWith('//')) return '';
  const decoded = mediaPath(path);
  if (!decoded) return '';
  const filename = decoded.slice(decoded.lastIndexOf('/') + 1), extension = /\.([A-Za-z0-9]+)$/u.exec(filename)?.[1]?.toLowerCase();
  const suffixes = kind === 'pic' ? ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp'] : ['mp4', 'webm', 'm4v', 'mov'];
  // Conventional HTTPS CDNs may serve an extensionless image/video; known
  // active/nonmedia suffixes are not eligible. Packaged/root files are explicit.
  if (extension ? !suffixes.includes(extension) : !origin) return '';
  if (origin) return value;
  // Prefix matching is raw and exact; an encoded alias cannot opt into a
  // package or public upload namespace.
  if (path.startsWith('/static/')) return value;
  if (!path.startsWith('/statics/') && !path.startsWith('/uploads/')) return '';
  if (!apiBase) return value;
  return safeHttpsOrigin(apiBase) ? apiBase + value : '';
}

interface RouteParts { path: string; fields: Record<string, string>; query: string }
function routeParts(value: unknown): RouteParts | null {
  if (!urlText(value) || value.includes('#') || value.includes('@')) return null;
  const first = value.indexOf('?');
  if (first >= 0 && value.indexOf('?', first + 1) >= 0) return null;
  let path = first < 0 ? value : value.slice(0, first);
  if (path.startsWith('pages/')) path = '/' + path;
  if (!/^\/pages\/[A-Za-z0-9_/-]+$/u.test(path) || path.endsWith('/') || /\/{2,}/u.test(path)) return null;
  const fields: Record<string, string> = Object.create(null), query: string[] = [];
  if (first >= 0) {
    const raw = value.slice(first + 1);
    if (!raw || raw.length > MAX_URL) return null;
    for (const part of raw.split('&')) {
      const at = part.indexOf('=');
      if (at < 1 || part.indexOf('=', at + 1) >= 0) return null;
      const key = part.slice(0, at), input = part.slice(at + 1);
      if (!/^[A-Za-z][A-Za-z0-9_]{0,31}$/u.test(key) || Object.hasOwn(fields, key) || !input || input.includes('+')) return null;
      let decoded: string;
      try { decoded = decodeURIComponent(input); } catch { return null; }
      if (!decoded || decoded !== decoded.trim() || [...decoded].length > 1024 || unsafe.test(decoded)
        || /[%#?&=\/]/u.test(decoded)) return null;
      fields[key] = decoded; query.push(key + '=' + encodeURIComponent(decoded));
    }
  }
  return { path, fields, query: query.join('&') };
}

const noQueryTargets = new Set([
  ...TAB_ROUTES,
  '/pages/article/list', '/pages/goods/list', '/pages/goods/search',
  '/pages/activity/index', '/pages/activity/presale', '/pages/activity/new_customer/index', '/pages/activity/lottery',
  '/pages/columnGoods/rank/index', '/pages/user/index', '/pages/user/couponCenter', '/pages/user/coupon',
  '/pages/user/wallet', '/pages/user/balanceLogs', '/pages/user/integral', '/pages/user/integralLogs', '/pages/user/points',
  '/pages/user/level', '/pages/user/growthRecords', '/pages/user/memberCoupons', '/pages/user/memberClause',
  '/pages/user/vipOpen', '/pages/user/vipRights', '/pages/user/sign', '/pages/user/signRecords',
  '/pages/user/collect', '/pages/user/visitHistory', '/pages/user/spendingRecords', '/pages/user/inviteFriend',
  '/pages/user/finance', '/pages/user/agentExplanation', '/pages/users/user_distribution_level/index',
  '/pages/user/recharge', '/pages/user/agreements', '/pages/user/message', '/pages/user/profile',
  '/pages/user/address', '/pages/user/invoice', '/pages/user/promoterPeople', '/pages/user/promoterOrders',
  '/pages/user/promoterRank', '/pages/user/commissionRank', '/pages/user/distributionLedgers',
  '/pages/auth/login', '/pages/auth/register',
]);
const idTargets = new Set([
  '/pages/goods/detail', '/pages/article/detail', '/pages/diy/detail',
  '/pages/activity/seckillDetail', '/pages/activity/bargainDetail', '/pages/activity/newcomerDetail',
  '/pages/activity/presaleDetail', '/pages/activity/integralDetail', '/pages/goods/commentDetail',
]);
const hasOnly = (fields: Record<string, string>, keys: string[]) => Object.keys(fields).every(key => keys.includes(key));
function oneId(value: string | undefined): boolean {
  return typeof value === 'string' && /^[1-9]\d{0,9}$/u.test(value) && Number(value) <= MAX_ID;
}
function supportedFields(path: string, fields: Record<string, string>, originalPath = path): boolean {
  const keys = Object.keys(fields);
  if (originalPath === '/pages/activity/goods_details/index') {
    // The existing resolver chooses the actual activity path by exact type/id.
    return oneId(fields.id) && ['1','3','4','6','7'].includes(fields.type ?? '')
      && hasOnly(fields, fields.type === '3' ? ['id','type','pink_id','pinkId'] : ['id','type'])
      && !(fields.pink_id !== undefined && fields.pinkId !== undefined)
      && (fields.pink_id === undefined || oneId(fields.pink_id)) && (fields.pinkId === undefined || oneId(fields.pinkId));
  }
  if (TAB_ROUTES.has(path)) return keys.length === 0;
  if (idTargets.has(path)) return keys.length === 1 && oneId(fields.id);
  if (path === '/pages/activity/detail') return oneId(fields.id) && hasOnly(fields, ['id','pinkId']) && (fields.pinkId === undefined || oneId(fields.pinkId));
  if (path === '/pages/goods/commentList') return keys.length === 1 && ['productId','product_id','id'].includes(keys[0]!) && oneId(fields[keys[0]!]);
  if (path === '/pages/goods/list') {
    if (!hasOnly(fields, catalogueRouteKeys) || fields.ids !== undefined && fields.productId !== undefined
      || fields.brand_id !== undefined && fields.brandId !== undefined || fields.keyword !== undefined && fields.searchValue !== undefined) return false;
    try { catalogueRoute(fields); return true; } catch { return false; }
  }
  if (path === '/pages/goods/search') return keys.length === 0 || keys.length === 1
    && ['keyword','searchVal'].includes(keys[0]!) && [...fields[keys[0]!]!].length <= 100;
  if (path === '/pages/activity/index') return keys.length === 0 || keys.length === 1
    && ['seckill','bargain','combination','lottery'].includes(fields.type ?? '');
  if (path === '/pages/columnGoods/rank/index') return keys.length === 0 || keys.length === 1 && ['1','2','3'].includes(fields.type ?? '');
  if (path === '/pages/user/balanceLogs') return keys.length === 0 || keys.length === 1 && ['0','1','2'].includes(fields.type ?? '');
  if (path === '/pages/user/distributionLedgers') return keys.length === 0 || keys.length === 1 && ['1','2','4'].includes(fields.type ?? '');
  if (path === '/pages/user/legalContent') return keys.length === 1 && ['user','privacy','cancel','supplier','payVip'].includes(fields.type ?? '');
  if (path === '/pages/user/couponProducts') return keys.length === 1 && oneId(fields.couponId);
  return noQueryTargets.has(path) && keys.length === 0;
}

/** Resolve only existing safe buyer navigation, not role/credential/invite
 * aliases, external links, WebViews, or arbitrary query parameters. Unknown
 * or malformed configured targets leave a picture visible but inert. */
export function openingAdTarget(value: unknown): string {
  const input = routeParts(value);
  if (!input) return '';
  const hint = LEGACY_ROUTE_RULES[input.path]?.target ?? input.path;
  if (!supportedFields(hint, input.fields, input.path)) return '';
  let resolved: string;
  try { resolved = resolveRegisteredPageRoute(input.path, input.query); } catch { return ''; }
  const target = routeParts(resolved);
  if (!target || !REGISTERED_PAGE_ROUTES.has(target.path) || !supportedFields(target.path, target.fields)) return '';
  return target.query ? target.path + '?' + target.query : target.path;
}
export function openingAdTabTarget(target: string): boolean { return TAB_ROUTES.has(target); }

/** Exact normalized Worker envelope. Structural corruption invalidates the
 * whole presentation; individual unsafe/disabled media are withheld, and bad
 * links only remove that card's navigation. Configured array order is final. */
export function decodeOpenAdv(raw: unknown, apiBase = ''): OpenAdvPresentationConfig | null {
  const row = record(raw);
  if (!row || !exact(row, 'interval_time,status,time,type,value,video_link') || !flag(row.status)
    || !boundedNumber(row.time, 1, 60) || !boundedNumber(row.interval_time, 0, 720)
    || (row.type !== 'pic' && row.type !== 'video') || !Array.isArray(row.value) || row.value.length > 5
    || !string(row.video_link, MAX_URL)) return null;
  const cards: OpeningAdCard[] = [];
  for (let position = 0; position < row.value.length; position++) {
    const item = record(row.value[position]);
    if (!item || !exact(item, 'add_time,comment,gid,id,img,link,sort,status') || !int(item.id, 0, MAX_ID)
      || !int(item.gid, 0, MAX_ID) || !int(item.sort, -1000000, 1000000) || !flag(item.status)
      || !string(item.img, MAX_URL) || !string(item.link, MAX_URL) || !string(item.comment, 500)
      || !(string(item.add_time, 64) || typeof item.add_time === 'number' && Number.isFinite(item.add_time))) return null;
    if (row.type !== 'pic' || item.status !== 1) continue;
    const source = openingAdMedia(item.img, 'pic', apiBase);
    if (source) cards.push({ position, source, target: openingAdTarget(item.link) });
  }
  if (row.status !== 1) return null;
  const timing = { durationMs: row.time * 1000, intervalMs: row.interval_time * 3600000 };
  if (row.type === 'pic') return cards.length ? { ...timing, kind: 'pic', cards } : null;
  const source = openingAdMedia(row.video_link, 'video', apiBase);
  return source ? { ...timing, kind: 'video', source } : null;
}
