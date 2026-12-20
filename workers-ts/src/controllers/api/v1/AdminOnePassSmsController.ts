import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor } from '@/services/admin/AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { hasAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminReadSnapshot } from '@/services/admin/AdminReadSnapshot';
import { smsSession, type ConnectionEnv } from '@/services/notification/SmsConnection';
import { catalogQuery, readLegacySmsCatalog, type CatalogKind } from '@/services/notification/LegacySmsCatalog';
import { readOnePassSms, type SmsLookup } from '@/services/notification/OnePassSmsDirectory';
import { ApiErrorCode, AuthException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<AppHonoEnv>;
const grants = {
  login:'sms_login.view', account:'sms_account.view', quota:'sms_quota.view',
  price:'sms_price.view', publicTemplates:'sms_public_templates.view',
  notificationTemplates:'sms_notification_templates.view',
  templates:'sms_templates.view', applications:'sms_applications.view',
} as const;
const invalid = () => new ValidateException('短信目录查询参数无效');

function parse(kind: SmsLookup['kind'], query: URLSearchParams): SmsLookup {
  if (kind === 'account' || kind === 'quota' || kind === 'login') {
    if (query.size) throw invalid();
    return { kind };
  }
  for (const name of query.keys()) if (!['page','limit','type','temp_type'].includes(name)) throw invalid();
  if (query.has('type') && query.has('temp_type')) throw invalid();
  const page = query.get('page') ?? '1', limit = query.get('limit') ?? '20';
  const type = query.get('type') ?? query.get('temp_type') ?? '0';
  if (!/^[1-9][0-9]{0,4}$/u.test(page) || !/^[1-9][0-9]{0,2}$/u.test(limit)
    || Number(limit) > 100 || (Number(page)-1) * Number(limit) > 100000
    || !['0','1','2','3','30'].includes(type) || (type === '30' && kind === 'applications')) throw invalid();
  return { kind, page:Number(page), limit:Number(limit), type:type === '30' ? 3 : Number(type) || undefined };
}

async function directory(c:C, kind:SmsLookup['kind'] | CatalogKind) {
  c.header('Referrer-Policy', 'no-referrer');
  if (c.req.method !== 'GET') { c.header('Allow','GET'); return c.body(null,405); }
  const headers = c.req.raw.headers;
  if (['x-admin-id','x-supplier-id','x-store-id','x-merchant-id','x-tenant-id','content-encoding','x-http-method-override',
    'x-method-override','x-original-method','x-http-method','purpose','sec-purpose','x-purpose','x-moz'].some(name => headers.has(name))
    || (headers.get('sec-fetch-site') ?? 'same-origin') !== 'same-origin'
    || (headers.get('sec-fetch-dest') ?? 'empty') !== 'empty') throw invalid();
  const url = new URL(c.req.url);
  let read: () => Promise<unknown>;
  if (kind === 'price' || kind === 'publicTemplates') {
    if (headers.has('x-division-id') || headers.has('x-user-id') ||
      (headers.has('origin') && headers.get('origin') !== url.origin)) throw invalid();
    const input = catalogQuery(kind,url.searchParams);
    read = () => readLegacySmsCatalog(c.env,input);
  } else {
    const input = parse(kind,url.searchParams);
    const env: ConnectionEnv = c.env;
    const legacyOnly = kind === 'login' && !env.CRMEB_ONEPASS_SMS_ACCOUNT && !env.CRMEB_ONEPASS_SMS_ACCESS_KEY &&
      !env.CRMEB_ONEPASS_SMS_SECRET_KEY && !!(env.CRMEB_LEGACY_SMS_ACCOUNT || env.CRMEB_LEGACY_SMS_WIRE_TOKEN);
    read = legacyOnly
      ? async () => {
          await readLegacySmsCatalog(env,{kind:'publicTemplates',page:1,limit:1,owned:''});
          return {is_login:true};
        }
      : () => readOnePassSms(env,input,authorize);
  }
  const actor = { id:c.get('adminId') ?? 0, authVersion:c.get('socketAuthVersion') ?? '', expiresAt:c.get('socketTokenExp') ?? 0 };
  const session = smsSession(c.env);
  const authorize = () => adminReadSnapshot(c.get('container'), async ({db}) => {
    const live = await loadAdminAuthorityReadActor(db, actor, grants[kind]);
    if (live.divisionId !== 0 || (live.level !== 0 &&
      (!live.keys.has(grants[kind]) || !hasAdminPermission(live.keys,'notification.view'))))
      throw new AuthException('无权查看平台短信服务', ApiErrorCode.ERR_AUTH);
    const online = await session(db,kind==='login');
    await assertAdminLegacyProductReadDeadline(db,actor);
    return online;
  }).catch(adminAuthorityWriteError);
  if (!await authorize()) return jsonOk(c,{is_login:false});
  const result = await read();
  await authorize();
  return jsonOk(c,result);
}

export const login = (c:C) => directory(c,'login');
export const account = (c:C) => directory(c,'account');
export const quota = (c:C) => directory(c,'quota');
export const templates = (c:C) => directory(c,'templates');
export const applications = (c:C) => directory(c,'applications');

export const notificationTemplates = (c:C) => directory(c,'notificationTemplates');

export const price = (c:C) => directory(c,'price');
export const publicTemplates = (c:C) => directory(c,'publicTemplates');
