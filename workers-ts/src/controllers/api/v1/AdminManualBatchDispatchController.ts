import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { manualDispatch } from '@/services/admin/AdminManualBatchDispatch';
import { normalizeOutRequestKey } from '@/services/out/OutIdempotency';
import { AuthException, HttpApiException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

const invalid = () => new ValidateException('请核对批次订单、快递公司和运单号');
export const privateResponse: MiddlewareHandler<AppHonoEnv> = async (c, next) => {
  c.header('Cache-Control', 'private, no-store, max-age=0');
  c.header('Pragma', 'no-cache');
  c.header('Referrer-Policy', 'no-referrer');
  const request = c.req.raw;
  if (request.method !== 'GET') {
    c.header('Allow', 'GET');
    return c.body(null, 405);
  }
  if (new URL(request.url).pathname !== c.req.routePath ||
    request.body !== null || (request.headers.get('content-length') ?? '0') !== '0' ||
    ['transfer-encoding', 'content-encoding', 'x-http-method-override', 'x-method-override', 'x-http-method',
      'x-original-method', 'x-admin-id', 'x-supplier-id', 'x-tenant-id', 'x-store-id', 'x-merchant-id', 'x-user-id',
      'purpose', 'sec-purpose'].some(name => request.headers.has(name))) throw invalid();
  await next();
};

function positive(raw: string) {
  if (!/^[1-9]\d{0,9}$/u.test(raw) || Number(raw) > 2147483647) throw invalid();
  return Number(raw);
}

export function manualManifest(c: Context<AppHonoEnv>, managed: boolean, scope: string) {
  const params = new URL(c.req.url).searchParams;
  const supplierId = managed ? positive(params.get('supplier_id') ?? '') : 0;
  if (params.getAll('ids').length !== 1 || params.getAll('supplier_id').length !== Number(managed)
    || [...params.keys()].some(key => !['ids', 'supplier_id'].includes(key))) throw invalid();
  const ids = params.get('ids')!;
  const manifest = c.req.header('X-Dispatch-Manifest') ?? '';
  if (ids.length > 109 || manifest.length > 1280) throw invalid();
  const selected = new Set(ids.split(',').map(positive)), tracking = new Set<string>();
  const lines = manifest.split(',');
  if (lines.length > 10 || selected.size !== lines.length || selected.size !== ids.split(',').length) throw invalid();
  // Keep tracking numbers out of URLs. Bind each to the selected primary key, never array position.
  const items = lines.map(line => {
    const fields = line.split(':'), [raw, code, number] = fields;
    const orderId = positive(raw);
    if (fields.length !== 3 || !selected.delete(orderId) || !/^[A-Za-z0-9_-]{1,50}$/u.test(code)
      || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/u.test(number) || tracking.has(number.toUpperCase())) throw invalid();
    tracking.add(number.toUpperCase());
    return { id: orderId, code, number };
  }).sort((a, b) => a.id - b.id);
  const tag = c.req.header('If-Match'), confirm = c.req.header('X-Confirm-Dispatch'), key = c.req.header('Idempotency-Key');
  const submit = [tag, confirm, key].some(value => value !== undefined);
  if (c.req.header('X-Dispatch-Scope') !== scope || (submit && (!tag || !/^"[0-9a-f]{64}"$/u.test(tag)
    || confirm !== 'dispatch:' + items.length + ':' + tag.slice(1, -1) || !key)))
    throw new HttpApiException('请先核对整批发货信息、身份和版本', 412, 412);
  return { supplierId, items, confirmation: submit ? { tag: tag!, key: normalizeOutRequestKey(key) } : undefined };
}

export function manualReceipt(c: Context<AppHonoEnv>, result: Awaited<ReturnType<typeof manualDispatch>>) {
  if ('tag' in result) {
    c.header('ETag', result.tag);
    return jsonOk(c, result.preview, '请核对后确认，尚未发货');
  }
  return jsonOk(c, result, '批量发货成功');
}

function handle(managed: boolean) {
  return async (c: Context<AppHonoEnv>) => {
    const id = c.get('adminId');
    if (!id || id !== c.get('adminInfo')?.id || id !== c.get('socketAuthId')) throw new AuthException('请重新登录');
    const actor = { id, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
    const { supplierId, items, confirmation } = manualManifest(c, managed, 'v1:admin:' + id);
    return manualReceipt(c, await manualDispatch(c.get('container'), c.env, actor, supplierId, items, confirmation));
  };
}

export const platform = handle(false);
export const supplier = handle(true);
