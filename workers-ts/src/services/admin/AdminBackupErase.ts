import { and, eq } from 'drizzle-orm';
import type { Env } from '@/env';
import type { Container, DbClient } from '@/lib/di';
import { systemLog } from '@/models/schema';
import { ApiErrorCode, ApiException, AuthException, ServiceUnavailableException } from '@/utils/errors';
import type { BackupSelection } from '../../../../view/common/backupDownload';
import { loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor, adminAuthorityWriteError } from './AdminAuthorityWriteService';
import { verifiedVolume, volumeApproval } from './AdminBackupVolume';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { adminReadSnapshot } from './AdminReadSnapshot';

type EraseEnv = Env & {
  DATABASE_BACKUPS?: Pick<R2Bucket,'get'|'put'>;
  ROUTINE_SOURCE_PACKAGES?: Pick<R2Bucket,'get'>;
  DATABASE_BACKUP_ERASE?: string;
};
const permission = 'database_backup_erase.manage';
const unavailable = () => new ServiceUnavailableException('无法确认擦除结果，请核对归档和审计回执');
const stale = () => new ApiException('备份已变化或审批已使用，请核对归档',409);

function authorize(live:AdminAuthorityLiveActor) {
  if (live.divisionId !== 0 || (live.level !== 0 && ![permission,'database_backups.view','database_catalog.view',
    'system.view'].every(key=>live.keys.has(key)))) throw new AuthException('无权擦除备份',ApiErrorCode.ERR_AUTH);
}

export async function eraseBackup(container:Container,actor:AdminAuthorityActor,env:EraseEnv,file:BackupSelection) {
  const approval = () => volumeApproval(env.DATABASE_BACKUP_ERASE,actor.id,file,'erase');
  const receipts = (db:DbClient,path:string) => db.select({action:systemLog.action}).from(systemLog)
    .where(and(eq(systemLog.path,path),eq(systemLog.type,'backup_erase'))).limit(2);
  const grant = await adminReadSnapshot(container,async ({db})=>{
    authorize(await loadAdminAuthorityReadActor(db,actor,permission));
    const decision = approval();
    const path = '/adminapi/system/backup/del_file/' + decision.id;
    if ((await receipts(db,path)).length) throw stale();
    await assertAdminLegacyProductReadDeadline(db,actor);
    return {...decision,path};
  }).catch(adminAuthorityWriteError);

  const bucket = env.DATABASE_BACKUPS;
  const check = () => {
    if (!bucket || bucket !== env.DATABASE_BACKUPS || bucket === env.ASSETS_BUCKET
      || bucket === env.ROUTINE_SOURCE_PACKAGES || approval().raw !== grant.raw) throw unavailable();
  };
  if (!bucket || typeof bucket.get !== 'function' || typeof bucket.put !== 'function') throw unavailable();
  check();
  const {version,etag} = await verifiedVolume(bucket,file,grant.sha256,grant.tableArchive);
  if (version !== grant.version || typeof etag !== 'string' || !/^[a-f0-9]{32}$/u.test(etag)) throw stale();

  // Commit a single-use intent before issuing any irreversible I/O. A missing
  // completion requires reconciliation, never an automatic second attempt.
  const {path} = grant;
  const event = {adminId:actor.id,path,method:'DELETE',type:'backup_erase',page:'擦除加密备份'};
  const intent = JSON.stringify({state:'intent',bytes:file.size,sha256:grant.sha256});
  await withAdminAuthorityWriteTx(container,actor,permission,async (tx,live)=>{
    authorize(live);
    if ((await receipts(tx,path)).length) throw stale();
    await recordLegacyMutation(tx,{...event,action:intent});
    authorize(await loadAdminAuthorityLiveActor(tx,actor,permission));
    await assertAdminLegacyProductReadDeadline(tx,actor);
    check();
  });
  check();
  const key = 'database-backups/' + file.name;
  // R2 delete is unconditional. Replace the approved contents atomically,
  // leaving a zero-byte marker. Never follow this with an unguarded delete.
  let timer:ReturnType<typeof setTimeout> | undefined;
  let marker:R2Object | null;
  try {
    marker = await Promise.race([
      bucket.put(key,new Uint8Array(0),{onlyIf:{etagMatches:etag},customMetadata:{erased:grant.id}}),
      new Promise<never>((_,reject)=>{timer = setTimeout(()=>reject(unavailable()),15000);}),
    ]);
  } catch { throw unavailable(); }
  finally { clearTimeout(timer); }
  if (marker === null) throw stale();
  if (!marker || marker.key !== key || marker.size !== 0 || marker.customMetadata?.erased !== grant.id) throw unavailable();

  await withAdminAuthorityWriteTx(container,actor,permission,async (tx,live)=>{
    authorize(live);
    const saved = await receipts(tx,path);
    if (saved.length !== 1 || saved[0].action !== intent) throw unavailable();
    await recordLegacyMutation(tx,{...event,action:'{"state":"erased"}'});
  }).catch(()=>{throw unavailable();});
  return {...file,erased:true};
}
