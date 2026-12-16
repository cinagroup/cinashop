import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { loadAdminAuthorityReadActor } from '@/services/admin/AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { hasAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminReadSnapshot } from '@/services/admin/AdminReadSnapshot';
import { readCityDeliverySettingsInTx } from '@/services/delivery/CityDeliverySettingsResolver';
import { ApiErrorCode, AuthException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { CITY_DELIVERY_CREDENTIAL_BYTE_LIMITS, CITY_DELIVERY_CREDENTIAL_KEYS, CITY_DELIVERY_FLAG_KEYS,
  type CityDeliveryFlagKey } from '../../../../../view/common/cityDeliverySettings';

const titles: Record<CityDeliveryFlagKey, string> = {
  city_delivery_status: '同城配送', self_delivery_status: '自主配送', dada_delivery_status: '达达配送', uu_delivery_status: 'UU 配送',
};

// The five existing exact routes keep their own authenticators and response types.
export const privateForm: MiddlewareHandler<AppHonoEnv> = async (c, next) => {
  c.header('Cache-Control', 'private, no-store');
  c.header('Pragma', 'no-cache');
  c.header('Referrer-Policy', 'no-referrer');
  const url = new URL(c.req.url), request = c.req.raw;
  if (c.req.param('type') !== 'city_deliver' || url.pathname !== '/adminapi/setting/config/edit_new_build/city_deliver'
    || url.search || request.body !== null || request.headers.has('transfer-encoding') || (request.headers.get('content-length') ?? '0') !== '0'
    || ['x-store-id', 'x-merchant-id', 'x-supplier-id'].some(key => request.headers.has(key)))
    throw new ValidateException('不支持该配送表单或请求参数');
  await next();
};

export async function read(c: Context<AppHonoEnv>) {
  const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
  return jsonOk(c, await adminReadSnapshot(c.get('container'), async ({ db }) => {
    const live = await loadAdminAuthorityReadActor(db, actor, 'city_delivery_settings.view');
    if (live.divisionId) throw new AuthException('无权查看平台配送设置', ApiErrorCode.ERR_AUTH);
    // Never serialize the resolver's winners, historical SQL rows or resolved secrets.
    const { snapshot } = await readCityDeliverySettingsInTx(db, c.env);
    const editable = snapshot.editable && snapshot.readiness.cipher_ready
      && (live.level === 0 || hasAdminPermission(live.keys, 'city_delivery_settings.manage'));
    await assertAdminLegacyProductReadDeadline(db, actor);
    return {
      title: '配送设置', method: 'POST', url: 'config/city-delivery/intent',
      confirm_url: 'config/city-delivery/confirm', confirmation_required: true, editable,
      issues: snapshot.issues, readiness: snapshot.readiness,
      rules: [
        { type: 'hidden', field: 'revision', value: snapshot.revision },
        { type: 'hidden', field: 'request_id', value: crypto.randomUUID() },
        { type: 'hidden', field: 'client_nonce', value: crypto.randomUUID() },
        { type: 'object', field: 'flags', value: snapshot.flags, title: '配送开关', props: { disabled: !editable,
          rule: CITY_DELIVERY_FLAG_KEYS.map(field => ({ type: 'radio', field, title: titles[field], value: snapshot.flags[field],
            options: [{ value: 0, label: '关闭' }, { value: 1, label: '开启' }] })) } },
        { type: 'object', field: 'credentials', title: '配送凭据',
          value: Object.fromEntries(CITY_DELIVERY_CREDENTIAL_KEYS.map(key => [key, { action: 'keep' }])),
          props: { disabled: !editable, rule: CITY_DELIVERY_CREDENTIAL_KEYS.map(field => ({
            field, type: 'object', title: field, state: snapshot.credentials[field], value: { action: 'keep' },
            actions: ['keep', 'replace', 'clear'], replace_max_bytes: CITY_DELIVERY_CREDENTIAL_BYTE_LIMITS[field],
          })) } },
      ],
      validate: { flags: { required: true, type: 'object' }, credentials: { required: true, type: 'object' } },
    };
  }));
}
