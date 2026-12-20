import { and, eq, sql, type SQLWrapper } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { workGroupTemplate as template } from '@/models/schema';
import { workDeliveries } from '@/services/admin/AdminLegacyWorkDeliveries';
import { ownerChats } from '@/services/admin/AdminLegacyWorkOwnerChats';
import { historyEntries, historyLabel, readWorkHistory } from '@/services/admin/AdminLegacyWorkHistoryRead';
import { NotFoundException, ValidateException } from '@/utils/errors';
import { assertAdminConfirmation } from '@/middleware/private-confirmed-admin-get';
import { chatVersion, deletionTag, deleteChatTemplate } from '@/services/admin/AdminWorkChatTemplateDelete';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { reminderInput, remindGroup } from '@/services/admin/AdminWorkReminder';
import { authorizeReminder, reminderScope } from '@/services/admin/AdminWorkReminderScope';
import { jsonOk } from '@/utils/json';

// Lists may be imported as CSV or JSON arrays. Count entries, including
// duplicates, without publishing the underlying recipient or member keys.
const bounded = (column: SQLWrapper) =>
  sql<string | null>`case when octet_length(coalesce(${column}, '')) <= 65536 then coalesce(${column}, '') end`;
function preview(value: string | null) {
  // Only preview plain text. Provider payloads can contain tickets, account
  // identifiers, file URLs or media keys. Keep the fact of withholding explicit.
  if (value === null || /[\[\]{}<>@]|:\/\/|(?:secret|token|userid|ticket|signature|media_id)\s*[:=]|[0-9]{7,}/iu.test(value))
    return { content_preview: '', content_withheld: true, content_truncated: false };
  const points = [...value.trim().replace(/\s+/gu, ' ')];
  return { content_preview: points.slice(0, 180).join(''), content_withheld: false, content_truncated: points.length > 180 };
}

function detail(type: 0 | 1) {
  return async (c: Context<AppHonoEnv>) => {
    const raw = c.req.param('id');
    if (!raw || !/^[1-9][0-9]{0,9}$/u.test(raw) || Number(raw) > 2147483647 || new URL(c.req.url).search)
      throw new ValidateException('企微群发详情参数无效');
    const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
    const {data,tag} = await readWorkHistory(c.get('container'), actor, async (db,live) => {
      const [row] = await db.select({
        stamp: type===1 && c.req.header('X-Admin-Confirmed')==='review-chat-template:'+raw ? chatVersion : sql<string>`''`,
        id: template.id, type: template.type, name: template.name, client_type: template.clientType,
        template_type: template.templateType, send_type: template.sendType, send_time: template.sendTime,
        create_time: template.createTime, update_time: template.updateTime,
        users: bounded(template.userids), include: bounded(template.whereLabel), exclude: bounded(template.whereNotLabel),
        content: bounded(template.welcomeWords), failed: bounded(template.failExternalUserid),
        has_time_filter: sql<boolean>`btrim(${template.whereTime}) <> ''`,
        has_failure_detail: sql<boolean>`coalesce(${template.failExternalUserid}, '') <> '' or ${template.failMessage} <> ''`,
      }).from(template).where(and(eq(template.id, Number(raw)), eq(template.type, type))).limit(1);
      if (!row) throw new NotFoundException('未找到该类型的群发记录');
      const { users, include, exclude, failed, content, stamp, ...metadata } = row;
      const review=c.req.header('X-Admin-Confirmed')==='review-work-reminder:'+type+':'+raw;
      if (review) authorizeReminder(live);
      const reminder=review ? (await reminderScope(db,c.env,actor,{id:row.id,type},Math.floor(Date.now()/1000))).review : null;
      return { tag: stamp ? deletionTag(c.env,actor,live,row,stamp) : undefined, data: { ...metadata, ...(reminder ? {reminder} : {}), name: historyLabel(metadata.name), assigned_member_count: historyEntries(users), include_label_count: historyEntries(include),
        exclude_label_count: historyEntries(exclude), failed_recipient_count: historyEntries(failed), ...preview(content),
        catalog_authority: 'postgresql_imported_history', remote_write_authority: 'not_migrated_requires_idempotent_outbox',
        pii_display: 'masked' } };
    });
    if (tag) c.header('ETag',tag);
    return jsonOk(c, data);
  };
}

export const client = detail(0);
export const chat = detail(1);

export async function groupsByOwner(c: Context<AppHonoEnv>) {
  return jsonOk(c, await ownerChats(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, c.env, new URL(c.req.url).searchParams));
}

function delivery(type: 0 | 1, records: 'tasks' | 'results') {
  return async (c: Context<AppHonoEnv>) => jsonOk(c, await workDeliveries(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, c.env, type, records, c.req.param('id'), new URL(c.req.url).searchParams));
}

export const memberList = delivery(0, 'tasks');
export const clientList = delivery(0, 'results');
export const groupChatOwnerList = delivery(1, 'tasks');
export const groupChatList = delivery(1, 'results');

// Bare legacy requests give no evidence of intent to remove local history.
// They must never imply a cancellation of an external WeCom delivery.
export async function remove(c:Context<AppHonoEnv>) {
  if (!['X-Admin-Confirmed','If-Match','Idempotency-Key'].some(h=>c.req.raw.headers.has(h)))
    return c.json({status:501,msg:'未开放远端群发撤销',data:null});
  const id=Number(c.req.param('id')), req=c.req.raw;
  if (req.body!==null || (req.headers.get('content-length')??'0')!=='0'
    || ['transfer-encoding','content-encoding','x-admin-id','x-supplier-id','x-tenant-id','x-store-id','x-merchant-id',
      'x-http-method-override','x-method-override','x-original-method','x-http-method'].some(h=>req.headers.has(h)))
    throw new ValidateException('删除群发模板请求无效');
  assertAdminConfirmation(req,'X-Admin-Confirmed','delete-chat-template:'+id);
  const actor={id:c.get('adminId')??0,authVersion:c.get('socketAuthVersion')??'',expiresAt:c.get('socketTokenExp')??0};
  return jsonOk(c,await deleteChatTemplate(c.get('container'),actor,c.env,id,c.req.header('If-Match')??'',
    c.req.header('Idempotency-Key')??''));
}

export async function remind(c:Context<AppHonoEnv>) {
  const req=c.req.raw;
  if (['x-admin-id','x-supplier-id','x-tenant-id','x-store-id','x-merchant-id','x-http-method-override',
    'x-method-override','x-original-method','x-http-method'].some(h=>req.headers.has(h)))
    throw new ValidateException('群发提醒请求无效');
  const input=reminderInput(await legacyWriteBody(req,512),c.req.header('Idempotency-Key')??'',c.req.header('If-Match')??'');
  assertAdminConfirmation(req,'X-Admin-Confirmed',['remind-group',input.type,input.id,input.task_id,input.requestId].join(':'));
  const actor={id:c.get('adminId')??0,authVersion:c.get('socketAuthVersion')??'',expiresAt:c.get('socketTokenExp')??0};
  return jsonOk(c,await remindGroup(c.get('container'),actor,c.env,input));
}
