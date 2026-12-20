import { createHmac } from 'node:crypto';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { Env } from '@/env';
import type { Container, DbClient } from '@/lib/di';
import { user, wechatCallbackEvent as event, wechatCallbackWatermark as mark, wechatUser as binding } from '@/models/schema';
import { readOfficialAccountCredentialsInTx } from '@/services/wechat/OfficialAccountRuntimeConfig';
import { wechatCallbackSha } from '@/services/wechat/WechatCallbackCrypto';
import { ApiErrorCode, AuthException, HttpApiException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { contentId } from './AdminLegacyWechatContentInput';
import { readLocalWechatNewsInSnapshot } from './AdminLegacyWechatContentService';
import { adminReadSnapshot } from './AdminReadSnapshot';

const invalid = () => new ValidateException('请选择图文组和不重复的会员编号');
const conflict = () => new HttpApiException('收件人绑定或关注状态无法确认，请重新核对', 409, 409);
const batchLimit = 100;

// A single bounded profile batch. Never interpret a missing/empty list as "all".
function selection(form: URLSearchParams) {
  const ids = form.get('user_ids');
  if (form.size !== 2 || !form.has('id') || !ids || ids.length > batchLimit * 11 - 1) throw invalid();
  const group = contentId(form.get('id'));
  const uids = ids.split(',').map(value => contentId(value));
  if (uids.length > batchLimit || new Set(uids).size !== uids.length) throw invalid();
  return { group, uids: uids.sort((a, b) => a - b) };
}

async function members(db: DbClient, uids: number[]) {
  const rows = await db.select({ uid: user.uid, id: binding.id, openid: binding.openid,
    unionid: binding.unionid, subscribed: binding.subscribe, since: binding.subscribeTime, deleted: binding.isDel })
    .from(user).innerJoin(binding, eq(binding.uid, user.uid)).where(and(inArray(user.uid, uids),
      eq(user.status, 1), eq(user.isDel, 0), isNull(user.deleteTime),
      eq(user.divisionType, 0), eq(user.divisionId, 0), eq(user.agentId, 0), eq(user.staffId, 0),
      inArray(user.userType, ['wechat', 'h5', 'routine', 'app']), eq(binding.userType, 'wechat')))
    .orderBy(user.uid).limit(uids.length + 1);
  const now = Math.floor(Date.now() / 1000);
  if (rows.length !== uids.length || new Set(rows.map(row => row.openid)).size !== rows.length ||
      rows.some((row, i) => row.uid !== uids[i] || row.deleted || row.subscribed !== 1 || row.since <= 0 ||
        row.since > now || !/^[a-zA-Z0-9_-]{1,100}$/u.test(row.openid) || !/^[a-zA-Z0-9_-]{0,30}$/u.test(row.unionid))) {
    throw conflict();
  }
  const owners = new Map(rows.filter(row => row.unionid).map(row => [row.unionid, row.uid]));
  if (owners.size) {
    const related = await db.select({ uid: binding.uid, unionid: binding.unionid, deleted: binding.isDel })
      .from(binding).where(inArray(binding.unionid, [...owners.keys()])).limit(batchLimit * 4 + 1);
    if (related.length > batchLimit * 4 || related.some(row => row.deleted || owners.get(row.unionid) !== row.uid)) throw conflict();
  }
  return rows;
}

async function verifiedFollowers(db: DbClient, uids: number[], appId: string) {
  const rows = await members(db, uids);
  // The binding itself has no AppID. Only accept a completed follow projection
  // tied to the current account and reject conflicting or in-flight callbacks.
  const subjects = await Promise.all(rows.map(row => wechatCallbackSha('SHA-256', 'follow:' + row.openid)));
  const scopes = await Promise.all(subjects.map(key =>
    wechatCallbackSha('SHA-256', JSON.stringify(['wechat-callback-account-v1', appId, key]))));
  const callbacks = await db.select({ subject: event.subjectKeyHash, openid: event.fromUser, appId: event.appId,
    status: event.status, at: event.eventTime, key: event.eventKey }).from(event).where(and(eq(event.source, 'official'),
    inArray(event.subjectKeyHash, subjects), inArray(event.eventType, ['subscribe', 'unsubscribe']))).limit(2001);
  if (callbacks.length > 2000) throw conflict();
  const bySubject = new Map(subjects.map((key, i) => [key, rows[i]]));
  const current = new Map<string, string>();
  for (const callback of callbacks) {
    const row = bySubject.get(callback.subject);
    if (!row || row.openid !== callback.openid || callback.appId !== appId ||
        !['APPLIED', 'APPLIED_NOOP', 'SUPERSEDED'].includes(callback.status) || callback.at > row.since) throw conflict();
    if (callback.at === row.since) {
      if (current.has(callback.subject)) throw conflict();
      current.set(callback.subject, callback.key);
    }
  }
  const confirmed = await db.select({ scope: mark.subjectKeyHash, subject: event.subjectKeyHash,
    openid: event.fromUser, key: event.eventKey, at: event.eventTime })
    .from(mark).innerJoin(event, and(eq(mark.lastEventId, event.id), eq(mark.lastEventKey, event.eventKey),
      eq(mark.lastEventTime, event.eventTime), eq(mark.lastSequenceRank, event.sequenceRank)))
    .where(and(eq(mark.source, 'official'), eq(mark.projectionType, 'follow'), inArray(mark.subjectKeyHash, scopes),
      eq(event.source, 'official'), eq(event.appId, appId), eq(event.status, 'APPLIED'),
      eq(event.msgType, 'event'), eq(event.eventType, 'subscribe'), eq(event.sequenceRank, 10)));
  const byScope = new Map(confirmed.map(row => [row.scope, row]));
  return rows.map((row, i) => {
    const proof = byScope.get(scopes[i]);
    if (!proof || proof.subject !== subjects[i] || proof.openid !== row.openid || proof.at !== row.since ||
        current.get(proof.subject) !== proof.key) throw conflict();
    return { ...row, eventKey: proof.key };
  });
}

// Internal snapshot only. Never return identity or credential fields to HTTP clients.
export async function pushSnapshotInTx(db: DbClient, actor: AdminAuthorityActor,
  env: Pick<Env, 'APP_KEY'>, form: URLSearchParams) {
  const { group, uids } = selection(form);
  const news = await readLocalWechatNewsInSnapshot(db, group);
  if (news.status !== 1 || news.articles.some(item => !item.title.trim() || !item.image_input.length)) {
    throw new ValidateException('请选择已启用且包含标题和封面的图文组');
  }
  const credentials = await readOfficialAccountCredentialsInTx(db, env).catch(() => {
    throw new ServiceUnavailableException('公众号凭据不可用');
  });
  const audience = await verifiedFollowers(db, uids, credentials.appId);
  const stamp = createHmac('sha256', env.APP_KEY).update('cinashop.wechat.push.review.v1\0')
    .update(JSON.stringify([actor.id, credentials.stamp, news, audience])).digest('hex');
  return { credentials, news, audience, review: { group, articles: news.articles.length, recipients: audience.length, stamp } };
}

// Local review only. The stamp identifies the reviewed snapshot, never permission
// to send. A dispatcher still needs live authorization and provider confirmation.
export async function reviewWechatPushAudience(container: Container, actor: AdminAuthorityActor,
  env: Pick<Env, 'APP_KEY'>, form: URLSearchParams) {
  return adminReadSnapshot(container, async ({ db }) => {
    const live = await loadAdminAuthorityReadActor(db, actor, 'wechat_content.manage');
    if (live.divisionId !== 0 || (live.level !== 0 && (live.legacyRuleIds.length ||
      !live.keys.has('wechat_content.manage') || !live.keys.has('user.manage')))) {
      throw new AuthException('无权核对平台图文收件人', ApiErrorCode.ERR_AUTH);
    }
    const { review } = await pushSnapshotInTx(db, actor, env, form);
    await assertAdminLegacyProductReadDeadline(db, actor);
    return review;
  }).catch(adminAuthorityWriteError);
}
