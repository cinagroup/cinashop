import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { Container, DbClient } from '@/lib/di';
import { systemConfig, workMember, workMoment } from '@/models/schema';
import { normalizeConfigScalar } from '@/utils/config';
import { NotFoundException, ValidateException } from '@/utils/errors';
import type { AdminAuthorityActor } from './AdminAuthorityWriteService';
import { readWorkHistory } from './AdminLegacyWorkHistoryRead';

type Source = Pick<Env, 'WECHAT_WORK_MEMBER_CURRENT_AUTHORITY' | 'WECHAT_WORK_CLIENT_CURRENT_AUTHORITY'>;
const maxEmployees = 1000;
const unavailable = () => new NotFoundException('朋友圈历史明细不可用');
const invalid = () => new ValidateException('朋友圈明细查询参数无效');
const token = /^[A-Za-z0-9_-]{1,64}$/u;

function parse({ search, searchParams: params }: URL) {
  // Only the literal unreserved alphabet is needed for an external task key.
  if (search.length > 160 || !/^\?[a-z_]+=[A-Za-z0-9_-]+(?:&[a-z_]+=[A-Za-z0-9_-]+)*$/u.test(search)) throw invalid();
  for (const key of params.keys()) {
    if (!['id', 'moment_id', 'page', 'limit'].includes(key) || params.getAll(key).length !== 1) throw invalid();
  }
  if (params.has('id') === params.has('moment_id')) throw invalid();
  const number = (raw: string, max: number) => {
    if (!/^[1-9][0-9]{0,9}$/u.test(raw) || Number(raw) > max) throw invalid();
    return Number(raw);
  };
  const moment = params.get('moment_id');
  if (moment !== null && (!token.test(moment) || moment === '0')) throw invalid();
  const match = moment === null ? eq(workMoment.id, number(params.get('id')!, 2147483647)) : eq(workMoment.momentId, moment);
  const page = number(params.get('page') ?? '1', maxEmployees);
  const limit = number(params.get('limit') ?? '20', 100);
  return { match, page, limit };
}

// Never silently consult old identities when a current catalog has taken over.
// Only the fixed platform key is read. A configured corp alone cannot prove a
// task belongs to it; the complete sender and recipient sets are checked below.
async function importedCorp(db: DbClient, source: Source) {
  if (source.WECHAT_WORK_MEMBER_CURRENT_AUTHORITY?.trim() === 'verified' ||
      source.WECHAT_WORK_CLIENT_CURRENT_AUTHORITY?.trim() === 'verified') throw unavailable();
  const config = await db.select({
    value: systemConfig.value,
    blocked: sql<boolean>`EXISTS (SELECT FROM work_member_current) OR EXISTS (SELECT FROM work_member_identity_alias)
      OR EXISTS (SELECT FROM work_client_current) OR EXISTS (SELECT FROM work_client_projection_fence)`,
  }).from(systemConfig).where(and(eq(systemConfig.isStore, 0), eq(systemConfig.menuName, 'wechat_work_corpid'))).limit(2);
  if (config.length !== 1 || config[0].blocked !== false) throw unavailable();
  const corp = normalizeConfigScalar(config[0].value);
  if (!/^[A-Za-z0-9_-]{1,18}$/u.test(corp) || corp === '0') throw unavailable();
  return corp;
}

function assignments(raw: string | null): string[] {
  if (!raw) throw unavailable();
  let values: unknown;
  try { values = raw.startsWith('[') ? JSON.parse(raw) : raw.split(','); }
  catch { throw unavailable(); }
  // Bare numeric IDs might be local row IDs. Never guess what they represent.
  if (!Array.isArray(values) || !values.length || values.length > maxEmployees ||
      values.some(v => typeof v !== 'string' || !token.test(v) || /^\d+$/u.test(v)) ||
      new Set(values).size !== values.length) throw unavailable();
  return values;
}

async function assignedMembers(db: DbClient, ids: string[], corp: string) {
  const rows = await db.select({ id: workMember.id, userid: workMember.userid, corp: workMember.corpId })
    .from(workMember).where(inArray(workMember.userid, ids)).limit(ids.length + 1);
  if (rows.length !== ids.length || new Set(rows.map(row => row.userid)).size !== ids.length ||
      rows.some(row => row.id <= 0 || row.corp !== corp)) throw unavailable();
  return new Set(rows.map(row => row.id));
}

type Delivery = { id: number; member_id: number | null; status: number; external_user_count: number | null; create_time: number };

async function deliveries(db: DbClient, task: number, corp: string, members: Set<number>) {
  // No external recipient ID or payload leaves PostgreSQL. Check each
  // occurrence independently. Detail counts repeated deliveries, while one
  // occurrence joining multiple directory identities is ambiguous.
  const rows = await db.execute<Delivery>(sql`
    WITH attempts AS MATERIALIZED (
      SELECT r.id, m.id AS member_id, r.status, r.create_time,
        CASE WHEN r.external_userid IS NULL OR r.external_userid IN ('', '0') THEN '[]'::jsonb
          WHEN octet_length(r.external_userid) > 65536 THEN NULL
          WHEN pg_input_is_valid(r.external_userid, 'jsonb') THEN r.external_userid::jsonb END AS recipients
      FROM work_moment_send_result r
      JOIN work_moment t ON t.moment_id = r.moment_id
      LEFT JOIN work_member m ON m.userid = r.user_id
      WHERE t.id = ${task}
      LIMIT ${members.size + 1}
    )
    SELECT id, member_id, status, create_time,
      CASE WHEN jsonb_typeof(recipients) IS DISTINCT FROM 'array' THEN NULL
        WHEN EXISTS (
          SELECT 1 FROM jsonb_array_elements(recipients) WITH ORDINALITY AS entry(item, position)
          LEFT JOIN work_client c ON c.external_userid = (entry.item #>> '{}')
          GROUP BY entry.position, entry.item
          HAVING jsonb_typeof(entry.item) <> 'string' OR (entry.item #>> '{}') !~ '^[A-Za-z0-9_-]{1,64}$'
            OR (entry.item #>> '{}') = '0' OR count(*) <> 1
            OR count(c.id) FILTER (WHERE c.corp_id = ${corp} AND c.delete_time IS NULL AND c.id > 0) <> 1
        ) THEN NULL
        WHEN status = 1 THEN jsonb_array_length(recipients) ELSE 0 END AS external_user_count
    FROM attempts ORDER BY create_time DESC, id DESC`);
  if (rows.length > members.size || new Set(rows.map(row => row.member_id)).size !== rows.length ||
      rows.some(row => row.id <= 0 || row.create_time < 0 || row.member_id === null || !members.has(row.member_id) ||
        row.external_user_count === null)) throw unavailable();
  return rows;
}

export function readMomentResults(container: Container, actor: AdminAuthorityActor, url: URL, source: Source) {
  const { match, page, limit } = parse(url);
  return readWorkHistory(container, actor, async db => {
    const corp = await importedCorp(db, source);
    // work_moment.moment_id is indexed, not unique. Even a lookup by local
    // primary key must reject all tasks sharing the result set.
    const [task] = await db.select({
      id: workMoment.id,
      senders: sql<string | null>`CASE WHEN octet_length(${workMoment.userIds}) <= 70000 THEN ${workMoment.userIds} END`,
    }).from(workMoment).where(and(match, sql`${workMoment.momentId} ~ '^[A-Za-z0-9_-]{1,64}$'
      AND ${workMoment.momentId} <> '0' AND NOT EXISTS (
        SELECT FROM work_moment other WHERE other.moment_id = ${workMoment.momentId} AND other.id <> ${workMoment.id}
      )`)).limit(1);
    if (!task || task.id <= 0) throw unavailable();
    const members = await assignedMembers(db, assignments(task.senders), corp);
    const rows = await deliveries(db, task.id, corp, members);
    return {
      list: rows.slice((page - 1) * limit, page * limit),
      count: rows.length, page, limit,
      catalog_authority: 'postgresql_imported_history', pii_display: 'masked',
      remote_write_authority: 'not_migrated_requires_idempotent_outbox',
    };
  });
}
