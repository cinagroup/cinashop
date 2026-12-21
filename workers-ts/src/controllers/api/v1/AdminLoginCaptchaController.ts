import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { enabledPhoneActions } from '@/services/admin/AdminPhoneAccess';
import { adminLoginSmsRequired } from '@/services/admin/AdminLoginSms';
import { adminPuzzle } from '@/services/auth/LoginPuzzle';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<AppHonoEnv>;
export function validateLoginRequest(c:C) {
  c.header('Cache-Control','private, no-store');
  c.header('Pragma','no-cache');
  c.header('Referrer-Policy','no-referrer');
  const headers = c.req.raw.headers;
  if ((headers.get('sec-fetch-site') ?? 'same-origin')!=='same-origin'
    || (headers.get('sec-fetch-dest') ?? 'empty')!=='empty'
    || ['x-original-method','x-method-override','x-http-method-override','x-http-method','x-store-id','x-tenant-id',
      'x-admin-id','x-merchant-id','x-supplier-id','purpose','sec-purpose','content-encoding'].some(h=>headers.has(h)))
    throw new ValidateException('登录验证请求无效');
}

export function loginCaptchaHandlers(puzzle: typeof adminPuzzle) {
  const validate = validateLoginRequest;
  function enabled(c:C) {
    validate(c);
    const mode = puzzle.mode(c.env);
    const policy = mode==='imageCode' ? {is_captcha:true,captchaType:mode} : {is_captcha:mode!=='off'};
    const actions = puzzle===adminPuzzle ? enabledPhoneActions(c.env) : [];
    if(actions.length) return jsonOk(c,{...policy,phone_access:actions});
    return jsonOk(c, puzzle === adminPuzzle && adminLoginSmsRequired(c.env)
      ? {...policy, system_secure_type: 1} : policy);
  }
  async function challenge(c:C) {
    validate(c);
    if (c.req.method!=='GET') {c.header('Allow','GET');return c.body(null,405);}
    return jsonOk(c,await puzzle.issue(c.env,c.req.raw,new URL(c.req.url).searchParams));
  }
  async function imageCode(c:C) {
    validate(c);
    if (c.req.method!=='GET') {c.header('Allow','GET');return c.body(null,405);}
    const h = c.req.raw.headers;
    if (['x-purpose','x-moz','range','content-length','transfer-encoding'].some(name=>h.has(name)) || c.req.raw.body)
      throw new ValidateException('图片验证请求无效');
    return jsonOk(c,await puzzle.issueImage(c.env,c.req.raw,new URL(c.req.url).searchParams));
  }
  async function verify(c:C) {
    validate(c);
    return jsonOk(c,await puzzle.check(c.env,c.req.raw,await legacyWriteBody(c.req.raw,1024)));
  }
  return { enabled, challenge, imageCode, verify };
}

export const { enabled, challenge, imageCode, verify } = loginCaptchaHandlers(adminPuzzle);
