import { and, desc, eq, gt, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { Container, DbClient } from '@/lib/di';
import { systemConfig, workGroupChat as chat, workMember as member } from '@/models/schema';
import { normalizeConfigScalar } from '@/utils/config';
import { NotFoundException, ValidateException } from '@/utils/errors';
import type { AdminAuthorityActor } from './AdminAuthorityWriteService';
import { historyLabel, readWorkHistory } from './AdminLegacyWorkHistoryRead';

type Source = Pick<Env, 'WECHAT_WORK_MEMBER_CURRENT_AUTHORITY' | 'WECHAT_WORK_GROUP_CHAT_CURRENT_AUTHORITY'>;
const unavailable = () => new NotFoundException('群主和客户群历史目录不可用');
const invalid = () => new ValidateException('群主和客户群查询参数无效');

function input(params: URLSearchParams) {
  for (const [key, value] of params) {
    if (!['owner_id', 'page', 'limit', 'status'].includes(key) || params.getAll(key).length !== 1
      || !/^(0|[1-9][0-9]{0,9})$/u.test(value) || Number(value) > 2147483647 || (key !== 'status' && value === '0')) throw invalid();
  }
  const page = Number(params.get('page') ?? 1), limit = Number(params.get('limit') ?? 20);
  const status = params.has('status') ? Number(params.get('status')) : undefined;
  if (limit > 100 || (page - 1) * limit > 10000 || (status !== undefined && status > 255)) throw invalid();
  return { page, limit, status, owner: params.has('owner_id') ? Number(params.get('owner_id')) : undefined };
}

export async function importedCorp(db: DbClient, source: Source) {
  if (source.WECHAT_WORK_GROUP_CHAT_CURRENT_AUTHORITY?.trim() === 'verified'
      || source.WECHAT_WORK_MEMBER_CURRENT_AUTHORITY?.trim() === 'verified') throw unavailable();
  const config = await db.select({ value: systemConfig.value,
    blocked: sql<boolean>`exists (select from work_member_current) or exists (select from work_member_identity_alias)
      or exists (select from work_group_chat_current) or exists (select from work_group_chat_projection_fence)
      or exists (select from work_group_chat_member_current)`,
  }).from(systemConfig).where(and(eq(systemConfig.menuName, 'wechat_work_corpid'), eq(systemConfig.isStore, 0))).limit(2);
  if (config.length !== 1 || config[0].blocked !== false) throw unavailable();
  const corp = normalizeConfigScalar(config[0].value);
  if (!/^[A-Za-z0-9_-]{1,18}$/u.test(corp) || corp === '0') throw unavailable();
  return corp;
}

/** Historical picker only. The local numeric IDs do not authorize sending. */
export function ownerChats(container: Container, actor: AdminAuthorityActor, source: Source, params: URLSearchParams) {
  const { owner, status, page, limit } = input(params);
  return readWorkHistory(container, actor, async db => {
    const corp = await importedCorp(db, source);
    const eligible = and(eq(member.corpId, corp), gt(member.id, 0), eq(member.enable, 1), eq(member.status, 1),
      sql`${member.userid} ~ '^[A-Za-z0-9_-]{1,64}$' and ${member.userid} <> '0'`,
      sql`not exists (select 1 from work_member peer where peer.userid=${member.userid} and peer.id<>${member.id})`,
      owner === undefined ? undefined : eq(member.id, owner));
    if (owner !== undefined) {
      const [found] = await db.select({ id: member.id }).from(member).where(eligible);
      if (!found) throw unavailable();
    }
    const match = and(eq(chat.owner, member.userid), eq(chat.corpId, member.corpId));
    const where = and(eligible, gt(chat.id, 0), sql`${chat.status} between 0 and 255 and ${chat.memberNum} >= 0`,
      sql`${chat.chatId} ~ '^[A-Za-z0-9_-]{1,40}$' and ${chat.chatId}<>'0'`,
      sql`not exists (select 1 from work_group_chat peer where peer.corp_id=${chat.corpId}
        and peer.chat_id=${chat.chatId} and peer.id<>${chat.id})`,
      status === undefined ? undefined : eq(chat.status, status));
    const [total] = await db.select({ count: sql<number>`count(*)::int`,
      owner_count: sql<number>`count(distinct ${member.id})::int` }).from(chat).innerJoin(member, match).where(where);
    const rows = await db.select({ id: chat.id, owner_id: member.id, member_num: chat.memberNum, status: chat.status,
      update_time: chat.updateTime,
      name: sql<string>`case when trim(${chat.name}) in (${chat.chatId},${chat.owner},${chat.corpId}) then '' else ${chat.name} end`,
    }).from(chat).innerJoin(member, match).where(where)
      .orderBy(desc(chat.updateTime), desc(chat.id)).limit(limit).offset((page - 1) * limit);
    return { ...total, page, limit, list: rows.map(row => ({ ...row, name: historyLabel(row.name) })),
      catalog_authority: 'postgresql_imported_history', pii_display: 'masked',
      remote_write_authority: 'not_migrated_requires_idempotent_outbox' };
  });
}
