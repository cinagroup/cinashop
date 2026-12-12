import { sql, type SQL } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { user } from '@/models/schema';
import { promoterPeopleQuery } from '@/services/user/PromoterPeopleInput';
import { ApiErrorCode, AuthException, NotFoundException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { legacyExportFile, shanghaiTimestamp } from './AdminLegacyBoundedExport';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

export type Report = 'index' | 'statistics' | 'stair' | 'stairStatistics' | 'spread' | 'export';
const invalid = () => new ValidateException('推广人查询参数无效');

function number(raw: string | undefined, max = 2147483647, min = 1) {
  if (raw === undefined || !/^(0|[1-9][0-9]{0,9})$/u.test(raw) || Number(raw) > max || Number(raw) < min) throw invalid();
  return Number(raw);
}
function parse(kind: Report, params: URLSearchParams, id?: string) {
  const members = kind === 'stair' || kind === 'stairStatistics';
  const directory = kind === 'index' || kind === 'statistics' || kind === 'export';
  const allowed = ['keyword', 'nickname', 'start', 'stop'];
  if (kind !== 'export') allowed.push('page', 'limit');
  if (members) allowed.push('uid', 'grade');
  for (const key of params.keys()) {
    if (!allowed.includes(key) || params.getAll(key).length !== 1) throw invalid();
  }
  if ((params.has('nickname') && params.has('keyword')) || params.has('start') !== params.has('stop')) throw invalid();
  const raw = (key: string, fallback: string) => params.get(key) ?? fallback;
  const query = promoterPeopleQuery({
    grade: number(raw('grade', '0'), 1, 0),
    page: number(raw('page', '1'), 500),
    keyword: raw('nickname', raw('keyword', '')),
    start: number(raw('start', '0'), 2147483647, 0), stop: number(raw('stop', '0'), 2147483647, 0),
  });
  return { ...query, limit: number(raw('limit', '20'), 100),
    owner: directory ? 0 : number(members ? params.get('uid') ?? undefined : id) };
}
type Query = ReturnType<typeof parse>;

// Select only ordinary platform users at every hop. The import contains both
// current parent links and historical spread events. Only current links apply.
const people = sql`people as not materialized (
  select uid, nickname, add_time, spread_uid, spread_time, is_promoter, spread_open, status
  from ${user} where uid > 0 and is_del=0 and delete_time is null and status in (0,1)
    and division_type=0 and division_status=0 and division_id=0 and agent_id=0 and staff_id=0
    and adminid=0 and partner_id=0
)`;
function filters(q: Query, time: SQL) {
  const pattern = '%' + q.keyword.replace(/[\\%_]/gu, '\\$&') + '%';
  // Never match a hidden contact by searching for one digit or substring at a time.
  // Restrict search to plain text (display can include other Unicode scripts).
  return sql`${q.keyword ? sql`nickname collate "C" ~ '^[ -~、-〿ぁ-ヿ㐀-鿿가-힣]*$'
    and nickname collate "C" !~ '[<>@]|://|([0-9][^0-9]*){7}'
    and nickname ilike ${pattern} escape '\\'` : sql`true`}
    and ${q.start ? sql`${time} between ${q.start} and ${q.stop}` : sql`true`}`;
}
const validChild = sql`c.spread_uid = p.uid and c.uid <> p.uid and c.uid <> p.spread_uid`;
const counts = sql`count(*)::int as count,
  count(*) filter (where status=1)::int as enabled,
  count(*) filter (where status=0)::int as disabled`;

function name(value: string) {
  const text = value.trim();
  if (/[<>@＠\p{Cc}\p{Cf}]|:\/\//u.test(text) || (text.match(/\p{Nd}/gu)?.length ?? 0) >= 7) return '';
  return text;
}

type Person = { uid: number; nickname: string; status: number; add_time: number; spread_time: number;
  is_promoter: number; child_count: number };
type Totals = { count: number; enabled: number; disabled: number };

const maxExport = 1000;
async function directory(db: DbClient, q: Query, kind: Report) {
  const roster = sql`with ${people}, filtered as (
    select * from people where is_promoter=1 and ${filters(q, sql`add_time`)}
  )`;
  const exporting = kind === 'export';
  const [totals] = await db.execute<Totals & { spread_open: number }>(sql`${roster}
    select ${counts}, count(*) filter (where spread_open=1)::int as spread_open
    from (select status, spread_open from filtered ${exporting ? sql`limit ${maxExport + 1}` : sql``}) as matches`);
  if (exporting && totals.count > maxExport) throw new ValidateException('推广员超过1000条，请缩小筛选范围');
  if (kind === 'statistics') return { ...totals, date_field: 'add_time' };
  // Recompute displayed counts. A cached spread_count does not confer the role.
  const rows = await db.execute<Pick<Person, 'uid'|'nickname'|'status'|'add_time'|'child_count'>>(sql`${roster},
    page as (select * from filtered order by add_time desc,uid desc limit ${exporting ? maxExport : q.limit} offset ${(q.page - 1) * q.limit})
    select p.uid, p.nickname, p.status, p.add_time, count(c.uid)::int as child_count
    from page p left join people c on ${validChild}
    group by p.uid,p.nickname,p.status,p.add_time order by p.add_time desc,p.uid desc`);
  if (exporting) {
    if (rows.length !== totals.count) throw new ValidateException('推广员导出数据不完整');
    const file = legacyExportFile('平台推广员名册', {
      uid: 'UID', nickname: '昵称', add_time: '注册时间', status: '账号状态', spread_count: '直属推广人数',
    });
    for (const row of rows) file.append([String(row.uid), name(row.nickname), shanghaiTimestamp(row.add_time),
      row.status === 1 ? '启用' : '停用', String(row.child_count)]);
    return file.result;
  }
  return { count: totals.count, page: q.page, limit: q.limit, date_field: 'add_time',
    list: rows.map(row => ({ uid: row.uid, nickname: name(row.nickname), status: row.status,
      add_time: row.add_time, addTime: row.add_time, spread_count: row.child_count, spreadCount: row.child_count })) };
}

async function referrals(db: DbClient, q: Query, kind: Report) {
  // The directory drilldown requires a promoter. The user detail has a
  // separate direct-only view and can inspect a former promoter's links.
  const tree = sql`with ${people}, owner as (
      select uid, spread_uid from people where uid=${q.owner} and status=1
        and ${kind === 'spread' ? sql`true` : sql`is_promoter=1`}
    ), first_level as (
      select c.* from owner p join people c on ${validChild}
    ), second_level as (
      select c.* from first_level p join people c on ${validChild}
        where c.uid <> ${q.owner} and c.uid <> (select spread_uid from owner)
    ), filtered as (
      select * from ${q.grade === 0 ? sql`first_level` : sql`second_level`}
      where ${filters(q, sql`spread_time`)}
    )`;
  const [totals] = await db.execute<Totals & { total: number; total_level: number }>(sql`${tree}
    select (select count(*)::int from first_level) as total,
      ${kind === 'spread' ? sql`0` : sql`(select count(*)::int from second_level)`} as total_level,
      ${counts} from filtered having exists (select from owner)`);
  if (!totals) throw new NotFoundException('找不到可查的推广关系主体');
  const meta = { owner_uid: q.owner, grade: q.grade, date_field: 'spread_time' };
  if (kind === 'stairStatistics') return { ...meta, ...totals };
  const rows = await db.execute<Omit<Person, 'child_count'>>(sql`${tree}
    select uid,nickname,status,add_time,spread_time,is_promoter from filtered
    order by spread_time desc,uid desc limit ${q.limit} offset ${(q.page - 1) * q.limit}`);
  return { ...meta, count: totals.count, page: q.page, limit: q.limit,
    list: rows.map(row => ({ uid: row.uid, nickname: name(row.nickname), status: row.status,
      is_promoter: row.is_promoter, add_time: row.add_time, spread_time: row.spread_time })) };
}

export function promoterDirectory(container: Container, actor: AdminAuthorityActor, kind: Report, params: URLSearchParams, id?: string) {
  const query = parse(kind, params, id);
  return adminReadSnapshot(container, async ({ db }) => {
    const live = await loadAdminAuthorityReadActor(db, actor, 'promoter_directory.view');
    if (live.divisionId !== 0 || (live.level !== 0 &&
      (!hasAdminPermission(live.keys, 'distribution.view') || !hasAdminPermission(live.keys, 'user.view'))))
      throw new AuthException('缺少平台用户和分销目录查看权限', ApiErrorCode.ERR_AUTH);
    if (kind === 'export' && live.level !== 0 && !hasAdminPermission(live.keys, 'promoter_directory.export'))
      throw new AuthException('缺少平台推广员名册导出权限', ApiErrorCode.ERR_AUTH);
    const result = query.owner ? await referrals(db, query, kind)
      : await directory(db, query, kind);
    await assertAdminLegacyProductReadDeadline(db, actor);
    return result;
  }).catch(adminAuthorityWriteError);
}
