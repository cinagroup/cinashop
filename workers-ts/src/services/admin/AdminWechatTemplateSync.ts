import { and, asc, eq, getTableColumns, inArray, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { Container, DbClient } from '@/lib/di';
import { notificationTemplate as templates, systemLog } from '@/models/schema';
import { assertTemplateChannel, templateSources } from '@/services/order/OrderNotificationAdminService';
import { readOfficialAccountCredentialsInTx } from '@/services/wechat/OfficialAccountRuntimeConfig';
import { readRoutineCredentialsInTx } from '@/services/wechat/RoutineRuntimeConfig';
import { readWechatTemplateDirectory, type ProviderTemplate, type TemplateChannel } from '@/services/wechat/WechatTemplateDirectory';
import { ApiErrorCode, AuthException, HttpApiException, ServiceUnavailableException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { adminReadSnapshot } from './AdminReadSnapshot';

const conflict = () => new HttpApiException('模板或渠道已变化、重复或无法唯一对应，请核对后重试',409,409);
const replay = () => new HttpApiException('同步请求已处理，请刷新模板目录',409,409);
const limit = 500;
const typeOf = (channel: TemplateChannel) => channel === 'routine' ? 0 : 1;
const permission = (channel: TemplateChannel) => channel + '_template_sync.manage';

function authorize(live: AdminAuthorityLiveActor, channel: TemplateChannel) {
  if (live.divisionId !== 0 || (live.level !== 0 && ![permission(channel), 'notification.manage',
    channel + '_template.view'].every(key => live.keys.has(key))))
    throw new AuthException('无权同步该渠道微信模板', ApiErrorCode.ERR_AUTH);
}

async function credentials(db: DbClient, env: Env, channel: TemplateChannel) {
  try {
    return channel === 'routine' ? await readRoutineCredentialsInTx(db,env) : await readOfficialAccountCredentialsInTx(db,env);
  } catch { throw new ServiceUnavailableException('微信渠道凭据暂不可用'); }
}

async function catalogue(db: DbClient, channel: TemplateChannel) {
  const rows = await db.select({ ...getTableColumns(templates), version: sql<string>`xmin::text`,
    content: sql<string | null>`case when octet_length(${templates.content}) <= 80000 then ${templates.content} end`,
    oversize: sql<boolean>`coalesce(octet_length(${templates.content}) > 80000,false)`,
  }).from(templates).where(eq(templates.legacyType,typeOf(channel))).orderBy(asc(templates.id)).limit(limit + 1);
  if (rows.length > limit || rows.some(row => row.oversize || row.id < 1 || ![0,1].includes(row.status))
    || new TextEncoder().encode(JSON.stringify(rows)).length > 2 * 1024 * 1024)
    throw new ServiceUnavailableException('本地微信模板目录数据异常或超限');
  return rows;
}

type Catalogue = Awaited<ReturnType<typeof catalogue>>;

// Installation seeds omit the colon before a field. Preserve labels, order,
// field names, case and literal text. A title or numeric mark alone is not a match.
function signature(row: { title: string; content: string | null }) {
  const body = row.content?.trim().replace(/\r\n?/g,'\n').replace(/[ \t]{0,8}[:：][ \t]{0,8}(?=\{\{)/g,'');
  if (!body || !row.title.trim() || !/\{\{[a-zA-Z][a-zA-Z0-9_]*\.DATA\}\}/.test(body)) return null;
  return JSON.stringify([row.title.trim(),body]);
}

function reconcile(channel: TemplateChannel, local: Catalogue, remote: ProviderTemplate[]) {
  const changes = new Map<number,string>();
  const byId = new Map(remote.map(row => [row.id, row]));
  const byBody = new Map<string, string[]>();
  for (const row of remote) {
    const key = signature(row);
    if (key) byBody.set(key,[...(byBody.get(key) ?? []),row.id]);
  }
  let current = 0;
  const bound = new Set<string>();
  for (const row of local) {
    const key = signature(row);
    const found = byId.get(row.tempid);
    if (found) {
      if (key && signature(found) !== key) throw conflict();
      current++;
      continue;
    }
    const matches = key && byBody.get(key);
    if (!matches?.length) continue;
    const id = matches[0];
    if (matches.length !== 1 || bound.has(id) || local.some(other => other.tempid === id) ||
        !row.mark.trim() || row.mark.trim() !== row.mark) throw conflict();
    if (row.status === 1) {
      assertTemplateChannel(row.mark, channel);
      const aliases = templateSources(row.mark,row.legacyType);
      if (local.some(other => other.id !== row.id && other.status === 1 && aliases.includes(other.mark))) throw conflict();
    }
    bound.add(id);
    changes.set(row.id,id);
  }
  return { changes, counts: { local:local.length, remote:remote.length, updated:changes.size, current,
    unmatched:local.length - current - changes.size } };
}

async function persist(db: DbClient, local: Catalogue, changes: Map<number,string>, channel: TemplateChannel) {
  if (changes.size) {
    const cases = Array.from(changes, ([id,tempid]) => sql`when ${id}::int then ${tempid}::text`);
    const saved = await db.update(templates)
      .set({tempid:sql`case ${templates.id} ${sql.join(cases,sql` `)} else ${templates.tempid} end`})
      .where(and(eq(templates.legacyType,typeOf(channel)),inArray(templates.id,[...changes.keys()])))
      .returning({id:templates.id});
    if (saved.length !== changes.size || saved.some(row => !changes.has(row.id))) throw conflict();
  }
  const after = await catalogue(db,channel);
  if (after.length !== local.length || after.some((row,i) => {
    const initial = local[i], tempid = changes.get(initial.id);
    const expected = tempid ? { ...initial, tempid, version:row.version } : initial;
    return JSON.stringify(row) !== JSON.stringify(expected);
  })) throw conflict();
  return after;
}

export async function syncWechatTemplates(container: Container, actor: AdminAuthorityActor, env: Env,
  channel: TemplateChannel, requestId: string) {
  const path = '/adminapi/app/' + channel + '/syncSubscribe/' + requestId;
  const entries = (db: DbClient) => db.select({action:systemLog.action}).from(systemLog)
    .where(and(eq(systemLog.adminId,actor.id),eq(systemLog.type,'template_sync'),eq(systemLog.path,path))).limit(2);
  const preview = () => adminReadSnapshot(container,async ({db}) => {
    authorize(await loadAdminAuthorityReadActor(db,actor,permission(channel)),channel);
    if ((await entries(db)).length) throw replay();
    const pair = await credentials(db,env,channel);
    const rows = await catalogue(db,channel);
    await assertAdminLegacyProductReadDeadline(db,actor);
    return { pair, rows };
  }).catch(adminAuthorityWriteError);

  const {pair,rows} = await preview();
  const remote = await readWechatTemplateDirectory(container,env,channel,pair,actor.expiresAt,async () => {
    const again = await preview();
    if (again.pair.stamp !== pair.stamp || JSON.stringify(again.rows) !== JSON.stringify(rows)) throw conflict();
  });
  return withAdminAuthorityWriteTx(container,actor,permission(channel),async (tx,live) => {
    authorize(live,channel);
    if ((await entries(tx)).length) throw replay();
    const [gate] = await tx.execute(sql`select pg_try_advisory_xact_lock_shared(${channel === 'routine' ? 731666 : 731659}::int,0) as locked`);
    if (gate?.locked !== true || (await credentials(tx,env,channel)).stamp !== pair.stamp) throw conflict();
    // Exclude phantoms from both the legacy and modern template editors.
    // This lock is acquired only after all network calls have finished.
    await tx.execute(sql`lock table ${templates} in share row exclusive mode nowait`);
    if (JSON.stringify(await catalogue(tx,channel)) !== JSON.stringify(rows)) throw conflict();
    const {changes,counts} = reconcile(channel,rows,remote);
    const saved = await persist(tx,rows,changes,channel);
    const action = JSON.stringify({channel,...counts});
    await recordLegacyMutation(tx,{adminId:actor.id,type:'template_sync',page:'微信模板同步',path,method:'GET',action});
    const receipts = await entries(tx);
    if (receipts.length !== 1 || receipts[0].action !== action ||
      JSON.stringify(await catalogue(tx,channel)) !== JSON.stringify(saved) ||
      (await credentials(tx,env,channel)).stamp !== pair.stamp) throw conflict();
    authorize(await loadAdminAuthorityLiveActor(tx,actor,permission(channel)),channel);
    await assertAdminLegacyProductReadDeadline(tx,actor);
    return {request_id:requestId,channel,...counts};
  });
}
