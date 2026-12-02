import { sql } from 'drizzle-orm';
import type { Env } from '@/env';
import { withTx, type Container, type DbClient } from '@/lib/di';
import { ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { SeckillTemporaryQrcodeProvider, SeckillQrNotIssuedError, validateSeckillTicketFields } from '@/services/wechat/SeckillTemporaryQrcodeProvider';
import { readOfficialAccountCredentialsInTx } from '@/services/wechat/OfficialAccountRuntimeConfig';
import { assertAuthority, requireActor, sameOwner, validOwner, type SeckillQrActor, type SeckillQrOwner } from './SeckillDefaultQrAuthority';
import { describeSeckillDefaultQr, type SeckillDefaultTemporaryQrDescriptor } from './SeckillDefaultQrContract';
import type { SeckillDefaultRequestContext } from './SeckillDefaultRequestContext';

export interface SeckillDefaultQrTicketReadReceipt extends SeckillQrOwner {
  readonly actor: SeckillQrActor;
  readonly request: SeckillDefaultRequestContext;
  readonly shareQrcodeTruthy: boolean;
  /** Account from the admitted default-detail read; independently verified
   * against the current credential rows before reuse, issue and publication. */
  readonly expectedAppId: string;
}

type TicketKey = { appId:string; thirdType:string; thirdId:number };
type TicketRow = SeckillQrOwner & TicketKey & {
  requestTime:string; requestStatus:string; attempt:string|null;
  ticket:string|null; qrcodeUrl:string|null; url:string|null; ttl:number|null;
  issuedAt:number|null; expiresAt:number|null; createdAt:number|null;
};
type Ready = {code_base:string; expiresAt:number; reused:boolean};
type Decision = {ready:Ready} | {stamp:string};
const fail = ():never => { throw new ServiceUnavailableException('秒杀临时二维码记录暂不可用'); };
const now = () => Math.floor(Date.now()/1000);
const timestamp = (value:unknown): value is number => typeof value==='number' && Number.isSafeInteger(value) && value>0;
const table = sql`public.seckill_default_qr_ticket_v1`;
const fields = sql`app_id AS "appId", third_type AS "thirdType", third_id AS "thirdId",
  activity_id AS "activityId", base_product_id AS "baseProductId", owner_type AS "ownerType", owner_relation_id AS "ownerRelationId",
  request_time AS "requestTime", request_status AS "requestStatus", attempt::text, ticket, qrcode_url AS "qrcodeUrl",
  display_url AS url, provider_ttl AS ttl, issued_at::float8 AS "issuedAt", expires_at::float8 AS "expiresAt", created_at::float8 AS "createdAt"`;
const whereKey = (key:TicketKey) => sql`app_id=${key.appId} AND third_type=${key.thirdType} AND third_id=${key.thirdId}`;

async function prepare(tx:DbClient) {
  await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL READ COMMITTED, READ WRITE`);
  await tx.execute(sql`SET LOCAL search_path TO pg_catalog,public,pg_temp`);
  await tx.execute(sql`SET LOCAL lock_timeout='2s'`);
  await tx.execute(sql`SET LOCAL statement_timeout='5s'`);
  const rows=await tx.execute<{safe:boolean}>(sql`SELECT pg_catalog.count(*)=7 AND COALESCE(pg_catalog.bool_and(
    c.relkind='r' AND c.relpersistence='p' AND NOT c.relispartition AND NOT c.relrowsecurity AND NOT c.relforcerowsecurity
    AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_inherits i WHERE i.inhrelid=c.oid OR i.inhparent=c.oid)),false)
    AND pg_catalog.to_regclass('system_config')=pg_catalog.to_regclass('public.system_config') AS safe
    FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname IN
      ('seckill_default_qr_ticket_v1','system_config','store_seckill','store_product','system_store','system_supplier','user')`);
  if (rows.length!==1 || rows[0]?.safe!==true) fail();
}

async function authenticate(tx:DbClient, env:Env, owner:SeckillQrOwner, actor:SeckillQrActor, key:TicketKey) {
  // Shared with AdminWechatBaseService's exclusive config-writer gate.
  const gate=await tx.execute<{locked:boolean}>(sql`SELECT pg_catalog.pg_try_advisory_xact_lock_shared(731659,0) AS locked`);
  if (gate.length!==1 || gate[0]?.locked!==true) return fail();
  await assertAuthority(tx,owner,actor,true);
  const current=await readOfficialAccountCredentialsInTx(tx,env);
  if (current.appId!==key.appId) throw new ValidateException('秒杀分享公众号账户配置已变化');
  return current.stamp;
}

function verifyRow(row:TicketRow, owner:SeckillQrOwner, key:TicketKey, qr:SeckillDefaultTemporaryQrDescriptor) {
  if (!sameOwner(row,owner) || row.appId!==key.appId || row.thirdType!==key.thirdType || row.thirdId!==key.thirdId ||
      row.requestTime!==qr.requester.time || row.requestStatus!==qr.requester.status) return fail();
  if (row.ticket===null) {
    if ([row.qrcodeUrl,row.url,row.ttl,row.issuedAt,row.expiresAt,row.createdAt].some(value=>value!==null)) return fail();
    return null;
  }
  const ticket=validateSeckillTicketFields(row.ticket,row.qrcodeUrl,row.ttl);
  if (!timestamp(row.issuedAt) || !timestamp(row.expiresAt) || !timestamp(row.createdAt) || row.createdAt>row.issuedAt ||
      row.expiresAt!==row.issuedAt+ticket.expireSeconds || row.url!==ticket.url) return fail();
  return {code_base:ticket.url, expiresAt:row.expiresAt};
}

async function releaseUnsent(container:Container,key:TicketKey,attempt:string) {
  await withTx(container,async tx=>{
    await prepare(tx);
    // A definitive no-issue result can clear only this attempt, including
    // after an unknown reservation COMMIT. Keep any expired source ticket.
    await tx.execute(sql`UPDATE ONLY ${table} SET attempt=NULL,attempt_at=NULL WHERE ${whereKey(key)} AND attempt=${attempt}::uuid`);
  });
}

export async function publishSeckillDefaultQrTicket(container:Container,env:Env,receipt:SeckillDefaultQrTicketReadReceipt):Promise<Ready> {
  if (!receipt || !validOwner(receipt)) throw new ValidateException('秒杀二维码读取凭据无效');
  const owner:SeckillQrOwner={activityId:receipt.activityId,baseProductId:receipt.baseProductId,
    ownerType:receipt.ownerType,ownerRelationId:receipt.ownerRelationId};
  const actor={...receipt.actor}; requireActor(actor);
  const appId=receipt.expectedAppId;
  if (typeof appId!=='string' || !appId || appId.length>64 || /[\s\u0000-\u001f\u007f\ud800-\udfff]/u.test(appId))
    throw new ValidateException('秒杀分享公众号账户无效');
  const qr=describeSeckillDefaultQr({activityId:owner.activityId,uid:actor.uid,request:{...receipt.request},
    shareQrcodeTruthy:receipt.shareQrcodeTruthy});
  if (qr.kind!=='temporary' || !qr.fitsLegacyColumn) throw new ValidateException('秒杀临时二维码来源无效');
  const key={appId,thirdType:qr.thirdType,thirdId:qr.thirdId}, attempt=crypto.randomUUID();
  let reservationWritten=false;
  let decision:Decision;
  try {
    decision=await withTx(container,async (tx):Promise<Decision>=>{
      await prepare(tx);
      const stamp=await authenticate(tx,env,owner,actor,key);
      // The advisory key also serializes the first insert when there is no row to lock.
      const identity=JSON.stringify(['seckill-default-qr-ticket',appId,key.thirdType,key.thirdId]);
      await tx.execute(sql`SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(${identity},0))`);
      const rows=await tx.execute<TicketRow>(sql`SELECT ${fields} FROM ONLY ${table} WHERE ${whereKey(key)} LIMIT 2 FOR UPDATE`);
      if (rows.length>1) return fail();
      const row=rows[0];
      if (row) {
        const ready=verifyRow(row,owner,key,qr);
        if (row.attempt!==null) throw new ServiceUnavailableException('秒杀临时二维码正在签发或等待核对');
        // PHP refreshes only when expiry is strictly less than time().
        if (ready && ready.expiresAt>=now()) return {ready:{...ready,reused:true}};
      }
      requireActor(actor);
      const reserved=row
        ? await tx.execute<{attempt:string}>(sql`UPDATE ONLY ${table} SET attempt=${attempt}::uuid, attempt_at=${now()}
          WHERE ${whereKey(key)} AND attempt IS NULL RETURNING attempt::text`)
        : await tx.execute<{attempt:string}>(sql`INSERT INTO ${table}
          (app_id,third_type,third_id,activity_id,base_product_id,owner_type,owner_relation_id,request_time,request_status,attempt,attempt_at)
          VALUES (${appId},${key.thirdType},${key.thirdId},${owner.activityId},${owner.baseProductId},${owner.ownerType},
            ${owner.ownerRelationId},${qr.requester.time},${qr.requester.status},${attempt}::uuid,${now()}) RETURNING attempt::text`);
      if (reserved.length!==1 || reserved[0]?.attempt!==attempt) return fail();
      reservationWritten=true;
      return {stamp};
    });
  } catch (error) {
    if (reservationWritten) await releaseUnsent(container,key,attempt);
    throw error;
  }
  if ('ready' in decision) {
    requireActor(actor);
    if (decision.ready.expiresAt<now()) return fail();
    return decision.ready;
  }
  const provider=new SeckillTemporaryQrcodeProvider(container,env);
  let issued:Awaited<ReturnType<typeof provider.requestTemporarySeckill>>;
  try {
    requireActor(actor);
  } catch (error) {
    await releaseUnsent(container,key,attempt);
    throw error;
  }
  const stamp=decision.stamp;
  const authorizePost=()=>withTx(container,async tx=>{
    await prepare(tx);
    if (await authenticate(tx,env,owner,actor,key)!==stamp) return fail();
    const rows=await tx.execute<TicketRow>(sql`SELECT ${fields} FROM ONLY ${table} WHERE ${whereKey(key)} LIMIT 2 FOR SHARE`);
    if (rows.length!==1 || rows[0].attempt!==attempt) return fail();
    verifyRow(rows[0],owner,key,qr);
    requireActor(actor);
  });
  try {
    issued=await provider.requestTemporarySeckill(qr,appId,stamp,authorizePost);
  } catch (error) {
    if (error instanceof SeckillQrNotIssuedError) await releaseUnsent(container,key,attempt);
    throw error;
  }
  const checked=validateSeckillTicketFields(issued.ticket,issued.qrcodeUrl,issued.expireSeconds);
  if (issued.appId!==appId || issued.credentialStamp!==stamp || checked.url!==issued.url ||
    !timestamp(issued.issuedAt) || issued.issuedAt>now() || !timestamp(issued.issuedAt+checked.expireSeconds)) return fail();
  // From here even a timeout or lost acknowledgement may leave a real remote
  // ticket. Preserve the reservation on failure; a retry sees pending or ready.
  const ready=await withTx(container,async tx=>{
    await prepare(tx);
    if (await authenticate(tx,env,owner,actor,key)!==issued.credentialStamp) return fail();
    // Persist even an already expired but verified issuance. The final response
    // checks the current time; the next caller can then refresh the same row.
    let rows:TicketRow[];
    try {
      rows=await tx.execute<TicketRow>(sql`UPDATE ONLY ${table} SET ticket=${issued.ticket},qrcode_url=${issued.qrcodeUrl},
        display_url=${issued.url},provider_ttl=${issued.expireSeconds},issued_at=${issued.issuedAt},
        created_at=COALESCE(created_at,${issued.issuedAt}),attempt=NULL,attempt_at=NULL
        WHERE ${whereKey(key)} AND attempt=${attempt}::uuid RETURNING ${fields}`);
    } catch {
      // Drizzle wraps query failures with bound values, including the bearer ticket.
      return fail();
    }
    const row=rows[0];
    if (rows.length!==1 || row.attempt!==null || row.ticket!==issued.ticket || row.issuedAt!==issued.issuedAt ||
      row.ttl!==issued.expireSeconds || row.qrcodeUrl!==issued.qrcodeUrl) return fail();
    const result=verifyRow(row,owner,key,qr);
    if (!result) return fail();
    requireActor(actor);
    return {...result,reused:false};
  });
  requireActor(actor);
  if (ready.expiresAt<now()) return fail();
  return ready;
}
