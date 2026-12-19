import { and, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { legacyCategory as category, workChannelCode as channel, workMember as member } from '@/models/schema';
import { ApiErrorCode, AuthException, NotFoundException, ValidateException } from '@/utils/errors';
import type { AdminAuthorityActor } from './AdminAuthorityWriteService';
import { importedCorp } from './AdminLegacyWorkClientCount';
import { historyLabel, readWorkHistory } from './AdminLegacyWorkHistoryRead';
import { hasAdminPermission } from './AdminPermissionService';

const unavailable = () => new NotFoundException('无法核对企微渠道客户范围');
const invalid = () => new ValidateException('渠道编号或分页参数无效');

function query(params: URLSearchParams) {
  const seen = new Set<string>();
  for (const [key, value] of params) {
    if (seen.has(key) || !['id', 'channel_id', 'page', 'limit'].includes(key)
      || !/^[1-9][0-9]{0,9}$/u.test(value) || Number(value) > 2147483647) throw invalid();
    seen.add(key);
  }
  if (params.has('id') === params.has('channel_id')) throw invalid();
  const id = Number(params.get('id') ?? params.get('channel_id'));
  const page = Number(params.get('page') ?? 1), limit = Number(params.get('limit') ?? 20);
  const offset = (page - 1) * limit;
  if (limit > 100 || offset > 10000) throw invalid();
  return { id, page, limit, offset };
}

function assignments(raw: string) {
  const text = raw.trim();
  if (!text) return [];
  let entries: unknown;
  try {
    entries = text.startsWith('[') ? JSON.parse(text) : text.split(',').map(item => item.trim()).filter(Boolean);
  } catch { throw unavailable(); }
  if (!Array.isArray(entries) || entries.length > 100) throw unavailable();
  return entries.map((entry: unknown) => {
    if (typeof entry !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/u.test(entry) || /^\d+$/u.test(entry)) throw unavailable();
    return entry;
  });
}

// Channel headers lack a corp_id. Verify their platform category, configuration
// identity and every named employee before handling any follow relationships.
async function verifyHeader(db: DbClient, id: number, corp: string) {
  const [row] = await db.select({ type: channel.type, members: channel.userids, reserve: channel.reserveUserid })
    .from(channel).innerJoin(category, and(eq(channel.cateId, category.id), gt(category.id, 0),
      eq(category.group, 4), eq(category.type, 0), eq(category.ownerId, 0), eq(category.relationId, 0)))
    .where(and(eq(channel.id, id), isNull(channel.deleteTime), inArray(channel.status, [0, 1]),
      sql`${channel.configId} ~ '^[a-zA-Z0-9_-]{1,64}$' and ${channel.configId} <> '0'
        and not exists (select from work_channel_code peer where peer.config_id = ${channel.configId}
          and peer.id <> ${channel.id})`));
  if (!row) throw unavailable();
  const fixed = assignments(row.members), reserve = assignments(row.reserve);
  // For rotating codes, the reserve belongs to the header. A historical follow
  // can belong to an employee who is no longer in today's rotation.
  if (row.type === 0 ? !fixed.length : row.type !== 1 || !reserve.length) throw unavailable();
  const ids = [...new Set([...fixed, ...reserve])];
  const people = await db.select({ id: member.id, userid: member.userid, corp: member.corpId })
    .from(member).where(inArray(member.userid, ids)).limit(ids.length + 1);
  if (people.length !== ids.length || new Set(people.map(person => person.userid)).size !== ids.length
    || people.some(person => person.id <= 0 || person.corp !== corp)) throw unavailable();
}

type Row = { valid: boolean; total: number; id: number | null; name: string | null;
  type: number | null; follow_count: number | null; createtime: number | null };

export function listChannelClients(container: Container, actor: AdminAuthorityActor,
  source: Parameters<typeof importedCorp>[1], params: URLSearchParams) {
  const { id, page, limit, offset } = query(params);
  return readWorkHistory(container, actor, async (db, live) => {
    if (live.level !== 0 && !hasAdminPermission(live.keys, 'work_channel_clients.view'))
      throw new AuthException('无权查看渠道关联客户', ApiErrorCode.ERR_AUTH);
    const corp = await importedCorp(db, source);
    await verifyHeader(db, id, corp);
    // Validate the whole channel before pagination. A foreign or ambiguous
    // follow must not turn into a partial list or an apparently empty page.
    const rows = await db.execute<Row>(sql`
      WITH linked AS MATERIALIZED (
        SELECT f.client_id, f.userid, f.createtime, f.is_del_user, c.delete_time,
          (f.id > 0 AND f.client_id > 0 AND f.is_del_user IN (0, 1) AND f.createtime >= 0
            AND c.corp_id = ${corp} AND c.external_userid NOT IN ('', '0')
            AND f.userid ~ '^[a-zA-Z0-9_-]{1,64}$' AND f.userid !~ '^[0-9]+$'
            AND (SELECT count(*) = 1 AND bool_and(m.id > 0 AND m.corp_id = ${corp})
                 FROM work_member m WHERE m.userid = f.userid)) IS TRUE AS valid
        FROM work_client_follow f LEFT JOIN work_client c ON c.id = f.client_id
        WHERE f.state = ${'channelCode-' + id}
      ), clients AS MATERIALIZED (
        SELECT client_id, max(createtime) AS createtime, count(*)::int AS follow_count,
          count(DISTINCT userid) = count(*) AS distinct_members
        FROM linked WHERE is_del_user = 0 AND delete_time IS NULL GROUP BY client_id
      ), totals AS (
        SELECT count(*)::int AS total, NOT EXISTS (SELECT FROM linked WHERE NOT valid)
          AND NOT EXISTS (SELECT FROM clients WHERE NOT distinct_members) AS valid FROM clients
      ), paged AS (
        SELECT c.id, c.name, c.type, a.follow_count, a.createtime FROM clients a JOIN work_client c ON c.id = a.client_id
        ORDER BY a.createtime DESC, c.id DESC LIMIT ${limit} OFFSET ${offset}
      )
      SELECT totals.*, paged.* FROM totals LEFT JOIN paged ON totals.valid
      ORDER BY paged.createtime DESC, paged.id DESC`);
    const summary = rows[0];
    if (!summary?.valid || !Number.isSafeInteger(summary.total) || summary.total < 0) throw unavailable();
    const list = rows.filter(row => row.id !== null).map(row => ({
      id: row.id, name: historyLabel(row.name ?? ''), type: row.type, follow_count: row.follow_count, createtime: row.createtime,
    }));
    if (list.length !== Math.min(limit, Math.max(0, summary.total - offset))) throw unavailable();
    return { channel_id: id, page, limit, count: summary.total, list, catalog_authority: 'postgresql_imported_history' };
  });
}
