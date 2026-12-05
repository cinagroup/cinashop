const dedicatedPath = '/pages/activity/goods_seckill_details/index';
const genericPath = '/pages/activity/goods_details/index';
const canonicalPath = '/#/pages/activity/seckillDetail';
const allowed = new Set(['id', 'spid', 'time', 'status', 'time_id', 'type']);
const headers = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' };

function invalid(status = 400): Response {
  return new Response('秒杀分享链接无效', { status, headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8' } });
}

function query(search: string): Map<string, string> | null {
  if (search.length > 2048) return null;
  const entries = new Map<string, string>();
  try {
    for (const pair of search.slice(1).split('&')) {
      const index = pair.indexOf('=');
      if (index < 1) return null;
      const decode = (value: string) => decodeURIComponent(value.replace(/\+/gu, ' '));
      const key = decode(pair.slice(0, index)), value = decode(pair.slice(index + 1));
      if (entries.has(key) || !allowed.has(key) || value.length > 256 || /[\u0000-\u001f\u007f\ud800-\udfff]/u.test(value)) return null;
      entries.set(key, value);
    }
  } catch { return null; }
  return entries;
}

function identifier(value: string | undefined, zero: boolean): value is string {
  return typeof value === 'string' && (zero && value === '0' || /^[1-9]\d{0,9}$/u.test(value)) && Number(value) <= 2_147_483_647;
}

/** Source-specific legacy website QR/news landing. The Uni H5 router is hash
 * based, so an ordinary `/pages/.../index?...` HTTP request needs a real
 * Pages Functions entry. The redirect is relative, fixed, and never accepts
 * an external origin or a user identity. Existing canonical app referral and
 * purchase checks remain responsible for any attribution/use of these hints. */
export function legacySeckillH5LandingResponse(request: Request, kind: 'dedicated'): Response;
export function legacySeckillH5LandingResponse(request: Request, kind: 'generic'): Response | null;
export function legacySeckillH5LandingResponse(request: Request, kind: 'dedicated' | 'generic'): Response | null {
  const url = new URL(request.url);
  const expected = kind === 'dedicated' ? dedicatedPath : genericPath;
  if (url.pathname !== expected && url.pathname !== `${expected}/`) return invalid(404);
  // The generic PHP page also has other activity types. Preserve its existing
  // non-seckill Pages handling, never reinterpret them as a seckill product.
  if (kind === 'generic' && !url.searchParams.getAll('type').includes('1')) return null;
  if (url.search.length > 2048) return invalid();
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET, HEAD' } });
  const fields = query(url.search);
  if (!fields || (kind === 'generic' ? fields.get('type') !== '1' : fields.has('type'))) return invalid();
  const id = fields.get('id'), spid = fields.get('spid');
  if (!identifier(id, false) || spid !== undefined && !identifier(spid, true)) return invalid();
  const pairs: Array<[string, string]> = [['id', id]];
  // UID zero is the old anonymous referral value; omit it instead of sending
  // it to the canonical app's positive-referral capture as a corrupt link.
  if (spid !== undefined && spid !== '0') pairs.push(['spid', spid]);
  for (const key of ['time', 'status', 'time_id']) {
    const value = fields.get(key);
    if (value !== undefined) pairs.push([key, value]);
  }
  const location = `${canonicalPath}?${pairs.map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&')}`;
  return new Response(null, { status: 302, headers: { ...headers, Location: location } });
}
