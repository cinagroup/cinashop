import { sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { Container } from '@/lib/di';
import { NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import type { AdminAuthorityActor } from './AdminAuthorityWriteService';
import { importedCorp as clientCorp } from './AdminLegacyWorkClientCount';
import { readWorkHistory } from './AdminLegacyWorkHistoryRead';
import { importedCorp as chatCorp } from './AdminLegacyWorkOwnerChats';

const invalid = () => new ValidateException('群发记录查询参数无效');
const unavailable = () => new NotFoundException('无法核对群发记录所属范围');
function input(raw: string | undefined, params: URLSearchParams) {
  if (!raw || !/^[1-9]\d{0,9}$/u.test(raw) || Number(raw) > 2147483647) throw invalid();
  for (const [key, value] of params) {
    if (!['page', 'limit', 'status'].includes(key) || params.getAll(key).length !== 1
      || !/^(0|[1-9]\d{0,9})$/u.test(value) || (value === '0' && key !== 'status')) throw invalid();
  }
  const page = Number(params.get('page') ?? 1), limit = Number(params.get('limit') ?? 20);
  const status = params.has('status') ? Number(params.get('status')) : undefined;
  const offset = (page - 1) * limit;
  if (limit > 100 || offset > 10000 || (status !== undefined && status > 255)) throw invalid();
  return { id: Number(raw), page, limit, status, offset };
}

export function workDeliveries(container: Container, actor: AdminAuthorityActor, env: Env, type: 0 | 1,
  records: 'tasks' | 'results', raw: string | undefined, params: URLSearchParams) {
  const { id, page, limit, status, offset } = input(raw, params);
  return readWorkHistory(container, actor, async db => {
    const corp = await (type === 0 ? clientCorp : chatCorp)(db, env);
    // These archives have no corp_id. Resolve each key across ALL corporations
    // before filtering by corporation. Reject a mixed archive even off-page.
    const recipient = type === 0 ? sql`
      select min(c.id) as target_id from work_client c
      where c.external_userid=r.external_userid and r.chat_id=''
        and r.external_userid ~ '^[A-Za-z0-9_-]{1,64}$' and r.external_userid<>'0'
      having count(*)=1 and bool_and(c.corp_id=${corp} and c.delete_time is null)`
      : sql`
      select min(c.id) as target_id from work_group_chat c
      where c.chat_id=r.chat_id and r.external_userid=''
        and r.chat_id ~ '^[A-Za-z0-9_-]{1,40}$' and r.chat_id<>'0'
      having count(*)=1 and bool_and(c.corp_id=${corp} and c.owner=r.userid)`;
    const target = type === 0 ? sql`target_id as client_id` : sql`target_id as group_id`;
    const projection = records === 'tasks'
      ? sql`select id, member_id, status, send_time, create_time from tasks`
      : sql`select id, member_id, ${target}, status, send_time, create_time, update_time from results`;
    // Repeated relation pairs are legitimate imports. They select messages,
    // never multiply real task or delivery rows (including repeated attempts).
    const [data] = await db.execute(sql`
      with messages as (
        select distinct l.msg_id from work_group_template t
        join work_group_msg_relation l on l.template_id=t.id
        where t.id=${id} and t.type=${type}
      ), tasks as (
        select t.id,t.msg_id,t.userid,t.status,t.send_time,t.create_time,m.member_id
        from messages join work_group_msg_task t using(msg_id)
        left join lateral (
          select min(w.id) as member_id from work_member w where w.userid=t.userid
            and t.userid ~ '^[A-Za-z0-9_-]{1,64}$' and t.userid<>'0'
          having count(*)=1 and bool_and(w.corp_id=${corp})
        ) m on true
      ), senders as (
        select distinct msg_id,userid,member_id from tasks
      ), results as (
        select r.id,r.status,r.send_time,r.create_time,r.update_time,s.member_id,d.target_id
        from messages join work_group_msg_send_result r using(msg_id)
        left join senders s on s.msg_id=r.msg_id and s.userid=r.userid
        left join lateral (${recipient}) d on true
      ), scope as (
        select exists (select from messages)
          and not exists (select from messages m where m.msg_id in ('','0') or m.msg_id ~ '[[:space:][:cntrl:]]'
            or exists (select from work_group_msg_relation peer where peer.msg_id=m.msg_id and peer.template_id<>${id})
            or not exists (select from tasks t where t.msg_id=m.msg_id))
          and not exists (select from tasks where member_id is null or member_id<=0
            or id<=0 or status not between 0 and 255 or send_time<0 or create_time<0)
          and not exists (select from results where member_id is null or target_id is null or target_id<=0
            or id<=0 or status not between 0 and 255 or send_time<0 or create_time<0 or update_time<0) as valid
      ), filtered as (
        ${projection} ${status === undefined ? sql`` : sql`where status=${status}`}
      ), paged as (
        select * from filtered order by send_time desc,id desc limit ${limit} offset ${offset}
      )
      select (select count(*)::int from filtered) as count,
        coalesce((select jsonb_agg(p order by p.send_time desc,p.id desc) from paged p),'[]'::jsonb) as list
      from scope where valid`).catch(() => { throw new ServiceUnavailableException('群发记录暂时不可用'); });
    if (!data) throw unavailable();
    return { count: data.count, list: data.list, page, limit, catalog_authority: 'postgresql_imported_history',
      remote_write_authority: 'not_migrated_requires_idempotent_outbox' };
  });
}
