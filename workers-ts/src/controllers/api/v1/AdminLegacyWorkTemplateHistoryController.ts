import { and, eq, sql, type SQLWrapper } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { workGroupTemplate as template } from '@/models/schema';
import { workDeliveries } from '@/services/admin/AdminLegacyWorkDeliveries';
import { ownerChats } from '@/services/admin/AdminLegacyWorkOwnerChats';
import { historyEntries, historyLabel, readWorkHistory } from '@/services/admin/AdminLegacyWorkHistoryRead';
import { NotFoundException, ValidateException } from '@/utils/errors';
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
    const data = await readWorkHistory(c.get('container'), actor, async db => {
      const [row] = await db.select({
        id: template.id, type: template.type, name: template.name, client_type: template.clientType,
        template_type: template.templateType, send_type: template.sendType, send_time: template.sendTime,
        create_time: template.createTime, update_time: template.updateTime,
        users: bounded(template.userids), include: bounded(template.whereLabel), exclude: bounded(template.whereNotLabel),
        content: bounded(template.welcomeWords), failed: bounded(template.failExternalUserid),
        has_time_filter: sql<boolean>`btrim(${template.whereTime}) <> ''`,
        has_failure_detail: sql<boolean>`coalesce(${template.failExternalUserid}, '') <> '' or ${template.failMessage} <> ''`,
      }).from(template).where(and(eq(template.id, Number(raw)), eq(template.type, type))).limit(1);
      if (!row) throw new NotFoundException('未找到该类型的群发记录');
      const { users, include, exclude, failed, content, ...metadata } = row;
      return { ...metadata, name: historyLabel(metadata.name), assigned_member_count: historyEntries(users), include_label_count: historyEntries(include),
        exclude_label_count: historyEntries(exclude), failed_recipient_count: historyEntries(failed), ...preview(content),
        catalog_authority: 'postgresql_imported_history', remote_write_authority: 'not_migrated_requires_idempotent_outbox',
        pii_display: 'masked' };
    });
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
