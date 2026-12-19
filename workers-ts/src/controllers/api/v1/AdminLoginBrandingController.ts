import { and, desc, eq, inArray } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { systemConfig as config } from '@/models/schema';
import { parseCanonicalAttachmentId, signAttachmentReferences } from '@/services/system/AttachmentService';
import { normalizeConfigScalar } from '@/utils/config';
import { ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { isUserCenterPublicImage } from '../../../../../view/common/userCenterDesign';

// Anonymous Login/info reads exactly the settings consumed on the login page.
// site_url resolves legacy upload paths only and is never a response field.
const names = ['site_name','site_url','site_logo_square','login_logo','ico_path','admin_login_slide'];

function images(raw: string, multiple = false): unknown[] {
  if (!raw.startsWith('[')) return multiple ? [] : [raw];
  try {
    const list = JSON.parse(raw);
    return Array.isArray(list) ? (multiple ? list : list.slice(0,1)) : [];
  } catch { return []; }
}

function asset(value: unknown): string {
  if (!isUserCenterPublicImage(value) || value.length > 2048 || /[?#]/u.test(value)) return '';
  if (parseCanonicalAttachmentId(value)) return value;
  if (!/\.(png|webp|gif|jpe?g|ico|avif)$/iu.test(value)) return '';
  if (value.startsWith('/')) return /^\/(?:uploads?|static|images)\//u.test(value) ? value : '';
  return value.startsWith('https://') ? value : '';
}

function siteOrigin(value: string, fallback: string) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password) return url.origin;
  } catch { /* Missing site URL uses the request origin. */ }
  return fallback;
}

export async function info(c: Context<AppHonoEnv>) {
  const request = c.req.raw;
  if (/[?#]/u.test(request.url) || ['x-tenant-id','x-supplier-id','x-store-id','x-merchant-id','x-admin-id']
    .some(key => request.headers.has(key))) throw new ValidateException('登录页展示不接受参数或身份选择');
  try {
    // Same priority as SystemConfigDao.getValues. One bounded statement and no KV writes.
    const rows = await c.get('container').db.selectDistinctOn([config.menuName], {
      name: config.menuName, value: config.value,
    }).from(config).where(and(eq(config.isStore,0),inArray(config.menuName,names)))
      .orderBy(config.menuName,desc(config.sort),desc(config.id)).limit(names.length);
    const values = new Map(rows.map(row => [row.name,normalizeConfigScalar(row.value)]));
    const get = (key: string) => values.get(key) ?? '';
    const site = get('site_name');
    const site_name = /^[^\p{C}<>{}\[\]]{1,100}$/u.test(site) ? site : '';
    const singles = ['login_logo','site_logo_square','ico_path'].map(name => asset(images(get(name))[0]));
    const slides = [...new Set(images(get('admin_login_slide'),true).map(asset).filter(Boolean))].slice(0,5);
    const origin = new URL(request.url).origin, legacy = siteOrigin(get('site_url'), origin);
    const signed = await signAttachmentReferences(c.env.APP_KEY,[...singles,...slides]);
    const [login_logo,site_logo_square,ico_path,...admin_login_slide] = signed.map(ref =>
      ref ? new URL(ref,ref.startsWith('/api/assets/') ? origin : legacy).href : '');
    return jsonOk(c,{ site_name,login_logo,site_logo_square,ico_path,admin_login_slide });
  } catch {
    throw new ServiceUnavailableException('登录页展示暂时不可用');
  }
}
