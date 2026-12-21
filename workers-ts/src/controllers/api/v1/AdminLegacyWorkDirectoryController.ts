import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { AdminLegacyWorkDirectoryService, type WorkDirectory } from '@/services/admin/AdminLegacyWorkDirectoryService';
import { assertAdminConfirmation, assertConfirmedGet } from '@/middleware/private-confirmed-admin-get';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { readWorkHistory } from '@/services/admin/AdminLegacyWorkHistoryRead';
import { createWorkChannel, parseChannelCreate } from '@/services/admin/AdminWorkChannelCreate';
import { authorize, channelScope, invalid, now, unavailable } from '@/services/admin/AdminWorkChannelScope';
import { createChat } from '@/services/admin/AdminWorkChatCreate';
import * as chat from '@/services/admin/AdminWorkChatScope';
import { ApiException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;
async function read(c: C, kind: WorkDirectory) {
  const service = new AdminLegacyWorkDirectoryService(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, c.env);
  return jsonOk(c, await service.read(kind, new URL(c.req.url)));
}

export const departments = (c: C) => read(c, 'departments');
export const members = (c: C) => read(c, 'members');
function channelActor(c:C,bad=invalid) {
  if (new URL(c.req.url).search || ['x-admin-id','x-store-id','x-tenant-id','x-merchant-id','x-supplier-id',
    'x-http-method-override','x-method-override','x-http-method','x-original-method'].some(h=>c.req.raw.headers.has(h))) throw bad();
  return {id:c.get('adminId')??0,authVersion:c.get('socketAuthVersion')??'',expiresAt:c.get('socketTokenExp')??0};
}
export async function channels(c:C) {
  if (c.req.header('X-Admin-Confirmed')!=='review-work-channel') return read(c,'channels');
  assertConfirmedGet(c.req.raw,'X-Admin-Confirmed',()=> 'review-work-channel');
  const actor=channelActor(c);
  try {
    return jsonOk(c,await readWorkHistory(c.get('container'),actor,async(db,live)=>{
      authorize(live);
      return (await channelScope(db,c.env,actor,now())).review;
    }));
  } catch (e) { if (e instanceof ApiException) throw e; throw unavailable(); }
}
export async function createChannel(c:C) {
  const actor=channelActor(c);
  const input=parseChannelCreate(await legacyWriteBody(c.req.raw,65536),c.req.header('Idempotency-Key')??'',c.req.header('If-Match')??'');
  assertAdminConfirmation(c.req.raw,'X-Admin-Confirmed','create-work-channel:'+input.key);
  try { return jsonOk(c,await createWorkChannel(c,c.get('container'),c.env,actor,input)); }
  catch (e) { if (e instanceof ApiException) throw e; throw unavailable(); }
}
export async function templates(c:C) {
  if (c.req.header('X-Admin-Confirmed')!=='review-work-chat') return read(c,'templates');
  assertConfirmedGet(c.req.raw,'X-Admin-Confirmed',()=> 'review-work-chat');
  const actor=channelActor(c,chat.invalid);
  try {
    return jsonOk(c,await readWorkHistory(c.get('container'),actor,async(db,live)=>{
      chat.authorize(live);
      return (await chat.chatScope(db,c.env,actor,now())).review;
    }));
  } catch (e) { if (e instanceof ApiException) throw e; throw chat.unavailable(); }
}
export async function createTemplate(c:C) {
  const actor=channelActor(c,chat.invalid);
  const input=chat.parseChat(await legacyWriteBody(c.req.raw,16384),c.req.header('Idempotency-Key')??'',c.req.header('If-Match')??'');
  assertAdminConfirmation(c.req.raw,'X-Admin-Confirmed','create-work-chat:'+input.key);
  try { return jsonOk(c,await createChat(c.get('container'),actor,c.env,input)); }
  catch (e) { if (e instanceof ApiException) throw e; throw chat.unavailable(); }
}
