import { createHmac } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { systemLog } from '@/models/schema';
import type { FollowerCursor } from '@/services/wechat/OfficialFollowerDirectory';
import { HttpApiException } from '@/utils/errors';
import type { AdminAuthorityActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';

const type = 'wechat_user_sync';
const path = (id: string) => '/user/user/syncUsers/' + id;
const conflict = () => new HttpApiException('同步回执或公众号已变化，请核对同步记录',409,409);
export const requestUuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export type FollowerSession = { actor: AdminAuthorityActor; stamp: string; key: string };
export type BatchSummary = { scanned: number; through: number; total: number; created: number; updated: number; current: number };

function digest({actor, stamp, key}: FollowerSession, id: string, purpose: string) {
  return createHmac('sha256', key).update(JSON.stringify([type,1,purpose,actor.id,actor.authVersion,actor.expiresAt,stamp,id])).digest();
}
function nextId(session: FollowerSession, id: string) {
  const bytes = digest(session,id,'next');
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  return Buffer.from(bytes.subarray(0,16)).toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}
function key(session: FollowerSession, id: string) {
  return crypto.subtle.importKey('raw', new Uint8Array(digest(session,id,'receipt')), 'AES-GCM', false, ['encrypt','decrypt']);
}
function result(session: FollowerSession, id: string, summary: BatchSummary, replayed: boolean) {
  return { ...summary, request_id:id, replayed,
    skipped:summary.scanned - summary.created - summary.updated - summary.current,
    next_request_id:summary.through < summary.total ? nextId(session,id) : null };
}

// Keep provider state server-side. 62 fixed bytes plus at most 100 bytes of
// provider cursor, 12 IV and 16 tag fit in system_log.action (254 base64url chars).
async function encode(session: FollowerSession, id: string, parent: string, summary: BatchSummary, cursor: FollowerCursor | null) {
  const bytes = Buffer.alloc(62 + (cursor?.start.length ?? 0));
  bytes.writeUInt32BE(summary.total,0);
  bytes.writeUInt32BE(summary.through,4);
  bytes.writeUInt16BE(cursor?.offset ?? 0,8);
  bytes.set([summary.scanned,summary.created,summary.updated,summary.current],10);
  if (parent) bytes.set(Buffer.from(parent.replaceAll('-',''),'hex'),14);
  if (cursor?.page) bytes.set(Buffer.from(cursor.page,'hex'),30);
  if (cursor?.start) bytes.write(cursor.start,62,'ascii');
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({name:'AES-GCM',iv},await key(session,id),new Uint8Array(bytes));
  return Buffer.concat([iv,new Uint8Array(data)]).toString('base64url');
}
async function read(db: DbClient, session: FollowerSession, id: string) {
  const rows = await db.select().from(systemLog).where(and(eq(systemLog.adminId,session.actor.id),
    eq(systemLog.type,type),eq(systemLog.path,path(id)))).limit(2);
  if (!rows.length) return null;
  const [row] = rows;
  if (rows.length !== 1 || row.storeId || row.merchantId || row.method !== 'GET') throw conflict();
  try {
    const bytes = Buffer.from(row.action,'base64url');
    if (bytes.toString('base64url') !== row.action || bytes.length < 90 || bytes.length > 190) throw conflict();
    const data = Buffer.from(await crypto.subtle.decrypt({name:'AES-GCM',iv:new Uint8Array(bytes.subarray(0,12))},
      await key(session,id),new Uint8Array(bytes.subarray(12))));
    const total = data.readUInt32BE(0), through = data.readUInt32BE(4), offset = data.readUInt16BE(8);
    const summary = {total,through,scanned:data[10],created:data[11],updated:data[12],current:data[13]};
    const parent = data.subarray(14,30).toString('hex');
    const cursor = through < total ? { start:data.subarray(62).toString('ascii'), offset, scanned:through, total,
      page:offset ? data.subarray(30,62).toString('hex') : '' } : null;
    return { parent, cursor, summary, action:row.action };
  } catch { throw conflict(); }
}

export async function syncPosition(db: DbClient, session: FollowerSession, id: string, parent: string) {
  if (!requestUuid.test(id) || (parent && (!requestUuid.test(parent) || nextId(session,parent) !== id))) throw conflict();
  const prior = await read(db,session,id);
  if (prior) {
    if (prior.parent !== (parent ? parent.replaceAll('-','') : '0'.repeat(32))) throw conflict();
    return { replay:result(session,id,prior.summary,true), cursor:null };
  }
  const cursor = parent ? (await read(db,session,parent))?.cursor : null;
  if (parent && !cursor) throw conflict();
  return { replay:null, cursor:cursor ?? null };
}
export async function saveSyncPosition(tx: DbClient, session: FollowerSession, id: string, parent: string,
  summary: BatchSummary, cursor: FollowerCursor | null) {
  const action = await encode(session,id,parent,summary,cursor);
  await recordLegacyMutation(tx,{adminId:session.actor.id,path:path(id),type,method:'GET',page:'同步公众号用户',action});
  if ((await read(tx,session,id))?.action !== action) throw conflict();
  return result(session,id,summary,false);
}
