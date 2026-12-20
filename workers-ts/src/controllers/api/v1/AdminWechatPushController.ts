import { createHmac } from 'node:crypto';
import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import type { DbClient } from '@/lib/di';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityLiveActor } from '@/services/admin/AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { adminReadSnapshot } from '@/services/admin/AdminReadSnapshot';
import { pushSnapshotInTx } from '@/services/admin/AdminWechatPushAudience';
import { firstArticle, preparePush } from '@/services/admin/AdminWechatPushDelivery';
import { pushConflict, pushJournal } from '@/services/admin/AdminWechatPushJournal';
import { ApiErrorCode, AuthException, ValidateException } from '@/utils/errors';
import { jsonFail, jsonOk } from '@/utils/json';

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
const grant = 'wechat_push.manage';
const invalid = () => new ValidateException('请核对图文组、会员名单和推送确认信息');

function allow(live: AdminAuthorityLiveActor) {
  if (live.divisionId !== 0 || (live.level !== 0 && (live.legacyRuleIds.length ||
      ![grant, 'wechat_content.manage', 'user.manage'].every(key => live.keys.has(key))))) {
    throw new AuthException('无权执行公众号图文推送', ApiErrorCode.ERR_AUTH);
  }
}

export async function push(c: Context<AppHonoEnv>) {
  c.header('Referrer-Policy', 'no-referrer');
  const req = c.req.raw, h = req.headers, id = h.get('idempotency-key'), mode = h.get('x-admin-confirmed');
  if (!id || !uuid.test(id) || !mode || !['wechat-push-preview', 'wechat-push-send', 'wechat-push-check'].includes(mode) ||
    /[?#]/u.test(req.url) ||
    (h.has('origin') && h.get('origin')!==new URL(req.url).origin) ||
    (h.get('sec-fetch-site')??'same-origin')!=='same-origin' || (h.get('sec-fetch-dest')??'empty')!=='empty' ||
    ['x-admin-id','x-tenant-id','x-store-id','x-division-id','x-user-id','x-supplier-id','x-merchant-id',
      'x-method-override','x-http-method-override','x-original-method','x-http-method','content-encoding',
      'purpose','sec-purpose','x-purpose','x-moz','if-none-match','if-modified-since','range'].some(k=>h.has(k))) throw invalid();

  const container = c.get('container');
  const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
  const journal = pushJournal(actor.id, id);
  const read = <T>(fn: (db: DbClient) => Promise<T>) => adminReadSnapshot(container, async ({ db }) => {
    allow(await loadAdminAuthorityReadActor(db, actor, grant));
    const result = await fn(db);
    await assertAdminLegacyProductReadDeadline(db, actor);
    return result;
  }).catch(adminAuthorityWriteError);

  const body = await legacyWriteBody(req, 2048);
  const size = Object.keys(body).length;
  if (mode === 'wechat-push-check') {
    if (size) throw invalid();
    const prior = await read(db => journal.read(db));
    if (!prior) throw pushConflict();
    return jsonOk(c, prior.receipt, '已查询本地回执');
  }
  const preview = mode === 'wechat-push-preview';
  const { id: group, user_ids: ids, index, plan } = body;
  if (size !== (preview ? 2 : 4) || typeof group !== 'string' || typeof ids !== 'string') throw invalid();
  const form = new URLSearchParams({ id: group, user_ids: ids });
  const sign = (...fields: unknown[]) => createHmac('sha256', c.env.APP_KEY).update('cinashop.wechat.push.v1\0')
    .update(JSON.stringify(fields)).digest('hex');
  const now = () => Math.floor(Date.now() / 1000);
  async function prepare(db: DbClient, expiry: number) {
    const snapshot = await pushSnapshotInTx(db, actor, c.env, form);
    const { recipients, stamp } = snapshot.review, article = firstArticle(c.env, snapshot);
    const signature = sign('plan', actor.id, actor.authVersion, id, expiry, stamp, article);
    return { snapshot, result: { request_id: id, recipients, article, plan: expiry + '.' + signature } };
  }
  if (preview) {
    return jsonOk(c, await read(async db => {
      if (await journal.read(db)) throw pushConflict();
      return (await prepare(db, now() + 600)).result;
    }), '请核对首篇内容及收件人');
  }
  if (typeof index !== 'number' || !Number.isSafeInteger(index) || index < 0 || index >= 100 ||
      typeof plan !== 'string' || !/^\d{10}\.[a-f0-9]{64}$/u.test(plan)) throw invalid();
  const expiry = Number(plan.slice(0, 10)), digest = sign('request', actor.id, id, group, ids, plan);
  const valid = () => now() < expiry && now() < actor.expiresAt;
  const checked = async (db: DbClient) => {
    const { snapshot, result } = await prepare(db, expiry);
    if (!valid() || result.plan !== plan || index >= result.recipients) throw pushConflict();
    return snapshot;
  };
  const step = await read(async db => {
    const prior = await journal.read(db, digest);
    if (prior && (prior.receipt.state !== 'accepted' || prior.receipt.accepted > index)) return prior;
    if ((prior?.receipt.accepted ?? 0) !== index) throw pushConflict();
    return { snapshot: await checked(db) };
  });
  const respond = (receipt: { state: string }) => receipt.state === 'accepted'
    ? jsonOk(c, receipt, '微信已受理当前会员的推送')
    : jsonFail(c, '推送已停止，请核对原请求回执', receipt);
  if ('receipt' in step) return respond(step.receipt);
  const { snapshot } = step;
  const target = sign('recipient', snapshot.credentials.appId, snapshot.audience[index].openid, snapshot.news.articleIds[0]);
  const submit = await preparePush(c.env, snapshot, index);
  const record = (state: 'pending' | 'accepted' | 'unknown' | 'rejected') =>
    withAdminAuthorityWriteTx(container, actor, grant, async (db, live) => {
      allow(live);
      if (state === 'pending') await checked(db);
      const receipt = await journal.write(db, target, index, snapshot.audience.length, digest, state);
      await assertAdminLegacyProductReadDeadline(db, actor);
      return receipt;
    });
  await record('pending');
  // Do not hold database locks over a provider call. Lost acknowledgements
  // (including a failed final transaction) leave an unrepeatable reservation.
  await read(checked);
  const outcome = valid() ? await submit() : 'rejected';
  return respond(await record(outcome));
}
