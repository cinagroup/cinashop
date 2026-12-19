import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { claimOrdinaryCoupons } from '@/services/activity/BatchCouponClaim';
import { ValidateException } from '@/utils/errors';
import { jsonOk, jsonFail } from '@/utils/json';
import { readBoundedUtf8Text } from '@/utils/request-body';

export async function receive(c: Context<AppHonoEnv>) {
  c.header('Cache-Control', 'private, no-store');
  const uid = c.get('uid');
  if (!uid) return jsonFail(c, '请先登录');
  const req = c.req.raw;
  if (req.url.includes('?') || req.headers.has('content-encoding')
    || c.req.header('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json')
    return jsonFail(c, '批量领券仅接受 JSON 请求体');
  const raw = await readBoundedUtf8Text(req, 4096);
  // Reject duplicate keys, exponents and fractions before JSON.parse can coerce them.
  if (!/^\s*\{\s*"couponIds"\s*:\s*\[\s*[1-9]\d{0,9}(?:\s*,\s*[1-9]\d{0,9}){0,9}\s*\]\s*\}\s*$/u.test(raw)
    || /[^\x20-\x7e\t\r\n]/u.test(raw)) return jsonFail(c, '批量领券参数错误');
  const { couponIds } = JSON.parse(raw) as { couponIds: number[] };
  try {
    return jsonOk(c, await claimOrdinaryCoupons(c.get('container'), uid, couponIds), '领取成功');
  } catch (error) {
    if (error instanceof ValidateException) return jsonFail(c, error.message);
    throw error;
  }
}
