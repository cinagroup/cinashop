import { and,eq } from 'drizzle-orm';
import type { Container,DbClient } from '@/lib/di';
import { systemLog } from '@/models/schema';
import { ApiErrorCode,ApiException,AuthException } from '@/utils/errors';
import { captureRows,replaceRows,stale,unavailable } from './AdminArchiveRows';
import { loadAdminAuthorityLiveActor,loadAdminAuthorityReadActor,withAdminAuthorityWriteTx,
  type AdminAuthorityActor,type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { verifiedVolume } from './AdminBackupVolume';
import { databaseBackupFiles } from './AdminDatabaseBackups';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { adminReadSnapshot } from './AdminReadSnapshot';
import { archiveAuthority,hash,seal,unseal,type ArchiveEnv,type Command,type Action,type ArchiveFile } from './AdminTableArchiveCodec';

export async function archiveTable(container:Container,actor:AdminAuthorityActor,env:ArchiveEnv,action:Action,input:Command) {
  const {table,name,approval_id}=input;
  const permission=action==='backup'?'database_backup_create.manage':'database_backup_import.manage';
  const event={adminId:actor.id,type:'table_'+action,path:'/system/backup/'+action+'/'+hash(approval_id),
    page:action==='backup'?'创建加密表备份':'从加密备份恢复数据表',method:action==='backup'?'PUT':'POST'};
  const approval=()=>archiveAuthority(env,actor.id,input,action);
  function authorize(live:AdminAuthorityLiveActor) {
    if (live.divisionId!==0 || (live.level!==0 && ![permission,'database_catalog.view','database_backups.view','system.view']
      .every(key=>live.keys.has(key)))) throw new AuthException('没有单表归档权限',ApiErrorCode.ERR_AUTH);
  }
  const journal=(db:DbClient)=>db.select().from(systemLog)
    .where(and(eq(systemLog.path,event.path),eq(systemLog.type,event.type))).orderBy(systemLog.id).limit(3);
  const result=(replayed:boolean)=>({table,name,operation:action,completed:true,replayed});
  try {
    const grant=await adminReadSnapshot(container,async({db})=>{
      authorize(await loadAdminAuthorityReadActor(db,actor,permission));
      const auth=approval();
      const rows=await journal(db);
      await assertAdminLegacyProductReadDeadline(db,actor);
      return {...auth,rows};
    });
    const {bucket,fingerprint,key,volumes}=grant;
    const intent='start:'+fingerprint;
    function check() {
      const current=approval();
      if (current.fingerprint!==fingerprint || current.bucket!==bucket) throw stale();
    }
    function identity(schema:string) {
      const meta=JSON.parse(schema);
      if (meta.database!==grant.database || meta.table!==table || meta.oid!==grant.oid) throw stale();
    }
    async function finalize(tx:DbClient,states:string[]) {
      const saved=await journal(tx);
      if (saved.length!==states.length || saved.some((row,i)=>row.adminId!==actor.id || row.method!==event.method
        || row.page!==event.page || row.storeId!==0 || row.merchantId!==0 || row.action!==states[i])) throw stale();
      authorize(await loadAdminAuthorityLiveActor(tx,actor,permission));
      await assertAdminLegacyProductReadDeadline(tx,actor);
      check();
    }
    // Completed operations may return their receipt, never a second mutation.
    // An unmatched intent requires reconciliation even after a timeout.
    if (grant.rows.length) {
      const states=volumes?['restored:'+fingerprint]:[intent,grant.rows[1]?.action];
      if (!volumes && !new RegExp('^saved:'+fingerprint+':[a-f0-9]{64}$','u').test(states[1]??'')) throw stale();
      return await withAdminAuthorityWriteTx(container,actor,permission,async(tx,live)=>{
        authorize(live);
        await finalize(tx,states);
        return result(true);
      });
    }
    if (volumes) {
      async function open(file:ArchiveFile) {
        check();
        const object=await verifiedVolume(bucket,file,file.sha256,true);
        if (object.version!==file.version) throw stale();
        const image=await unseal(key,file.name,table,object.bytes);
        identity(image.schema);
        return image;
      }
      const source=await open(volumes.source),rollback=await open(volumes.rollback);
      return await withAdminAuthorityWriteTx(container,actor,permission,async(tx,live)=>{
        authorize(live);
        check();
        if ((await journal(tx)).length) throw stale();
        await replaceRows(tx,table,source,rollback,grant);
        const receipt='restored:'+fingerprint;
        await recordLegacyMutation(tx,{...event,action:receipt});
        await finalize(tx,[receipt]);
        return result(false);
      });
    }

    await databaseBackupFiles(env,name);
    const image=await adminReadSnapshot(container,async({db})=>{
      authorize(await loadAdminAuthorityReadActor(db,actor,permission));
      check();
      const snapshot=await captureRows(db,table,false,grant);
      identity(snapshot.schema);
      await assertAdminLegacyProductReadDeadline(db,actor);
      return snapshot;
    });
    const bytes=await seal(key,name,table,image),sha256=hash(bytes);
    await withAdminAuthorityWriteTx(container,actor,permission,async(tx,live)=>{
      authorize(live);
      check();
      if ((await journal(tx)).length) throw stale();
      await recordLegacyMutation(tx,{...event,action:intent});
      await finalize(tx,[intent]);
    });
    check();
    const path='database-backups/'+name;
    let timer:ReturnType<typeof setTimeout>|undefined;
    const stored=await Promise.race([bucket.put(path,bytes,{onlyIf:{etagDoesNotMatch:'*'},
      httpMetadata:{contentType:'application/jose'},customMetadata:{format:'cinashop-table-v1',sha256}}),
      new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(unavailable()),15000);})]).finally(()=>clearTimeout(timer));
    if (!stored || stored.key!==path || stored.size!==bytes.length || !(stored.uploaded instanceof Date)
      || !Number.isSafeInteger(stored.uploaded.getTime()) || stored.uploaded.getTime()<1000
      || typeof stored.version!=='string' || !/^[a-zA-Z0-9_-]{1,128}$/u.test(stored.version)) throw unavailable();
    const file={name,size:bytes.length,uploaded_at:Math.floor(stored.uploaded.getTime()/1000)};
    const saved=await verifiedVolume(bucket,file,sha256,true);
    if (saved.version!==stored.version) throw unavailable();
    return await withAdminAuthorityWriteTx(container,actor,permission,async(tx,live)=>{
      authorize(live);
      await finalize(tx,[intent]);
      const receipt='saved:'+fingerprint+':'+sha256;
      await recordLegacyMutation(tx,{...event,action:receipt});
      await finalize(tx,[intent,receipt]);
      return result(false);
    });
  } catch (error) {
    if (error instanceof ApiException) throw error;
    throw unavailable();
  }
}
