import { and, eq } from 'drizzle-orm';
import type { Env } from '@/env';
import type { Container, DbClient } from '@/lib/di';
import { systemLog } from '@/models/schema';
import { ApiErrorCode, ApiException, AuthException, ServiceUnavailableException } from '@/utils/errors';
import type { BackupSelection } from '../../../../view/common/backupDownload';
import { loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor, adminAuthorityWriteError } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { verifiedVolume, volumeApproval } from './AdminBackupVolume';
import { adminReadSnapshot } from './AdminReadSnapshot';

const permission = 'database_backup_download.manage';
const unavailable = () => new ServiceUnavailableException('加密备份暂不可用');
const denied = () => new AuthException('没有有效的备份下载授权',ApiErrorCode.ERR_AUTH);
const used = () => new ApiException('本次备份下载授权已使用',409);
type ExportEnv = Env & {
  DATABASE_BACKUPS?: Pick<R2Bucket,'get'>;
  ROUTINE_SOURCE_PACKAGES?: Pick<R2Bucket,'get'>;
  DATABASE_BACKUP_EXPORT?: string;
};
function authorize(live:AdminAuthorityLiveActor) {
  if (live.divisionId !== 0 || (live.level !== 0 && ![permission,'database_backups.view','database_catalog.view',
    'system.view'].every(key=>live.keys.has(key)))) throw denied();
}

// The archive operator, independently of the Admin role editor, approves one
// pre-encrypted volume and one recipient. No decryption keys live here.
function approval(env:ExportEnv, actor:AdminAuthorityActor, file:BackupSelection) {
  return volumeApproval(env.DATABASE_BACKUP_EXPORT,actor.id,file,'export');
}

export async function downloadBackup(container:Container,actor:AdminAuthorityActor,env:ExportEnv,file:BackupSelection) {
  const receipts = (db:DbClient,path:string) => db.select({action:systemLog.action}).from(systemLog)
    .where(and(eq(systemLog.path,path),eq(systemLog.type,'backup_download'))).limit(2);
  const grant = await adminReadSnapshot(container,async ({db})=>{
    authorize(await loadAdminAuthorityReadActor(db,actor,permission));
    await assertAdminLegacyProductReadDeadline(db,actor);
    const decision = approval(env,actor,file);
    const path = '/adminapi/backup/download/' + decision.id;
    if ((await receipts(db,path)).length) throw used();
    return {...decision,path};
  }).catch(adminAuthorityWriteError);
  const {path} = grant;
  const bucket = env.DATABASE_BACKUPS;
  if (!bucket || typeof bucket.get !== 'function' || bucket === env.ASSETS_BUCKET
    || bucket === env.ROUTINE_SOURCE_PACKAGES) throw unavailable();
  const {bytes} = await verifiedVolume(bucket,file,grant.sha256,grant.tableArchive);

  // The shared Admin write gate serializes final authorization and consumption.
  // A disconnected response still consumes the grant after commit.
  await withAdminAuthorityWriteTx(container,actor,permission,async (tx,live)=>{
    authorize(live);
    if (approval(env,actor,file).raw !== grant.raw || env.DATABASE_BACKUPS !== bucket) throw denied();
    if ((await receipts(tx,path)).length) throw used();
    const action = JSON.stringify({bytes:file.size,sha256:grant.sha256});
    await recordLegacyMutation(tx,{adminId:actor.id,type:'backup_download',path,method:'GET',page:'下载加密备份',action});
    const saved = await receipts(tx,path);
    if (saved.length !== 1 || saved[0].action !== action) throw unavailable();
    authorize(await loadAdminAuthorityLiveActor(tx,actor,permission));
    await assertAdminLegacyProductReadDeadline(tx,actor);
    if (approval(env,actor,file).raw !== grant.raw) throw denied();
  });
  return {bytes,sha256:grant.sha256,tableArchive:grant.tableArchive};
}
