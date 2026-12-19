import { createHash, createHmac } from 'node:crypto';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { Container, DbClient } from '@/lib/di';
import { systemConfig as config } from '@/models/schema';
import { ApiErrorCode, ApiException, AuthException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { parseWechatRoutineStoredRadio, parseWechatRoutineStoredText } from '../../../../view/common/wechatRoutine';
import { routineCatalog, routinePage, type RoutineSource } from '../../../../view/common/routinePackage';
import { adminAuthorityWriteError, loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor,
  withAdminAuthorityWriteTx, type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { parseLevelActivationJson } from './AdminLevelActivationInput';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { adminReadSnapshot } from './AdminReadSnapshot';

type PackageEnv = Env & {
  ROUTINE_SOURCE_PACKAGES?: Pick<R2Bucket,'get'|'head'>;
  ROUTINE_SOURCE_MANIFEST?: string;
  DATABASE_BACKUPS?: Pick<R2Bucket,'list'>;
};
const view = 'routine_package.view', download = 'routine_package_download.manage';
const unavailable = () => new ServiceUnavailableException('小程序源码包暂不可用');
const changed = () => new ApiException('小程序下载信息已变化，请刷新页面',409);
const fields = ['routine_appId','routine_name','routine_contact_type','store_user_avatar','routine_auth_type'];

function authorize(live:AdminAuthorityLiveActor, delivering:boolean) {
  if (live.divisionId !== 0 || (live.level !== 0 && (!live.keys.has('wechat_routine.view')
    || !live.keys.has(view) || (delivering && !live.keys.has(download)))))
    throw new AuthException('无权访问平台小程序源码包',ApiErrorCode.ERR_AUTH);
}

function manifest(env:PackageEnv) {
  try {
    const raw = env.ROUTINE_SOURCE_MANIFEST;
    if (typeof raw !== 'string' || raw.length > 2048) throw unavailable();
    const value = parseLevelActivationJson(raw);
    if (!value || typeof value !== 'object' || Object.keys(value).length !== 3) throw unavailable();
    return routineCatalog(value);
  } catch { throw unavailable(); }
}

async function page(tx:DbClient, env:PackageEnv, actor:AdminAuthorityActor) {
  // Do not select the application secret, even for a root administrator.
  const rows = await tx.select({id:config.id,key:config.menuName,value:config.value,sort:config.sort,
    revision:sql<string>`xmin::text`}).from(config).where(and(eq(config.isStore,0),inArray(config.menuName,fields)))
    .orderBy(desc(config.sort),desc(config.id)).limit(65);
  const catalog = manifest(env);
  try {
    if (rows.length > 64) throw unavailable();
    const get = (key:string) => rows.find(row=>row.key===key)?.value;
    if (parseWechatRoutineStoredText(get('routine_appId')) !== catalog.app_id) throw unavailable();
    const login = JSON.parse(get('routine_auth_type') ?? 'null');
    if (!Array.isArray(login)) throw unavailable();
    const revision = createHmac('sha256',env.APP_KEY).update('cinashop.routine-package.v1\0')
      .update(JSON.stringify([actor.id,actor.authVersion,actor.expiresAt,rows,catalog])).digest('hex');
    return routinePage({...catalog,revision,routine_name:parseWechatRoutineStoredText(get('routine_name')),
      routine_contact_type:parseWechatRoutineStoredRadio(get('routine_contact_type')),
      store_user_avatar:parseWechatRoutineStoredRadio(get('store_user_avatar')),
      routine_auth_type:login.map(v=>v === '1' ? 1 : v === '2' ? 2 : v)});
  } catch { throw unavailable(); }
}

// Only content-addressed, independently approved distributable archives.
// No caller-supplied bucket, path, account, version or URL is used.
const objectKey = (appId:string, entry:RoutineSource) =>
  `routine-source/${appId}/${entry.live ? 'live' : 'standard'}/${entry.sha256}.zip`;

function bucket(env:PackageEnv) {
  const source = env.ROUTINE_SOURCE_PACKAGES;
  if (!source || source === env.ASSETS_BUCKET || Object.is(source,env.DATABASE_BACKUPS)
    || typeof source.head !== 'function' || typeof source.get !== 'function') throw unavailable();
  return source;
}

async function bounded<T>(work:(signal:AbortSignal)=>Promise<T>) {
  const controller = new AbortController();
  let timer:ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([work(controller.signal),new Promise<never>((_,reject)=>{
      timer = setTimeout(()=>{controller.abort();reject(unavailable());},15000);
    })]);
  } catch { throw unavailable(); }
  finally {clearTimeout(timer);}
}

async function archive(env:PackageEnv,appId:string,entry:RoutineSource,signal:AbortSignal) {
  const key = objectKey(appId,entry);
  const result = await bucket(env).get(key);
  if (!result) throw unavailable();
  const reader = result.body.getReader();
  const cancel = () => {void reader.cancel().catch(()=>undefined);};
  signal.addEventListener('abort',cancel,{once:true});
  try {
    if (signal.aborted || result.key !== key || result.size !== entry.bytes || result.range) throw unavailable();
    const bytes = new Uint8Array(entry.bytes);
    let offset = 0;
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (chunk.value.byteLength > bytes.length-offset) throw unavailable();
      bytes.set(chunk.value,offset);
      offset += chunk.value.byteLength;
    }
    const data = new DataView(bytes.buffer);
    const directory = data.getUint32(bytes.length-6,true);
    if (signal.aborted || offset !== entry.bytes || data.getUint32(0,true) !== 0x04034b50
      || directory > offset-68 || data.getUint32(directory,true) !== 0x02014b50
      || data.getUint16(offset-2,true) !== 0 || data.getUint32(offset-18,true) !== 0
      || data.getUint16(offset-14,true) !== data.getUint16(offset-12,true)
      || data.getUint32(offset-22,true) !== 0x06054b50 || data.getUint16(offset-12,true) === 0
      || directory + data.getUint32(offset-10,true) !== offset-22
      || createHash('sha256').update(bytes).digest('hex') !== entry.sha256) throw unavailable();
    return bytes;
  } catch {
    cancel();
    throw unavailable();
  } finally {
    signal.removeEventListener('abort',cancel);
    reader.releaseLock();
  }
}

function snapshot(container:Container,env:PackageEnv,actor:AdminAuthorityActor,delivering:boolean) {
  return adminReadSnapshot(container,async ({db})=>{
    authorize(await loadAdminAuthorityReadActor(db,actor,delivering ? download : view),delivering);
    const data = await page(db,env,actor);
    await assertAdminLegacyProductReadDeadline(db,actor);
    return data;
  }).catch(adminAuthorityWriteError);
}

export async function routineDownloadInfo(container:Container,env:PackageEnv,actor:AdminAuthorityActor) {
  const data = await snapshot(container,env,actor,false);
  await bounded(async signal=>{
    for (const entry of data.packages) {
      if (signal.aborted) throw unavailable();
      const key = objectKey(data.app_id,entry);
      const row = await bucket(env).head(key);
      if (!row || row.key !== key || row.size !== entry.bytes) throw unavailable();
    }
  });
  if ((await snapshot(container,env,actor,false)).revision !== data.revision) throw changed();
  return data;
}

export async function routineDownload(container:Container,env:PackageEnv,actor:AdminAuthorityActor,body:Record<string,unknown>) {
  const {live,revision} = body;
  if (Object.keys(body).length !== 2 || (live !== 0 && live !== 1)
    || typeof revision !== 'string' || !/^[a-f0-9]{64}$/u.test(revision)) throw new ValidateException('小程序包选择无效');
  const data = await snapshot(container,env,actor,true);
  if (data.revision !== revision) throw changed();
  const entry = data.packages.find(option=>option.live===live);
  if (!entry) throw new ValidateException('所选小程序包未提供');
  const bytes = await bounded(signal=>archive(env,data.app_id,entry,signal));
  // No R2 work inside SQL. Log authorization to deliver, not client receipt.
  await withAdminAuthorityWriteTx(container,actor,download,async (tx,current)=>{
    authorize(current,true);
    await tx.execute(sql`LOCK TABLE system_config IN SHARE MODE NOWAIT`);
    if ((await page(tx,env,actor)).revision !== revision) throw changed();
    await recordLegacyMutation(tx,{adminId:actor.id,type:'routine_package',path:'/app/routine/download',method:'POST',
      page:'小程序源码包下载',action:JSON.stringify({version:data.version,live,sha256:entry.sha256,bytes:entry.bytes})});
    authorize(await loadAdminAuthorityLiveActor(tx,actor,download),true);
    if ((await page(tx,env,actor)).revision !== revision) throw changed();
    await assertAdminLegacyProductReadDeadline(tx,actor);
  });
  return {bytes,version:data.version,live:entry.live};
}
