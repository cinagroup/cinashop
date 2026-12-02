import { createHash, timingSafeEqual } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Env } from '@/env';
import { withTx, type Container } from '@/lib/di';
import { AuthException, NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { canonicalAttachmentPath, signAttachmentReferences } from '@/services/system/AttachmentService';
import { emitOperationalEvent, operationalErrorCode } from '@/utils/observability';
import { describeSeckillDefaultQr, renderSeckillDefaultQrImageCandidate } from './SeckillDefaultQrContract';
import type { SeckillDefaultRequestContext } from './SeckillDefaultRequestContext';

type ImageEnv = Pick<Env, 'APP_KEY' | 'PUBLIC_H5_ORIGIN' | 'ASSETS_BUCKET'>;
type ImageTx = Pick<Container['db'], 'execute'>;
type Owner = { activityId: number; baseProductId: number; ownerType: 0 | 1 | 2; ownerRelationId: number };
export interface SeckillDefaultQrImageActor {
  readonly uid: number; readonly authVersion: string; readonly expiresAt: number;
}
export interface SeckillDefaultQrImageReadReceipt extends Owner {
  readonly actor: SeckillDefaultQrImageActor;
  readonly request: SeckillDefaultRequestContext;
  readonly shareQrcodeTruthy: boolean;
  /** The separately admitted single sys_config('site_url') observation, not
   * the seven-key batch value, client Host, or user-provided query value. */
  readonly admittedSiteOrigin: string;
}
type Winner = Owner & {
  winnerUid: number; winnerTime: string; winnerStatus: string; ssl: boolean;
  siteOrigin: string; destination: string; legacyName: string; objectKey: string;
  attachmentId: number; sha256: string; byteLength: number; createdAt: number;
};
type Attachment = { attachmentId: number; attachmentType: number; attachmentRelationId: number;
  moduleType: number; fileType: number; imageType: number; pid: number; name: string; attDir: string;
  sattDir: string; realName: string; attSize: string; mime: string; attachmentTime: number; scanToken: string; };

const MAX_INT = 2_147_483_647;
const MAX_PNG_BYTES = 128 * 1024;
const MODULE = 7; // dedicated generated media, not the Kefu module 2 or cashier module 6
const LOCK_NAMESPACE = 731_616;
const validId = (n: unknown, minimum = 1): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= minimum && n <= MAX_INT;
const validDisplay = (v: unknown): v is string => typeof v === 'string' && v.length <= 256 && !/[\u0000-\u001f\u007f\ud800-\udfff]/u.test(v);
const validDigest = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/u.test(v);
const validObjectKey = (value: unknown, activityId: number): value is string =>
  typeof value === 'string' && new RegExp(`^attachments/seckill-qr/${activityId}/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\\.png$`, 'u').test(value);
const png = (bytes: Uint8Array) => bytes.length >= 8 && [137,80,78,71,13,10,26,10].every((n,i)=>bytes[i]===n);
const invalid = (): never => { throw new ServiceUnavailableException('秒杀二维码图片来源或缓存无效'); };
const missing = (): never => { throw new NotFoundException('秒杀活动不存在或归属已变化'); };
const nowSeconds = () => Math.floor(Date.now()/1000);
const legacyName = (activityId: number) => `${activityId}_product_seckill_detail_wap.jpg`;
const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

function validOwner(o: Owner): boolean {
  return validId(o.activityId) && validId(o.baseProductId) &&
    (o.ownerType === 0 ? o.ownerRelationId === 0 : [1,2].includes(o.ownerType) && validId(o.ownerRelationId));
}
function sameOwner(a: Owner, b: Owner): boolean {
  return a.activityId===b.activityId && a.baseProductId===b.baseProductId && a.ownerType===b.ownerType &&
    a.ownerRelationId===b.ownerRelationId;
}
function requireActor(actor: SeckillDefaultQrImageActor) {
  if (!actor || !validId(actor.uid,0)) throw new AuthException();
  if (actor.uid === 0 ? actor.authVersion !== '' || actor.expiresAt !== 0 :
      typeof actor.authVersion !== 'string' || !/^[a-f0-9]{32}$/u.test(actor.authVersion) ||
      !Number.isSafeInteger(actor.expiresAt) || actor.expiresAt <= nowSeconds()) throw new AuthException('请重新登录');
}
function deploymentOrigin(value: unknown): URL {
  // Same strict canonical HTTPS DNS domain as public H5 sharing. Binding
  // authority is independent of the separately admitted PHP site origin.
  if (typeof value !== 'string' || value.length > 255 || !value.startsWith('https://')) return invalid();
  let target: URL; try { target = new URL(value); } catch { return invalid(); }
  const labels = target.hostname.split('.');
  if (target.origin !== value || target.hostname.length > 253 || target.protocol !== 'https:' || target.port ||
      target.username || target.password || labels.length < 2 || !/^[a-z]{2,63}$/u.test(labels.at(-1)!) ||
      labels.some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u.test(label))) return invalid();
  return target;
}
function admitSite(env: ImageEnv, observed: string): string {
  const deployed = deploymentOrigin(env.PUBLIC_H5_ORIGIN);
  if (typeof observed !== 'string' || observed.length > 255) return invalid();
  let site: URL; try { site = new URL(observed); } catch { return invalid(); }
  if ((observed !== site.origin && observed !== `${site.origin}/`) || !['http:','https:'].includes(site.protocol) ||
      site.username || site.password || site.port || site.hostname !== deployed.hostname) return invalid();
  return deployed.origin;
}

async function prepare(tx: ImageTx, writable: boolean) {
  await tx.execute(writable ? sql`SET TRANSACTION ISOLATION LEVEL READ COMMITTED, READ WRITE` :
    sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
  await tx.execute(sql`SET LOCAL search_path TO pg_catalog,public,pg_temp`);
  await tx.execute(sql`SET LOCAL lock_timeout='2s'`);
  await tx.execute(sql`SET LOCAL statement_timeout='5s'`);
  // Qualified permanent physical sources only. This is a candidate runtime
  // guard, not proof of installed schema, target roles, triggers or all writers.
  const rows = await tx.execute<{safe: boolean}>(sql`SELECT pg_catalog.count(*)=7 AND COALESCE(pg_catalog.bool_and(
    c.relkind='r' AND c.relpersistence='p' AND NOT c.relispartition
    AND NOT c.relrowsecurity AND NOT c.relforcerowsecurity
    AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_inherits i WHERE i.inhrelid=c.oid OR i.inhparent=c.oid)),false) AS safe
    FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname IN
      ('seckill_default_qr_image_v1','system_attachment','store_seckill','store_product','system_store','system_supplier','user')`);
  if (rows.length !== 1 || rows[0]?.safe !== true) return invalid();
}

/** Exact independent live product/tenant and requester recheck. The receipt is
 * supplied by the successful default read, not inferred from HTTP body/query.
 * During winner installation lock the actual authority rows; the target must
 * explicitly admit the requisite locks and role. No purchase decision here. */
async function assertAuthority(tx: ImageTx, owner: Owner, actor: SeckillDefaultQrImageActor, writable: boolean) {
  requireActor(actor);
  const rows = await tx.execute<Owner & {parentId:number;productType:number}>(sql`SELECT a.id AS "activityId", p.id AS "baseProductId", p.type AS "ownerType",
    p.relation_id AS "ownerRelationId",p.pid AS "parentId",p.product_type AS "productType"
    FROM ONLY public.store_seckill a JOIN ONLY public.store_product p ON p.id=a.product_id AND
      p.type=a.type AND p.relation_id=a.relation_id AND p.product_type=a.product_type
    WHERE a.id=${owner.activityId} AND a.is_show=1 AND a.is_del=0 AND a.status=1
      AND p.id>0 AND p.is_show=1 AND p.is_del=0 AND p.is_verify=1 AND p.is_vip_product=0 AND p.is_presale_product=0
      AND p.product_type BETWEEN 0 AND 4 AND p.pid>=0 AND p.pid<>p.id
      AND ((p.type=0 AND p.relation_id=0 AND p.pid=0) OR (p.type IN (1,2) AND p.relation_id>0))
      AND (p.pid=0 OR EXISTS(SELECT 1 FROM ONLY public.store_product parent WHERE parent.id=p.pid AND parent.pid=0
        AND parent.type=0 AND parent.relation_id=0 AND parent.product_type=p.product_type
        AND parent.is_show=1 AND parent.is_del=0 AND parent.is_verify=1))
      LIMIT 2 ${writable ? sql`FOR SHARE OF a,p` : sql``}`);
  if (rows.length !== 1 || !validOwner(rows[0]) || !sameOwner(owner,rows[0])) return missing();
  const {parentId,productType}=rows[0];
  if (!validId(parentId,0) || !validId(productType,0) || productType>4 || parentId===owner.baseProductId) return missing();
  if (writable && parentId>0) {
    const parents=await tx.execute<{id:number}>(sql`SELECT id FROM ONLY public.store_product WHERE id=${parentId}
      AND pid=0 AND type=0 AND relation_id=0 AND product_type=${productType}
      AND is_show=1 AND is_del=0 AND is_verify=1 LIMIT 2 FOR SHARE`);
    if (parents.length!==1 || parents[0]?.id!==parentId) return missing();
  }
  if (owner.ownerType !== 0) {
    const table = owner.ownerType === 1 ? sql`ONLY public.system_store` : sql`ONLY public.system_supplier`;
    const [row, ...other] = await tx.execute<{id: number}>(sql`SELECT id FROM ${table} WHERE id=${owner.ownerRelationId}
      AND is_show=1 AND is_del=0 ${owner.ownerType===1 ? sql`AND is_store=1` : sql``}
      LIMIT 2 ${writable ? sql`FOR SHARE` : sql``}`);
    if (!row || row.id !== owner.ownerRelationId || other.length) return missing();
  }
  if (actor.uid > 0) {
    const accounts = await tx.execute<{uid:number;pwd:string}>(sql`SELECT uid,pwd FROM ONLY public."user"
      WHERE uid=${actor.uid} AND status=1 AND is_del=0 AND delete_time IS NULL
      LIMIT 2 ${writable ? sql`FOR SHARE` : sql``}`);
    const account = accounts[0];
    if (accounts.length!==1 || account.uid!==actor.uid || typeof account.pwd!=='string') throw new AuthException('请重新登录');
    const expected = createHash('md5').update(account.pwd).digest();
    if (!timingSafeEqual(expected, Buffer.from(actor.authVersion,'hex'))) throw new AuthException('登录状态已变化');
  }
  requireActor(actor);
}

const winnerFields = sql`activity_id AS "activityId",base_product_id AS "baseProductId",owner_type AS "ownerType",
  owner_relation_id AS "ownerRelationId",winner_uid AS "winnerUid",winner_time AS "winnerTime",winner_status AS "winnerStatus",
  ssl,site_origin AS "siteOrigin",destination,legacy_name AS "legacyName",object_key AS "objectKey",attachment_id AS "attachmentId",
  sha256,byte_length AS "byteLength",created_at AS "createdAt"`;

function checkedWinner(row: Winner, owner: Owner, origin: string): Winner {
  if (!row || !validOwner(row) || !sameOwner(row,owner) || row.siteOrigin!==origin ||
      !validId(row.winnerUid,0) || !validDisplay(row.winnerTime) || !validDisplay(row.winnerStatus) || typeof row.ssl!=='boolean' ||
      row.legacyName!==legacyName(owner.activityId) || !validObjectKey(row.objectKey,owner.activityId) ||
      !validId(row.attachmentId) || !validDigest(row.sha256) || !validId(row.byteLength,8) || row.byteLength>MAX_PNG_BYTES ||
      !validId(row.createdAt)) return invalid();
  const desc=describeSeckillDefaultQr({activityId:owner.activityId,uid:row.winnerUid,
    request:{timeId:0,time:row.winnerTime,status:row.winnerStatus,isWechat:false,isSsl:row.ssl},
    shareQrcodeTruthy:false,admittedSiteOrigin:origin});
  if (desc.kind!=='image' || row.destination!==desc.destination) return invalid();
  return row;
}
function sameWinner(a: Winner, b: Winner) {
  return sameOwner(a,b) && a.winnerUid===b.winnerUid && a.winnerTime===b.winnerTime && a.winnerStatus===b.winnerStatus &&
    a.ssl===b.ssl && a.siteOrigin===b.siteOrigin && a.destination===b.destination && a.legacyName===b.legacyName &&
    a.objectKey===b.objectKey && a.attachmentId===b.attachmentId && a.sha256===b.sha256 &&
    a.byteLength===b.byteLength && a.createdAt===b.createdAt;
}
const attachmentFields=sql`att_id AS "attachmentId",type AS "attachmentType",relation_id AS "attachmentRelationId",
  module_type AS "moduleType",file_type AS "fileType",image_type AS "imageType",pid,name,att_dir AS "attDir",satt_dir AS "sattDir",
  real_name AS "realName",att_size AS "attSize",att_type AS mime,time AS "attachmentTime",scan_token AS "scanToken"`;

function checkAttachment(row: Attachment, winner: Winner) {
  const canonical=canonicalAttachmentPath(winner.attachmentId);
  // PHP generated module2/type1/relation0; target module7 separates
  // generated media from Kefu's now-distinct module2 tenant ownership;
  // source product's actual tenant is additionally bound in the cache row.
  if (!row || row.attachmentId!==winner.attachmentId || row.attachmentType!==1 || row.attachmentRelationId!==0 ||
      row.moduleType!==MODULE || row.fileType!==1 || row.imageType!==8 || row.pid!==0 || row.scanToken!=='' ||
      row.name!==winner.objectKey || row.attDir!==canonical || row.sattDir!==canonical || row.realName!==winner.legacyName ||
      typeof row.attSize!=='string' || row.attSize.replace(/ +$/u,'')!==String(winner.byteLength) ||
      typeof row.mime!=='string' || row.mime.replace(/ +$/u,'')!=='image/png' || row.attachmentTime!==winner.createdAt) return invalid();
}
async function findWinner(tx: ImageTx, owner: Owner, origin: string, writable: boolean): Promise<Winner|null> {
  const rows = await tx.execute<Winner>(sql`SELECT ${winnerFields} FROM ONLY public.seckill_default_qr_image_v1
    WHERE activity_id=${owner.activityId} LIMIT 2`);
  if (!rows.length) return null;
  if (rows.length!==1) return invalid();
  const winner=checkedWinner(rows[0],owner,origin);
  const attachments=await tx.execute<Attachment>(sql`SELECT ${attachmentFields} FROM ONLY public.system_attachment
    WHERE att_id=${winner.attachmentId} LIMIT 2 ${writable ? sql`FOR SHARE` : sql``}`);
  if (attachments.length!==1) return invalid();
  checkAttachment(attachments[0],winner);
  return winner;
}
function metadata(winner: Omit<Winner,'attachmentId'>): Record<string,string> {
  return { generated:'seckill-default-website-v1',ownerType:'1',ownerId:'0',sourceActivityId:String(winner.activityId),
    sourceBaseProductId:String(winner.baseProductId),sourceOwnerType:String(winner.ownerType),sourceOwnerId:String(winner.ownerRelationId),
    originalName:winner.legacyName,sha256:winner.sha256 };
}
function assertObject(object: R2Object|null, winner: Omit<Winner,'attachmentId'>) {
  if (!object || object.key!==winner.objectKey || object.size!==winner.byteLength ||
      object.httpMetadata?.contentType!=='image/png' || object.httpMetadata?.contentDisposition!=='inline' ||
      object.httpMetadata?.cacheControl!=='private, no-store') return invalid();
  const expected=metadata(winner), actual=object.customMetadata;
  if (!actual || Object.keys(actual).length!==Object.keys(expected).length ||
      Object.entries(expected).some(([key,value])=>actual[key]!==value)) return invalid();
}
async function verifyObject(env: ImageEnv, winner: Winner) {
  const object=await env.ASSETS_BUCKET.get(winner.objectKey);
  assertObject(object,winner);
  if (!object) return invalid();
  const reader=object.body.getReader(), bytes=new Uint8Array(winner.byteLength);
  let offset=0;
  try {
    for (;;) {
      const {done,value}=await reader.read(); if (done) break;
      if (!value.length || offset+value.length>bytes.length) { await reader.cancel(); return invalid(); }
      bytes.set(value,offset); offset+=value.length;
    }
  } finally { reader.releaseLock(); }
  if (offset!==bytes.length || !png(bytes) || digest(bytes)!==winner.sha256) return invalid();
}

async function cleanupStaged(env: ImageEnv, objectKey: string) {
  try { await env.ASSETS_BUCKET.delete(objectKey); }
  catch (error) {
    // Existing generic cleanup queue does not authorize this dedicated key
    // prefix. No unregistered message or unsafe alternate cleanup strategy.
    emitOperationalEvent('warn',{event:'seckill_qr_image_orphan_cleanup_failed',component:'r2',operation:'cleanup',
      outcome:'failure',resourceCount:1,errorCode:operationalErrorCode(error)});
  }
}

async function insertWinner(tx: ImageTx, draft: Omit<Winner,'attachmentId'>): Promise<Winner> {
  const inserted=await tx.execute<{attachmentId:number}>(sql`INSERT INTO public.system_attachment
    (type,relation_id,module_type,file_type,image_type,pid,name,att_dir,satt_dir,real_name,att_size,att_type,time,scan_token)
    VALUES (1,0,${MODULE},1,8,0,${draft.objectKey},'','',${draft.legacyName},${String(draft.byteLength)},'image/png',${draft.createdAt},'')
    RETURNING att_id AS "attachmentId"`);
  if (inserted.length!==1 || !validId(inserted[0]?.attachmentId)) return invalid();
  const winner={...draft,attachmentId:inserted[0].attachmentId};
  const canonical=canonicalAttachmentPath(winner.attachmentId);
  const updated=await tx.execute<Attachment>(sql`UPDATE ONLY public.system_attachment
    SET att_dir=${canonical},satt_dir=${canonical} WHERE att_id=${winner.attachmentId} AND name=${draft.objectKey}
    RETURNING ${attachmentFields}`);
  if (updated.length!==1) return invalid();
  checkAttachment(updated[0],winner);
  const saved=await tx.execute<Winner>(sql`INSERT INTO public.seckill_default_qr_image_v1
    (activity_id,base_product_id,owner_type,owner_relation_id,winner_uid,winner_time,winner_status,ssl,site_origin,
    destination,legacy_name,object_key,attachment_id,sha256,byte_length,created_at)
    VALUES (${winner.activityId},${winner.baseProductId},${winner.ownerType},${winner.ownerRelationId},
      ${winner.winnerUid},${winner.winnerTime},${winner.winnerStatus},${winner.ssl},${winner.siteOrigin},
      ${winner.destination},${winner.legacyName},${winner.objectKey},${winner.attachmentId},${winner.sha256},
      ${winner.byteLength},${winner.createdAt}) RETURNING ${winnerFields}`);
  if (saved.length!==1 || !sameWinner(checkedWinner(saved[0],winner,winner.siteOrigin),winner)) return invalid();
  return winner;
}

/** Real PNG, private R2 storage and canonical attachment metadata. The
 * activity-only key is NOT widened by UID/time/status; only a confirmed
 * database winner is published. Existing unproven/legacy rows are not adopted.
 * No network/storage I/O occurs inside either SQL transaction.
 *
 * This is unregistered until maintenance DDL, target roles/all writers,
 * runtime binding and the trusted successful-read caller are admitted. The
 * actual existing signed /api/assets/:id reader is a 15-minute bearer link,
 * not a fresh business-authority check at GET; never return raw object keys.
 * Legacy generated-poster cleanup is a separate unimplemented policy, so
 * first-winner longevity beyond source row retention is not accepted. */
export async function publishSeckillDefaultQrImage(container: Container, env: ImageEnv, receipt: SeckillDefaultQrImageReadReceipt):
  Promise<Readonly<{ code_base:string; attachmentId:number; reused:boolean }>> {
  if (!receipt || !validOwner(receipt)) throw new ValidateException('秒杀二维码读取凭据无效');
  const owner: Owner={activityId:receipt.activityId,baseProductId:receipt.baseProductId,ownerType:receipt.ownerType,
    ownerRelationId:receipt.ownerRelationId};
  const actor={...receipt.actor}; requireActor(actor);
  if (typeof env.APP_KEY!=='string' || !env.APP_KEY.length || !env.ASSETS_BUCKET) return invalid();
  const origin=admitSite(env,receipt.admittedSiteOrigin);
  const context={...receipt.request};
  const descriptor=describeSeckillDefaultQr({activityId:owner.activityId,uid:actor.uid,request:context,
    shareQrcodeTruthy:receipt.shareQrcodeTruthy,admittedSiteOrigin:origin});
  if (descriptor.kind!=='image') throw new ValidateException('秒杀二维码不是网站图片分支');
  const readWinner=()=>withTx(container,async tx=>{
    await prepare(tx,false); await assertAuthority(tx,owner,actor,false);
    return findWinner(tx,owner,origin,false);
  });
  let winner=await readWinner(), reused=Boolean(winner);
  if (!winner) {
    const image=await renderSeckillDefaultQrImageCandidate(descriptor);
    if (image.mime!=='image/png' || !png(image.bytes) || image.bytes.length>MAX_PNG_BYTES) return invalid();
    const createdAt=nowSeconds(); if (!validId(createdAt)) return invalid();
    const objectKey=`attachments/seckill-qr/${owner.activityId}/${crypto.randomUUID()}.png`;
    if (!validObjectKey(objectKey,owner.activityId)) return invalid();
    const draft={...owner,winnerUid:actor.uid,winnerTime:descriptor.requester.time,winnerStatus:descriptor.requester.status,
      ssl:context.isSsl,siteOrigin:origin,destination:descriptor.destination,legacyName:descriptor.attachmentName,objectKey,
      sha256:digest(image.bytes),byteLength:image.bytes.length,createdAt};
    const object=await env.ASSETS_BUCKET.put(objectKey,image.bytes,{onlyIf:{etagDoesNotMatch:'*'},
      sha256:draft.sha256,httpMetadata:{contentType:'image/png',contentDisposition:'inline',cacheControl:'private, no-store'},
      customMetadata:metadata(draft)});
    // A null conditional PUT is an unknown unrelated object's identity, not
    // permission to delete or publish it. Never overwrite an existing key.
    assertObject(object,draft);
    let possibleMetadataCommit=false;
    try {
      const result=await withTx(container,async tx=>{
        await prepare(tx,true);
        await tx.execute(sql`SELECT pg_catalog.pg_advisory_xact_lock(${LOCK_NAMESPACE},${owner.activityId})`);
        await assertAuthority(tx,owner,actor,true);
        const existing=await findWinner(tx,owner,origin,true);
        if (existing) return {winner:existing,reused:true};
        const inserted=await insertWinner(tx,draft);
        possibleMetadataCommit=true;
        return {winner:inserted,reused:false};
      });
      winner=result.winner; reused=result.reused;
    } catch (error) {
      // A callback which did not complete never requested COMMIT. Once it
      // returned, an unknown commit may own this object: preserve it for an
      // explicit reconciliation, never delete/blindly reuse a new attachment.
      if (!possibleMetadataCommit) await cleanupStaged(env,objectKey);
      throw error;
    }
    if (reused) await cleanupStaged(env,objectKey);
  }
  await verifyObject(env,winner);
  // Re-read after bounded object I/O. Do not mint the bearer URL for an
  // account or tenant which changed while bytes were verified.
  const live=await readWinner();
  if (!live || !sameWinner(live,winner)) return invalid();
  requireActor(actor);
  const [code_base]=await signAttachmentReferences(env.APP_KEY,[canonicalAttachmentPath(winner.attachmentId)]);
  requireActor(actor);
  if (!code_base) return invalid();
  return Object.freeze({code_base,attachmentId:winner.attachmentId,reused});
}
