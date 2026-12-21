import { and, eq, gt, isNull, sql, type SQLWrapper } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { legacyCategory as category, workChannelCode as code, workGroupChatAuth as auth } from '@/models/schema';
import { NotFoundException } from '@/utils/errors';
import type { AdminAuthorityActor } from './AdminAuthorityWriteService';
import { channelTag, channelVersion } from './AdminLegacyWorkChannelWrite';
import { historyEntries, historyLabel, readWorkHistory } from './AdminLegacyWorkHistoryRead';

const metadata = {
  catalog_authority: 'postgresql_imported_history',
  remote_write_authority: 'not_migrated_requires_idempotent_outbox',
  pii_display: 'masked',
} as const;
const missing = () => new NotFoundException('企微历史记录不存在');
const present = (field: SQLWrapper) => sql<boolean>`${field} ~ '[^[:space:]]'`;

async function channel(db: DbClient, id: number, actor: AdminAuthorityActor, key: string) {
  const [row] = await db.select({
    ...channelVersion, name: code.name, type: code.type, status: code.status, category_name: category.name,
    members: code.userids, has_reserve_member: present(code.reserveUserid), skip_verify: code.skipVerify,
    add_upper_limit: code.addUpperLimit, welcome_type: code.welcomeType,
    welcome_configured: present(code.welcomeWords), labels_configured: present(code.labelId),
    client_num: code.clientNum, create_time: code.createTime, update_time: code.updateTime,
  }).from(code).innerJoin(category, and(eq(category.id, code.cateId), gt(category.id, 0),
    eq(category.group, 4), eq(category.type, 0), eq(category.relationId, 0), eq(category.ownerId, 0)))
    .where(and(eq(code.id, id), isNull(code.deleteTime)));
  if (!row) throw missing();
  const { name, category_name, members, channelVersion: version, categoryVersion, ...settings } = row;
  return { tag: channelTag(key, actor, id, { channelVersion: version, categoryVersion }),
    data: { ...metadata, ...settings, name: historyLabel(name), category_name: historyLabel(category_name),
    assigned_member_count: historyEntries(members, 'skip-empty') } };
}

async function groupAuth(db: DbClient, id: number) {
  const [row] = await db.select({
    name: auth.name, auth_group_chat: auth.authGroupChat, group_name: auth.groupName, group_num: auth.groupNum,
    chat_selection_configured: present(auth.chatId), labels_configured: present(auth.label),
    create_time: auth.createTime, update_time: auth.updateTime,
  }).from(auth).where(and(eq(auth.id, id), isNull(auth.deleteTime)));
  if (!row) throw missing();
  return { ...metadata, ...row, name: historyLabel(row.name), group_name: historyLabel(row.group_name) };
}

export function workHistory(container: Container, actor: AdminAuthorityActor, kind: 'channel' | 'groupAuth', id: number, key: string) {
  return readWorkHistory(container, actor, async db => kind === 'channel' ? channel(db, id, actor, key)
    : { tag: null, data: await groupAuth(db, id) });
}
