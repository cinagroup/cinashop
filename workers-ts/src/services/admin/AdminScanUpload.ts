import { createHmac, timingSafeEqual } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import qrcode from 'qrcode-generator';
import type { Env } from '@/env';
import { withTx, type Container, type DbClient } from '@/lib/di';
import { legacyCache as cache, systemAdmin, systemAttachment as image, systemAttachmentCategory as category } from '@/models/schema';
import { AttachmentService, canonicalAttachmentPath, R2_IMAGE_TYPE } from '@/services/system/AttachmentService';
import { getTokenBucket } from '@/utils/cache';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ServiceUnavailableException } from '@/utils/errors';
import { md5 } from '@/utils/jwt';
import { acquireAdminAuthorityWriteBarrier, adminAuthorityWriteError, loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor,
  withAdminAuthorityWriteTx, type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

type ScanEnv = Env & { ADMIN_SCAN_ORIGIN?: string };
export type Owner = AdminAuthorityActor & { session: string };
const grant = 'attachment_scan.manage';
const maximum = 9;
const now = () => Math.floor(Date.now() / 1000);
const expired = () => new AuthException('扫码上传已失效，请重新扫码', ApiErrorCode.ERR_LOGIN);
const conflict = () => new HttpApiException('上传正在处理或已达上限，请刷新', 409, 409);
const token = () => crypto.randomUUID().replaceAll('-', '');
interface Batch {
  owner: number; session: string; binding: string; scan: string; pid: number; deadline: number;
  ids: number[]; pending: string; attempts: number;
}
interface Ticket { key: string; scan: string; deadline: number }

function platform(live: AdminAuthorityLiveActor) {
  if (live.divisionId !== 0 || (live.level !== 0 && (!live.keys.has(grant) || !hasAdminPermission(live.keys, 'attachment.manage'))))
    throw new AuthException('无权使用平台扫码上传', ApiErrorCode.ERR_AUTH);
}

export function scanOrigin(env: ScanEnv) {
  const origin = env.ADMIN_SCAN_ORIGIN;
  if (!env.APP_KEY || !origin || origin.length > 255 || !/^https:\/\/[a-z0-9.-]+$/u.test(origin))
    throw new ServiceUnavailableException('未配置扫码上传站点');
  try { if (new URL(origin).origin === origin) return origin; } catch { /* invalid deployment binding */ }
  throw new ServiceUnavailableException('扫码上传站点配置无效');
}

function mac(env: ScanEnv, purpose: string, ...values: unknown[]) {
  return createHmac('sha256', env.APP_KEY).update(JSON.stringify(['admin-scan-v1', scanOrigin(env), purpose, ...values])).digest('hex');
}
function same(a: string, b: string) {
  const left = Buffer.from(a), right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
// A single slot per administrator means reissuing a QR revokes its predecessor.
// Neither this key nor the public attachment correlation ID grants upload access.
const slot = (env: ScanEnv, id: number) => 'sc' + mac(env, 'slot', id).slice(0, 30);
const binding = (env: ScanEnv, actor: Owner, scan: string) => mac(env, 'owner', actor.id, actor.authVersion, actor.session, scan);
const encode = (env: ScanEnv, key: string, batch: Batch) => {
  const text = JSON.stringify(batch);
  return mac(env, 'state', key, text) + '.' + text;
};

export function verifyScanTicket(env: ScanEnv, value: string): Ticket {
  const parts = /^(sc[a-f0-9]{30})\.([a-f0-9]{32})\.([1-9]\d{9})\.([a-f0-9]{64})$/u.exec(value);
  if (!parts) throw expired();
  const [, key, scan, raw, signature] = parts;
  const deadline = Number(raw);
  if (deadline <= now() || !same(signature, mac(env, 'phone', key, scan, deadline))) throw expired();
  return { key, scan, deadline };
}

async function load(db: DbClient, env: ScanEnv, key: string, scan: string, lock: boolean) {
  const query = db.select({ value: sql<string>`CASE WHEN octet_length(${cache.result})<=2048 THEN ${cache.result} END`,
    deadline: cache.expireTime }).from(cache).where(eq(cache.key, key));
  const [row] = lock ? await query.for('update') : await query;
  if (!row?.value || row.deadline <= now()) throw expired();
  const text = row.value.slice(65);
  if (!same(row.value.slice(0, 65), mac(env, 'state', key, text) + '.')) throw expired();
  const batch: Batch = JSON.parse(text);
  if (batch.deadline !== row.deadline || batch.scan !== scan || slot(env, batch.owner) !== key) throw expired();
  return batch;
}

async function save(tx: DbClient, env: ScanEnv, key: string, batch: Batch, insert = false) {
  const result = encode(env, key, batch);
  const data = { result, expireTime: batch.deadline };
  const rows = insert
    ? await tx.insert(cache).values({ key, ...data, addTime: now() }).onConflictDoUpdate({ target: cache.key,
        set: { ...data, addTime: now() } }).returning()
    : await tx.update(cache).set(data).where(eq(cache.key, key)).returning();
  if (rows.length !== 1 || rows[0].result !== result || rows[0].expireTime !== batch.deadline) throw conflict();
}

async function audit(tx: DbClient, id: number, op: 'issue' | 'revoke' | 'upload', scan: string, attachment = 0) {
  const path = { issue: 'scan/qrcode', revoke: 'remove/qrcode', upload: 'scan/upload' }[op];
  await recordLegacyMutation(tx, { adminId: id, type: 'attachment_scan', page: '扫码上传',
    path: '/adminapi/file/' + path, method: op === 'upload' ? 'POST' : 'GET', action: op + ':' + scan + ':' + attachment });
}

export async function issueScan(container: Container, env: ScanEnv, actor: Owner, pid: number) {
  const key = slot(env, actor.id), scan = token();
  const deadline = Math.min(actor.expiresAt, now() + 300);
  const ticket = [key, scan, deadline, mac(env, 'phone', key, scan, deadline)].join('.');
  const url = scanOrigin(env) + '/scan-upload.html#' + ticket;
  const qr = qrcode(0, 'M');
  qr.addData(url, 'Byte'); qr.make();
  const qrcodeUrl = 'data:image/svg+xml;base64,' + btoa(qr.createSvgTag({ cellSize: 5, margin: 20, scalable: false }));
  return withAdminAuthorityWriteTx(container, actor, grant, async (tx, live) => {
    platform(live);
    if (pid) {
      const [row] = await tx.select({ id: category.id }).from(category).where(and(eq(category.id, pid),
        eq(category.type, 1), eq(category.relationId, 0), eq(category.fileType, 1))).for('share');
      if (!row) throw new NotFoundException('平台图片分类不存在');
    }
    const batch = { owner: actor.id, session: actor.session, binding: binding(env, actor, scan), scan, pid, deadline,
      ids: [], pending: '', attempts: 0 };
    await save(tx, env, key, batch, true);
    await audit(tx, actor.id, 'issue', scan);
    if (encode(env, key, await load(tx, env, key, scan, true)) !== encode(env, key, batch)) throw conflict();
    platform(await loadAdminAuthorityLiveActor(tx, actor, grant));
    await assertAdminLegacyProductReadDeadline(tx, { ...actor, expiresAt: deadline });
    return { scan_token: scan, expires_at: deadline, url, qrcode: qrcodeUrl, limit: maximum, pid };
  });
}

function checkOwner(env: ScanEnv, batch: Batch, actor: Owner) {
  if (batch.owner !== actor.id || !same(batch.binding, binding(env, actor, batch.scan))) throw expired();
}

export async function revokeScan(container: Container, env: ScanEnv, actor: Owner, scan: string) {
  const key = slot(env, actor.id);
  return withAdminAuthorityWriteTx(container, actor, grant, async (tx, live) => {
    platform(live);
    const batch = await load(tx, env, key, scan, true);
    checkOwner(env, batch, actor);
    // Keep no reusable credential, including when an R2 write is in flight.
    const removed = await tx.update(cache).set({ expireTime: 0, result: '' }).where(eq(cache.key, key)).returning();
    if (removed.length !== 1) throw conflict();
    await audit(tx, actor.id, 'revoke', scan);
    const [row] = await tx.select().from(cache).where(eq(cache.key, key));
    if (!row || row.result !== '' || row.expireTime !== 0) throw conflict();
    platform(await loadAdminAuthorityLiveActor(tx, actor, grant));
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return { revoked: true };
  });
}

export async function scanImages(container: Container, env: ScanEnv, actor: Owner, scan: string) {
  return adminReadSnapshot(container, async snapshot => {
    const db = snapshot.db;
    platform(await loadAdminAuthorityReadActor(db, actor, grant));
    const batch = await load(db, env, slot(env, actor.id), scan, false);
    checkOwner(env, batch, actor);
    const rows = batch.ids.length ? await db.select({ id: image.attId, url: image.attDir, type: image.attType, size: image.attSize })
      .from(image).where(and(inArray(image.attId, batch.ids), eq(image.scanToken, scan), eq(image.type, 1),
        eq(image.moduleType, 1), eq(image.relationId, 0), eq(image.fileType, 1), eq(image.imageType, R2_IMAGE_TYPE)))
      .orderBy(image.attId) : [];
    const valid = rows.filter(row => row.url === canonicalAttachmentPath(row.id));
    const links = await new AttachmentService(snapshot, env).signReferences(valid.map(row => row.url));
    await assertAdminLegacyProductReadDeadline(db, { ...actor, expiresAt: batch.deadline });
    return { count: valid.length, list: valid.map((row, i) => ({ att_id: row.id, type: row.type.trim(),
      size: Number(row.size), url: row.url, src: links[i] })), remaining: maximum - batch.ids.length };
  }).catch(adminAuthorityWriteError);
}

async function sessionActive(env: Env, batch: Batch) {
  if (env.NODE_ENV !== 'production' && !(env.UPSTASH_REDIS_URL && env.UPSTASH_REDIS_TOKEN)) return;
  const bucket = await getTokenBucket(batch.session, env);
  if (!bucket || bucket.type !== 'admin' || Number(bucket.uid) !== batch.owner || md5(bucket.token) !== batch.session)
    throw expired();
}

// The phone never receives an Admin JWT or an Admin database session. Resolve
// the original authority on the application connection under the shared barrier.
async function authorize(tx: DbClient, env: ScanEnv, batch: Batch) {
  const [current] = await tx.select({ pwd: systemAdmin.pwd }).from(systemAdmin).where(eq(systemAdmin.id, batch.owner));
  if (!current) throw expired();
  const actor = { id: batch.owner, authVersion: md5(current.pwd), session: batch.session, expiresAt: batch.deadline };
  checkOwner(env, batch, actor);
  platform(await loadAdminAuthorityLiveActor(tx, actor, grant));
  await assertAdminLegacyProductReadDeadline(tx, actor);
}

export async function acceptScanImage(container: Container, env: ScanEnv, ticket: Ticket, read: () => Promise<File>) {
  const { key, scan, deadline } = ticket;
  // Do not let expired, busy or superseded tickets compete for staff locks.
  const preview = await load(container.db, env, key, scan, false);
  if (preview.deadline !== deadline) throw expired();
  if (preview.pending || preview.ids.length >= maximum || preview.attempts >= 15) throw conflict();
  await sessionActive(env, preview);
  const claim = token();
  const batch = await withTx(container, async tx => {
    await acquireAdminAuthorityWriteBarrier(tx);
    const state = await load(tx, env, key, scan, true);
    if (state.deadline !== deadline) throw expired();
    if (state.pending || state.ids.length >= maximum || state.attempts >= 15) throw conflict();
    await authorize(tx, env, state);
    state.pending = claim;
    state.attempts++;
    await save(tx, env, key, state);
    return state;
  }).catch(adminAuthorityWriteError);
  const check = async (tx: DbClient) => {
    const current = await load(tx, env, key, scan, true);
    if (encode(env, key, batch) !== encode(env, key, current)) throw expired();
    await authorize(tx, env, current);
  };
  try {
    const file = await read();
    await sessionActive(env, batch);
    const service = new AttachmentService(container, env);
    await service.uploadAuthorizedAdminImage(file, batch.pid, {
      scanToken: scan,
      session: () => sessionActive(env, batch),
      authorize: async tx => {
        await acquireAdminAuthorityWriteBarrier(tx);
        await check(tx);
      },
      finish: async (tx, id) => {
        await audit(tx, batch.owner, 'upload', scan, id);
        await check(tx);
        const saved = { ...batch, pending: '', ids: [...batch.ids, id] };
        await save(tx, env, key, saved);
        if (encode(env, key, await load(tx, env, key, scan, true)) !== encode(env, key, saved)) throw conflict();
        await authorize(tx, env, batch);
      },
    });
    return { uploaded: true };
  } catch (error) {
    // A lost COMMIT reply must not clear another claim or undo a completed upload.
    await withTx(container, async tx => {
      const state = await load(tx, env, key, scan, true);
      if (state.pending === claim) await save(tx, env, key, { ...state, pending: '' });
    }).catch(() => {});
    return adminAuthorityWriteError(error);
  }
}
