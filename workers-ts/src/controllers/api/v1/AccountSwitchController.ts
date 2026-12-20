import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { parseLevelActivationJson } from '@/services/admin/AdminLevelActivationInput';
import { confirmAccountSwitch, prepareAccountSwitch } from '@/services/auth/AccountSwitchService';
import { extractToken } from '@/middleware/auth';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { readBoundedUtf8Text } from '@/utils/request-body';

const invalid = () => new ValidateException('请确认切换账号的来源和登录状态');

export const privateResponse: MiddlewareHandler<AppHonoEnv> = async (c, next) => {
  c.header('Cache-Control', 'private, no-store');
  c.header('Pragma', 'no-cache');
  c.header('Referrer-Policy', 'no-referrer');
  const headers = c.req.raw.headers;
  if (c.req.url.includes('?') || c.req.path !== '/api/switch_h5' ||
    headers.has('sec-websocket-protocol') || (headers.has('authorization') && headers.has('authori-zation')) ||
    ['x-user-id', 'x-uid', 'x-original-method', 'x-http-method-override', 'x-method-override', 'content-encoding']
      .some(key => headers.has(key))) throw invalid();
  await next();
};

export async function exchange(c: Context<AppHonoEnv>) {
  const token = extractToken(c);
  if (!token || !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(c.req.header('Content-Type') ?? '')) throw invalid();
  const raw = await readBoundedUtf8Text(c.req.raw, 512);
  let parsed: unknown;
  try { parsed = parseLevelActivationJson(raw); } catch { throw invalid(); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw invalid();
  const { from, prepare, confirmed, ticket } = parsed as Record<string, unknown>;
  if (from !== 'h5' && from !== 'wechat' && from !== 'routine') throw invalid();
  if (Object.keys(parsed).length === 2 && prepare === true)
    return jsonOk(c, await prepareAccountSwitch(c.get('container'), c.env, token, from), '请用目标账号确认');
  if (Object.keys(parsed).length !== 3 || confirmed !== true || typeof ticket !== 'string' ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(ticket)) throw invalid();
  const result = await confirmAccountSwitch(c.get('container'), c.env, token, from, ticket,
    c.req.header('CF-Connecting-IP') ?? '0.0.0.0');
  return jsonOk(c, result, '切换成功');
}
