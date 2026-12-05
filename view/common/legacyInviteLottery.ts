export const legacyInviteLotteryPath = '/pages/goods/lottery/grids/index';
const canonicalLotteryPath = '/pages/activity/lottery';
const allowed = new Set(['type', 'spread', 'spid']);
const headers = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' };

const validUid = (value: string) => /^[1-9]\d{0,9}$/u.test(value) && Number(value) <= 2_147_483_647;

/**
 * Recognize only the legacy official-account invitation lottery (PHP type 5).
 * null means another activity/entry format; '' means an invalid type-5 link.
 * The subscriber IDs are inert link metadata, never an account selector.
 * No URL globals are required by this shared native/H5 route parser.
 */
export function resolveLegacyInviteLotteryRoute(query: string): string | null {
  const entries = new Map<string, string>();
  let isInvite = false;
  let invalid = false;
  for (const pair of query.split('&')) {
    const index = pair.indexOf('=');
    if (index < 1) { invalid = true; continue; }
    try {
      const decode = (value: string) => decodeURIComponent(value.replace(/\+/gu, ' '));
      const key = decode(pair.slice(0, index)), value = decode(pair.slice(index + 1));
      if (key === 'type' && value === '5') isInvite = true;
      if (!allowed.has(key) || entries.has(key)) invalid = true;
      entries.set(key, value);
    } catch { invalid = true; }
  }
  if (!isInvite) return null;
  if (invalid || query.length > 2048) return '';
  const spread = entries.get('spread'), spid = entries.get('spid');
  if (spread !== undefined && !validUid(spread) || spid !== undefined && !validUid(spid)
    || spread !== undefined && spid !== undefined && spread !== spid) return '';
  return canonicalLotteryPath + '?factor=5' + (spread ? '&spread=' + spread : '') + (spid ? '&spid=' + spid : '');
}

/** Old website messages use a non-hash path; H5 requires a fixed relative hash redirect. */
export function legacyInviteLotteryResponse(request: Request): Response | null {
  const url = new URL(request.url);
  if (url.pathname !== legacyInviteLotteryPath && url.pathname !== legacyInviteLotteryPath + '/') return null;
  const route = resolveLegacyInviteLotteryRoute(url.search.slice(1));
  if (route === null) return null;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET, HEAD' } });
  }
  if (!route) return new Response('邀请抽奖链接无效', { status: 400, headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8' } });
  return new Response(null, { status: 302, headers: { ...headers, Location: '/#' + route } });
}
