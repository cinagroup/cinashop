import { and, eq, gt, gte, inArray, lt, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { Container } from '@/lib/di';
import { workGroupChat as chat, workGroupChatMember as member } from '@/models/schema';
import { NotFoundException, ValidateException } from '@/utils/errors';
import { parseWorkGroupTemplateTime } from '../../../../view/common/workGroupTemplateHistoryTime';
import type { AdminAuthorityActor } from './AdminAuthorityWriteService';
import { readWorkHistory } from './AdminLegacyWorkHistoryRead';
import { importedCorp } from './AdminLegacyWorkOwnerChats';

const invalid = () => new ValidateException('请指定有效的客户群和统计时间范围');

function period(time: string, now: number) {
  if (!time) return undefined;
  const custom = /^\d{4}\/\d{2}\/\d{2}-\d{4}\/\d{2}\/\d{2}$/u.test(time);
  if (!custom && !['today', 'yesterday', 'week', 'last week', 'month', 'last month', 'year', 'last year'].includes(time)) throw invalid();
  let range;
  try { range = parseWorkGroupTemplateTime(time, now); } catch { throw invalid(); }
  if (range.start === undefined || range.end === undefined) throw invalid();
  // Picker date pairs already end at next midnight; calendar tokens end at 23:59:59.
  const until = range.end + (custom ? 0 : 1);
  if (until - range.start > 366 * 86400) throw invalid();
  const format = ['today', 'yesterday'].includes(time) ? 'YYYY-MM-DD HH24'
    : ['year', 'last year'].includes(time) ? 'YYYY-MM' : 'YYYY-MM-DD';
  return { start: range.start, until, format };
}

export function groupChatStatistics(container: Container, actor: AdminAuthorityActor, env: Env, params: URLSearchParams) {
  const raw = params.get('id');
  if (!raw || !/^[1-9]\d{0,9}$/u.test(raw) || Number(raw) > 2147483647) throw invalid();
  for (const key of params.keys()) if (!['id', 'time'].includes(key) || params.getAll(key).length !== 1) throw invalid();
  const id = Number(raw);
  return readWorkHistory(container, actor, async db => {
    const corp = await importedCorp(db, env);
    const [group] = await db.select({ groupChatSum: chat.memberNum, groupChatReturnSum: chat.retreatGroupNum,
      now: sql<number>`floor(extract(epoch from transaction_timestamp()))::integer`,
    }).from(chat).where(and(eq(chat.id, id), eq(chat.corpId, corp), gte(chat.memberNum, 0), gte(chat.retreatGroupNum, 0),
      sql`${chat.status} between 0 and 255 and ${chat.chatId} ~ '^[A-Za-z0-9_-]{1,40}$' and ${chat.chatId} <> '0'`,
      sql`not exists (select 1 from work_group_chat peer where peer.corp_id=${chat.corpId}
        and peer.chat_id=${chat.chatId} and peer.id<>${chat.id})`));
    if (!group) throw new NotFoundException('未找到可核对的历史客户群');
    const { now, ...totals } = group;
    const today = period('today', now)!;
    const range = period(params.get('time') ?? '', now);
    const scope = and(eq(member.groupId, id), inArray(member.status, [0, 1]), gt(member.joinTime, 0));
    // PHP uses join_time for BOTH statuses. This is not an event-time exit history.
    const counts = { joined: sql<number>`count(*) filter (where ${member.status}=1)::int`,
      departed: sql<number>`count(*) filter (where ${member.status}=0)::int` };
    const [current] = await db.select(counts).from(member).where(and(scope,
      gte(member.joinTime, today.start), lt(member.joinTime, today.until)));
    const bucket = sql<string>`to_char(to_timestamp(${member.joinTime}) at time zone 'Asia/Shanghai', ${range?.format ?? 'YYYY-MM-DD'})`;
    const series = await db.select({ time: bucket, ...counts }).from(member).where(and(scope,
      range && gte(member.joinTime, range.start), range && lt(member.joinTime, range.until)))
      .groupBy(sql`1`).orderBy(sql`1`).limit(367);
    if (series.length > 366) throw new ValidateException('历史数据超过366个日期，请缩小查询范围');
    return { ...totals, toDaySum: current.joined, toDayReturn: current.departed,
      groupChatList: series.map(row => ({ time: row.time, sum: row.joined })),
      groupChatReturnList: series.map(row => ({ time: row.time, sum: row.departed })),
      catalog_authority: 'postgresql_imported_history', time_basis: 'join_time' };
  });
}