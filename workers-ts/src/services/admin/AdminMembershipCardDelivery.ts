import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { and, asc, eq, sql } from 'drizzle-orm';
import { createContainerFromDb, type DbClient } from '@/lib/di';
import { memberCard, memberCardBatch, systemLog } from '@/models/schema';
import { AdminPaidMembershipService } from '@/services/user/AdminPaidMembershipService';
import { ApiErrorCode, AuthException, HttpApiException, ValidateException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';

const seconds = () => Math.floor(Date.now() / 1000);
const expired = () => new HttpApiException('制卡导出凭据已失效，请核对批次，切勿重复制卡', 409, 409);
const createPath = '/adminapi/user/member_batch/save/0/';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const same = (a: string, b: string) => a.length === b.length &&
  timingSafeEqual(new TextEncoder().encode(a), new TextEncoder().encode(b));

async function authorize(tx: DbClient, actor: AdminAuthorityActor) {
  const live = await loadAdminAuthorityLiveActor(tx, actor, 'paid_membership.manage');
  if (live.divisionId !== 0 || (live.level !== 0 && !live.keys.has('membership_card.export')))
    throw new AuthException('无权导出会员卡密', ApiErrorCode.ERR_AUTH);
}

function sessionKey(request: Request, key: string, actor: AdminAuthorityActor) {
  const tokens = [request.headers.get('Authorization'), request.headers.get('Authori-zation')].filter(Boolean);
  if (tokens.length !== 1 || !key?.trim() || ['x-store-id','x-merchant-id','x-supplier-id','x-tenant-id',
    'x-admin-id','x-http-method-override','x-method-override','x-original-method','range'].some(h => request.headers.has(h)))
    throw new ValidateException('会员卡导出请求无效');
  return createHmac('sha256', key).update(JSON.stringify([
    'membership:first-delivery:v1', actor.id, actor.authVersion, actor.expiresAt, tokens[0],
  ])).digest('hex');
}

// Only this new delivery mode uses a per-issuance secret. The nonce leaves
// the server once, in the POST result. It is never written to the audit log.
function passwords(session: string, nonce: string) {
  const key = createHmac('sha256', session).update('passwords:' + nonce).digest('hex');
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return (number: string) => {
    const bytes = createHmac('sha256', key).update(number).digest();
    let result = '';
    for (let i = 0; i < 12; i++) result += alphabet[bytes[i] & 31];
    return result;
  };
}

async function snapshot(tx: DbClient, id: number, count: number) {
  const [batch] = await tx.select({ total: memberCardBatch.totalNum, used: memberCardBatch.useNum,
    status: memberCardBatch.status, version: sql<string>`xmin::text` })
    .from(memberCardBatch).where(eq(memberCardBatch.id, id)).for('share');
  if (!batch || count < 1 || count > 6000 || batch.total !== count || batch.used !== 0) throw expired();
  // Only compare hashes, never load a stored password. The signed snapshot
  // covers every row version, so even disable / re-enable invalidates delivery.
  const rows = await tx.select({ id: memberCard.id, number: memberCard.cardNumber, status: memberCard.status,
    uid: memberCard.useUid, used: memberCard.useTime, version: sql<string>`xmin::text`,
    fingerprint: sql<string>`encode(sha256(convert_to(${memberCard.cardPassword}::text,'UTF8')), 'hex')`,
  }).from(memberCard).where(eq(memberCard.cardBatchId, id)).orderBy(asc(memberCard.id))
    .limit(count + 1).for('share');
  if (rows.length !== count || rows.some(row => row.status !== batch.status || row.used || row.uid
    || !/^MC[A-Z0-9]{18}$/.test(row.number))) throw expired();
  return { rows, version: digest(JSON.stringify([batch, rows])) };
}

function sign(session: string, id: number, head: string, version: string) {
  return createHmac('sha256', session).update(JSON.stringify(['deliver', id, head, version])).digest('hex');
}

export function deliveryReceipt(id: number, ticket: string) {
  return 'batch_export;id=' + id + ';proof=' + digest(ticket);
}

// Called inside the ordinary batch write barrier after request_id deduplication.
export async function prepareCardDelivery(tx: DbClient, actor: AdminAuthorityActor, request: Request, key: string,
  input: Record<string, unknown>) {
  await authorize(tx, actor);
  const session = sessionKey(request, key, actor);
  if (typeof input.request_id !== 'string' || !uuid.test(input.request_id)) throw new ValidateException('制卡请求编号无效');
  const nonce = crypto.randomUUID();
  const service = new AdminPaidMembershipService(createContainerFromDb(tx));
  const { id, cards } = await service.saveBatch(0, input, passwords(session, nonce));
  const { rows, version } = await snapshot(tx, id, cards.length);
  if (rows.some((row, i) => row.number !== cards[i].card_number || !same(row.fingerprint, digest(cards[i].card_password))))
    throw expired();
  const expires = Math.min(seconds() + 120, actor.expiresAt);
  const head = [input.request_id, nonce, expires, rows.length].join('.');
  return { id, issued_count: rows.length, expires_at: expires, ticket: head + '.' + sign(session, id, head, version) };
}

export async function confirmCardDelivery(tx: DbClient, actor: AdminAuthorityActor, path: string, id: number, ticket: string) {
  const rows = await tx.select().from(systemLog).where(and(eq(systemLog.adminId, actor.id),
    eq(systemLog.type, 'paid_membership'), eq(systemLog.path, path))).limit(2);
  await authorize(tx, actor);
  if (rows.length !== 1 || rows[0].method !== 'POST' || rows[0].action !== deliveryReceipt(id, ticket)
    || Number(ticket.split('.')[2]) <= seconds()) throw expired();
}

export async function redeemCardDelivery(tx: DbClient, actor: AdminAuthorityActor, request: Request, key: string, id: number) {
  await authorize(tx, actor);
  const session = sessionKey(request, key, actor);
  const parts = request.headers.get('X-Member-Card-Ticket')?.split('.') ?? [];
  const [requestId, nonce, until, total, mac] = parts;
  const count = Number(total), expires = Number(until);
  if (parts.length !== 5 || !uuid.test(requestId) || !uuid.test(nonce) || !/^\d{10}$/.test(until)
    || !/^[1-9]\d{0,3}$/.test(total) || count > 6000 || !/^[a-f0-9]{64}$/.test(mac)
    || expires <= seconds() || expires > Math.min(actor.expiresAt, seconds() + 120)) throw expired();
  const receipt = (path: string) => and(eq(systemLog.adminId, actor.id), eq(systemLog.type, 'paid_membership'), eq(systemLog.path, path));
  const created = await tx.select().from(systemLog).where(receipt(createPath + requestId)).limit(2);
  const path = '/adminapi/export/memberCard/' + id + '/' + requestId;
  if (created.length !== 1 || created[0].method !== 'POST' || created[0].action !== deliveryReceipt(id, parts.join('.'))
    || created[0].addTime < expires - 120 || created[0].addTime >= expires
    || (await tx.select({id:systemLog.id}).from(systemLog).where(receipt(path)).limit(1)).length) throw expired();
  const { rows, version } = await snapshot(tx, id, count);
  if (!same(mac, sign(session, id, parts.slice(0,4).join('.'), version))) throw expired();
  const password = passwords(session, nonce);
  const cards = rows.map(row => {
    const code = password(row.number);
    if (!same(digest(code), row.fingerprint)) throw expired();
    return { card_number: row.number, card_password: code };
  });
  // The common authority barrier serializes receipt lookup + insertion. No
  // caller receives the list until this transaction has actually committed.
  const action = 'export;id=' + id + ';count=' + count;
  await tx.insert(systemLog).values({ adminId: actor.id, adminName: created[0].adminName,
    path, page: '/member', method: 'GET', type: 'paid_membership', action, addTime: seconds() });
  const recorded = await tx.select().from(systemLog).where(receipt(path)).limit(2);
  await authorize(tx, actor);
  if (recorded.length !== 1 || recorded[0].action !== action || recorded[0].method !== 'GET'
    || (await snapshot(tx, id, count)).version !== version || expires <= seconds()) throw expired();
  return { header: ['卡号', '卡密'], filekey: ['card_number', 'card_password'],
    filename: '会员卡_' + id, export: cards };
}
