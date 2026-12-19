import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { adminPuzzle } from '@/services/auth/LoginPuzzle';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<AppHonoEnv>;
function validate(c:C) {
  c.header('Cache-Control','private, no-store');
  c.header('Pragma','no-cache');
  c.header('Referrer-Policy','no-referrer');
  const headers = c.req.raw.headers;
  if ((headers.get('sec-fetch-site') ?? 'same-origin')!=='same-origin'
    || (headers.get('sec-fetch-dest') ?? 'empty')!=='empty'
    || ['x-original-method','x-method-override','x-http-method-override','x-http-method','x-store-id','x-tenant-id',
      'x-admin-id','x-merchant-id','x-supplier-id','purpose','sec-purpose','content-encoding'].some(h=>headers.has(h)))
    throw new ValidateException('滑块验证请求无效');
}

export function loginCaptchaHandlers(puzzle: typeof adminPuzzle) {
  function enabled(c:C) {
    validate(c);
    return jsonOk(c,{is_captcha:puzzle.enabled(c.env)});
  }
  async function challenge(c:C) {
    validate(c);
    if (c.req.method!=='GET') {c.header('Allow','GET');return c.body(null,405);}
    return jsonOk(c,await puzzle.issue(c.env,c.req.raw,new URL(c.req.url).searchParams));
  }
  async function verify(c:C) {
    validate(c);
    return jsonOk(c,await puzzle.check(c.env,c.req.raw,await legacyWriteBody(c.req.raw,1024)));
  }
  return { enabled, challenge, verify };
}

export const { enabled, challenge, verify } = loginCaptchaHandlers(adminPuzzle);
