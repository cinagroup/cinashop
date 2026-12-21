import { and, eq, sql, type SQL } from 'drizzle-orm';
import type { Env } from '@/env';
import { LegacyShareCodeService } from '@/services/other/LegacyShareCodeService';
import type { Container, DbClient } from '@/lib/di';
import { publicOrdinaryProductIdentitySql } from '@/services/product/OrdinaryProductReadData';
import { publicProductPictures, renderProductPictures } from '@/services/activity/ProductAssetPolicy';
import { storeOrder, storeProduct, user } from '@/models/schema';
import { promoterPeopleQuery } from '@/services/user/PromoterPeopleInput';
import { ApiErrorCode, AuthException, NotFoundException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { legacyExportFile, shanghaiTimestamp } from './AdminLegacyBoundedExport';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

export type Report = 'index' | 'statistics' | 'stair' | 'stairStatistics' | 'spread' | 'export' | 'orders' | 'orderStatistics';
const invalid = () => new ValidateException('推广人查询参数无效');

function number(raw: string | undefined, max = 2147483647, min = 1) {
  if (raw === undefined || !/^(0|[1-9][0-9]{0,9})$/u.test(raw) || Number(raw) > max || Number(raw) < min) throw invalid();
  return Number(raw);
}
function parse(kind: Report, params: URLSearchParams, id?: string) {
  const members = kind === 'orders' || kind === 'orderStatistics' || kind === 'stair' || kind === 'stairStatistics';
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

function relationshipTree(q: Query, promoter: boolean) {
  return sql`with ${people}, owner as (
      select uid, spread_uid from people where uid=${q.owner} and status=1
        and ${promoter ? sql`is_promoter=1` : sql`true`}
    ), first_level as (
      select c.* from owner p join people c on ${validChild}
    ), second_level as (
      select c.* from first_level p join people c on ${validChild}
        where c.uid <> ${q.owner} and c.uid <> (select spread_uid from owner)
    )`;
}

type Purchase = { id: number; uid: number; nickname: string; pay_time: number; pay_price: string;
  status: number; refund_status: number; child_count: number };

// Each candidate is a payment, not a shipment or a commission entry. A
// platform header cannot grant access to a mixed supplier or store split.
const ordinary = sql`ordinary as not materialized (
  select id, uid, pid, spread_uid, spread_two_uid, pay_price, pay_time, status, refund_status
  from ${storeOrder} where id>0 and type=0 and paid=1 and pay_time>0 and status between 0 and 5
    and refund_status in (0,3) and refund_price=0 and is_del=0 and is_system_del=0
    and pay_price>=0 and pay_price<'Infinity'::numeric
    and supplier_id=0 and store_id=0 and mer_id=0 and supplier_allocation_status=0
    and staff_id=0 and clerk_id=0 and is_channel=0 and refund_type in (0,3)
    and division_id=0 and division_agent_id=0 and division_staff_id=0
)`;
async function orders(db: DbClient, q: Query, summary: boolean) {
  const report = sql`${relationshipTree(q, true)}, ${ordinary}, payments as (
    select o.id,o.uid,c.nickname,o.pay_time,o.pay_price,o.status,o.refund_status,split.child_count
    from ${q.grade === 0 ? sql`first_level` : sql`second_level`} c
    join ordinary o on o.uid=c.uid and o.spread_uid=c.spread_uid
    cross join lateral (
      select count(*)::int as child_count, sum(part.pay_price) as amount,
        count(part.id) = count(*) as consistent
      from ${storeOrder} child left join ordinary part on part.id=child.id
        and part.uid=o.uid and part.spread_uid=o.spread_uid and part.spread_two_uid=o.spread_two_uid
        and not exists(select 1 from ${storeOrder} nested where nested.pid=part.id)
      where child.pid=o.id
    ) split
    where o.pid in (0,-1) and ${filters(q, sql`o.pay_time`)}
      and ${q.grade === 0 ? sql`o.spread_uid=${q.owner} and o.spread_two_uid not in (o.uid,o.spread_uid)`
        : sql`o.spread_two_uid=${q.owner}`}
      and ((o.pid=0 and split.child_count=0)
        or (o.pid=-1 and split.child_count>0 and split.consistent and split.amount=o.pay_price))
  )`;
  const [totals] = await db.execute<{ count: number; buyer_count: number; pay_price: string; split_count: number }>(sql`${report}
    select count(*)::int as count, count(distinct uid)::int as buyer_count,
      coalesce(sum(pay_price), 0.00)::text as pay_price, count(*) filter(where child_count>0)::int as split_count
      from payments having exists (select from owner)`);
  if (!totals) throw new NotFoundException('找不到可查的推广关系主体');
  const meta = { owner_uid: q.owner, grade: q.grade, date_field: 'pay_time', count: totals.count };
  if (summary) return { ...meta, ...totals };
  const rows = await db.execute<Purchase>(sql`${report}
    select id,uid,nickname,pay_time,pay_price::text,status,refund_status,child_count
    from payments order by pay_time desc,id desc limit ${q.limit} offset ${(q.page - 1) * q.limit}`);
  return { ...meta, page: q.page, limit: q.limit,
    list: rows.map(row => ({ ...row, nickname: name(row.nickname) })) };
}

async function referrals(db: DbClient, q: Query, kind: Report) {
  // The directory drilldown requires a promoter. The user detail has a
  // separate direct-only view and can inspect a former promoter's links.
  const tree = sql`${relationshipTree(q, kind !== 'spread')}, filtered as (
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
    const purchases = kind === 'orders' || kind === 'orderStatistics';
    if (purchases && live.level !== 0 && (!hasAdminPermission(live.keys, 'order.view') || !hasAdminPermission(live.keys, 'promoter_orders.view')))
      throw new AuthException('缺少平台下级订单查看权限', ApiErrorCode.ERR_AUTH);
    const result = purchases ? await orders(db, query, kind === 'orderStatistics') : query.owner ? await referrals(db, query, kind)
      : await directory(db, query, kind);
    await assertAdminLegacyProductReadDeadline(db, actor);
    return result;
  }).catch(adminAuthorityWriteError);
}

export function publishedPromoterCode(container: Container, env: Env, actor: AdminAuthorityActor,
  channel: 'h5' | 'official' | 'routine', params: URLSearchParams) {
  if (params.size !== 1 || !params.has('uid')) throw invalid();
  const uid = number(params.get('uid') ?? undefined);
  return approvedPromoterMedia(container, actor, uid, [], snapshot =>
    new LegacyShareCodeService(snapshot, env).publishedPromoterImage(uid, channel));
}

async function approvedPromoterMedia<T>(container: Container, actor: AdminAuthorityActor, uid: number,
  additional: string[], read: (snapshot: Container) => Promise<T>) {
  return adminReadSnapshot(container, async snapshot => {
    const live = await loadAdminAuthorityReadActor(snapshot.db, actor, 'promoter_code.view');
    if (live.divisionId !== 0 || (live.level !== 0 && ![...additional, 'promoter_directory.view', 'distribution.view', 'user.view']
      .every(key => hasAdminPermission(live.keys, key))))
      throw new AuthException('缺少平台推广员查看权限', ApiErrorCode.ERR_AUTH);
    const [owner] = await snapshot.db.execute(sql`with ${people}
      select uid from people where uid=${uid} and is_promoter=1 and spread_open=1 and status=1`);
    if (!owner) throw new NotFoundException('未找到可用的平台推广员');
    const result = await read(snapshot);
    await assertAdminLegacyProductReadDeadline(snapshot.db, actor);
    return result;
  }).catch(adminAuthorityWriteError);
}

export function promotionMode(container: Container, env: Env, actor: AdminAuthorityActor,
  mode: string, params: URLSearchParams) {
  const uid = number(params.get('uid') ?? undefined);
  const channel = params.get('channel');
  if (!['1','2','3'].includes(mode) || (channel !== 'h5' && channel !== 'official' && channel !== 'routine')
    || (mode === '1' && channel !== 'h5') || params.size !== (mode === '3' ? 2 : 3)) throw invalid();
  const productId = mode === '3' ? 0 : number(params.get('product_id') ?? undefined);
  const grants = productId ? ['promoter_mode.view','product.view'] : ['promoter_mode.view'];
  return approvedPromoterMedia(container, actor, uid, grants, async snapshot => {
    const service = new LegacyShareCodeService(snapshot, env);
    if (!productId) {
      const code = await service.publishedPromotionMedia(uid, 0, channel);
      return { type: 3, uid, channel, scene_expires_at: code.scene_expires_at, code: code.image };
    }
    const [product] = await snapshot.db.select({ name:storeProduct.storeName, image:storeProduct.image,
      type:storeProduct.type, relationId:storeProduct.relationId }).from(storeProduct)
      .where(and(eq(storeProduct.id,productId), eq(storeProduct.type,0), publicOrdinaryProductIdentitySql())).limit(1);
    if (!product || !product.name.trim() || /[\p{Cc}\p{Cf}]/u.test(product.name))
      throw new NotFoundException('未找到可用的自营商品');
    const code = await service.publishedPromotionMedia(uid, productId, channel);
    const identity = { uid, channel, product_id: productId, name: product.name, scene_expires_at: code.scene_expires_at };
    if (mode === '1') return { ...identity, type: 1, link: code.link };
    const [cover] = await renderProductPictures(env.APP_KEY, await publicProductPictures(snapshot.db,[product]));
    if (!cover) throw new NotFoundException('未找到可用的商品海报素材');
    return { ...identity, type: 2, code: code.image, cover };
  });
}
