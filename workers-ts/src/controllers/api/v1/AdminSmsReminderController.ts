import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { changes, invalid, reminderForm, saveReminders } from '@/services/admin/AdminSmsReminderService';
import { jsonOk } from '@/utils/json';

type C = Context<AppHonoEnv>;
function actor(c: C) {
  c.header('Referrer-Policy','no-referrer');
  const h = c.req.raw.headers;
  if ((h.has('origin') && h.get('origin') !== new URL(c.req.url).origin) ||
      (h.get('sec-fetch-site') ?? 'same-origin') !== 'same-origin' || (h.get('sec-fetch-dest') ?? 'empty') !== 'empty' ||
      ['x-admin-id','x-division-id','x-user-id','x-tenant-id','x-store-id','x-supplier-id','x-merchant-id','x-http-method',
        'x-http-method-override','x-method-override','x-original-method','purpose','sec-purpose','x-purpose','x-moz',
        'range','if-none-match','if-modified-since'].some(k => h.has(k))) throw invalid();
  return { id:c.get('adminId') ?? 0,authVersion:c.get('socketAuthVersion') ?? '',expiresAt:c.get('socketTokenExp') ?? 0 };
}
export async function form(c: C) {
  const admin = actor(c), h = c.req.raw.headers, q = [...new URL(c.req.url).searchParams];
  if (q.length > 1 || (q.length && (q[0][0] !== 'tab_id' || !/^[1-9]\d{0,9}$/u.test(q[0][1]) ||
      Number(q[0][1]) > 2147483647)) || h.has('x-admin-confirmed') || h.has('if-match')) throw invalid();
  const data = await reminderForm(c.get('container'),admin,c.env,q.length ? Number(q[0][1]) : undefined);
  c.header('ETag','"'+data.revision+'"');
  return jsonOk(c,data);
}
export async function save(c: C) {
  const admin = actor(c), request = c.req.raw, h = request.headers;
  const revision = /^"([a-f0-9]{64})"$/u.exec(h.get('if-match') ?? '')?.[1], key = h.get('idempotency-key');
  if (!revision || !key || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(key) ||
      h.get('x-admin-confirmed') !== 'sms-reminders-save') throw invalid();
  return jsonOk(c,await saveReminders(c.get('container'),admin,c.env,revision,key,
    changes(await legacyWriteBody(request,2048))));
}
